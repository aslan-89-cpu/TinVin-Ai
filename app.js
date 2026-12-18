(() => {
  "use strict";

  const API_BASE = "https://tinvin-ai-server.aslan89aslan1.workers.dev";
  const $ = id => document.getElementById(id);

  const languages = [
    "English", "Sorani Kurdish", "Kurmanji Kurdish",
    "Arabic", "Persian", "Turkish", "Spanish", "French",
    "German", "Italian", "Portuguese", "Brazilian Portuguese",
    "Russian", "Ukrainian", "Polish", "Dutch", "Swedish",
    "Norwegian", "Danish", "Finnish", "Greek", "Romanian",
    "Hungarian", "Czech", "Slovak", "Bulgarian", "Serbian",
    "Croatian", "Bosnian", "Albanian", "Macedonian",
    "Armenian", "Georgian", "Azerbaijani", "Kazakh",
    "Uzbek", "Turkmen", "Pashto", "Urdu", "Hindi",
    "Bengali", "Punjabi", "Gujarati", "Marathi", "Tamil",
    "Telugu", "Malayalam", "Kannada", "Thai", "Vietnamese",
    "Indonesian", "Malay", "Filipino", "Chinese Simplified",
    "Chinese Traditional", "Japanese", "Korean", "Swahili",
    "Amharic", "Somali", "Hausa", "Yoruba", "Zulu",
    "Afrikaans", "Nepali", "Sinhala", "Khmer", "Lao",
    "Mongolian", "Burmese"
  ];

  const languageCodes = {
    "English": "en",
    "Sorani Kurdish": "ckb",
    "Kurmanji Kurdish": "kmr",
    "Arabic": "ar",
    "Persian": "fa",
    "Turkish": "tr",
    "Spanish": "es",
    "French": "fr",
    "German": "de",
    "Italian": "it",
    "Portuguese": "pt",
    "Brazilian Portuguese": "pt-BR",
    "Russian": "ru",
    "Ukrainian": "uk",
    "Polish": "pl",
    "Dutch": "nl",
    "Swedish": "sv",
    "Norwegian": "no",
    "Danish": "da",
    "Finnish": "fi",
    "Greek": "el",
    "Romanian": "ro",
    "Hungarian": "hu",
    "Czech": "cs",
    "Slovak": "sk",
    "Bulgarian": "bg",
    "Serbian": "sr",
    "Croatian": "hr",
    "Bosnian": "bs",
    "Albanian": "sq",
    "Macedonian": "mk",
    "Armenian": "hy",
    "Georgian": "ka",
    "Azerbaijani": "az",
    "Kazakh": "kk",
    "Uzbek": "uz",
    "Turkmen": "tk",
    "Pashto": "ps",
    "Urdu": "ur",
    "Hindi": "hi",
    "Bengali": "bn",
    "Punjabi": "pa",
    "Gujarati": "gu",
    "Marathi": "mr",
    "Tamil": "ta",
    "Telugu": "te",
    "Malayalam": "ml",
    "Kannada": "kn",
    "Thai": "th",
    "Vietnamese": "vi",
    "Indonesian": "id",
    "Malay": "ms",
    "Filipino": "fil",
    "Chinese Simplified": "zh-CN",
    "Chinese Traditional": "zh-TW",
    "Japanese": "ja",
    "Korean": "ko",
    "Swahili": "sw",
    "Amharic": "am",
    "Somali": "so",
    "Hausa": "ha",
    "Yoruba": "yo",
    "Zulu": "zu",
    "Afrikaans": "af",
    "Nepali": "ne",
    "Sinhala": "si",
    "Khmer": "km",
    "Lao": "lo",
    "Mongolian": "mn",
    "Burmese": "my"
  };

  const rtlLanguages = [
    "Sorani Kurdish",
    "Arabic",
    "Persian",
    "Urdu",
    "Pashto"
  ];

  const I18N_PREFIX = "tinvin_i18n_";

  let activeTab = "chatPage";
  let lastOutput = "";
  let busy = false;
  let translationRun = 0;
  let translatedNodes = [];
  let translatedSet = new WeakSet();

  const originalText = new WeakMap();
  const originalPlaceholders = new WeakMap();

  window.TinVinTools = window.TinVinTools || {};

  /* Saved translations per language, so a language that was used before
     appears instantly on the next visit or the next switch. */
  function loadCache(language) {
    try {
      return JSON.parse(localStorage.getItem(I18N_PREFIX + language) || "{}");
    } catch {
      return {};
    }
  }

  function saveCache(language, cache) {
    try {
      localStorage.setItem(I18N_PREFIX + language, JSON.stringify(cache));
    } catch {}
  }

  function showPage(id) {
    const settings = id === "settingsPage";

    $("workspacePage")?.classList.toggle("active", !settings);
    $("settingsPage")?.classList.toggle("active", settings);

    if (!settings) {
      showWorkspaceTab(activeTab);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showWorkspaceTab(id) {
    if (!["chatPage", "translatorPage", "scannerPanel"].includes(id)) {
      id = "chatPage";
    }

    activeTab = id;

    document.querySelectorAll(".workspace-panel").forEach(panel => {
      const selected = panel.id === id;
      panel.hidden = !selected;
      panel.classList.toggle("active", selected);
    });

    document.querySelectorAll(".workspace-tab").forEach(tab => {
      const selected = tab.dataset.tab === id;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", selected ? "true" : "false");
    });

    if (id === "chatPage") {
      setTimeout(() => $("chatInput")?.focus(), 80);
    }

    if (id === "translatorPage") {
      setTimeout(() => $("translatorInput")?.focus(), 80);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setStatus(id, message) {
    const element = $(id);
    if (element) element.textContent = message || "";
  }

  function applyTheme(theme) {
    const allowed = [
      "purple", "navy", "blue", "green",
      "pink", "orange", "black"
    ];

    if (theme === "dark") theme = "black";
    if (!allowed.includes(theme)) theme = "purple";

    if (theme === "purple") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.dataset.theme = theme;
    }

    try {
      localStorage.setItem("tinvin_theme", theme);
    } catch {}

    if ($("themeSelect")) $("themeSelect").value = theme;
  }

  function fillLanguages() {
    ["translatorSourceLang", "translatorTargetLang"].forEach(id => {
      const select = $(id);
      if (!select) return;

      select.replaceChildren();

      languages.forEach(language => {
        const option = document.createElement("option");
        option.value = language;
        option.textContent = language;
        select.appendChild(option);
      });
    });

    if ($("translatorSourceLang")) {
      $("translatorSourceLang").value = "English";
    }

    if ($("translatorTargetLang")) {
      $("translatorTargetLang").value = "Sorani Kurdish";
    }
  }

  // options (optional): { signal } to cancel the request, { timeout } in milliseconds
  async function postJSON(path, data, options = {}) {
    const controller = new AbortController();
    const outer = options.signal;
    const stop = () => controller.abort();

    if (outer) {
      if (outer.aborted) controller.abort();
      else outer.addEventListener("abort", stop, { once: true });
    }

    const timer = options.timeout ? setTimeout(stop, options.timeout) : 0;

    try {
      const response = await fetch(API_BASE + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        signal: controller.signal
      });

      let result;

      try {
        result = await response.json();
      } catch {
        throw new Error("The server returned an unreadable response.");
      }

      if (!response.ok || result.ok === false) {
        const failure = new Error(
          result.error ||
          result.message ||
          ("Request failed (" + response.status + ")")
        );

        // the whole answer of the server, for example when the points come back
        failure.data = result;
        failure.status = response.status;

        throw failure;
      }

      return result;
    } finally {
      clearTimeout(timer);
      if (outer) outer.removeEventListener("abort", stop);
    }
  }

  function extractText(data) {
    if (typeof data === "string") return data;
    if (!data) return "";

    for (const key of [
      "text", "output", "response", "result",
      "translation", "translatedText", "answer"
    ]) {
      if (typeof data[key] === "string") return data[key];
    }

    const content = data.choices?.[0]?.message?.content;

    if (typeof content === "string") return content;

    if (Array.isArray(content)) {
      return content.map(item => item.text || "").join("\n");
    }

    const parts = data.candidates?.[0]?.content?.parts;

    if (Array.isArray(parts)) {
      return parts.map(item => item.text || "").join("");
    }

    if (data.data) return extractText(data.data);

    return "";
  }

  function parseTranslationJSON(raw) {
    if (typeof raw !== "string") return null;

    let cleaned = raw.trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    try {
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {}

    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");

    if (first === -1 || last <= first) return null;

    try {
      const parsed = JSON.parse(cleaned.slice(first, last + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {}

    return null;
  }

  function rememberOriginalTextNodes() {
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT
    );

    let node;

    while ((node = walker.nextNode())) {
      const parent = node.parentElement;

      if (!parent || parent.closest("script,style,.brand")) continue;
      if (!node.nodeValue.trim()) continue;

      if (!originalText.has(node)) {
        originalText.set(node, node.nodeValue);
      }
    }

    document.querySelectorAll("[placeholder]").forEach(element => {
      if (!originalPlaceholders.has(element)) {
        originalPlaceholders.set(
          element,
          element.getAttribute("placeholder")
        );
      }
    });
  }

  function restoreEnglishText() {
    translatedNodes.forEach(([node, original]) => {
      if (node.isConnected) {
        node.nodeValue = original;
      }
    });

    translatedNodes = [];
    translatedSet = new WeakSet();

    document.querySelectorAll("[placeholder]").forEach(element => {
      const original = originalPlaceholders.get(element);

      if (original !== undefined && original !== null) {
        element.setAttribute("placeholder", original);
      }
    });
  }

  /* ---------- Interface language ----------
     1. Texts that were translated before, or that come in the ready-made pack
        (lang-packs.json), appear at once. No waiting, no AI, no cost.
     2. The rest is translated by the Worker: first the text that is on the screen,
        then the rest, a few big requests at a time (not many small ones).
     3. A request that fails is tried again. What still fails stays in English. */

  // Page text that must never be translated: the person's own messages, answers,
  // results and names, the language lists, and code.
  const KEEP_AS_IS =
    "script,style,.brand,pre,code,textarea," +
    "#translatorSourceLang,#translatorTargetLang,#chatVoiceLang,#interfaceLang,#themeSelect," +
    "#chatHistory,#translatorHistory,#tvqr-result-text,#languageStatus,#accountName," +
    ".history-item,.mp-overlay,.cm-note,.cm-warn";

  // Languages that have a ready-made pack inside lang-packs.json
  const PACK_FILE = "lang-packs.json";
  const PACK_VERSION = "3";   // change it together with "v" inside lang-packs.json
  const packLanguages = ["Sorani Kurdish", "Kurmanji Kurdish", "Arabic", "Persian", "Turkish"];   // exactly the languages inside lang-packs.json

  const CHUNK_SIZE = 14;      // texts in one request (small requests answer faster)
  const PARALLEL = 8;         // requests at the same time (all of a screen in one go)

  let activeRun = null;       // AbortController of the translation that is running

  const hasLetters = text => /\p{L}/u.test(text);

  /* The saved translations of one language, kept in memory (and saved on the phone).
     app.js and i18n.js share this one object, so nothing is lost. */
  const caches = {};

  function cacheFor(language) {
    if (!caches[language]) caches[language] = loadCache(language);
    return caches[language];
  }

  let packFile = null;
  let packRequest = null;

  function fetchPackFile() {
    if (packFile) return Promise.resolve(packFile);

    if (!packRequest) {
      packRequest = fetch(PACK_FILE + "?v=" + PACK_VERSION)
        .then(response => (response.ok ? response.json() : null))
        .then(data => {
          if (
            data &&
            Array.isArray(data.keys) &&
            data.packs &&
            typeof data.packs === "object"
          ) {
            packFile = data;
            return data;
          }

          packRequest = null;
          return null;
        })
        .catch(() => {
          packRequest = null;
          return null;
        });
    }

    return packRequest;
  }

  const packStamp = language => "tinvin_i18n_pack_" + language;

  // Puts the ready-made words of a language into its saved translations.
  // The first time it loads lang-packs.json; later the phone already has the words.
  async function ensurePack(language) {
    if (!packLanguages.includes(language)) return false;

    try {
      if (localStorage.getItem(packStamp(language)) === PACK_VERSION) return true;
    } catch {}

    const data = await fetchPackFile();
    const words = data && data.packs[language];

    if (!Array.isArray(words)) return false;

    const cache = cacheFor(language);

    data.keys.forEach((key, index) => {
      const value = words[index];

      if (typeof value === "string" && value.trim()) {
        cache[key] = value.trim();
      }
    });

    saveCache(language, cache);

    try {
      localStorage.setItem(packStamp(language), PACK_VERSION);
    } catch {}

    return true;
  }

  function getTranslatableNodes() {
    rememberOriginalTextNodes();

    const items = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT
    );

    let node;

    while ((node = walker.nextNode())) {
      const parent = node.parentElement;

      if (!parent || !node.nodeValue.trim()) continue;
      if (parent.closest(KEEP_AS_IS)) continue;

      const original = originalText.get(node) ?? node.nodeValue;

      items.push({ node, original });
    }

    return items;
  }

  /* When the Worker says the daily allowance of this connection is used up, nobody
     (not this file, not i18n.js) asks again until it starts again. */
  const LIMIT_KEY = "tinvin_i18n_limit";

  function limitActive() {
    try {
      return Date.now() < Number(localStorage.getItem(LIMIT_KEY) || 0);
    } catch {
      return false;
    }
  }

  function noteLimit(error) {
    let until = Date.parse((error && error.data && error.data.resetsAt) || "");

    if (!Number.isFinite(until) || until < Date.now()) {
      until = Date.now() + 30 * 60 * 1000;
    }

    until = Math.min(until, Date.now() + 24 * 60 * 60 * 1000);

    try {
      localStorage.setItem(LIMIT_KEY, String(until));
    } catch {}
  }

  const isShown = element => Boolean(element && element.getClientRects().length);

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  // Translates a list of English texts with the Worker.
  // Tries up to 3 times, asking again only for what is still missing.
  // Returns { done: Map(English -> translated), failed: [English...], limit: bool }
  async function translateChunk(texts, language, signal) {
    const done = new Map();
    let todo = texts.slice();
    let limit = false;

    for (let attempt = 0; attempt < 3 && todo.length; attempt++) {
      if (signal.aborted) break;

      if (limitActive()) {
        limit = true;
        break;
      }

      if (attempt) await wait(attempt * 800);
      if (signal.aborted) break;

      const payload = {};
      todo.forEach((text, index) => { payload["s" + index] = text; });

      try {
        const result = await postJSON(
          "/api/ai",
          {
            tool: "ui-translate",
            message: JSON.stringify(payload),
            targetLanguage: language
          },
          { signal, timeout: 30000 }
        );

        const parsed = parseTranslationJSON(extractText(result));

        if (parsed) {
          const rest = [];

          todo.forEach((text, index) => {
            const value = parsed["s" + index];

            if (typeof value === "string" && value.trim()) {
              done.set(text, value.trim());
            } else {
              rest.push(text);
            }
          });

          todo = rest;
        }
      } catch (error) {
        if (signal.aborted) break;

        // the daily allowance of this connection is used up: asking again is useless
        if (error && error.data && error.data.error === "limit_reached") {
          noteLimit(error);
          limit = true;
          break;
        }

        // a request that the server refused for good (not busy, not a bad moment)
        const status = Number(error && error.status);
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) break;
      }
    }

    return { done, failed: todo, limit };
  }

  function setLanguageDirection(language) {
    const html = document.documentElement;

    html.lang = languageCodes[language] || "en";

    if (rtlLanguages.includes(language)) {
      html.dir = "rtl";
    } else {
      html.dir = "ltr";
    }
  }

  function announceLanguage(language) {
    try {
      document.dispatchEvent(new CustomEvent("tinvin:language", { detail: { language } }));
    } catch {}
  }

  async function translateInterface(language) {
    const runId = ++translationRun;

    if (activeRun) activeRun.abort();

    const controller = new AbortController();
    activeRun = controller;

    restoreEnglishText();

    if (!language || language === "English") {
      setLanguageDirection("English");
      setStatus("languageStatus", "Interface language: English");
      announceLanguage("English");
      return;
    }

    if (!languages.includes(language)) {
      setStatus("languageStatus", "Please select a supported language.");
      return;
    }

    // the writing direction changes at once, the words follow
    setLanguageDirection(language);

    const cache = cacheFor(language);
    const hasPack = packLanguages.includes(language);

    // a message in the chosen language when the pack has it, English if not
    const say = text => cache[text] || text;

    setStatus("languageStatus", say("Translating interface..."));

    if (hasPack) {
      await ensurePack(language);

      if (runId !== translationRun) return;

      setStatus("languageStatus", say("Translating interface..."));
    }

    // Each distinct English text, and every place it should be applied
    const groups = new Map();

    const addItem = (text, apply, shown) => {
      const key = String(text || "").trim();

      // nothing to translate in "×" or "$14.99"
      if (!key || !hasLetters(key)) return;

      // Already translated: apply instantly, no request needed
      if (cache[key]) {
        apply(cache[key]);
        return;
      }

      let group = groups.get(key);

      if (!group) {
        group = { applies: [], shown: false };
        groups.set(key, group);
      }

      group.applies.push(apply);
      if (shown) group.shown = true;
    };

    getTranslatableNodes().forEach(item => {
      addItem(
        item.original,
        value => {
          if (!item.node.isConnected) return;

          if (!translatedSet.has(item.node)) {
            translatedSet.add(item.node);
            translatedNodes.push([item.node, item.original]);
          }

          item.node.nodeValue = item.original.replace(
            item.original.trim(),
            value
          );
        },
        isShown(item.node.parentElement)
      );
    });

    document.querySelectorAll("input[placeholder],textarea[placeholder]")
      .forEach(element => {
        const original =
          originalPlaceholders.get(element) ??
          element.getAttribute("placeholder");

        if (original) {
          addItem(
            original,
            value => {
              element.setAttribute("placeholder", value);
            },
            isShown(element)
          );
        }
      });

    // what is on the screen now comes first
    const pending = [...groups.entries()]
      .sort((a, b) => Number(b[1].shown) - Number(a[1].shown))
      .map(entry => entry[0]);

    const finish = (complete, reason) => {
      if (runId !== translationRun) return;

      setLanguageDirection(language);
      announceLanguage(language);

      if (complete) {
        setStatus("languageStatus", say("Interface translated."));
      } else if (reason === "limit") {
        setStatus(
          "languageStatus",
          "The free translation limit of this connection is used up for today. " +
          "What was translated stays; choose the language again tomorrow for the rest."
        );
      } else if (reason === "none") {
        setStatus(
          "languageStatus",
          "Could not translate the interface. Check your internet connection and choose the language again."
        );
      } else {
        setStatus(
          "languageStatus",
          say("Some text is still in English because the translation service is busy. Choose the language again to try once more.")
        );
      }
    };

    if (!pending.length) {
      finish(true);
      return;
    }

    // With a ready-made pack the screen is already in the language: only a few
    // changing texts are left (for example numbers), they are done quietly.
    const quiet = hasPack;

    if (quiet) finish(true);

    const chunks = [];

    for (let start = 0; start < pending.length; start += CHUNK_SIZE) {
      chunks.push(pending.slice(start, start + CHUNK_SIZE));
    }

    let finished = 0;
    let translatedCount = 0;
    let limitReached = false;
    const failed = [];

    const handle = async chunk => {
      if (limitReached) {
        failed.push(...chunk);
        return;
      }

      const result = await translateChunk(chunk, language, controller.signal);

      result.done.forEach((value, text) => {
        cache[text] = value;

        if (runId === translationRun) {
          (groups.get(text)?.applies || []).forEach(apply => apply(value));
        }
      });

      translatedCount += result.done.size;

      // keep what we have, even if the page is closed now
      if (result.done.size) saveCache(language, cache);

      failed.push(...result.failed);
      if (result.limit) limitReached = true;

      finished += chunk.length;

      if (!quiet && runId === translationRun) {
        setStatus(
          "languageStatus",
          say("Translating interface...") + " " +
          Math.round((finished / pending.length) * 100) + "%"
        );
      }
    };

    // a few requests at a time, each one takes the next chunk
    let next = 0;

    const lane = async () => {
      while (next < chunks.length && runId === translationRun) {
        await handle(chunks[next++]);
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(PARALLEL, chunks.length) }, lane)
    );

    if (runId !== translationRun || quiet) return;

    if (!failed.length) {
      finish(true);
    } else if (limitReached) {
      finish(false, "limit");
    } else if (!translatedCount) {
      finish(false, "none");
    } else {
      finish(false, "some");
    }
  }

  function openTool(key) {
    if (key === "chat") {
      showWorkspaceTab("chatPage");
    } else if (key === "translator") {
      showWorkspaceTab("translatorPage");
    } else if (key === "qr") {
      showWorkspaceTab("scannerPanel");
      window.TinVinQR?.open?.();
    }
  }

  function setLastOutput(value) {
    lastOutput = value || "";
  }

  window.TinVinCore = {
    $,
    API_BASE,
    languages,
    postJSON,
    extractText,
    setStatus,
    showPage,
    openTool,
    setLastOutput,
    getLastOutput: () => lastOutput,
    getActiveTool: () => activeTab,
    getBusy: () => busy,
    setBusy: value => { busy = Boolean(value); },

    // the saved translations of the interface (shared with i18n.js)
    cacheFor,
    saveCache: language => saveCache(language, cacheFor(language)),
    ensurePack,
    limitActive,
    noteLimit
  };

  // Main tab navigation
  document.querySelectorAll(".workspace-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      showWorkspaceTab(tab.dataset.tab);
    });
  });

  // Scanner launcher
  $("openScannerBtn")?.addEventListener("click", () => {
    window.TinVinQR?.open?.();
  });

  // Sidebar
  const sidebar = $("mainSidebar");
  const menuToggle = $("menuToggle");
  const drawerOverlay = $("drawerOverlay");

  function setSidebarOpen(open) {
    sidebar?.classList.toggle("open", open);
    menuToggle?.classList.toggle("open", open);
    drawerOverlay?.classList.toggle("active", open);

    document.body.classList.toggle("sidebar-open", open);

    menuToggle?.setAttribute("aria-expanded", String(open));
  }

  menuToggle?.addEventListener("click", () => {
    setSidebarOpen(!sidebar?.classList.contains("open"));
  });

  $("closeMenu")?.addEventListener("click", () => {
    setSidebarOpen(false);
  });

  drawerOverlay?.addEventListener("click", () => {
    setSidebarOpen(false);
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      setSidebarOpen(false);
    }
  });

  setSidebarOpen(false);

  // Settings
  $("settingsBtn")?.addEventListener("click", () => {
    showPage("settingsPage");

    // chosen in the side menu: close the menu, so Settings is seen at once
    setSidebarOpen(false);
  });

  $("settingsBackBtn")?.addEventListener("click", () => {
    showPage("workspacePage");
  });

  $("themeSelect")?.addEventListener("change", event => {
    applyTheme(event.target.value);
  });

  // Interface language only
  $("interfaceLang")?.addEventListener("change", async event => {
    const language = event.target.value;

    try {
      localStorage.setItem("tinvin_language", language);
    } catch {}

    await translateInterface(language);
  });

  // Chat controls
  $("sendBtn")?.addEventListener("click", () => {
    window.TinVinTools.chat?.send?.();
  });

  $("chatInput")?.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      window.TinVinTools.chat?.send?.();
    }
  });

  $("newChatBtn")?.addEventListener("click", () => {
    window.TinVinTools.chat?.newChat?.();
  });

  // Initial setup
  fillLanguages();

  applyTheme(
    localStorage.getItem("tinvin_theme") || "purple"
  );

  rememberOriginalTextNodes();

  const savedLanguage =
    localStorage.getItem("tinvin_language") || "English";

  if ($("interfaceLang")) {
    $("interfaceLang").value = languages.includes(savedLanguage)
      ? savedLanguage
      : "English";
  }

  if (savedLanguage !== "English" && languages.includes(savedLanguage)) {
    translateInterface(savedLanguage);
  } else {
    setLanguageDirection("English");
  }

  showWorkspaceTab("chatPage");
})();

