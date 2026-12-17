/* TinVin AI - small translator for messages created by scripts
   (for example "daily limit reached" and the Premium page).
   It uses the interface language chosen in Settings and the same saved
   translations as the interface translator in app.js (the ready-made words of a
   language come from lang-packs.json, see app.js). */

(() => {
  "use strict";

  const PREFIX = "tinvin_i18n_";
  const CHUNK_SIZE = 15;

  function language() {
    try {
      return localStorage.getItem("tinvin_language") || "English";
    } catch {
      return "English";
    }
  }

  // app.js keeps one shared copy of the saved translations. Without it, read them here.
  function loadCache(lang) {
    const core = window.TinVinCore;

    if (core && typeof core.cacheFor === "function") {
      return core.cacheFor(lang);
    }

    try {
      return JSON.parse(localStorage.getItem(PREFIX + lang) || "{}");
    } catch {
      return {};
    }
  }

  function saveCache(lang, cache) {
    const core = window.TinVinCore;

    if (core && typeof core.saveCache === "function") {
      core.saveCache(lang);
      return;
    }

    try {
      localStorage.setItem(PREFIX + lang, JSON.stringify(cache));
    } catch {}
  }

  function parseJSONObject(raw) {
    if (typeof raw !== "string") return null;

    const cleaned = raw.trim()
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

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  // Asks the Worker for some texts. Tries twice, the second time only for what is missing.
  async function askWorker(texts, lang, cache) {
    const core = window.TinVinCore;
    let todo = texts.slice();

    for (let attempt = 0; attempt < 2 && todo.length; attempt++) {
      // the allowance of this connection is used up for now: do not ask
      if (typeof core.limitActive === "function" && core.limitActive()) break;

      if (attempt) await wait(900);

      try {
        const payload = {};

        todo.forEach((text, index) => {
          payload["s" + index] = text;
        });

        const result = await core.postJSON(
          "/api/ai",
          {
            tool: "ui-translate",
            message: JSON.stringify(payload),
            targetLanguage: lang
          },
          { timeout: 30000 }
        );

        const parsed = parseJSONObject(core.extractText(result));

        if (parsed) {
          const rest = [];

          todo.forEach((text, index) => {
            const value = parsed["s" + index];

            if (typeof value === "string" && value.trim()) {
              cache[text] = value.trim();
            } else {
              rest.push(text);
            }
          });

          todo = rest;
          saveCache(lang, cache);
        }
      } catch (error) {
        // the allowance of this connection is used up: asking again is useless
        if (error && error.data && error.data.error === "limit_reached") {
          if (typeof core.noteLimit === "function") core.noteLimit(error);
          break;
        }

        console.warn("Message translation failed:", error);
      }
    }
  }

  // Translates a list of English texts. Returns the list in the same order.
  // If anything fails, the English text is returned, so nothing breaks.
  async function translateMany(texts) {
    const list = Array.from(texts || [], item => String(item ?? ""));
    const lang = language();

    if (!lang || lang === "English") return list;

    const core = window.TinVinCore;

    if (!core || typeof core.postJSON !== "function") return list;

    // the ready-made words of this language (nothing to wait for when the phone has them)
    try {
      if (typeof core.ensurePack === "function") await core.ensurePack(lang);
    } catch {}

    const cache = loadCache(lang);

    const missing = [
      ...new Set(
        list
          .map(text => text.trim())
          .filter(text => text && /\p{L}/u.test(text) && !cache[text])
      )
    ];

    if (missing.length) {
      const chunks = [];

      for (let start = 0; start < missing.length; start += CHUNK_SIZE) {
        chunks.push(missing.slice(start, start + CHUNK_SIZE));
      }

      await Promise.all(chunks.map(chunk => askWorker(chunk, lang, cache)));
    }

    return list.map(text => cache[text.trim()] || text);
  }

  async function t(text) {
    const result = await translateMany([text]);
    return result[0];
  }

  window.TinVinI18n = { translateMany, t, language };
})();
