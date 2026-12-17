/* TinVin AI - Premium / Pro page
   The texts are written in English and translated into the user's
   interface language (see i18n.js).

   PAYING
   - The prices are shown in US dollars, for the whole world.
   - The Worker (tinvin-ai-server) knows the real prices, the dinar amount and
     whether payments are switched on: GET /api/plans. While payments are off,
     or the Worker is an older one, this page looks like before ("Payment coming soon").
   - "Continue to payment" asks the Worker for a Wayl payment page
     (POST /api/pay/create) and opens it. Wayl takes the money in Iraqi dinar.
   - Nothing on this page switches a plan on. Only the Worker does that, after it
     has asked Wayl itself. This page only shows the result (GET /api/pay/order). */
(() => {
  "use strict";

  /* ------------------------------------------------------------
     EDIT FEATURES HERE.
     The prices below are only the ones shown while the Worker cannot be
     reached. The real prices come from the Worker (PAY_USD in worker.js,
     or the KV key config:prices).
     ------------------------------------------------------------ */
  const TIERS = [
    {
      id: "premium",
      tab: "♛ Premium",
      title: "♛ Premium",
      subtitle: "More access and a better experience in TinVin AI",
      features: [
        "More chat messages per day",
        "More translations",
        "Your chats on all your devices"
      ],
      plans: [
        { months: 1,  title: "1 Month",   price: "$14.99",  note: "" },
        { months: 6,  title: "6 Months",  price: "$74.99",  note: "Lower price per month" },
        { months: 12, title: "12 Months", price: "$134.99", note: "Best value" }
      ]
    },
    {
      id: "pro",
      tab: "⚡ Pro",
      title: "⚡ Pro",
      subtitle: "The most powerful AI and the highest limits",
      features: [
        "Everything in Premium",
        "Our most powerful AI model",
        "Much higher daily limits",
        "Priority speed"
      ],
      plans: [
        { months: 1,  title: "1 Month",   price: "$25",  note: "" },
        { months: 6,  title: "6 Months",  price: "$120", note: "Lower price per month" },
        { months: 12, title: "12 Months", price: "$200", note: "Best value" }
      ]
    }
  ];

  const TEXT = {
    pay: "Payment coming soon",
    status: "Payment is not connected yet.",
    back: "← Back",
    emptyPrice: "—",
    goPay: "Continue to payment",
    opening: "Opening the payment page…",
    signIn: "Sign in with Google",
    signInNote: "Sign in with Google to continue.",
    charge: "You will be charged {amount} IQD (about {usd}).",
    fine: "Prices are in US dollars. The payment is taken in Iraqi dinar (IQD) through Wayl. If your card is in another currency, your bank converts the amount at its own rate, so the final charge can be different from the dollar price.",
    test: "Test mode: no real money is taken.",
    yourPlan: "Your plan: {plan} until {date}.",
    extend: "The time you buy is added to the end of your current plan.",
    replace: "Your new plan starts now and replaces your current plan. The time left on the current plan is not added.",
    higher: "You already have a higher plan.",
    have: "You already have this plan.",
    tooMany: "Too many tries. Please wait a little and try again.",
    unavailable: "Payment is not available right now. Please try again later.",
    offline: "Could not connect. Check your internet and try again.",
    checking: "Checking your payment…",
    done: "Payment received. Your {plan} plan is active until {date}.",
    doneNoDate: "Payment received. Your plan is now active.",
    late: "We have not received the confirmation yet. If you paid, your plan will be switched on automatically in a few minutes. Order number: {ref}. Questions: support@tin-vin.com",
    problem: "We could not confirm this payment automatically. Please write to support@tin-vin.com and give this order number: {ref}",
    thanks: "Thank you! If you paid, your plan will be switched on in a few moments, for the Google account you paid with. Open TinVin AI again to see it.",
    accept: "By paying you accept:",
    termsLink: "Terms of service",
    refundLink: "Refund policy"
  };

  // plan -> how high it is (the same order as the Worker: Free < Premium < Pro)
  const RANK = { anonymous: 0, free: 0, premium: 1, pro: 2 };

  // the order that was started on this phone, until we know how it ended
  const PENDING_KEY = "tinvin:pay:pending";
  const PENDING_DAYS = 1;     // an order that is still not paid after a day is not asked about any more (the Worker still switches the plan on if it is paid later)
  const WATCH_MS = 90 * 1000;     // how long the page waits for the payment after the buyer comes back
  const WATCH_EVERY_MS = 3000;
  const RESUME_EVERY_MS = 15 * 1000;

  let overlay = null;
  let selectedTier = "premium";
  let selectedMonths = 6;

  let payInfo = null;      // the answer of GET /api/plans (null = payments off or not reachable)
  let plansRun = 0;        // only the newest answer counts
  let busy = false;        // a payment page is being made
  let message = null;      // { key, params, kind } shown under the pay button
  let debugLine = "";      // only in test mode: what Wayl answered (for the owner, English)
  let following = false;   // a payment is being checked
  let lastResume = 0;

  // English text -> text in the user's language
  let dictionary = new Map();
  let dictionaryLanguage = "English";

  function tr(text) {
    return dictionary.get(text) || text;
  }

  // A text with {name} holes. A broken translation (a hole is missing) is not used.
  function say(key, params) {
    const english = TEXT[key] || "";
    const holes = text => (text.match(/\{\w+\}/g) || []).sort().join();
    let text = tr(english);

    if (holes(text) !== holes(english)) text = english;

    return text.replace(/\{(\w+)\}/g, (all, name) =>
      params && params[name] != null ? String(params[name]) : all
    );
  }

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function addStyle() {
    if (document.getElementById("tvTierStyle")) return;

    const style = document.createElement("style");
    style.id = "tvTierStyle";
    style.textContent = `
      .tier-tabs {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin: 0 0 14px;
        padding: 4px;
        border-radius: 16px;
        background: rgba(255, 255, 255, .06);
        border: 1px solid rgba(255, 255, 255, .12);
      }
      .tier-tab {
        min-height: 42px;
        border: 0;
        border-radius: 12px;
        background: transparent;
        color: #aebbd5;
        font: inherit;
        font-size: 15px;
        font-weight: 800;
        cursor: pointer;
      }
      .tier-tab.selected {
        color: #1b1607;
        background: linear-gradient(135deg, #f6d77a, #d9a441);
      }

      /* paying */
      .upgrade-money {
        margin: 0 0 10px;
        text-align: center;
        color: #ffd98a;
        font-size: .95rem;
        font-weight: 700;
        line-height: 1.5;
      }
      .upgrade-money[hidden], .upgrade-status[hidden], .upgrade-notes[hidden], .upgrade-legal[hidden], .upgrade-debug[hidden] {
        display: none !important;
      }
      .upgrade-pay:not(:disabled) {
        color: #1b1607;
        background: linear-gradient(135deg, #f6d77a, #d9a441);
        cursor: pointer;
        opacity: 1;
        box-shadow: 0 6px 22px rgba(217, 164, 65, .28);
      }
      .upgrade-pay:not(:disabled):active { transform: translateY(1px); }
      .upgrade-status { line-height: 1.55; }
      .upgrade-status.good { color: #9ce6b0; font-weight: 700; }
      .upgrade-status.bad { color: #ffb4a8; }
      .upgrade-notes {
        display: grid;
        gap: 6px;
        margin: 14px 0 0;
      }
      .upgrade-notes p {
        margin: 0;
        color: #9fb0d0;
        font-size: .78rem;
        line-height: 1.55;
      }
      .upgrade-notes p.mine { color: #dbe7ff; font-size: .85rem; font-weight: 700; }
      .upgrade-notes p.warn { color: #ffcf7a; }
      .upgrade-notes p.test { color: #ffcf7a; font-weight: 700; }
      .upgrade-debug {
        margin: 8px 0 0;
        padding: 8px 10px;
        border-radius: 10px;
        background: rgba(255, 207, 122, .08);
        border: 1px dashed rgba(255, 207, 122, .4);
        color: #ffcf7a;
        font: 12px/1.5 ui-monospace, Menlo, Consolas, monospace;
        direction: ltr;
        text-align: left;
        word-break: break-word;
      }
      .upgrade-legal {
        margin: 12px 0 0;
        text-align: center;
        color: #9fb0d0;
        font-size: .78rem;
        line-height: 1.8;
      }
      .upgrade-legal a {
        display: inline-block;
        margin: 0 6px;
        color: #9ec1ff;
        text-decoration: underline;
      }
    `;
    document.head.appendChild(style);
  }

  function getTier() {
    return TIERS.find(tier => tier.id === selectedTier) || TIERS[0];
  }

  // Every English text on this page that should be translated
  function allTexts() {
    const list = Object.values(TEXT).filter(text => text !== TEXT.emptyPrice);

    TIERS.forEach(tier => {
      list.push(tier.subtitle);
      tier.features.forEach(text => list.push(text));

      tier.plans.forEach(plan => {
        list.push(plan.title);
        if (plan.note) list.push(plan.note);
      });
    });

    return [...new Set(list.filter(Boolean))];
  }

  async function translatePage() {
    const i18n = window.TinVinI18n;

    if (!i18n || typeof i18n.translateMany !== "function") return;

    const language = i18n.language();

    if (language === "English") {
      dictionary = new Map();
      dictionaryLanguage = "English";
      render();
      return;
    }

    // Already translated for this language
    if (dictionaryLanguage === language && dictionary.size) {
      render();
      return;
    }

    const texts = allTexts();
    const translated = await i18n.translateMany(texts);

    dictionary = new Map();

    texts.forEach((text, index) => {
      dictionary.set(text, translated[index]);
    });

    dictionaryLanguage = language;
    render();
  }

  /* ---------- small helpers ---------- */

  function usdText(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "";
    return "$" + (Number.isInteger(number) ? String(number) : number.toFixed(2));
  }

  function groups(value) {
    return Number(value).toLocaleString("en-US");
  }

  function dateText(iso) {
    const date = new Date(iso || "");
    if (!iso || Number.isNaN(date.getTime())) return "";

    try {
      return date.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
    } catch {
      return date.toISOString().slice(0, 10);
    }
  }

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  // Talks to the Worker. Never throws. status 0 = no connection.
  async function api(path, init) {
    const base = window.TinVinCore && window.TinVinCore.API_BASE;
    if (!base) return { ok: false, status: 0, data: null };

    try {
      const response = await fetch(base + path, { cache: "no-store", ...(init || {}) });
      let data = null;

      try {
        data = await response.json();
      } catch {}

      return { ok: response.ok, status: response.status, data };
    } catch {
      return { ok: false, status: 0, data: null };
    }
  }

  /* ---------- the payment that was started on this phone ---------- */

  const validRef = ref => /^[A-Za-z0-9_-]{6,64}$/.test(String(ref || ""));

  function rememberPending(ref) {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ ref, at: Date.now() }));
    } catch {}
  }

  function readPending() {
    try {
      const saved = JSON.parse(localStorage.getItem(PENDING_KEY) || "null");

      if (saved && validRef(saved.ref) && Date.now() - Number(saved.at) < PENDING_DAYS * 86400000) {
        return saved.ref;
      }
    } catch {}

    return "";
  }

  function clearPending() {
    try {
      localStorage.removeItem(PENDING_KEY);
    } catch {}
  }

  /* ---------- what the Worker says about prices and the person's plan ---------- */

  async function loadPlans() {
    const run = ++plansRun;
    const result = await api("/api/plans");

    if (run !== plansRun) return;

    payInfo = result.ok && result.data && result.data.ok === true ? result.data : null;
    renderPay();
  }

  function priceOf(tierId, months, fallback) {
    const usd = payInfo && payInfo.usd && payInfo.usd[tierId] && payInfo.usd[tierId][months];
    return usd ? usdText(usd) : fallback;
  }

  // off | signin | higher | have | ready
  function payMode() {
    if (!payInfo || payInfo.enabled !== true) return "off";

    const now = payInfo.current || { plan: "anonymous", ends: "" };
    const tier = getTier().id;

    if (now.plan === "anonymous") return "signin";
    if ((RANK[now.plan] || 0) > RANK[tier]) return "higher";
    if (now.plan === tier && !now.ends) return "have";

    return "ready";
  }

  function setMessage(key, params, kind) {
    message = key ? { key, params: params || null, kind: kind || "" } : null;
    renderPay();
  }

  function renderPay() {
    const pay = $("upgradePay");
    if (!pay) return;

    const mode = payMode();
    const tier = getTier();
    const now = (payInfo && payInfo.current) || { plan: "anonymous", ends: "" };

    // The button
    if (mode === "off") {
      pay.textContent = tr(TEXT.pay);
      pay.disabled = true;
    } else if (busy) {
      pay.textContent = say("opening");
      pay.disabled = true;
    } else if (mode === "signin") {
      pay.textContent = tr(TEXT.signIn);
      pay.disabled = false;
    } else {
      pay.textContent = say("goPay");
      pay.disabled = mode !== "ready";
    }

    // "You will be charged 25,250 IQD (about $14.99)"
    const money = $("upgradeMoney");

    if (money) {
      const dinar = payInfo && payInfo.iqd && payInfo.iqd[tier.id] && payInfo.iqd[tier.id][selectedMonths];
      const plan = tier.plans.find(item => item.months === selectedMonths);
      const dollars = priceOf(tier.id, selectedMonths, plan ? plan.price : "");
      const show = (mode === "ready" || mode === "signin") && dinar && dollars;

      money.hidden = !show;
      money.textContent = show ? say("charge", { amount: groups(dinar), usd: dollars }) : "";
    }

    // The line under the button
    const status = $("upgradeStatus");

    if (status) {
      let text = "";
      let kind = "";

      if (message) {
        text = say(message.key, message.params);
        kind = message.kind;
      } else if (mode === "off") text = tr(TEXT.status);
      else if (mode === "signin") text = say("signInNote");
      else if (mode === "higher") text = say("higher");
      else if (mode === "have") text = say("have");

      status.textContent = text;
      status.hidden = !text;
      status.className = "upgrade-status" + (kind ? " " + kind : "");
    }

    // Small print and notes
    const debug = $("upgradeDebug");

    if (debug) {
      const show = Boolean(debugLine) && Boolean(payInfo && payInfo.test);
      debug.textContent = show ? debugLine : "";
      debug.hidden = !show;
    }

    const notes = $("upgradeNotes");

    if (notes) {
      notes.replaceChildren();

      if (mode !== "off") {
        if (payInfo.test) notes.appendChild(make("p", "test", say("test")));

        if ((now.plan === "premium" || now.plan === "pro") && now.ends) {
          const when = dateText(now.ends);

          if (when) {
            notes.appendChild(make("p", "mine", say("yourPlan", {
              plan: now.plan === "pro" ? "Pro" : "Premium",
              date: when
            })));
          }
        }

        if (mode === "ready") {
          if (now.plan === tier.id) {
            notes.appendChild(make("p", "", say("extend")));
          } else if ((RANK[now.plan] || 0) >= 1 && RANK[now.plan] < RANK[tier.id]) {
            notes.appendChild(make("p", "warn", say("replace")));
          }
        }

        notes.appendChild(make("p", "", say("fine")));
      }

      notes.hidden = !notes.childNodes.length;
    }

    // "By paying you accept: Terms of service · Refund policy"
    const legal = $("upgradeLegal");

    if (legal) {
      legal.replaceChildren();

      if (mode !== "off") {
        legal.appendChild(make("span", "", say("accept")));

        [["terms.html", "termsLink"], ["refund.html", "refundLink"]].forEach(([href, key]) => {
          const link = make("a", "", say(key));
          link.href = href;
          link.target = "_blank";
          link.rel = "noopener";
          link.setAttribute("data-legal", "");
          legal.appendChild(link);
        });
      }

      legal.hidden = !legal.childNodes.length;
    }
  }

  /* ---------- the buttons ---------- */

  async function onPay() {
    if (busy) return;

    const mode = payMode();

    if (mode === "signin") {
      setMessage("signInNote", null, "");

      try {
        await window.TinVinAccount.signIn();
      } catch {
        setMessage("unavailable", null, "bad");
      }

      return;
    }

    if (mode !== "ready") return;

    busy = true;
    debugLine = "";
    setMessage(null);

    const result = await api("/api/pay/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tier: selectedTier, months: selectedMonths })
    });

    const data = result.data || {};

    if (result.ok && data.ok === true && /^https:\/\//.test(String(data.url || "")) && validRef(data.ref)) {
      rememberPending(data.ref);

      // the person goes to the Wayl page; if the phone stays here, the button works again
      setTimeout(() => {
        busy = false;
        renderPay();
      }, 15000);

      window.location.href = data.url;
      return;
    }

    busy = false;
    debugLine = data.error === "payment_unavailable"
      ? "Wayl: HTTP " + (data.providerStatus || "?") + (data.detail ? " - " + String(data.detail).slice(0, 220) : "")
      : "";

    if (data.error === "sign_in_required") {
      setMessage("signInNote", null, "bad");
      loadPlans();
    } else if (data.error === "already_higher") {
      setMessage("higher", null, "bad");
      loadPlans();
    } else if (data.error === "already_have") {
      setMessage("have", null, "bad");
      loadPlans();
    } else if (data.error === "too_many") {
      setMessage("tooMany", null, "bad");
    } else if (result.status === 0) {
      setMessage("offline", null, "bad");
    } else {
      setMessage("unavailable", null, "bad");
    }
  }

  /* ---------- after the payment: is the plan on? ---------- */

  // paid | problem | pending | signedout | unknown | error
  async function askOrder(ref) {
    const result = await api("/api/pay/order?ref=" + encodeURIComponent(ref));

    if (result.status === 401) return { state: "signedout" };
    if (result.status === 404) return { state: "unknown" };

    const data = result.data;

    if (!result.ok || !data || data.ok !== true) return { state: "error" };
    if (data.status === "paid") return { state: "paid", data };
    if (data.problem) return { state: "problem", data };

    return { state: "pending", data };
  }

  function finishPaid(data) {
    clearPending();
    debugLine = "";

    const plan = data && data.tier === "pro" ? "Pro" : "Premium";
    const date = dateText(data && data.planEnds);

    open();
    setMessage(date ? "done" : "doneNoDate", { plan, date }, "good");

    try {
      window.TinVinChatModel?.refresh?.();
    } catch {}

    loadPlans();
  }

  // explicit = the person has just come back from the payment page: show the page and wait for the answer.
  // Otherwise ask once and say something only when the plan is on.
  async function followOrder(ref, explicit) {
    if (following || !validRef(ref)) return;

    following = true;
    lastResume = Date.now();

    try {
      if (explicit) {
        open();
        setMessage("checking", null, "");
      }

      const started = Date.now();

      for (;;) {
        const result = await askOrder(ref);

        if (result.state === "paid") {
          finishPaid(result.data);
          return;
        }

        if (result.state === "problem") {
          clearPending();
          open();
          setMessage("problem", { ref }, "bad");
          return;
        }

        if (result.state === "signedout" || result.state === "unknown") {
          if (result.state === "unknown") clearPending();

          if (explicit) {
            open();
            setMessage("thanks", null, "good");
          }

          return;
        }

        if (!explicit) return;

        debugLine = "Wayl status: " + ((result.data && result.data.waylStatus) || "(none yet)");
        renderPay();

        if (Date.now() - started > WATCH_MS) {
          setMessage("late", { ref }, "");
          return;
        }

        await sleep(WATCH_EVERY_MS);
      }
    } finally {
      following = false;
    }
  }

  // The phone came back (to the app, or to this page): look at a payment that was started earlier
  function resumeCheck(force) {
    const ref = readPending();

    if (!ref || following) return;
    if (!force && Date.now() - lastResume < RESUME_EVERY_MS) return;

    followOrder(ref, false);
  }

  // Wayl sends the buyer back to  https://ai.tin-vin.com/?paid=<order number>
  function takeReturnedOrder() {
    let ref = "";

    try {
      const params = new URLSearchParams(window.location.search);
      ref = params.get("paid") || "";

      if (params.has("paid")) {
        params.delete("paid");
        const rest = params.toString();

        window.history.replaceState(
          null,
          "",
          window.location.pathname + (rest ? "?" + rest : "") + window.location.hash
        );
      }
    } catch {}

    return validRef(ref) ? ref : "";
  }

  /* ---------- the page ---------- */

  function build() {
    addStyle();

    overlay = make("div", "upgrade-overlay");
    overlay.hidden = true;

    const card = make("div", "upgrade-card");

    const backBtn = make("button", "upgrade-close", TEXT.back);
    backBtn.type = "button";
    backBtn.id = "upgradeBack";
    backBtn.addEventListener("click", close);

    const top = make("div", "upgrade-top");
    const title = make("h2", "upgrade-title");
    title.id = "upgradeTitle";
    top.append(title, backBtn);

    const tabs = make("div", "tier-tabs");
    tabs.id = "upgradeTabs";

    const sub = make("p", "upgrade-sub");
    sub.id = "upgradeSub";

    const features = make("ul", "upgrade-features");
    features.id = "upgradeFeatures";

    const plans = make("div", "upgrade-plans");
    plans.id = "upgradePlans";

    const money = make("div", "upgrade-money");
    money.id = "upgradeMoney";
    money.hidden = true;

    const pay = make("button", "upgrade-pay", TEXT.pay);
    pay.type = "button";
    pay.id = "upgradePay";
    pay.disabled = true;
    pay.addEventListener("click", () => {
      onPay().catch(error => {
        console.error("Payment failed:", error);
        busy = false;
        setMessage("unavailable", null, "bad");
      });
    });

    const status = make("div", "upgrade-status", TEXT.status);
    status.id = "upgradeStatus";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    const debug = make("div", "upgrade-debug");
    debug.id = "upgradeDebug";
    debug.hidden = true;

    const notes = make("div", "upgrade-notes");
    notes.id = "upgradeNotes";
    notes.hidden = true;

    const legal = make("div", "upgrade-legal");
    legal.id = "upgradeLegal";
    legal.hidden = true;

    card.append(top, tabs, sub, features, plans, money, pay, status, debug, notes, legal);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    overlay.addEventListener("click", event => {
      if (event.target === overlay) close();
    });
  }

  function render() {
    const tier = getTier();

    // Right-to-left languages (Arabic, Persian, Sorani...) flip the page
    if (overlay) {
      overlay.dir = document.documentElement.dir || "ltr";
    }

    const title = $("upgradeTitle");
    if (title) title.textContent = tier.title;

    const sub = $("upgradeSub");
    if (sub) sub.textContent = tr(tier.subtitle);

    const back = $("upgradeBack");
    if (back) back.textContent = tr(TEXT.back);

    // Tabs
    const tabs = $("upgradeTabs");
    if (tabs) {
      tabs.replaceChildren();

      TIERS.forEach(item => {
        const tab = make("button", "tier-tab", item.tab);
        tab.type = "button";
        tab.setAttribute("aria-pressed", String(item.id === selectedTier));
        if (item.id === selectedTier) tab.classList.add("selected");

        tab.addEventListener("click", () => {
          selectedTier = item.id;
          if (!following) message = null;
          render();
        });

        tabs.appendChild(tab);
      });
    }

    // Features
    const features = $("upgradeFeatures");
    if (features) {
      features.replaceChildren();
      tier.features.forEach(text => {
        features.appendChild(make("li", "", "✓ " + tr(text)));
      });
    }

    // Plans
    const plans = $("upgradePlans");

    if (plans) {
      plans.replaceChildren();

      tier.plans.forEach(plan => {
        const button = make("button", "plan-card");
        button.type = "button";
        button.setAttribute("aria-pressed", String(plan.months === selectedMonths));
        if (plan.months === selectedMonths) button.classList.add("selected");

        button.append(
          make("strong", "", tr(plan.title)),
          make("span", "plan-price", priceOf(tier.id, plan.months, plan.price) || TEXT.emptyPrice),
          make("small", "", tr(plan.note))
        );

        button.addEventListener("click", () => {
          selectedMonths = plan.months;
          if (!following) message = null;
          render();
        });

        plans.appendChild(button);
      });
    }

    renderPay();
  }

  // Optional: open directly on a tier, e.g. TinVinPremium.open("pro")
  function open(tierId) {
    if (tierId && TIERS.some(tier => tier.id === tierId)) {
      selectedTier = tierId;
    }

    if (!overlay) build();

    const wasHidden = overlay.hidden;

    // an old message ("Payment received...") is not shown again when the page is opened later
    if (wasHidden && !following) {
      message = null;
      debugLine = "";
    }

    // Show it at once (English or already translated), then translate
    render();
    overlay.hidden = false;
    document.body.classList.add("upgrade-open");

    if (wasHidden) {
      loadPlans();
      resumeCheck(false);
    }

    translatePage().catch(error => {
      console.error("Premium page translation failed:", error);
    });
  }

  function close() {
    if (overlay) overlay.hidden = true;
    document.body.classList.remove("upgrade-open");
  }

  window.TinVinPremium = Object.assign({}, window.TinVinPremium || {}, { open, close });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") close();
  });

  /* ---------- start ---------- */

  function whenAccountReady(callback) {
    if (window.TinVinAccount) callback();
    else document.addEventListener("tinvin-account-ready", callback, { once: true });
  }

  // a sign-in or sign-out changes what the person can buy
  whenAccountReady(() => {
    try {
      window.TinVinAccount.onChange(() => {
        if (overlay && !overlay.hidden) loadPlans();
      });
    } catch {}
  });

  // back to this page from another app, or with the Back button of the phone
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") resumeCheck(false);
  });

  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;

    busy = false;
    renderPay();
    resumeCheck(true);
    if (overlay && !overlay.hidden) loadPlans();
  });

  // The page is ready when every script has run (the languages are known then)
  function start() {
    const returned = takeReturnedOrder();

    if (returned) {
      rememberPending(returned);
      followOrder(returned, true);
    } else {
      resumeCheck(true);
    }
  }

  if (document.readyState === "complete") setTimeout(start, 0);
  else window.addEventListener("load", () => setTimeout(start, 0), { once: true });
})();
