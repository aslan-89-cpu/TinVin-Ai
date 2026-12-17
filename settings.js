/* TinVin AI - Settings page
   - Privacy / Terms / Refund / Acceptable use open inside the app (a window with a Back button)
   - Contact us link and the version line
   - Account actions: Log out, Log out of all devices, Delete all chats, Delete account
     (they use window.TinVinAccount, which cloud.js creates) */

(() => {
  "use strict";

  const APP_VERSION = "1.0.0";
  const APP_BUILD = "2026-12-16";

  // Where "Contact us" goes (an email address or a link)
  const CONTACT = "support@tin-vin.com";

  // Change this number when privacy.html / terms.html / refund.html / acceptable-use.html change,
  // so phones do not show an older saved copy
  const LEGAL_VERSION = "4";

  const $ = id => document.getElementById(id);

  /* ---------- messages in the chosen interface language ---------- */

  async function translated(text) {
    try {
      const result = await window.TinVinI18n?.t?.(text);
      return result || text;
    } catch {
      return text;
    }
  }

  let statusRun = 0;

  async function say(text, kind) {
    const box = $("accountStatus");
    if (!box) return;

    const run = ++statusRun;

    box.className = "account-status" + (kind ? " " + kind : "");
    box.textContent = text || "";

    if (!text) return;

    const language = window.TinVinI18n?.language?.() || "English";
    if (language === "English") return;

    const result = await translated(text);

    if (run === statusRun && result) box.textContent = result;
  }

  function friendly(error) {
    const code = String((error && error.code) || "");

    if (code === "auth/requires-recent-login" ||
        code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment") {
      return "For your safety, please log out, log in again, and then try again within a few minutes.";
    }

    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      return "Cancelled. Nothing was deleted.";
    }

    if (code === "auth/user-mismatch") {
      return "Please choose the same Google account that you are logged in with.";
    }

    if (code === "auth/no-user") {
      return "You are not logged in.";
    }

    if (code === "auth/network-request-failed" || code === "unavailable") {
      return "No internet connection right now. Please try again.";
    }

    if (code === "permission-denied") {
      return "The server did not allow this. Please contact us.";
    }

    return "Something went wrong. Please try again." + (code ? " (" + code + ")" : "");
  }

  /* ---------- version and contact ---------- */

  function setupBasics() {
    const version = $("appVersion");
    if (version) version.textContent = "Version: " + APP_VERSION + " (" + APP_BUILD + ")";

    const link = $("contactLink");
    if (!link) return;

    const value = String(CONTACT || "").trim();

    if (!value || value.startsWith("__")) {
      link.remove();
      return;
    }

    if (/^[^\s@:/]+@[^\s@:/]+\.[^\s@:/]+$/.test(value)) {
      // an email opens the mail app in the same tab (no empty new tab behind it)
      link.href = "mailto:" + value;
      link.removeAttribute("target");
    } else {
      link.href = value;
    }
  }

  /* ---------- Privacy / Terms / Acceptable use, inside the app ---------- */

  function openLegal(href, title) {
    const layer = $("legalLayer");
    const frame = $("legalFrame");
    if (!layer || !frame) return;

    $("legalTitle").textContent = title;
    frame.title = title;
    frame.src = href + (href.includes("?") ? "&" : "?") + "embed=1&v=" + LEGAL_VERSION;

    layer.hidden = false;
    document.body.classList.add("legal-open");
  }

  function closeLegal() {
    const layer = $("legalLayer");
    const frame = $("legalFrame");
    if (!layer || layer.hidden) return;

    layer.hidden = true;
    if (frame) frame.src = "about:blank";
    document.body.classList.remove("legal-open");
  }

  function setupLegal() {
    // One listener for every link with data-legal: the ones in Settings and the ones
    // that other pages make later (the Terms and Refund links on the Premium page)
    document.addEventListener("click", event => {
      const link = event.target instanceof Element ? event.target.closest("a[data-legal]") : null;
      if (!link) return;

      event.preventDefault();
      openLegal(link.getAttribute("href"), link.textContent.trim());
    });

    $("legalBack")?.addEventListener("click", closeLegal);

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") closeLegal();
    });
  }

  /* ---------- confirm window ---------- */

  function ask(kind) {
    return new Promise(resolve => {
      const layer = $("confirmLayer");
      const block = layer?.querySelector('.confirm-block[data-confirm="' + kind + '"]');

      if (!layer || !block) {
        resolve(false);
        return;
      }

      layer.querySelectorAll(".confirm-block").forEach(item => {
        item.hidden = item !== block;
      });

      const ok = block.querySelector(".confirm-ok");
      const cancel = block.querySelector(".confirm-cancel");

      const finish = value => {
        layer.hidden = true;
        layer.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onKey);
        ok.removeEventListener("click", onOk);
        cancel.removeEventListener("click", onCancel);
        resolve(value);
      };

      const onOk = () => finish(true);
      const onCancel = () => finish(false);
      const onBackdrop = event => { if (event.target === layer) finish(false); };
      const onKey = event => { if (event.key === "Escape") finish(false); };

      ok.addEventListener("click", onOk);
      cancel.addEventListener("click", onCancel);
      layer.addEventListener("click", onBackdrop);
      document.addEventListener("keydown", onKey);

      layer.hidden = false;
      cancel.focus();
    });
  }

  /* ---------- account actions ---------- */

  let working = false;

  function setBusy(on) {
    working = on;

    document
      .querySelectorAll("#settingsAccount .danger-link, #settingsAccount .primary-link")
      .forEach(button => { button.disabled = on; });
  }

  async function run(label, task) {
    if (working) return;

    setBusy(true);
    say(label);

    try {
      await task();
    } catch (error) {
      console.error("Settings action failed:", error);
      say(friendly(error), "error");
    } finally {
      setBusy(false);
    }
  }

  function render(user) {
    const section = $("settingsAccount");
    if (!section) return;

    section.hidden = false;
    $("accountSignedIn").hidden = !user;
    $("accountSignedOut").hidden = Boolean(user);
    $("accountWho").hidden = !user;

    const name = $("accountName");
    if (name) name.setAttribute("data-text", user ? (user.email || user.name || "") : "");
  }

  function connectAccount(api) {
    if (!api || connectAccount.done) return;
    connectAccount.done = true;

    api.onChange(render);

    $("accLogin")?.addEventListener("click", () => run("Opening Google login…", async () => {
      await api.signIn();
      say("");
    }));

    $("accLogout")?.addEventListener("click", () => run("Logging out…", async () => {
      await api.signOut();
      say("You are logged out.");
    }));

    $("accLogoutAll")?.addEventListener("click", async () => {
      if (working || !(await ask("logoutAll"))) return;

      run("Logging out of all devices…", async () => {
        const everywhere = await api.signOutEverywhere();

        say(
          everywhere
            ? "You are logged out on all devices."
            : "You are logged out on this device. The other devices could not be reached - please try again later.",
          everywhere ? "" : "error"
        );
      });
    });

    $("accDeleteChats")?.addEventListener("click", async () => {
      if (working || !(await ask("deleteChats"))) return;

      run("Deleting your chats…", async () => {
        const count = await api.deleteAllChats();

        say(count ? "All your chats were deleted (" + count + ")." : "You have no saved chats.");
      });
    });

    $("accDeleteAccount")?.addEventListener("click", async () => {
      if (working || !(await ask("deleteAccount"))) return;

      run("Deleting your account…", async () => {
        await api.deleteAccount();
        say("Your account was deleted.");
      });
    });
  }

  function start() {
    setupBasics();
    setupLegal();

    if (window.TinVinAccount) {
      connectAccount(window.TinVinAccount);
    } else {
      document.addEventListener(
        "tinvin-account-ready",
        () => connectAccount(window.TinVinAccount),
        { once: true }
      );
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
