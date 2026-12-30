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
    button.addEventListener("click", () => {
      core.openTool(button.dataset.open);

      // Chosen in the side menu: close the menu, so it is not left open
      // (and the page locked) behind a full-screen page.
      if (button.closest("#mainSidebar")) $("closeMenu")?.click();
    });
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

  /* ---------- Translator: full screen, like AI Chat ---------- */

  (() => {
    const page = $("translatorPage");
    if (!page) return;

    const root = document.documentElement;

    // The same numbers that AI Chat uses (chat-models.js writes them): the part of the screen
    // that can be seen. When the keyboard is open an iPhone slides the page up, so the box
    // under the text would be lost. If chat-models.js did not write them, do it here.
    if (!root.style.getPropertyValue("--vvh")) {
      const vv = window.visualViewport;

      const fit = () => {
        const tall = vv && vv.height >= 120;
        const height = tall ? vv.height : window.innerHeight;
        const top = tall ? Math.max(0, vv.offsetTop) : 0;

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

    const sync = () => {
      const open = !page.hidden;

      page.classList.toggle("tr-fullscreen", open);
      document.body.classList.toggle("tr-on", open);
    };

    sync();

    new MutationObserver(sync)
      .observe(page, { attributes: true, attributeFilter: ["hidden"] });
  })();

  /* ---------- Microphone helper ---------- */

  let engine = null;                // the browser's own speech engine is listening: { recognition, stopByUser, reset }
  let manualStop = false;
  let backup = null;                // the backup microphone is recording: { stop, cancel }
  let backupBusy = false;           // a recording is being written down on the server
  let backupStarting = false;       // the backup microphone is being opened (permission question)
  let writing = null;               // the request that writes it down: { cancel }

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
    slow:
      "The voice server is too slow right now. Please try again in a moment.",
    "language-not-supported":
      "Voice input does not support this language. Choose another language, or type.",
    "no-speech":
      "Nothing heard. Tap the microphone and speak right away.",
    aborted:
      "Voice input was stopped. Tap the microphone and try again.",
    noStart:
      "The microphone has not started yet. If nothing happens, check Dictation and Siri (Settings > General > Keyboard) and the microphone permission for this site.",
    listening:
      "Listening... speak now.",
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
     for a while, so they are not missed. A fixed message is also written again in the
     language of the app a moment later (when the app is not in English).
     `tail` is a small addition that is never translated (the name of the language). */

  const appLanguageName = () => {
    try {
      return localStorage.getItem("tinvin_language") || "English";
    } catch {
      return "English";
    }
  };

  function inAppLanguage(text) {
    const t = window.TinVinI18n && window.TinVinI18n.t;

    if (!t || appLanguageName() === "English") return Promise.resolve(text);

    return Promise.race([
      Promise.resolve(t(text)).catch(() => text),
      new Promise(resolve => setTimeout(() => resolve(text), 2500))
    ]);
  }

  function statusSay(id) {
    return (text, tail = "") => {
      const box = $(id);

      core.setStatus(id, text ? text + tail : "");
      if (!box) return;

      const needsEyes = Boolean(text) && !/^Listening|^Writing down/.test(text);
      box.classList.toggle("mic-note", needsEyes);
      box._micShown = text || "";

      clearTimeout(box._micNoteTimer);

      if (needsEyes) {
        box._micNoteTimer = setTimeout(() => box.classList.remove("mic-note"), 15000);
      }

      if (text) {
        inAppLanguage(text).then(done => {
          if (done && done !== text && box._micShown === text) core.setStatus(id, done + tail);
        });
      }
    };
  }

  /* ----- Backup microphone -----
     Many iPhones cannot use the browser's own speech engine (Dictation or Siri is off,
     or the language is missing, for example Kurdish). Then the app records a short voice
     message itself and the server writes down the words.

     The sound is recorded raw and saved as a small WAV file (16 kHz, one channel). Every
     server reads that. The phone's own recorder (MediaRecorder) is only the second choice:
     an iPhone makes MP4 files with it that are sometimes empty or cut into odd pieces,
     and then the server hears nothing. */

  const BACKUP_KEY = "tinvin_voice_backup2";
  const NO_WAV_KEY = "tinvin_voice_nowav2";          // this phone did not give any sound with the raw way
  const SILENT_KEY = "tinvin_voice_silent2";         // how many silent raw recordings in a row

  // problems of the browser's own engine that the backup microphone can solve
  const BACKUP_REASONS = new Set([
    "unsupported", "service-not-allowed", "not-allowed", "audio-capture",
    "network", "language-not-supported", "noStart"
  ]);

  // problems that belong to this phone (not to one language or one moment): remembered
  const REMEMBER_REASONS = new Set(["unsupported", "service-not-allowed", "not-allowed", "noStart"]);

  const recent = key => {
    try {
      const at = Number(localStorage.getItem(key)) || 0;
      return at > 0 && Date.now() - at < 7 * 864e5;
    } catch {
      return false;
    }
  };

  const remember = key => {
    try { localStorage.setItem(key, String(Date.now())); } catch {}
  };

  const forget = key => {
    try { localStorage.removeItem(key); } catch {}
  };

  const preferBackup = () => recent(BACKUP_KEY);
  const rememberBackup = () => remember(BACKUP_KEY);
  const forgetBackup = () => forget(BACKUP_KEY);

  const audioContextClass = () => window.AudioContext || window.webkitAudioContext || null;

  const isIPhone = () =>
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  // opened from the Home Screen (not in Safari)
  const isInstalledApp = () => {
    try {
      return navigator.standalone === true ||
        Boolean(window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
    } catch {
      return false;
    }
  };

  const canRecord = () =>
    Boolean(navigator.mediaDevices?.getUserMedia && (audioContextClass() || window.MediaRecorder));

  function pickRecorderType() {
    const wanted = isIPhone()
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

  // The server must answer within this time, or the microphone is free again
  const WRITE_TIMEOUT = 35000;

  async function transcribe(blob, options) {
    const audio = await blobToBase64(blob);
    const controller = new AbortController();
    let cancelled = false;
    let timedOut = false;

    writing = {
      cancel() {
        cancelled = true;
        controller.abort();
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, WRITE_TIMEOUT);

    try {
      let response;

      try {
        response = await fetch(core.API_BASE + "/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            audio,
            mimeType: blob.type || "audio/wav",
            language: options.lang || options.code || "",
            languageName: options.languageName || ""
          })
        });
      } catch {
        if (cancelled) throw Object.assign(new Error("cancelled"), { cancelled: true });
        throw voiceError(timedOut ? MIC_TEXT.slow : MIC_TEXT.network);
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

      return {
        text: String(data.text || "").trim(),
        engine: String(data.engine || ""),
        model: String(data.model || ""),
        note: String(data.note || "")
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /* ----- Recording: the raw sound, saved as WAV ----- */

  const WAV_RATE = 16000;

  // The sound system must be opened inside the tap: a phone refuses to start it later.
  function createContext() {
    const Context = audioContextClass();
    if (!Context) return null;

    try {
      const ctx = new Context();
      if (ctx.state === "suspended" && ctx.resume) ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  }

  const closeContext = ctx => {
    try {
      const done = ctx && ctx.close && ctx.close();
      if (done && done.catch) done.catch(() => {});
    } catch {}
  };

  function waitRunning(ctx, ms = 1200) {
    if (ctx.state === "running") return Promise.resolve();

    return Promise.race([
      Promise.resolve(ctx.resume && ctx.resume()).catch(() => {}),
      new Promise(resolve => setTimeout(resolve, ms))
    ]);
  }

  // The pieces of raw sound -> one WAV file (16 kHz, one channel, 16 bits)
  function buildWav(parts, total, rate, peak) {
    const all = new Float32Array(total);
    let at = 0;

    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }

    // fewer samples: the average of each small group (it also takes away some hiss)
    const step = rate / WAV_RATE;
    const count = Math.floor(all.length / step);
    const pcm = new Float32Array(count);

    if (step === 1) {
      pcm.set(all.subarray(0, count));
    } else {
      for (let i = 0; i < count; i++) {
        const from = Math.floor(i * step);
        const to = Math.max(from + 1, Math.min(all.length, Math.floor((i + 1) * step)));
        let sum = 0;

        for (let j = from; j < to; j++) sum += all[j];

        pcm[i] = sum / (to - from);
      }
    }

    // a quiet recording is made louder (up to 8 times) so that the server can hear it
    let top = 0;

    for (let i = 0; i < count; i++) {
      const v = pcm[i] < 0 ? -pcm[i] : pcm[i];
      if (v > top) top = v;
    }

    const gain = top > 0.004 && top < 0.7 ? Math.min(8, 0.7 / top) : 1;

    const buffer = new ArrayBuffer(44 + count * 2);
    const view = new DataView(buffer);

    const write = (offset, text) => {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };

    write(0, "RIFF");
    view.setUint32(4, 36 + count * 2, true);
    write(8, "WAVE");
    write(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);                 // PCM
    view.setUint16(22, 1, true);                 // one channel
    view.setUint32(24, WAV_RATE, true);
    view.setUint32(28, WAV_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, "data");
    view.setUint32(40, count * 2, true);

    for (let i = 0; i < count; i++) {
      const v = Math.max(-1, Math.min(1, pcm[i] * gain));
      view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    }

    return {
      kind: "wav",
      blob: new Blob([buffer], { type: "audio/wav" }),
      seconds: count / WAV_RATE,
      peak
    };
  }

  // First choice. Returns null when this phone cannot do it.
  function wavCapture(ctx, stream) {
    if (!ctx || ctx.state !== "running" || !ctx.createScriptProcessor) return null;

    let source;
    let node;
    let mute;

    try {
      source = ctx.createMediaStreamSource(stream);
      node = ctx.createScriptProcessor(4096, 1, 1);
      mute = ctx.createGain();
      mute.gain.value = 0;                       // the sound goes through, but is not played
    } catch {
      return null;
    }

    const parts = [];
    let total = 0;
    let peak = 0;
    let open = true;

    node.onaudioprocess = event => {
      if (!open) return;

      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);        // the browser uses its own buffer again

      copy.set(input);

      for (let i = 0; i < copy.length; i++) {
        const v = copy[i] < 0 ? -copy[i] : copy[i];
        if (v > peak) peak = v;
      }

      parts.push(copy);
      total += copy.length;
    };

    try {
      source.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
    } catch {
      return null;
    }

    return {
      kind: "wav",
      stop() {
        open = false;

        try { source.disconnect(); } catch {}
        try { node.disconnect(); } catch {}
        try { mute.disconnect(); } catch {}

        node.onaudioprocess = null;

        return Promise.resolve(buildWav(parts, total, ctx.sampleRate || 48000, peak));
      }
    };
  }

  // Second choice: the phone's own recorder
  function recorderCapture(stream) {
    if (!window.MediaRecorder) return null;

    const type = pickRecorderType();
    let recorder;

    try {
      recorder = type
        ? new window.MediaRecorder(stream, { mimeType: type })
        : new window.MediaRecorder(stream);
    } catch {
      return null;
    }

    const chunks = [];
    let startedAt = 0;
    let waiting = null;                    // settles the answer of stop()
    let guard = 0;

    recorder.ondataavailable = event => {
      if (event.data && event.data.size) chunks.push(event.data);
    };

    const result = () => ({
      kind: "recorder",
      blob: new Blob(chunks, { type: recorder.mimeType || type || "audio/mp4" }),
      seconds: startedAt ? (Date.now() - startedAt) / 1000 : 0,
      peak: undefined
    });

    const capture = {
      kind: "recorder",
      onerror: null,
      onended: null,

      start() {
        recorder.onerror = () => capture.onerror && capture.onerror();

        recorder.onstop = () => {
          if (waiting) waiting();
          else if (capture.onended) capture.onended();
        };

        recorder.start(1000);              // a piece every second (one big piece is what Safari gets wrong)
        startedAt = Date.now();
      },

      stop() {
        return new Promise(resolve => {
          let done = false;

          waiting = () => {
            if (done) return;
            done = true;
            clearTimeout(guard);
            resolve(result());
          };

          if (recorder.state === "inactive") {
            waiting();                       // it stopped by itself already
            return;
          }

          try { recorder.stop(); } catch {}

          // a phone that never says "stopped" must not keep the button on "listening" for ever
          guard = setTimeout(waiting, 4000);
        });
      }
    };

    return capture;
  }

  async function startBackup(options, reason) {
    backupStarting = true;

    try {
      await openBackup(options, reason);
    } finally {
      backupStarting = false;
    }
  }

  // A short line with the numbers of the recording. It stays small and is never translated,
  // so that a message like "Nothing heard" can be understood (and repaired) from a screenshot.
  function recordingInfo(result, answer) {
    const parts = [];

    if (result) {
      parts.push((result.seconds || 0).toFixed(1) + " s");
      if (result.blob) parts.push(Math.max(1, Math.round(result.blob.size / 1024)) + " KB");
      if (typeof result.peak === "number") parts.push("peak " + result.peak.toFixed(2));
      parts.push(result.kind);
    }

    if (answer && answer.engine) parts.push(answer.engine);
    if (answer && answer.note) parts.push(answer.note.slice(0, 90));

    return parts.length ? " [" + parts.join(" · ") + "]" : "";
  }

  async function openBackup(options, reason) {
    const { button, say, onText } = options;
    const tail = options.languageName ? " (" + options.languageName + ")" : "";

    // The sound system is opened here, inside the tap
    const ctx = recent(NO_WAV_KEY) ? null : createContext();
    let stream;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      closeContext(ctx);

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

    let capture = null;

    if (ctx) {
      await waitRunning(ctx);
      capture = wavCapture(ctx, stream);
    }

    if (!capture) {
      closeContext(ctx);
      capture = recorderCapture(stream);
    }

    if (!capture) {
      stream.getTracks().forEach(track => track.stop());
      say(MIC_TEXT.voiceFailed);
      return;
    }

    let cancelled = false;
    let finished = false;
    let stopping = false;
    let timer = 0;

    const release = () => {
      clearTimeout(timer);
      stream.getTracks().forEach(track => track.stop());
      closeContext(ctx);
      button.classList.remove("listening");
      backup = null;
    };

    // The recording is over: write the words down
    const finish = async result => {
      if (finished) return;
      finished = true;
      release();

      if (cancelled) {
        say("");
        return;
      }

      if (!result || !result.blob) {
        say(MIC_TEXT["no-speech"]);
        return;
      }

      // The raw way gave only silence: nothing is sent. Twice in a row: this phone gets the
      // other way (the phone's own recorder) from now on.
      if (result.kind === "wav") {
        if (result.peak < 0.002) {
          let times = 0;

          try { times = (Number(localStorage.getItem(SILENT_KEY)) || 0) + 1; } catch {}
          try { localStorage.setItem(SILENT_KEY, String(times)); } catch {}

          if (times >= 2) remember(NO_WAV_KEY);

          // no signal at all: the microphone is taken by something else (or covered / blocked)
          say(result.peak < 0.0005 ? MIC_TEXT["audio-capture"] : MIC_TEXT["no-speech"], recordingInfo(result));
          return;
        }

        forget(SILENT_KEY);
      }

      if (result.seconds < 0.4 || result.blob.size < 1500) {
        say(MIC_TEXT["no-speech"], recordingInfo(result));
        return;
      }

      backupBusy = true;
      say(MIC_TEXT.writing);

      try {
        const answer = await transcribe(result.blob, options);

        if (answer.text) {
          onText(answer.text);
          say("");
        } else {
          say(MIC_TEXT["no-speech"], recordingInfo(result, answer));
        }
      } catch (error) {
        say(error && error.cancelled ? "" : (error.userMessage || MIC_TEXT.voiceFailed));
      } finally {
        backupBusy = false;
        writing = null;
      }
    };

    const stopRecording = () => {
      if (stopping || finished) return;
      stopping = true;
      clearTimeout(timer);

      Promise.resolve()
        .then(() => capture.stop())
        .then(finish, () => finish(null));
    };

    capture.onerror = () => {
      if (finished) return;
      finished = true;
      release();
      say(MIC_TEXT.voiceFailed);
    };

    capture.onended = stopRecording;

    backup = {
      stop: stopRecording,

      cancel() {
        cancelled = true;
        stopRecording();
      }
    };

    try {
      if (capture.start) capture.start();
    } catch {
      finished = true;
      release();
      say(MIC_TEXT.voiceFailed);
      return;
    }

    button.classList.add("listening");
    say(MIC_TEXT.recording, tail);

    // never longer than 30 seconds
    timer = setTimeout(() => backup && backup.stop(), 30000);
  }

  // Lets go of everything: the engine, the recording and the writing down
  function cancelVoice() {
    if (engine) engine.reset("");
    if (backup) backup.cancel();
    if (writing) writing.cancel();
  }

  // leaving the app while listening: let go of the microphone
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;

    if (engine) engine.reset("");
    if (backup) backup.cancel();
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
    const tail = options.languageName ? " (" + options.languageName + ")" : "";

    // still opening the microphone (the permission question is on the screen)
    if (backupStarting) return;

    // a recording is being written down (it has its own time limit)
    if (backupBusy) {
      say(MIC_TEXT.writing);
      return;
    }

    // the backup microphone is recording: this tap finishes it
    if (backup) {
      backup.stop();
      return;
    }

    // the browser's own engine is listening: this tap finishes it
    if (engine) {
      engine.stopByUser();
      return;
    }

    // A language that only the server knows (for example Kurdish) needs the recording
    if (options.backupOnly && !canRecord()) {
      say("Voice input does not support " + (options.languageName || "this language") +
        " on this phone yet. Choose another " + (options.chooseWord || "language") + ", or type.");
      return;
    }

    // This phone (or this language) is known not to work with the browser's own engine.
    // An iPhone's own engine is only trusted for English, in Safari (for other languages it
    // often hears nothing without any error, and an app from the Home Screen does not get the
    // engine at all): there the server writes the words down.
    const phoneNeedsServer = isIPhone() && (isInstalledApp() || !/^en(-|$)/i.test(lang || ""));

    if ((options.backupOnly || preferBackup() || phoneNeedsServer) && canRecord()) {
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

    let started = false;
    let gotText = false;
    let settled = false;
    let hint = 0;
    let stopGuard = 0;
    let longest = 0;

    const finish = () => {
      clearTimeout(hint);
      clearTimeout(stopGuard);
      clearTimeout(longest);
      button.classList.remove("listening");
      if (engine && engine.recognition === recognition) engine = null;
    };

    // the engine could not do it: use the backup microphone, or say why
    const fail = reason => {
      if (settled) return;
      settled = true;
      finish();
      manualStop = false;
      fallbackOrSay(options, reason);
    };

    // Ends everything at once. (A phone whose engine died quietly never says "ended";
    // without this the button would stay on "listening" until the page is reloaded.)
    const end = message => {
      if (settled) return;
      settled = true;

      try {
        recognition.abort();
      } catch {}

      finish();
      manualStop = false;
      say(message);
    };

    engine = {
      recognition,

      // this tap finishes it: the words come in a moment
      stopByUser() {
        manualStop = true;

        try {
          recognition.stop();
        } catch {}

        clearTimeout(stopGuard);
        stopGuard = setTimeout(() => end(gotText ? "" : MIC_TEXT["no-speech"]), 5000);
      },

      reset(message) {
        end(message || "");
      }
    };

    // If nothing happens for a while the phone is probably not letting the engine start.
    // (Someone who is still answering the permission question has had 15 seconds.)
    hint = setTimeout(() => {
      if (started || settled || !engine || engine.recognition !== recognition) return;

      fail("noStart");

      try {
        recognition.abort();
      } catch {}
    }, 15000);

    recognition.onstart = () => {
      started = true;
      clearTimeout(hint);
      button.classList.add("listening");
      say(MIC_TEXT.listening, tail);

      // nobody talks for a whole minute: finish
      longest = setTimeout(() => {
        if (!settled && engine && engine.recognition === recognition) engine.stopByUser();
      }, 60000);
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
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    };
  }

  /* ----- Languages -----
     The browser's own engine knows these (name -> code). It does not know Kurdish:
     such languages go to the server, which writes the words down (see above). */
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

  // name -> short language code (the same names and codes as the app uses for its own language)
  const shortCodes = {
    "English": "en", "Sorani Kurdish": "ckb", "Kurmanji Kurdish": "kmr",
    "Arabic": "ar", "Persian": "fa", "Turkish": "tr", "Spanish": "es", "French": "fr",
    "German": "de", "Italian": "it", "Portuguese": "pt", "Brazilian Portuguese": "pt-BR",
    "Russian": "ru", "Ukrainian": "uk", "Polish": "pl", "Dutch": "nl", "Swedish": "sv",
    "Norwegian": "no", "Danish": "da", "Finnish": "fi", "Greek": "el", "Romanian": "ro",
    "Hungarian": "hu", "Czech": "cs", "Slovak": "sk", "Bulgarian": "bg", "Serbian": "sr",
    "Croatian": "hr", "Bosnian": "bs", "Albanian": "sq", "Macedonian": "mk",
    "Armenian": "hy", "Georgian": "ka", "Azerbaijani": "az", "Kazakh": "kk",
    "Uzbek": "uz", "Turkmen": "tk", "Pashto": "ps", "Urdu": "ur", "Hindi": "hi",
    "Bengali": "bn", "Punjabi": "pa", "Gujarati": "gu", "Marathi": "mr", "Tamil": "ta",
    "Telugu": "te", "Malayalam": "ml", "Kannada": "kn", "Thai": "th", "Vietnamese": "vi",
    "Indonesian": "id", "Malay": "ms", "Filipino": "fil", "Chinese Simplified": "zh-CN",
    "Chinese Traditional": "zh-TW", "Japanese": "ja", "Korean": "ko", "Swahili": "sw",
    "Amharic": "am", "Somali": "so", "Hausa": "ha", "Yoruba": "yo", "Zulu": "zu",
    "Afrikaans": "af", "Nepali": "ne", "Sinhala": "si", "Khmer": "km", "Lao": "lo",
    "Mongolian": "mn", "Burmese": "my"
  };

  // What the microphone needs to know about a language that has this name
  function voiceTarget(name) {
    const lang = translateLangs[name] || "";

    return {
      languageName: name,
      lang,
      code: shortCodes[name] || "",
      backupOnly: !lang
    };
  }

  /* The language a person speaks is not always the language of the app (for example the app
     is in English and the person speaks Kurdish). Home and AI Chat use the language that was
     chosen in the small box above the typing box. Until one is chosen, the language of the app. */
  const VOICE_LANG_KEY = "tinvin_voice_lang";

  function appLanguage() {
    const name = appLanguageName();
    if (shortCodes[name]) return name;

    const code = String(document.documentElement.lang || "en").toLowerCase();
    const same = candidate => Object.keys(shortCodes).find(key => shortCodes[key].toLowerCase() === candidate);

    return same(code) || same(code.split("-")[0]) || "English";
  }

  function chosenVoiceLanguage() {
    try {
      const name = localStorage.getItem(VOICE_LANG_KEY) || "";
      return shortCodes[name] ? name : "";
    } catch {
      return "";
    }
  }

  const voiceLanguageName = () => chosenVoiceLanguage() || appLanguage();

  /* Home mic */
  $("homeMicBtn")?.addEventListener("click", () => {
    startListening({
      button: $("homeMicBtn"),
      ...voiceTarget(voiceLanguageName()),
      chooseWord: "voice language (in AI Chat)",
      say: statusSay("homeStatus"),
      onText: appendTo("homeInput")
    });
  });

  /* AI Chat: the small box with the voice language, above the typing box */
  function refreshVoiceRow() {
    const select = $("chatVoiceLang");
    if (select) select.value = voiceLanguageName();
  }

  function addVoiceRow() {
    const layout = document.querySelector("#chatPage .chat-layout");
    const composer = layout && layout.querySelector(".chat-compose");

    if (!layout || !composer) return false;
    if (layout.querySelector(".voice-row")) return true;

    const row = document.createElement("div");
    row.className = "voice-row";

    const label = document.createElement("label");
    label.className = "voice-lang";

    const select = document.createElement("select");
    select.id = "chatVoiceLang";
    select.className = "voice-select";
    select.title = "Voice language";
    select.setAttribute("aria-label", "Voice language");

    (core.languages || Object.keys(shortCodes)).forEach(name => {
      select.appendChild(new Option(name, name));
    });

    select.value = voiceLanguageName();

    select.addEventListener("change", () => {
      try {
        localStorage.setItem(VOICE_LANG_KEY, select.value);
      } catch {}

      // a recording in the old language is not wanted any more
      cancelVoice();
    });

    label.appendChild(select);
    row.appendChild(label);
    layout.insertBefore(row, layout.querySelector("#chatAttachmentPreview") || composer);

    return true;
  }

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
      refreshVoiceRow();

      startListening({
        button: mic,
        ...voiceTarget(voiceLanguageName()),
        chooseWord: "voice language",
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
      const source = $("translatorSourceLang")?.value || "English";
      const write = appendTo("translatorInput");

      window.TinVinSpeak?.quiet?.();

      // A language the browser's own engine does not know (for example Kurdish):
      // the backup microphone records it and the server writes it down.
      startListening({
        button: mic,
        // "Detect language": the recording goes to the server, which finds out the language
        ...(source === "Auto Detect"
          ? { languageName: "", lang: "", code: "", backupOnly: true }
          : voiceTarget(source)),
        chooseWord: "source language",
        say: statusSay("translatorStatus"),
        // Spoken words are translated at once and the translation is read aloud.
        // (A moment later, so that the microphone's own message is cleared first.)
        onText: text => {
          write(text);
          setTimeout(() => window.TinVinTools?.translator?.run({ speak: true }), 0);
        }
      });
    });

    return true;
  }

  /* The pages build their boxes a moment after the app starts (and may build them again):
     whenever something changes in them, make sure the microphones are there. */
  function ensureMics() {
    addVoiceRow();
    addChatMic();
    addTranslatorMic();
  }

  ensureMics();

  const micWatcher = new MutationObserver(ensureMics);

  ["chatPage", "translatorPage"].forEach(id => {
    const panel = $(id);
    if (panel) micWatcher.observe(panel, { childList: true, subtree: true });
  });

  // the voice language follows the language of the app until one is chosen
  const chatPanel = $("chatPage");

  if (chatPanel) {
    new MutationObserver(refreshVoiceRow)
      .observe(chatPanel, { attributes: true, attributeFilter: ["hidden"] });
  }

  /* Start on Home */
  showHome();
})();
