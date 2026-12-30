/* TinVin AI - read aloud (a speaker button under chat answers and translations)
   - Uses the voices already inside the phone / computer (speechSynthesis): free, no server.
   - The language of the voice comes from the text (chat) or from the chosen language (translator).
   - If the phone has no voice for that language (Kurdish usually has none; if a phone does have a Kurdish voice, it is used),
     a short message says so instead of reading it with a wrong voice. */

(() => {
  "use strict";

  const synth = window.speechSynthesis;
  const supported = Boolean(synth) && typeof window.SpeechSynthesisUtterance === "function";

  const NO_VOICE = "No voice for this language on your phone.";

  // Language name (as in the translator list) -> voice language
  const CODES = {
    "English": "en-US", "Arabic": "ar-SA", "Persian": "fa-IR", "Turkish": "tr-TR",
    "Spanish": "es-ES", "French": "fr-FR", "German": "de-DE", "Italian": "it-IT",
    "Portuguese": "pt-PT", "Brazilian Portuguese": "pt-BR", "Russian": "ru-RU",
    "Ukrainian": "uk-UA", "Polish": "pl-PL", "Dutch": "nl-NL", "Swedish": "sv-SE",
    "Norwegian": "nb-NO", "Danish": "da-DK", "Finnish": "fi-FI", "Greek": "el-GR",
    "Romanian": "ro-RO", "Hungarian": "hu-HU", "Czech": "cs-CZ", "Slovak": "sk-SK",
    "Bulgarian": "bg-BG", "Serbian": "sr-RS", "Croatian": "hr-HR", "Hindi": "hi-IN",
    "Urdu": "ur-PK", "Bengali": "bn-BD", "Thai": "th-TH", "Vietnamese": "vi-VN",
    "Indonesian": "id-ID", "Malay": "ms-MY", "Chinese Simplified": "zh-CN",
    "Chinese Traditional": "zh-TW", "Japanese": "ja-JP", "Korean": "ko-KR",
    "Hebrew": "he-IL", "Swahili": "sw-KE", "Afrikaans": "af-ZA", "Tamil": "ta-IN",
    "Telugu": "te-IN", "Filipino": "fil-PH", "Kurmanji Kurdish": "ku", "Sorani Kurdish": "ckb",
    "Bosnian": "bs-BA", "Albanian": "sq-AL", "Macedonian": "mk-MK", "Armenian": "hy-AM",
    "Georgian": "ka-GE", "Azerbaijani": "az-AZ", "Kazakh": "kk-KZ", "Uzbek": "uz-UZ",
    "Turkmen": "tk-TM", "Pashto": "ps-AF", "Punjabi": "pa-IN", "Gujarati": "gu-IN",
    "Marathi": "mr-IN", "Malayalam": "ml-IN", "Kannada": "kn-IN", "Amharic": "am-ET",
    "Somali": "so-SO", "Hausa": "ha-NG", "Yoruba": "yo-NG", "Zulu": "zu-ZA",
    "Nepali": "ne-NP", "Sinhala": "si-LK", "Khmer": "km-KH", "Lao": "lo-LA",
    "Mongolian": "mn-MN", "Burmese": "my-MM"
  };

  // Letters that belong to one writing system -> voice language
  const SCRIPTS = [
    [/[\u3040-\u30FF]/, "ja-JP"], [/[\uAC00-\uD7AF]/, "ko-KR"], [/[\u4E00-\u9FFF]/, "zh-CN"],
    [/[\u0900-\u097F]/, "hi-IN"], [/[\u0980-\u09FF]/, "bn-BD"], [/[\u0A00-\u0A7F]/, "pa-IN"],
    [/[\u0A80-\u0AFF]/, "gu-IN"], [/[\u0B80-\u0BFF]/, "ta-IN"], [/[\u0C00-\u0C7F]/, "te-IN"],
    [/[\u0C80-\u0CFF]/, "kn-IN"], [/[\u0D00-\u0D7F]/, "ml-IN"], [/[\u0D80-\u0DFF]/, "si-LK"],
    [/[\u0E00-\u0E7F]/, "th-TH"], [/[\u0E80-\u0EFF]/, "lo-LA"], [/[\u1000-\u109F]/, "my-MM"],
    [/[\u10A0-\u10FF]/, "ka-GE"], [/[\u1200-\u137F]/, "am-ET"], [/[\u1780-\u17FF]/, "km-KH"],
    [/[\u0530-\u058F]/, "hy-AM"], [/[\u0590-\u05FF]/, "he-IL"], [/[\u0370-\u03FF]/, "el-GR"]
  ];

  // Common small words of languages written with Latin letters
  const WORDS = {
    "es-ES": "el los las que por para una está estás cómo hola gracias pero",
    "fr-FR": "le les des est une je vous pas pour avec bonjour merci",
    "de-DE": "der die das und ist nicht ich ein eine mit hallo danke",
    "it-IT": "il gli che sono una per non ciao grazie come della",
    "pt-PT": "os não uma você está obrigado olá com para que",
    "nl-NL": "het een niet ik je van zijn hallo dank goed",
    "id-ID": "yang dan tidak saya anda ini itu dengan untuk adalah",
    "pl-PL": "nie jest się że jak cześć dziękuję czy dla"
  };

  function detectLatin(text) {
    if (/[ğşıİ]/.test(text)) return "tr-TR";

    const words = text.toLowerCase().match(/[\p{L}]+/gu) || [];
    let best = "en-US";
    let score = 1;   // at least two matching words, otherwise English

    for (const [code, list] of Object.entries(WORDS)) {
      const set = new Set(list.split(" "));
      const count = words.filter(word => set.has(word)).length;
      if (count > score) {
        best = code;
        score = count;
      }
    }

    if (best === "en-US" && /[ñ¿¡]/.test(text)) return "es-ES";
    return best;
  }

  // Guess the language from the letters of the text (used in the chat)
  function detect(text) {
    if (/[ەڕڵۆێڤ]/.test(text)) return "ckb";

    if (/[\u0600-\u06FF]/.test(text)) {
      if (/[ټډړږښڼ]/.test(text)) return "ps-AF";
      if (/[ٹڈڑںے]/.test(text)) return "ur-PK";
      return /[پچژگ]/.test(text) ? "fa-IR" : "ar-SA";
    }

    if (/[\u0400-\u04FF]/.test(text)) return /[іїєґ]/i.test(text) ? "uk-UA" : "ru-RU";

    const script = SCRIPTS.find(([pattern]) => pattern.test(text));
    return script ? script[1] : detectLatin(text);
  }

  function findVoice(code) {
    const voices = synth.getVoices() || [];
    const want = code.toLowerCase();
    const base = want.split("-")[0];
    const norm = v => String(v.lang || "").replace("_", "-").toLowerCase();

    return voices.find(v => norm(v) === want)
      || voices.find(v => norm(v).split("-")[0] === base)
      || null;
  }

  // Plain text for the voice: no code blocks, no markdown signs, no links
  function clean(text) {
    return String(text || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/[*_#>~|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Long texts are read in pieces (some browsers stop after about 15 seconds)
  function pieces(text) {
    const parts = text.match(/[^.!?؟۔\n]+[.!?؟۔]*/g) || [text];
    const out = [];
    let line = "";

    for (const part of parts) {
      if ((line + part).length > 180 && line) {
        out.push(line);
        line = "";
      }
      line += part;
    }

    if (line.trim()) out.push(line);
    return out.map(item => item.trim()).filter(Boolean);
  }

  let stopCurrent = null;

  function stopAll() {
    try { synth.cancel(); } catch {}
    if (stopCurrent) {
      const fn = stopCurrent;
      stopCurrent = null;
      fn();
    }
  }

  /* An iPhone lets a page speak by itself only after it spoke once during a tap.
     That first silent sound must NOT be made while the microphone is opening (the
     iPhone may then record only silence), so it is made on the first OTHER tap in
     the page, for example the tap that opens the translator. */
  let unlocked = false;

  function unlock() {
    if (!supported || unlocked) return;
    unlocked = true;

    try {
      const silent = new SpeechSynthesisUtterance(" ");
      silent.volume = 0;
      synth.speak(silent);
    } catch {}
  }

  document.addEventListener("click", event => {
    if (event.target?.closest?.(".translator-mic-btn, .chat-mic-btn, #homeMicBtn, .tinvin-speak-btn")) return;
    unlock();
  }, true);

  // Before the microphone listens: stop reading, and touch nothing if nothing is read
  function quiet() {
    if (supported && (synth.speaking || synth.pending)) stopAll();
  }

  async function translated(text) {
    try {
      return (await window.TinVinI18n?.t?.(text)) || text;
    } catch {
      return text;
    }
  }

  /* container: where the button goes
     getText(): the text to read when the button is pressed
     getLang(): optional, a language name from the translator list ("Arabic") */
  function attach(container, getText, getLang) {
    if (!supported || !container) return null;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "tinvin-speak-btn";
    button.textContent = "🔊";
    button.setAttribute("aria-label", "Read aloud");
    button.style.cssText =
      "border:1px solid rgba(255,255,255,.22);background:transparent;color:inherit;" +
      "border-radius:10px;padding:3px 10px;font-size:15px;line-height:1.2;cursor:pointer;" +
      "margin:6px 6px 0 0;opacity:.85;";

    const note = document.createElement("span");
    note.className = "tinvin-speak-note";
    note.setAttribute("role", "status");
    note.style.cssText = "font-size:12.5px;opacity:.75;margin-top:6px;";

    let speaking = false;

    function idle() {
      speaking = false;
      button.textContent = "🔊";
    }

    button.addEventListener("click", async () => {
      if (speaking) {
        stopAll();
        return;
      }

      note.textContent = "";
      const text = clean(getText());
      if (!text) return;

      let code = "";
      const name = typeof getLang === "function" ? getLang() : "";
      if (name && CODES[name]) code = CODES[name];
      if (!code) code = detect(text);

      stopAll();

      // iPhone: voices can load late, so look twice
      let voice = findVoice(code);
      if (!voice) {
        synth.getVoices();
        await new Promise(resolve => setTimeout(resolve, 250));
        voice = findVoice(code);
      }

      if (!voice) {
        note.textContent = await translated(NO_VOICE);
        return;
      }

      const list = pieces(text);
      speaking = true;
      button.textContent = "⏹";
      stopCurrent = idle;

      list.forEach((piece, index) => {
        const utterance = new SpeechSynthesisUtterance(piece);
        utterance.voice = voice;
        utterance.lang = voice.lang;

        if (index === list.length - 1) {
          utterance.onend = () => { if (speaking) { stopCurrent = null; idle(); } };
        }

        utterance.onerror = () => { if (speaking) { stopCurrent = null; idle(); } };
        synth.speak(utterance);
      });
    });

    container.append(button, note);
    return button;
  }

  window.addEventListener("pagehide", stopAll);

  window.TinVinSpeak = { attach, stop: stopAll, quiet, supported };
})();
