/* TinVin AI - AI Chat in full screen, with a Poe-style model picker.

   The bar at the top of the chat shows the chosen model. Tapping it opens a
   sheet with model cards in sections (Free, Budget-friendly, Strongest, Web
   search), a search box, and "See all models" (every model the Worker knows).

   The Worker sends the lists:
     GET /api/models        the featured models (the sections)
     GET /api/models/all    every model, with ?q= search, ?tier= and paging

   Logos: if a file like  vendor-logos/claude.svg  (or .png) is next to index.html,
   it is shown in the round picture of that maker's models. The same file can also
   sit directly next to index.html with  logo-  in front:  logo-claude.png
   (easier to upload from a phone). If there is no file, the round picture keeps its
   symbol or letter. The logos are not part of this app (they belong to the companies),
   so only add the ones you are allowed to use.

   chat.js reads the choice with window.TinVinChatModel.current(). */
(() => {
  "use strict";

  const KEY = "tinvin_chat_model";
  const INFO_KEY = "tinvin_chat_model_info";
  const PAGE_SIZE = 30;

  /* ---------- texts (translated into the interface language) ---------- */

  const T = {
    choose: "Choose a model",
    allModels: "All models",
    search: "Search models",
    recommended: "Recommended",
    auto: "Auto",
    autoName: "Auto (recommended)",
    autoDesc: "TinVin picks the best model for each message",
    seeAll: "See all models",
    more: "Load more",
    loading: "Loading...",
    none: "No models found",
    failed: "Could not load the models. Tap to try again.",
    all: "All",
    free: "Free",
    left: "left today",
    used: "Used up today",
    needPremium: "This model needs the Premium plan.",
    needPro: "This model needs the Pro plan.",
    upgrade: "Upgrade",
    usedMsg: "You used all messages for this model today. Choose another model.",
    messages: "messages",
    points: "points",
    renews: "renews at",
    until: "until {date}",
    tooDear: "Not enough points now",
    tooDearMsg: "You do not have enough points for this model right now. They come back at {time}.",
    notSigned: "Not signed in",
    signIn: "sign in for more",
    near: "Almost at your limit",
    full: "Limit reached",
    back: "Back",
    close: "Close",
    clear: "Clear",
    chooseAria: "Choose AI model"
  };

  const GROUPS = {
    free: { title: "Free models", sub: "No points used" },
    budget: { title: "Budget-friendly", sub: "Cheap and quick" },
    strong: { title: "Strongest models", sub: "The best answers" },
    search: { title: "Web search", sub: "Looks things up and shows sources" },
    other: { title: "More models", sub: "" }
  };

  // Paid people see the strong models first, Free people see the free ones first
  const ORDER_PAID = ["strong", "budget", "search", "free", "other"];
  const ORDER_FREE = ["free", "budget", "strong", "search", "other"];

  const GROUP_HUE = { auto: 232, free: 160, budget: 205, strong: 262, search: 28 };

  /* ---------- state ---------- */

  let featured = [];       // from /api/models
  let meta = null;         // { plan, messages, points, total }
  let loadError = false;

  let list = [];           // from /api/models/all (the "See all" view and search)
  let listTotal = 0;
  let listLoading = false;

  let query = "";
  let tier = "all";
  let browseAll = false;
  let requestId = 0;

  let words = {};          // English text -> translated text
  let wordsLang = "";

  // screen parts
  let chip = null;
  let chipAva = null;
  let chipName = null;
  let note = null;
  let warnEl = null;       // "Almost at your limit" (shown from 80%)

  let overlay = null;
  let sheet = null;
  let titleEl = null;
  let backBtn = null;
  let searchInput = null;
  let clearBtn = null;
  let planEl = null;
  let tiersEl = null;
  let bodyEl = null;
  let toastEl = null;
  let toastTimer = 0;
  let searchTimer = 0;

  /* ---------- small helpers ---------- */

  // kept only while the app is open (sessionStorage)
  const store = {
    get(name) {
      try { return sessionStorage.getItem(name); } catch { return null; }
    },
    set(name, value) {
      try { sessionStorage.setItem(name, value); } catch {}
    },
    del(name) {
      try { sessionStorage.removeItem(name); } catch {}
    }
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  const tr = text => words[text] || text;

  // Every text of the picker (they are translated when the sheet opens)
  function sheetTexts(extra) {
    return [
      ...Object.values(T),
      ...Object.values(GROUPS).flatMap(group => [group.title, group.sub]),
      ...(extra || [])
    ];
  }

  // Translates the given English texts into the interface language
  // (the answers are saved on the phone, so the Worker is asked only once)
  async function localize(texts) {
    const lang = window.TinVinI18n?.language?.() || "English";

    if (lang !== wordsLang) {
      words = {};
      wordsLang = lang;
    }

    if (lang === "English" || typeof window.TinVinI18n?.translateMany !== "function") {
      return;
    }

    const todo = [...new Set((texts || []).filter(Boolean))].filter(text => !words[text]);
    if (!todo.length) return;

    const mine = words;   // the words of this language (a language change gives a new object)

    try {
      const out = await window.TinVinI18n.translateMany(todo);

      // the language was changed while the answer was on its way: these words are not needed now
      if (mine !== words) return;

      todo.forEach((text, index) => {
        if (out && out[index]) words[text] = out[index];
      });
    } catch (error) {
      console.warn("Could not translate the model picker:", error);
    }
  }

  async function getJSON(path) {
    const response = await fetch(window.TinVinCore.API_BASE + path);
    let data = null;

    try {
      data = await response.json();
    } catch {}

    if (!data || data.ok === false) {
      throw new Error((data && data.error) || "HTTP " + response.status);
    }

    return data;
  }

  const isOpen = () => !!overlay && !overlay.hidden;
  const inListMode = () => !!query || browseAll;
  const isUsedUp = m => !!(m.perDay && (m.usedToday || 0) >= m.perDay);

  // A time like "11:00 AM" on the person's own clock ("" if it is not a time)
  function clockText(iso) {
    if (!iso) return "";

    const date = new Date(iso);

    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  // Premium and Pro get new points every 8 hours. These are the points of the
  // period as they stand now (the period may have ended since they were loaded).
  // "until 17 Jan 2027" (the order of the words belongs to each language)
  function untilText(iso) {
    const date = new Date(iso || "");
    if (!iso || Number.isNaN(date.getTime())) return "";

    let day;

    try {
      day = date.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
    } catch {
      day = date.toISOString().slice(0, 10);
    }

    const word = tr(T.until);

    return word.includes("{date}") ? word.replace("{date}", day) : word + " " + day;
  }

  function pointsNow() {
    const p = meta && meta.points;
    if (!p) return null;

    const ends = Date.parse(p.resetsAt);

    if (Number.isFinite(ends) && Date.now() >= ends) {
      return { used: 0, limit: p.limit, resetsAt: "" };
    }

    return p;
  }

  // Not enough points left in this period for this model (it can be used later)
  function isTooDear(m) {
    const p = pointsNow();
    return !!(p && m.allowed && m.points && m.points > p.limit - p.used);
  }

  // "You do not have enough points ... They come back at 11:00 AM."
  function tooDearText() {
    const p = pointsNow();
    const time = clockText(p && p.resetsAt);
    const text = tr(T.tooDearMsg);

    if (!time) return tr(T.tooDear);
    if (text.includes("{time}")) return text.split("{time}").join(time);

    return text + " (" + time + ")";
  }

  // The makers' names as people write them (any other name just gets a capital letter)
  const VENDORS = {
    openai: "OpenAI",
    anthropic: "Anthropic",
    google: "Google",
    "meta-llama": "Meta",
    meta: "Meta",
    mistralai: "Mistral AI",
    deepseek: "DeepSeek",
    qwen: "Qwen",
    "x-ai": "xAI",
    cohere: "Cohere",
    nvidia: "NVIDIA",
    microsoft: "Microsoft",
    amazon: "Amazon",
    perplexity: "Perplexity",
    "z-ai": "Z.AI",
    moonshotai: "Moonshot AI",
    minimax: "MiniMax",
    nousresearch: "Nous Research",
    ai21: "AI21 Labs",
    openrouter: "OpenRouter"
  };

  function prettyVendor(vendor) {
    const key = String(vendor || "").toLowerCase();
    if (!key) return "";
    return VENDORS[key] || key.charAt(0).toUpperCase() + key.slice(1);
  }

  const pointsText = n => n + (n === 1 ? " pt" : " pts");

  /* ---------- an older Worker sends less: fill in the rest ---------- */

  // The featured models by key. A newer Worker sends all of this itself, an older one
  // sends only key, label, points, allowed and requires.
  const KNOWN = {
    "free-fast":    { group: "free",   glyph: "⚡", short: "GPT-OSS 20B",      desc: "Fast and free",         vendor: "openai" },
    "free-router":  { group: "free",   glyph: "∞",  short: "Free models",      desc: "Picks a free model",    vendor: "openrouter" },
    "free-llama":   { group: "free",   glyph: "🦙", short: "Llama 3.3 70B",    desc: "Free, bigger model",    vendor: "meta-llama" },
    "haiku":        { group: "budget", glyph: "✿",  short: "Haiku 5.5",        desc: "Fast and cheap",        vendor: "anthropic" },
    "gpt-41-mini":  { group: "budget", glyph: "◐",  short: "GPT-4.1 mini",     desc: "OpenAI, quick answers", vendor: "openai" },
    "gemini-flash": { group: "budget", glyph: "✦",  short: "Gemini 2.5 Flash", desc: "Google, thinks first",  vendor: "google" },
    "gpt-5-mini":   { group: "budget", glyph: "◑",  short: "GPT-5 mini",       desc: "OpenAI, reasoning",     vendor: "openai" },
    "sonnet":       { group: "strong", glyph: "◆",  short: "Sonnet 5.5",       desc: "Strong all-rounder",    vendor: "anthropic" },
    "opus":         { group: "strong", glyph: "♛",  short: "Opus 5.5",         desc: "Very strong",           vendor: "anthropic" },
    "fable":        { group: "strong", glyph: "✧",  short: "Fable 5.2",        desc: "Our strongest",         vendor: "anthropic" },
    "sonar":        { group: "search", glyph: "⌕",  short: "Sonar",            desc: "Web search, sources",   vendor: "perplexity" },
    "sonar-pro":    { group: "search", glyph: "⌖",  short: "Sonar Pro",        desc: "Deeper web search",     vendor: "perplexity" }
  };

  // the maker, guessed from a model's name
  const VENDOR_HINTS = [
    [/claude|anthropic/i, "anthropic"],
    [/gpt|openai|\bo[134]\b/i, "openai"],
    [/gemini|gemma|google/i, "google"],
    [/llama|\bmeta\b/i, "meta-llama"],
    [/grok|\bxai\b/i, "x-ai"],
    [/mistral|mixtral|codestral|ministral/i, "mistralai"],
    [/deepseek/i, "deepseek"],
    [/qwen|qwq/i, "qwen"],
    [/sonar|perplexity/i, "perplexity"],
    [/nemotron|nvidia/i, "nvidia"],
    [/\bphi-|microsoft|wizardlm/i, "microsoft"],
    [/\bnova\b|amazon/i, "amazon"],
    [/command|cohere/i, "cohere"],
    [/\bglm\b|z\.ai/i, "z-ai"],
    [/kimi|moonshot/i, "moonshotai"],
    [/minimax/i, "minimax"],
    [/hermes|nous/i, "nousresearch"],
    [/jamba|ai21/i, "ai21"]
  ];

  function normalize(raw) {
    if (!raw || typeof raw !== "object") return raw;

    const m = { ...raw };
    const known = KNOWN[m.key] || {};

    // what the Worker did not send comes from the table above
    Object.keys(known).forEach(name => {
      if (m[name] === undefined || m[name] === null || m[name] === "") m[name] = known[name];
    });

    const label = String(m.label || m.short || m.key || "");

    if (!m.label) m.label = label;

    if (!m.short) {
      m.short = label
        .replace(/^[^:]{2,24}:\s*/, "")
        .replace(/\s*\((?:free|fast|auto)[^)]*\)\s*$/i, "")
        .trim() || label;
    }

    if (!m.vendor) {
      const hint = VENDOR_HINTS.find(([pattern]) => pattern.test(label + " " + m.key));
      m.vendor = hint ? hint[1] : "";
    }

    if (!m.requires) m.requires = m.points ? "premium" : "free";

    if (!m.group) {
      if (!m.points) m.group = "free";
      else if (/sonar|perplexity/i.test(label)) m.group = "search";
      else m.group = m.points <= 4 ? "budget" : "strong";
    }

    m.desc = m.desc || "";
    m.glyph = m.glyph || "";

    return m;
  }

  const normalizeAll = list => (Array.isArray(list) ? list : []).filter(Boolean).map(normalize);

  /* ---------- the makers' logos (optional files) ---------- */

  const LOGO_DIR = "vendor-logos/";
  const LOGO_PREFIX = "logo-";       // or next to index.html:  logo-claude.png
  const LOGO_TYPES = [".svg", ".png"];
  const OWN_DPR = window.devicePixelRatio || 1;
  // the TinVin icon, shown for "Auto" and "TinVin": the PNG whose size matches this screen, so it is never blurry
  const OWN_ICON = OWN_DPR >= 2.5 ? "icon-128.png?v=2" : OWN_DPR >= 1.5 ? "icon-96.png?v=2" : "icon-48.png?v=2";

  // maker name from the Worker -> the name of the logo file (without .svg / .png)
  const LOGO_FILE = {
    anthropic: "claude",
    openai: "openai",
    google: "google",
    "x-ai": "grok",
    "meta-llama": "meta",
    mistralai: "mistral",
    deepseek: "deepseek",
    qwen: "qwen",
    perplexity: "perplexity",
    nvidia: "nvidia",
    microsoft: "microsoft",
    amazon: "amazon",
    cohere: "cohere",
    "z-ai": "zai",
    moonshotai: "moonshot",
    minimax: "minimax",
    nousresearch: "nous",
    ai21: "ai21"
  };

  const imageChecks = {};   // web address -> promise: does this picture load?
  const logoMemo = {};      // logo key -> { url, own } or null (no logo)
  let avatarCount = 0;

  function canLoad(url) {
    if (!imageChecks[url]) {
      imageChecks[url] = new Promise(resolve => {
        const probe = new Image();
        probe.onload = () => resolve(true);
        probe.onerror = () => resolve(false);
        probe.src = url;
      });
    }

    return imageChecks[url];
  }

  // The logo file names to look for, best first
  function logoNames(m) {
    const vendor = String(m.vendor || "").toLowerCase();
    if (!vendor || vendor === "openrouter") return [];

    const names = [];

    // Gemini has its own file, other Google models use the Google one
    if (vendor === "google" && /gemini/i.test((m.label || "") + " " + (m.short || ""))) {
      names.push("gemini");
    }

    names.push(LOGO_FILE[vendor] || vendor.replace(/[^a-z0-9]/g, ""));
    return names.filter(Boolean);
  }

  // "Auto" and the free TinVin model are our own, so both show the TinVin icon
  const logoKey = m => (m.key === "auto" || m.key === "tinvin" ? "auto" : logoNames(m).join("|"));

  async function findLogo(m) {
    const key = logoKey(m);
    if (!key) return null;
    if (key in logoMemo) return logoMemo[key];

    let found = null;

    if (key === "auto") {
      if (await canLoad(OWN_ICON)) found = { url: OWN_ICON, own: true };
    } else {
      // best first: each name in turn (gemini before google), .svg before .png,
      // the vendor-logos folder before the main folder
      const urls = [];

      for (const name of key.split("|")) {
        for (const type of LOGO_TYPES) {
          urls.push(LOGO_DIR + name + type, LOGO_PREFIX + name + type);
        }
      }

      const works = await Promise.all(urls.map(canLoad));
      const index = works.findIndex(Boolean);

      if (index >= 0) found = { url: urls[index], own: false };
    }

    logoMemo[key] = found;
    return found;
  }

  /* ---------- the choice (saved on this phone) ---------- */

  // Every time the app is opened the chat starts on the free TinVin model.
  // Another model stays chosen until the app is closed.
  const DEFAULT_MODEL = "tinvin";

  function current() {
    return store.get(KEY) || DEFAULT_MODEL;
  }

  function tinvinModel() {
    return {
      key: DEFAULT_MODEL,
      short: "TinVin",
      label: "TinVin (free)",
      glyph: "◈",
      group: "free",
      vendor: "",
      desc: "Free, made for TinVin",
      requires: "free",
      allowed: true,
      points: 0
    };
  }

  function infoOf(m) {
    return {
      key: m.key,
      short: m.short || m.label || m.key,
      label: m.label || m.short || m.key,
      glyph: m.glyph || "",
      group: m.group || "other",
      vendor: m.vendor || "",
      points: m.points || 0,
      requires: m.requires || "free",
      desc: m.desc || "",
      allowed: true
    };
  }

  function saveChoice(m) {
    if (!m) {             // back to the starting model
      store.del(KEY);
      store.del(INFO_KEY);
      return;
    }

    if (m.key === "auto") {
      store.set(KEY, "auto");
      store.del(INFO_KEY);
      return;
    }

    store.set(KEY, m.key);
    store.set(INFO_KEY, JSON.stringify(infoOf(m)));
  }

  function autoModel() {
    return {
      key: "auto",
      short: tr(T.autoName),
      glyph: "✧",
      group: "auto",
      desc: tr(T.autoDesc),
      allowed: true,
      points: 0
    };
  }

  function currentInfo() {
    const key = current();

    if (key === "auto") {
      return { ...autoModel(), short: tr(T.auto) };
    }

    const inFeatured = featured.find(m => m.key === key);
    if (inFeatured) return infoOf(inFeatured);

    try {
      const saved = JSON.parse(store.get(INFO_KEY) || "null");
      if (saved && saved.key === key) return saved;
    } catch {}

    if (key === DEFAULT_MODEL) return tinvinModel();

    const id = key.replace(/^or:/, "");

    return {
      key,
      short: id.split("/").pop(),
      label: id,
      glyph: "",
      group: "other",
      vendor: id.split("/")[0],
      points: 0,
      requires: "free",
      desc: "",
      allowed: true
    };
  }

  function resetToAuto() {
    saveChoice(null);
    renderChip();
    if (isOpen()) renderSheet();
  }

  // The choice may no longer be allowed (signed out, plan ended, model removed)
  async function verifySaved() {
    const key = current();
    if (key === "auto") return;

    const inFeatured = featured.find(m => m.key === key);

    if (inFeatured) {
      if (!inFeatured.allowed) resetToAuto();
      else saveChoice(inFeatured);
      return;
    }

    // a key that is not from the long list either: an old choice
    if (!key.startsWith("or:")) {
      resetToAuto();
      return;
    }

    try {
      const data = await getJSON(
        "/api/models/all?limit=5&q=" + encodeURIComponent(key.slice(3))
      );

      const found = normalizeAll(data.models).find(m => m.key === key);

      if (!found || !found.allowed) resetToAuto();
      else saveChoice(found);
    } catch {
      // offline, or an older Worker: keep the choice
    }
  }

  /* ---------- loading the lists ---------- */

  async function loadFeatured() {
    try {
      const data = await getJSON("/api/models");

      featured = normalizeAll(data.models);
      meta = {
        plan: data.plan,
        planEnds: typeof data.planEnds === "string" ? data.planEnds : "",   // when a paid plan ends (empty = never, or Free)
        messages: data.messages,
        points: data.points,
        total: Number(data.totalAll) || 0
      };
      loadError = false;
    } catch (error) {
      console.warn("Could not load the model list:", error);
      loadError = featured.length === 0;
      if (isOpen()) renderSheet();
      return;
    }

    renderChip();
    renderNote();
    if (isOpen()) renderSheet();

    verifySaved();
  }

  // Used when the Worker is older and has no long list
  function localMatches() {
    const q = query.toLowerCase();

    return featured.filter(m =>
      (!q || (m.label + " " + m.short + " " + (m.desc || "")).toLowerCase().includes(q)) &&
      (tier === "all" || m.requires === tier)
    );
  }

  async function loadList(reset) {
    const id = ++requestId;

    if (reset) {
      list = [];
      listTotal = 0;
    }

    listLoading = true;
    renderBody(!reset);

    try {
      let path = "/api/models/all?limit=" + PAGE_SIZE + "&offset=" + list.length;
      if (query) path += "&q=" + encodeURIComponent(query);
      if (tier !== "all") path += "&tier=" + tier;

      const data = await getJSON(path);
      if (id !== requestId) return;

      list = list.concat(normalizeAll(data.models));
      listTotal = Number(data.total) || list.length;
    } catch (error) {
      if (id !== requestId) return;

      // an older Worker, or no internet: search the featured models here
      // (when "Load more" fails, the list stays and the button can be tapped again)
      if (reset || !list.length) {
        list = localMatches();
        listTotal = list.length;
      }
    } finally {
      if (id === requestId) {
        listLoading = false;
        renderBody(!reset);
      }
    }
  }

  /* ---------- drawing ---------- */

  function hueFor(m) {
    if (GROUP_HUE[m.group] !== undefined) return GROUP_HUE[m.group];

    const text = String(m.vendor || m.short || m.key || "?");
    let hue = 0;

    for (let i = 0; i < text.length; i++) {
      hue = (hue * 31 + text.charCodeAt(i)) % 360;
    }

    return hue;
  }

  function showLogo(node, found) {
    const image = document.createElement("img");
    image.src = found.url;
    image.alt = "";
    image.decoding = "async";
    image.draggable = false;

    node.replaceChildren(image);
    node.classList.add("has-logo");
    node.classList.toggle("own-logo", !!found.own);
  }

  /* Short letters of a model family, from the model's own name (plain text, not a
     logo): Claude -> C, GPT -> GPT, Gemini -> Gm ... The first match wins. */
  const FAMILY_LETTERS = [
    [/(^|[^a-z])(claude|opus|sonnet|haiku|fable|mythos)/, "C"],
    [/(^|[^a-z])(chatgpt|gpt)/, "GPT"],
    [/(^|[^a-z])gemini/, "Gm"],
    [/(^|[^a-z])gemma/, "Ge"],
    [/(^|[^a-z])grok/, "G"],
    [/(^|[^a-z])llama/, "L"],
    [/(^|[^a-z])(mistral|mixtral|ministral|magistral|codestral|devstral|pixtral)/, "M"],
    [/(^|[^a-z])deepseek/, "DS"],
    [/(^|[^a-z])(qwen|qwq)/, "Q"],
    [/(^|[^a-z])nemotron/, "NV"],
    [/(^|[^a-z])nova/, "N"],
    [/(^|[^a-z])kimi/, "K"],
    [/(^|[^a-z])glm/, "GLM"],
    [/(^|[^a-z])minimax/, "MM"],
    [/(^|[^a-z])sonar/, "P"],
    [/(^|[^a-z])phi/, "Phi"],
    [/(^|[^a-z])hermes/, "H"]
  ];

  function familyLetters(m) {
    if (!m || m.key === "auto" || String(m.id || "").startsWith("openrouter/")) return "";

    const text = [m.id, m.short, m.label].filter(Boolean).join(" ").toLowerCase();
    const hit = FAMILY_LETTERS.find(([pattern]) => pattern.test(text));

    return hit ? hit[1] : "";
  }

  // A round picture: the maker's logo when there is a file, else the model's
  // letters, a symbol or the maker's first letter
  function fillAvatar(node, m) {
    const token = String(++avatarCount);
    node.dataset.logoToken = token;

    node.style.setProperty("--h", String(hueFor(m)));
    node.classList.remove("has-logo", "own-logo");

    const letters = familyLetters(m);

    node.textContent =
      letters ||
      m.glyph ||
      (prettyVendor(m.vendor) || String(m.short || m.label || m.key || "?")).charAt(0).toUpperCase();

    // two or three letters: a little smaller, so they fit in the circle
    const small = node.classList.contains("sm");
    node.style.fontSize =
      letters.length >= 3 ? (small ? "11px" : "14px") :
      letters.length === 2 ? (small ? "13px" : "17px") : "";
    node.style.letterSpacing = letters.length >= 2 ? "-0.02em" : "";

    const key = logoKey(m);
    if (!key) return;

    if (key in logoMemo) {
      if (logoMemo[key]) showLogo(node, logoMemo[key]);
      return;
    }

    findLogo(m).then(found => {
      if (found && node.dataset.logoToken === token) showLogo(node, found);
    });
  }

  function avatar(m, small) {
    const node = el("span", "mp-ava" + (small ? " sm" : ""));
    fillAvatar(node, m);
    return node;
  }

  function tagsOf(m) {
    const tags = [];

    if (!m.allowed) {
      tags.push(["lock", "🔒 " + (m.requires === "pro" ? "Pro" : "Premium")]);
    }

    tags.push(m.points ? ["", pointsText(m.points)] : ["free", tr(T.free)]);

    if (m.allowed && m.perDay) {
      const left = Math.max(0, m.perDay - (m.usedToday || 0));

      if (!left) tags.push(["warn", tr(T.used)]);
      else if (isTooDear(m)) tags.push(["warn", tr(T.tooDear)]);
      else tags.push(["", left + " " + tr(T.left)]);
    }

    return tags;
  }

  function tagNodes(m) {
    return tagsOf(m).map(([kind, text]) =>
      el("span", "mp-tag" + (kind ? " " + kind : ""), text)
    );
  }

  function stateClasses(node, m) {
    if (m.key === current()) node.classList.add("is-selected");

    if (m.key !== "auto") {
      if (!m.allowed) node.classList.add("is-locked");
      else if (isUsedUp(m) || isTooDear(m)) node.classList.add("is-used");
    }
  }

  function card(m) {
    const node = el("button", "mp-card");
    node.type = "button";
    node.dataset.key = m.key;
    stateClasses(node, m);

    const tags = el("span", "mp-tags");
    tags.append(...tagNodes(m));

    node.append(
      avatar(m),
      el("span", "mp-name", m.short || m.label),
      el("span", "mp-desc", tr(m.desc || "")),
      tags,
      el("span", "mp-check", "✓")
    );

    return node;
  }

  function autoCard() {
    const m = autoModel();
    const node = el("button", "mp-card mp-auto");
    node.type = "button";
    node.dataset.key = "auto";
    stateClasses(node, m);

    const text = el("span", "mp-auto-text");
    text.append(el("span", "mp-name", m.short), el("span", "mp-desc", m.desc));

    node.append(avatar(m), text, el("span", "mp-check", "✓"));
    return node;
  }

  function row(m) {
    const node = el("button", "mp-row");
    node.type = "button";
    node.dataset.key = m.key;
    stateClasses(node, m);

    const sub = [prettyVendor(m.vendor), m.desc ? tr(m.desc) : ""]
      .filter(Boolean)
      .join(" · ");

    const text = el("span", "mp-meta");
    text.append(el("span", "mp-name", m.short || m.label));
    if (sub) text.append(el("span", "mp-sub", sub));

    const end = el("span", "mp-end");
    end.append(...tagNodes(m));

    node.append(avatar(m, true), text, end, el("span", "mp-check", "✓"));
    return node;
  }

  function section(title, sub, nodes) {
    const box = el("section", "mp-sec");
    box.append(el("h4", "mp-sec-title", title));
    if (sub) box.append(el("p", "mp-sec-sub", sub));

    const grid = el("div", "mp-grid");
    grid.append(...nodes);
    box.append(grid);

    return box;
  }

  function message(text, action) {
    const box = el(action ? "button" : "p", "mp-empty", text);
    if (action) {
      box.type = "button";
      box.dataset.action = action;
    }
    return box;
  }

  function sectionsView() {
    const frag = document.createDocumentFragment();

    if (!featured.length) {
      frag.append(loadError ? message(tr(T.failed), "retry") : message(tr(T.loading)));
      return frag;
    }

    const top = [autoCard()];
    const selected = currentInfo();

    // a model chosen from the long list is shown here too
    if (selected.key !== "auto" && !featured.some(m => m.key === selected.key)) {
      top.push(card(selected));
    }

    frag.append(section(tr(T.recommended), "", top));

    const paid = !!meta && (meta.plan === "premium" || meta.plan === "pro");

    (paid ? ORDER_PAID : ORDER_FREE).forEach(group => {
      const items = featured.filter(m => (m.group || "other") === group);
      if (!items.length) return;

      const info = GROUPS[group] || GROUPS.other;
      frag.append(section(tr(info.title), info.sub ? tr(info.sub) : "", items.map(card)));
    });

    if (meta && meta.total > featured.length) {
      const all = el("button", "mp-all");
      all.type = "button";
      all.dataset.action = "all";
      all.append(
        el("span", "mp-all-text", tr(T.seeAll) + " (" + meta.total + ")"),
        el("span", "mp-all-arrow", "›")
      );
      frag.append(all);
    }

    return frag;
  }

  function listView() {
    const frag = document.createDocumentFragment();

    if (!list.length) {
      frag.append(message(listLoading ? tr(T.loading) : tr(T.none)));
      return frag;
    }

    list.forEach(m => frag.append(row(m)));

    if (list.length < listTotal) {
      const more = el("button", "mp-more", listLoading ? tr(T.loading) : tr(T.more));
      more.type = "button";
      more.dataset.action = "more";
      more.disabled = listLoading;
      frag.append(more);
    }

    return frag;
  }

  function renderBody(keepScroll) {
    if (!bodyEl) return;

    const top = keepScroll ? bodyEl.scrollTop : 0;
    bodyEl.replaceChildren(inListMode() ? listView() : sectionsView());
    bodyEl.scrollTop = top;
  }

  function planText() {
    if (!meta) return "";

    const names = {
      anonymous: tr(T.notSigned),
      free: "Free",
      premium: "Premium",
      pro: "Pro"
    };

    const parts = [names[meta.plan] || meta.plan];

    // Premium and Pro that were paid for end on a day
    if ((meta.plan === "premium" || meta.plan === "pro") && meta.planEnds) {
      const until = untilText(meta.planEnds);
      if (until) parts[0] += " " + until;
    }

    if (meta.messages) {
      parts.push(tr(T.messages) + " " + meta.messages.used + "/" + meta.messages.limit);
    }

    const points = pointsNow();

    if (points) {
      parts.push(tr(T.points) + " " + points.used + "/" + points.limit);

      // Premium and Pro: the points come back every 8 hours
      const time = clockText(points.resetsAt);
      if (time) parts.push(tr(T.renews) + " " + time);
    }

    if (meta.plan === "anonymous") parts.push(tr(T.signIn));

    return parts.join(" · ");
  }

  // How full the limits are: the biggest share of the messages or of the points that is used.
  // level 0 = fine, 1 = 80% or more, 2 = 90% or more, 3 = used up
  function usageInfo() {
    const info = { level: 0, percent: 0, what: "" };
    if (!meta) return info;

    let worst = 0;

    const take = (used, limit, name) => {
      const max = Number(limit);
      const share = max > 0 ? Number(used) / max : 0;

      if (share > worst) {
        worst = share;
        info.what = name;
      }
    };

    if (meta.messages) take(meta.messages.used, meta.messages.limit, T.messages);

    const points = pointsNow();
    if (points) take(points.used, points.limit, T.points);

    info.percent = Math.min(100, Math.floor(worst * 100 + 1e-9));
    info.level = worst >= 1 - 1e-9 ? 3 : worst >= 0.9 - 1e-9 ? 2 : worst >= 0.8 - 1e-9 ? 1 : 0;

    return info;
  }

  // The colour of a line follows how full the limit is (the classes are lvl0 ... lvl3)
  function paintLevel(node, level) {
    for (let i = 0; i <= 3; i++) node.classList.toggle("lvl" + i, i === level);
  }

  function renderNote() {
    if (note) {
      note.textContent = planText();
      paintLevel(note, usageInfo().level);
    }

    renderWarn();
  }

  // "⚠ Almost at your limit · messages 87%"  (from 80%),  "⚠ Limit reached · messages 100%"
  function renderWarn() {
    if (!warnEl) return;

    const info = usageInfo();

    if (!info.level) {
      warnEl.hidden = true;
      warnEl.textContent = "";
      paintLevel(warnEl, 0);
      return;
    }

    warnEl.textContent =
      "\u26A0 " + tr(info.level === 3 ? T.full : T.near) +
      " \u00B7 " + tr(info.what) + " " + info.percent + "%";
    paintLevel(warnEl, info.level);
    warnEl.hidden = false;
  }

  function renderChip() {
    if (!chip) return;

    const info = currentInfo();
    fillAvatar(chipAva, info);
    chipName.textContent = info.short;
    chip.title = info.label || info.short;
  }

  function renderTiers() {
    if (!tiersEl) return;

    const options = [
      ["all", tr(T.all)],
      ["free", tr(T.free)],
      ["premium", "Premium"],
      ["pro", "Pro"]
    ];

    tiersEl.replaceChildren(...options.map(([value, text]) => {
      const button = el("button", "mp-tier", text);
      button.type = "button";
      button.dataset.action = "tier";
      button.dataset.tier = value;
      button.setAttribute("aria-pressed", String(tier === value));
      return button;
    }));
  }

  function renderSheet() {
    if (!sheet) return;

    const listMode = inListMode();

    titleEl.textContent = tr(listMode ? T.allModels : T.choose);
    backBtn.hidden = !listMode;
    backBtn.setAttribute("aria-label", tr(T.back));
    clearBtn.hidden = !searchInput.value;
    clearBtn.setAttribute("aria-label", tr(T.clear));
    searchInput.placeholder = tr(T.search);
    tiersEl.hidden = !listMode;
    planEl.textContent = planText();
    paintLevel(planEl, usageInfo().level);

    renderTiers();
    renderBody(true);
  }

  /* ---------- the sheet ---------- */

  function toast(text, withUpgrade) {
    toastEl.replaceChildren(el("span", "mp-toast-text", text));

    if (withUpgrade) {
      const button = el("button", "mp-toast-btn", tr(T.upgrade));
      button.type = "button";
      button.dataset.action = "upgrade";
      toastEl.append(button);
    }

    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 4500);
  }

  function pick(m) {
    if (m.key !== "auto") {
      if (!m.allowed) {
        toast(tr(m.requires === "pro" ? T.needPro : T.needPremium), true);
        return;
      }

      if (isUsedUp(m)) {
        toast(tr(T.usedMsg), false);
        return;
      }

      if (isTooDear(m)) {
        toast(tooDearText(), false);
        return;
      }
    }

    saveChoice(m);
    renderChip();
    closeSheet();
  }

  function findModel(key) {
    if (key === "auto") return autoModel();

    return (
      featured.find(m => m.key === key) ||
      list.find(m => m.key === key) ||
      (current() === key ? currentInfo() : null)
    );
  }

  function applySearch() {
    query = searchInput.value.trim();
    if (inListMode()) loadList(true);
    renderSheet();
  }

  function leaveList() {
    browseAll = false;
    query = "";
    tier = "all";
    requestId++;
    listLoading = false;
    searchInput.value = "";
    renderSheet();
  }

  function onSheetClick(event) {
    const target = event.target;

    const keyed = target.closest("[data-key]");
    if (keyed && bodyEl.contains(keyed)) {
      const model = findModel(keyed.dataset.key);
      if (model) pick(model);
      return;
    }

    const control = target.closest("[data-action]");
    if (!control) return;

    switch (control.dataset.action) {
      case "all":
        browseAll = true;
        tier = "all";
        loadList(true);
        renderSheet();
        bodyEl.scrollTop = 0;
        break;

      case "more":
        loadList(false);
        break;

      case "retry":
        loadFeatured();
        break;

      case "tier":
        tier = control.dataset.tier || "all";
        loadList(true);
        renderSheet();
        bodyEl.scrollTop = 0;
        break;

      case "back":
        leaveList();
        break;

      case "clear":
        searchInput.value = "";
        applySearch();
        searchInput.focus();
        break;

      case "close":
        closeSheet();
        break;

      case "upgrade":
        closeSheet();
        window.TinVinPremium?.open?.();
        break;
    }
  }

  function iconButton(action, label, text) {
    const button = el("button", "mp-iconbtn", text);
    button.type = "button";
    button.dataset.action = action;
    button.setAttribute("aria-label", label);
    return button;
  }

  function buildSheet() {
    if (overlay) return;

    overlay = el("div", "mp-overlay");
    overlay.hidden = true;

    sheet = el("div", "mp-sheet");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-label", T.choose);

    // top row: back, title, close
    const head = el("div", "mp-head");
    backBtn = iconButton("back", T.back, "‹");
    backBtn.hidden = true;
    titleEl = el("h3", "mp-title", T.choose);
    head.append(backBtn, titleEl, iconButton("close", T.close, "✕"));

    // search
    const search = el("div", "mp-search");
    searchInput = el("input");
    searchInput.type = "search";
    searchInput.className = "mp-input";
    searchInput.setAttribute("autocomplete", "off");
    searchInput.setAttribute("autocapitalize", "off");
    searchInput.setAttribute("spellcheck", "false");
    searchInput.setAttribute("enterkeyhint", "search");
    searchInput.placeholder = T.search;

    clearBtn = iconButton("clear", T.clear, "✕");
    clearBtn.className = "mp-clear";
    clearBtn.hidden = true;

    search.append(el("span", "mp-search-ico", "⌕"), searchInput, clearBtn);

    searchInput.addEventListener("input", () => {
      clearBtn.hidden = !searchInput.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(applySearch, 280);
    });

    searchInput.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        clearTimeout(searchTimer);
        applySearch();
        searchInput.blur();
      }
    });

    planEl = el("p", "mp-plan");
    tiersEl = el("div", "mp-tiers");
    tiersEl.hidden = true;
    bodyEl = el("div", "mp-body");

    toastEl = el("div", "mp-toast");
    toastEl.hidden = true;
    toastEl.setAttribute("role", "status");

    // Required by the Llama license: some models in the list are Meta Llama models
    // or are built on them. Always visible at the bottom; it is a name, so it is
    // not translated (the whole sheet is skipped by the interface translator).
    const credit = el("p", "mp-credit", "Built with Llama");
    credit.setAttribute("dir", "ltr");
    Object.assign(credit.style, {
      flex: "0 0 auto",
      margin: "0",
      padding: "6px 16px calc(8px + env(safe-area-inset-bottom, 0px))",
      fontSize: "11px",
      color: "#8a97b4",
      textAlign: "center",
      borderTop: "1px solid rgba(150, 220, 255, .12)"
    });

    // the message line sits above the list, so it never covers a button
    sheet.append(head, search, planEl, tiersEl, toastEl, bodyEl, credit);
    overlay.append(sheet);
    document.body.append(overlay);

    sheet.addEventListener("click", onSheetClick);

    // a tap on the dark area outside the sheet closes it
    overlay.addEventListener("click", event => {
      if (event.target === overlay) closeSheet();
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && isOpen()) closeSheet();
    });
  }

  function openSheet() {
    buildSheet();

    browseAll = false;
    query = "";
    tier = "all";
    requestId++;
    listLoading = false;
    list = [];
    searchInput.value = "";

    overlay.hidden = false;
    document.body.classList.add("mp-open");

    renderSheet();

    // fresh numbers, then the translated texts
    loadFeatured()
      .then(() => localize(sheetTexts(featured.map(m => m.desc))))
      .then(() => {
        renderChip();
        renderNote();
        if (isOpen()) renderSheet();
      });

    // on a computer the cursor goes into the search box (not on a phone: the keyboard would pop up)
    if (window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
      searchInput.focus();
    }
  }

  function closeSheet() {
    if (!overlay) return;

    overlay.hidden = true;
    document.body.classList.remove("mp-open");
    clearTimeout(toastTimer);
    clearTimeout(searchTimer);
    if (toastEl) toastEl.hidden = true;
  }

  /* ---------- the chat screen ---------- */

  window.TinVinChatModel = {
    current,
    refresh: loadFeatured,
    open: openSheet,
    reset: resetToAuto,
    info: currentInfo
  };

  // Back to Home (the chat closes, the Home screen opens)
  function goHome() {
    const home = document.getElementById("homePanel");
    const chat = document.getElementById("chatPage");

    closeSheet();

    if (home) home.hidden = false;
    if (chat) chat.hidden = true;
  }

  function sync(chatPage) {
    const open = !chatPage.hidden;

    chatPage.classList.toggle("cm-fullscreen", open);
    document.body.classList.toggle("cm-on", open);

    if (open) loadFeatured();
    else closeSheet();
  }

  function build(chatPage) {
    const layout = chatPage.querySelector(".chat-layout");
    const history = chatPage.querySelector("#chatHistory");

    if (!layout || !history || layout.querySelector(".cm-bar")) return;

    const bar = el("div", "cm-bar");

    chip = el("button", "cm-chip");
    chip.type = "button";
    chip.setAttribute("aria-haspopup", "dialog");
    chip.setAttribute("aria-label", T.chooseAria);
    chipAva = el("span", "mp-ava sm");
    chipName = el("span", "cm-chip-name");
    chip.append(chipAva, chipName, el("span", "cm-chip-caret", "▾"));
    chip.addEventListener("click", openSheet);

    const close = el("button", "cm-close", "✕");
    close.type = "button";
    close.title = "Home";
    close.setAttribute("aria-label", "Back to Home");
    close.addEventListener("click", goHome);

    // "New Chat" sits in the same bar (it used to float over the top right corner)
    const newChat = document.getElementById("newChatBtn");

    if (newChat) bar.append(chip, newChat, close);
    else bar.append(chip, close);

    note = el("p", "cm-note");

    warnEl = el("p", "cm-warn");
    warnEl.hidden = true;
    warnEl.setAttribute("role", "status");

    layout.insertBefore(bar, history);
    layout.insertBefore(note, history);
    layout.insertBefore(warnEl, history);

    renderChip();
    renderNote();
  }

  /* Keeps the full-screen chat on the part of the screen you can see, also while the
     keyboard is open (an iPhone slides the page up then, and the top of the chat is lost).
     The numbers go into two CSS variables that home.css uses. */
  function watchScreen() {
    const root = document.documentElement;
    const vv = window.visualViewport;

    const fit = () => {
      // (a browser that has not measured itself yet may say 0: then use the window)
      const height = vv && vv.height >= 120 ? vv.height : window.innerHeight;
      const top = vv && vv.height >= 120 ? Math.max(0, vv.offsetTop) : 0;   // (a bounce at the top can say less than 0)

      root.style.setProperty("--vvh", Math.round(height) + "px");
      root.style.setProperty("--vvt", Math.round(top) + "px");
      root.classList.toggle("kb-open", window.innerHeight - height > 120);
    };

    fit();

    if (vv) {
      vv.addEventListener("resize", fit);
      vv.addEventListener("scroll", fit);
    }

    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", () => setTimeout(fit, 300));
  }

  function initialize() {
    const chatPage = document.getElementById("chatPage");
    if (!chatPage || !window.TinVinCore) return;

    watchScreen();
    build(chatPage);
    sync(chatPage);

    // Full screen whenever the chat is shown
    new MutationObserver(() => sync(chatPage))
      .observe(chatPage, { attributes: true, attributeFilter: ["hidden"] });

    // the words of the chip and of the line under the typing box, in the interface language
    const refreshWords = () =>
      localize([T.auto, T.messages, T.points, T.renews, T.until, T.notSigned, T.signIn, T.near, T.full]).then(() => {
        renderChip();
        renderNote();
      });

    refreshWords();

    // i18n.js is loaded after this file, so the first call above cannot translate yet:
    // ask again when every script is ready (otherwise a saved language shows in English here)
    if (document.readyState === "complete") setTimeout(refreshWords, 0);
    else window.addEventListener("load", refreshWords, { once: true });

    // the interface language was changed in Settings (app.js tells it)
    document.addEventListener("tinvin:language", refreshWords);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize);
  } else {
    initialize();
  }
})();
