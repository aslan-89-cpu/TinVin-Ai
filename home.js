/* TinVin AI - Home navigation + microphones (loads after app.js and chat.js) */
(() => {
  "use strict";

  const core = window.TinVinCore;
  if (!core) {
    console.error("TinVinCore is not loaded.");
    return;
  }

  const $ = id => document.getElementById(id);
  const panels = ["homePanel", "chatPage", "translatorPage", "scannerPanel"];

  /* ---------- Navigation ---------- */

  function showHome() {
    panels.forEach(id => {
      const panel = $(id);
      if (!panel) return;
      const selected = id === "homePanel";
      panel.hidden = !selected;
      panel.classList.toggle("active", selected);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  ["chatPage", "translatorPage", "scannerPanel"].forEach(id => {
    const panel = $(id);
    if (!panel || panel.querySelector(".back-home")) return;

    const back = document.createElement("button");
    back.type = "button";
    back.className = "back-home";
    back.textContent = "← Home";
    back.addEventListener("click", showHome);
    panel.insertBefore(back, panel.firstChild);
  });

  document.querySelectorAll("[data-open]").forEach(button => {
    button.addEventListener("click", () => core.openTool(button.dataset.open));
  });

  $("homePremiumBtn")?.addEventListener("click", () => {
    window.TinVinPremium?.open?.();
  });

  $("homeSettingsBtn")?.addEventListener("click", () => {
    core.showPage("settingsPage");
  });

  $("settingsBackBtn")?.addEventListener("click", showHome);

  /* ---------- Home prompt bar ---------- */

  function sendFromHome() {
    const input = $("homeInput");
    const text = input?.value.trim();
    if (!text) return;

    core.openTool("chat");

    const chatInput = $("chatInput");
    if (chatInput) chatInput.value = text;
    input.value = "";

    window.TinVinTools.chat?.send?.();
  }

  $("homeSendBtn")?.addEventListener("click", sendFromHome);

  $("homeInput")?.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      sendFromHome();
    }
  });

  $("homeImageBtn")?.addEventListener("click", () => {
    core.openTool("chat");
    document.querySelector("#chatPage .chat-attach-btn")?.click();
  });

  /* ---------- Microphone helper ---------- */

  let activeRecognition = null;     // the browser's own speech engine is listening
  let manualStop = false;
  let backup = null;                // the backup microphone is recording: { stop, cancel }
  let backupBusy = false;           // a recording is being written down on the server
  let backupStarting = false;       // the backup microphone is being opened (permission question)

  /* What to tell the person when the microphone does not work.
     (iPhone wording, because that is where voice input is the fussiest.) */
  const MIC_TEXT = {
    unsupported:
      "Voice input is not available in this browser. On iPhone, open ai.tin-vin.com in Safari.",
    "not-allowed":
      "The microphone is blocked for this site. On iPhone: tap the address bar menu (aA) > Website Settings > Microphone > Allow, then try again.",
    "service-not-allowed":
      "Voice typing is turned off on this phone. On iPhone: Settings > General > Keyboard > turn on Enable Dictation, and turn on Siri.",
    "audio-capture":
      "No microphone was found, or another app is using it.",
    busyMic:
      "The microphone is busy. If you are in a phone call or another app uses the microphone, finish that first, then try again.",
    network:
      "Voice input needs an internet connection. Check it and try again.",
    "language-not-supported":
      "Voice input does not support this language. Choose another language, or type.",
    "no-speech":
      "Nothing heard. Tap the microphone and speak right away.",
    aborted:
      "Voice input was stopped. Tap the microphone and try again.",
    noStart:
      "The microphone has not started yet. If nothing happens, check Dictation and Siri (Settings > General > Keyboard) and the microphone permission for this site.",
    recording:
      "Listening... speak, then tap the microphone again.",
    writing:
      "Writing down your words...",
    voiceFailed:
      "Voice typing is not available right now. Please type instead.",
    voiceLimit:
      "You used all your voice messages for today. Please type, or come back tomorrow.",
    serverOld:
      "Voice typing is not set up on the server yet."
  };

  /* Writes a message under the box. Messages that need attention are drawn brighter
     for a while, so they are not missed. */
  function statusSay(id) {
    return text => {
      core.setStatus(id, text);

      const box = $(id);
      if (!box) return;

      const needsEyes = Boolean(text) && !/^Listening|^Writing down/.test(text);
      box.classList.toggle("mic-note", needsEyes);

      clearTimeout(box._micNoteTimer);

      if (needsEyes) {
        box._micNoteTimer = setTimeout(() => box.classList.remove("mic-note"), 15000);
      }
    };
  }

  /* ----- Backup microphone -----
     Many iPhones cannot use the browser's own speech engine (Dictation or Siri is off,
     or the language is missing, for example Kurdish). Then the app records a short voice
     message itself and the server writes down the words. */

  const BACKUP_KEY = "tinvin_voice_backup";

  // problems of the browser's own engine that the backup microphone can solve
  const BACKUP_REASONS = new Set([
    "unsupported", "service-not-allowed", "not-allowed", "audio-capture",
    "network", "language-not-supported", "noStart"
  ]);

  // problems that belong to this phone (not to one language or one moment): remembered
  const REMEMBER_REASONS = new Set(["unsupported", "service-not-allowed", "not-allowed", "noStart"]);

  const preferBackup = () => {
    try {
      const at = Number(localStorage.getItem(BACKUP_KEY)) || 0;
      return at > 0 && Date.now() - at < 7 * 864e5;
    } catch {
      return false;
    }
  };

  const rememberBackup = () => {
    try { localStorage.setItem(BACKUP_KEY, String(Date.now())); } catch {}
  };

  const forgetBackup = () => {
    try { localStorage.removeItem(BACKUP_KEY); } catch {}
  };

  const canRecord = () =>
    Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

  function pickRecorderType() {
    const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    const wanted = iphone
      ? ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"]
      : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

    for (const type of wanted) {
      try {
        if (window.MediaRecorder.isTypeSupported(type)) return type;
      } catch {}
    }

    return "";
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.onerror = () => reject(reader.error || new Error("read failed"));
      reader.readAsDataURL(blob);
    });
  }

  const voiceError = message => Object.assign(new Error(message), { userMessage: message });

  async function transcribe(blob, options) {
    const audio = await blobToBase64(blob);
    let response;

    try {
      response = await fetch(core.API_BASE + "/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audio,
          mimeType: blob.type || "audio/mp4",
          language: options.lang || "",
          languageName: options.languageName || ""
        })
      });
    } catch {
      throw voiceError(MIC_TEXT.network);
    }

    let data = null;

    try {
      data = await response.json();
    } catch {}

    if (response.status === 404) {
      forgetBackup();                       // the browser's own engine may work next time
      throw voiceError(MIC_TEXT.serverOld);
    }

    if (response.status === 429) {
      throw voiceError(MIC_TEXT.voiceLimit);
    }

    if (!response.ok || !data || data.ok === false) {
      throw voiceError(
        data && typeof data.error === "string" && data.error.length < 220 && data.error !== "voice_limit_reached"
          ? data.error
          : MIC_TEXT.voiceFailed
      );
    }

    return String(data.text || "").trim();
  }

  async function startBackup(options, reason) {
    backupStarting = true;

    try {
      await openBackup(options, reason);
    } finally {
      backupStarting = false;
    }
  }

  async function openBackup(options, reason) {
    const { button, say, onText } = options;
    let stream;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      const name = error?.name || "";

      if (name === "NotAllowedError" || name === "SecurityError") {
        say(MIC_TEXT["not-allowed"]);
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        say(MIC_TEXT["audio-capture"]);
      } else if (name === "NotReadableError" || name === "AbortError") {
        say(MIC_TEXT.busyMic);
      } else {
        say(MIC_TEXT[reason] || MIC_TEXT.voiceFailed);
      }

      return;
    }

    const type = pickRecorderType();
    let recorder;

    try {
      recorder = type
        ? new window.MediaRecorder(stream, { mimeType: type })
        : new window.MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach(track => track.stop());
      say(MIC_TEXT.voiceFailed);
      return;
    }

    const chunks = [];
    let cancelled = false;
    let timer = 0;

    recorder.ondataavailable = event => {
      if (event.data && event.data.size) chunks.push(event.data);
    };

    const release = () => {
      clearTimeout(timer);
      stream.getTracks().forEach(track => track.stop());
      button.classList.remove("listening");
      backup = null;
    };

    recorder.onerror = () => {
      release();
      say(MIC_TEXT.voiceFailed);
    };

    recorder.onstop = async () => {
      release();

      if (cancelled) {
        say("");
        return;
      }

      const blob = new Blob(chunks, { type: recorder.mimeType || type || "audio/mp4" });

      if (blob.size < 1500) {
        say(MIC_TEXT["no-speech"]);
        return;
      }

      backupBusy = true;
      say(MIC_TEXT.writing);

      try {
        const text = await transcribe(blob, options);

        if (text) {
          onText(text);
          say("");
        } else {
          say(MIC_TEXT["no-speech"]);
        }
      } catch (error) {
        say(error.userMessage || MIC_TEXT.voiceFailed);
      } finally {
        backupBusy = false;
      }
    };

    backup = {
      stop() {
        if (recorder.state !== "inactive") {
          try { recorder.stop(); } catch {}
        }
      },
      cancel() {
        cancelled = true;
        this.stop();
      }
    };

    try {
      recorder.start();
    } catch {
      release();
      say(MIC_TEXT.voiceFailed);
      return;
    }

    button.classList.add("listening");
    say(MIC_TEXT.recording);

    // never longer than 30 seconds
    timer = setTimeout(() => backup && backup.stop(), 30000);
  }

  // leaving the app while recording: let go of the microphone
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && backup) backup.cancel();
  });

  // The browser's own engine failed: use the backup microphone when it can help,
  // otherwise tell the person what is wrong.
  function fallbackOrSay(options, reason) {
    if (BACKUP_REASONS.has(reason) && canRecord()) {
      if (REMEMBER_REASONS.has(reason)) rememberBackup();
      startBackup(options, reason);
      return;
    }

    options.say(
      MIC_TEXT[reason] || ("Voice input error (" + reason + "). Tap the microphone to try again.")
    );
  }

  function startListening(options) {
    const { button, lang, say, onText } = options;

    // still opening the microphone, or still writing down the last recording
    if (backupBusy || backupStarting) return;

    // the backup microphone is recording: this tap finishes it
    if (backup) {
      backup.stop();
      return;
    }

    if (activeRecognition) {
      manualStop = true;

      try {
        activeRecognition.stop();
      } catch {}

      return;
    }

    // this phone (or this language) is known not to work with the browser's own engine
    if ((options.backupOnly || preferBackup()) && canRecord()) {
      startBackup(options, "noStart");
      return;
    }

    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!Recognition) {
      fallbackOrSay(options, "unsupported");
      return;
    }

    manualStop = false;
    const recognition = new Recognition();
    recognition.lang = lang;
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    activeRecognition = recognition;

    let started = false;
    let gotText = false;
    let settled = false;

    const finish = () => {
      clearTimeout(hint);
      button.classList.remove("listening");
      if (activeRecognition === recognition) activeRecognition = null;
    };

    // the engine could not do it: use the backup microphone, or say why
    const fail = reason => {
      if (settled) return;
      settled = true;
      finish();
      manualStop = false;
      fallbackOrSay(options, reason);
    };

    // If nothing happens for a while the phone is probably not letting the engine start.
    // (Someone who is still answering the permission question has had 15 seconds.)
    const hint = setTimeout(() => {
      if (started || settled || activeRecognition !== recognition) return;

      fail("noStart");

      try {
        recognition.abort();
      } catch {}
    }, 15000);

    recognition.onstart = () => {
      started = true;
      clearTimeout(hint);
      button.classList.add("listening");
      say("Listening... speak now.");
    };

    recognition.onresult = event => {
      const text = event.results[0]?.[0]?.transcript || "";

      if (text) {
        gotText = true;
        onText(text);
      }

      say("");
    };

    recognition.onerror = event => {
      if (settled) return;

      const err = event?.error || "unknown";

      if (err === "aborted" && manualStop) {
        settled = true;
        finish();
        manualStop = false;
        say("");
        return;
      }

      if (err === "no-speech" || err === "aborted") {
        settled = true;
        finish();
        manualStop = false;
        say(MIC_TEXT[err]);
        return;
      }

      fail(err);
    };

    recognition.onend = () => {
      if (settled) return;

      // ended without ever starting: the phone refused quietly
      if (!started && !gotText) {
        fail("noStart");
        return;
      }

      const wasManual = manualStop;

      settled = true;
      finish();
      manualStop = false;

      // it ended on its own without any words: do not leave "Listening..." on the screen
      if (!gotText) say(wasManual ? "" : MIC_TEXT["no-speech"]);
    };

    try {
      recognition.start();
    } catch (error) {
      if (settled) return;
      settled = true;
      finish();
      manualStop = false;
      say("Mic error: " + error.message);
    }
  }

  function appendTo(inputId) {
    return text => {
      const input = $(inputId);
      if (!input) return;
      input.value = (input.value + " " + text).trim();
      input.focus();
    };
  }

  /* Languages the browser can recognise. Kurdish is not supported, so
     the interface language falls back to English. */
  const chatLangs = {
    en: "en-US", ar: "ar-SA", fa: "fa-IR", tr: "tr-TR",
    fr: "fr-FR", de: "de-DE", es: "es-ES", ru: "ru-RU"
  };

  const translateLangs = {
    "English": "en-US", "Arabic": "ar-SA", "Persian": "fa-IR",
    "Turkish": "tr-TR", "Spanish": "es-ES", "French": "fr-FR",
    "German": "de-DE", "Italian": "it-IT", "Portuguese": "pt-PT",
    "Brazilian Portuguese": "pt-BR", "Russian": "ru-RU",
    "Ukrainian": "uk-UA", "Polish": "pl-PL", "Dutch": "nl-NL",
    "Swedish": "sv-SE", "Norwegian": "nb-NO", "Danish": "da-DK",
    "Finnish": "fi-FI", "Greek": "el-GR", "Romanian": "ro-RO",
    "Hungarian": "hu-HU", "Czech": "cs-CZ", "Slovak": "sk-SK",
    "Bulgarian": "bg-BG", "Serbian": "sr-RS", "Croatian": "hr-HR",
    "Hindi": "hi-IN", "Urdu": "ur-PK", "Bengali": "bn-BD",
    "Thai": "th-TH", "Vietnamese": "vi-VN", "Indonesian": "id-ID",
    "Malay": "ms-MY", "Chinese Simplified": "zh-CN",
    "Chinese Traditional": "zh-TW", "Japanese": "ja-JP", "Korean": "ko-KR"
  };

  /* Home mic */
  $("homeMicBtn")?.addEventListener("click", () => {
    const base = (document.documentElement.lang || "en").split("-")[0];

    startListening({
      button: $("homeMicBtn"),
      lang: chatLangs[base] || "en-US",
      say: statusSay("homeStatus"),
      onText: appendTo("homeInput")
    });
  });

  /* AI Chat mic */
  function addChatMic() {
    const controls = document.querySelector("#chatPage .chat-attachment-controls");
    if (!controls) return false;
    if (controls.querySelector(".chat-mic-btn")) return true;

    const mic = document.createElement("button");
    mic.type = "button";
    mic.className = "chat-attach-btn chat-mic-btn";
    mic.textContent = "🎤";
    mic.setAttribute("aria-label", "Voice input");
    controls.appendChild(mic);

    mic.addEventListener("click", () => {
      const base = (document.documentElement.lang || "en").split("-")[0];

      startListening({
        button: mic,
        lang: chatLangs[base] || "en-US",
        say: statusSay("chatStatus"),
        onText: appendTo("chatInput")
      });
    });

    return true;
  }

  /* Translate mic (uses the source language) */
  function addTranslatorMic() {
    const runBtn = $("translatorRunBtn");
    if (!runBtn) return false;
    if (document.querySelector(".translator-mic-btn")) return true;

    const mic = document.createElement("button");
    mic.type = "button";
    mic.className = "translator-mic-btn";
    mic.textContent = "🎤";
    mic.setAttribute("aria-label", "Voice input");
    runBtn.parentNode.insertBefore(mic, runBtn);

    mic.addEventListener("click", () => {
      const say = statusSay("translatorStatus");
      const source = $("translatorSourceLang")?.value || "English";
      const lang = translateLangs[source];

      // A language the browser's own engine does not know (for example Kurdish):
      // the backup microphone records it and the server writes it down.
      if (!lang && !canRecord() && !backup) {
        say("Voice input does not support " + source +
          " yet. Choose another source language, or type.");
        return;
      }

      startListening({
        button: mic,
        lang: lang || "",
        languageName: source,
        backupOnly: !lang,
        say,
        onText: appendTo("translatorInput")
      });
    });

    return true;
  }

  function addMicsWhenReady() {
    let tries = 0;

    const timer = setInterval(() => {
      const chatDone = addChatMic();
      const translatorDone = addTranslatorMic();

      if ((chatDone && translatorDone) || ++tries > 20) {
        clearInterval(timer);
      }
    }, 250);
  }

  addMicsWhenReady();

  /* Start on Home */
  showHome();
})();
