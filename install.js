/* TinVin AI - "Install the app" button (iPhone, iPad and Android)
   - Android / desktop Chrome: the real install window opens with one tap.
   - iPhone / iPad: Apple does not allow that, so a small sheet shows the 3 steps
     (Share -> Add to Home Screen -> Add).
   - Nothing is shown when the app is already installed (opened from the Home Screen).
   - The texts are in index.html, so the interface translator translates them. */

(() => {
  "use strict";

  const standalone =
    window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);

  if (standalone) return;

  const $ = id => document.getElementById(id);
  const DISMISS_KEY = "tinvin_install_dismissed";
  const DISMISS_DAYS = 7;
  const BANNER_DELAY = 1500;

  const ua = navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  // Browsers inside other apps (Instagram, Facebook, ...) cannot install anything
  const inAppBrowser = /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok/i.test(ua);

  let deferred = null;     // Chrome's install window, once it is ready
  let bannerReady = false;

  function dismissedRecently() {
    try {
      const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return at && Date.now() - at < DISMISS_DAYS * 86400000;
    } catch {
      return false;
    }
  }

  function canInstall() {
    return Boolean(deferred) || isIOS || isAndroid;
  }

  function refresh() {
    const panel = $("installPanel");
    const banner = $("installBanner");

    if (panel) panel.hidden = !canInstall();
    // The banner is only for the home screen, so it never covers the chat or other tools
    const home = $("homePanel");
    const onHome = !home || home.classList.contains("active");

    if (banner) banner.hidden = !(canInstall() && bannerReady && onHome && !dismissedRecently());
  }

  function hideEverything() {
    deferred = null;
    bannerReady = false;
    closeSheet();
    if ($("installPanel")) $("installPanel").hidden = true;
    if ($("installBanner")) $("installBanner").hidden = true;
  }

  function closeSheet() {
    const sheet = $("installSheet");
    if (sheet) sheet.hidden = true;
  }

  function openSheet() {
    const sheet = $("installSheet");
    if (!sheet) return;

    // Only the help for this phone is shown
    const mode = isIOS ? "ios" : "android";

    sheet.querySelectorAll("[data-install-help]").forEach(element => {
      element.hidden = element.getAttribute("data-install-help") !== mode;
    });

    const warn = $("installInApp");
    if (warn) warn.hidden = !(isIOS && inAppBrowser);

    sheet.hidden = false;
  }

  async function install() {
    if (deferred) {
      const prompt = deferred;
      deferred = null;

      try {
        await prompt.prompt();
        await prompt.userChoice;
      } catch {}

      refresh();
      return;
    }

    openSheet();
  }

  function dismissBanner() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}

    refresh();
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferred = event;
    refresh();
  });

  window.addEventListener("appinstalled", hideEverything);

  function start() {
    $("installPanelBtn")?.addEventListener("click", install);
    $("installBannerBtn")?.addEventListener("click", () => {
      install();
    });
    $("installBannerClose")?.addEventListener("click", dismissBanner);
    $("installSheetClose")?.addEventListener("click", closeSheet);
    $("installSheet")?.addEventListener("click", event => {
      if (event.target === $("installSheet")) closeSheet();
    });

    if ($("homePanel") && window.MutationObserver) {
      new MutationObserver(refresh).observe($("homePanel"), { attributes: true, attributeFilter: ["class"] });
    }

    refresh();

    setTimeout(() => {
      bannerReady = true;
      refresh();
    }, BANNER_DELAY);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