/* ---------- Installed app (Add to Home Screen): the page must not bounce up and down ----------
   home.css already says "overscroll-behavior: none". This does the same on an iPhone that
   ignores it, and only when the page has nothing to scroll (a list, a chat or a text box
   that can scroll, and a page that is longer than the screen, keep scrolling normally). */
(() => {
  "use strict";

  const standalone =
    window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);

  if (!standalone) return;

  document.documentElement.classList.add("pwa");

  const canScroll = node => {
    for (let item = node; item && item.nodeType === 1; item = item.parentElement) {
      if (item === document.documentElement) break;

      const style = getComputedStyle(item);
      const y = /(auto|scroll)/.test(style.overflowY) && item.scrollHeight > item.clientHeight + 1;
      const x = /(auto|scroll)/.test(style.overflowX) && item.scrollWidth > item.clientWidth + 1;

      if (item !== document.body && (x || y)) return true;
    }

    return false;
  };

  const pageCanScroll = () => {
    const root = document.scrollingElement || document.documentElement;
    if (root.scrollHeight <= root.clientHeight + 1) return false;

    // (overflow: hidden on the page - an open drawer, the chat - means it does not scroll)
    return ![document.documentElement, document.body].some(
      item => getComputedStyle(item).overflowY === "hidden"
    );
  };

  document.addEventListener(
    "touchmove",
    event => {
      if (!event.cancelable || event.touches.length !== 1) return;
      if (event.target.closest && event.target.closest("input,textarea,select,[contenteditable='true']")) return;
      if (pageCanScroll() || canScroll(event.target)) return;

      event.preventDefault();
    },
    { passive: false }
  );
})();
