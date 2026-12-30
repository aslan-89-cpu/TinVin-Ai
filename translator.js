/* TinVin AI - Chat Style Translator
   Text Translation (streaming), Multilingual Image OCR and Translated Image Creation
   Automatic Source Language Detection
   Improved Mobile Image Translate Viewer
*/

(() => {
  "use strict";

  const core = window.TinVinCore;

  if (!core) {
    console.error("TinVinCore is not loaded.");
    return;
  }

  const { $, postJSON, setLastOutput, languages, API_BASE } = core;

  let busy = false;
  let lastTranslation = "";
  let selectedImage = null;

  const API_PATH = "/api/ai";
  const IMAGE_PATH = "/api/image";
  const MAX_IMAGE_SIZE = 8 * 1024 * 1024;

  // Shown when the daily limit is reached (translated into the user's language)
  const LIMIT_MESSAGE =
    "You have reached today's limit. Upgrade to Premium for more messages.";

  // Shown when a Free user uses an image feature
  const IMAGE_PLAN_MESSAGE =
    "Images are available in the Premium and Pro plans. Sign in or upgrade to use them.";

  // Premium and Pro get new points every 8 hours. {time} is when they come back.
  // Shown when the points of this period are used up (or not enough for an image)
  const WINDOW_MESSAGE =
    "You have used all your points for now. They come back at {time}.";

  const WINDOW_IMAGE_MESSAGE =
    "You do not have enough points left for an image. They come back at {time}.";

  // Shown when a Premium or Pro person has used all of today's messages
  const DAY_LIMIT_MESSAGE =
    "You have reached today's message limit. It starts again at {time}.";

  // A time like "11:00 AM" on the person's own clock ("" if it is not a time)
  function clockText(iso) {
    if (!iso) return "";

    const date = new Date(iso);

    return Number.isNaN(date.getTime())
      ? ""
      : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  // Translates a message that has {time} in it, then puts the time in
  async function sayWithTime(text, iso) {
    const time = clockText(iso);
    let out = text;

    try {
      out = (await window.TinVinI18n?.t?.(text)) ?? text;
    } catch {
      out = text;
    }

    if (out.includes("{time}")) return out.split("{time}").join(time);

    // the translation lost the place for the time: add it at the end
    return out + " (" + time + ")";
  }

  // The message for a "limit_reached" answer of a Premium or Pro person, or ""
  // when the older message (and the Premium page) is the right thing to show
  async function paidLimitMessage(error) {
    const data = error?.data || {};

    if (!clockText(data.resetsAt)) return "";

    if (data.reason === "window") {
      return sayWithTime(
        data.needed > 1 ? WINDOW_IMAGE_MESSAGE : WINDOW_MESSAGE,
        data.resetsAt
      );
    }

    if (!data.reason && (data.plan === "premium" || data.plan === "pro")) {
      return sayWithTime(DAY_LIMIT_MESSAGE, data.resetsAt);
    }

    return "";
  }

  function getElement(id) {
    return typeof $ === "function" ? $(id) : document.getElementById(id);
  }

  function injectImageStyles() {
    if (document.getElementById("tinvin-image-translate-css")) return;

    const style = document.createElement("style");
    style.id = "tinvin-image-translate-css";

    style.textContent = `
      .translator-image-tools {
        display:flex;
        align-items:center;
        flex-wrap:wrap;
        gap:7px;
        width:100%;
        box-sizing:border-box;
      }

      .translator-image-tools > button {
        display:inline-flex;
        align-items:center;
        justify-content:center;
        min-height:36px;
        min-width:0;
        padding:7px 12px;
        border-radius:10px;
        font-size:13px;
        white-space:nowrap;
        flex:0 0 auto;
      }

      .translator-image-preview {
        display:flex;
        flex-wrap:wrap;
        align-items:center;
        gap:9px;
        width:100%;
        margin-top:9px;
        min-width:0;
      }

      .translator-uploaded-image {
        display:block;
        width:auto;
        max-width:100%;
        max-height:180px;
        object-fit:contain;
        border-radius:12px;
      }

      .translator-image-result {
        display:block;
        width:100%;
        max-width:100%;
        box-sizing:border-box;
        margin-top:12px;
        padding:9px;
        border:1px solid rgba(81,184,255,.25);
        border-radius:15px;
        background:rgba(8,15,30,.55);
        overflow:hidden;
      }

      .translator-image-toolbar {
        display:flex;
        align-items:center;
        justify-content:flex-start;
        flex-wrap:wrap;
        gap:7px;
        margin-bottom:10px;
      }

      .translator-image-toolbar button {
        min-width:38px;
        min-height:36px;
        padding:6px 11px;
        border-radius:9px;
        cursor:pointer;
      }

      .translator-image-viewport {
        width:100%;
        max-height:65vh;
        min-height:80px;
        overflow:auto;
        display:flex;
        justify-content:center;
        align-items:flex-start;
        border-radius:11px;
        background:rgba(0,0,0,.16);
      }

      .translator-image-viewport img {
        display:block;
        width:auto;
        height:auto;
        max-width:100%;
        max-height:60vh;
        object-fit:contain;
        transform-origin:top center;
        transition:transform .15s ease;
      }

      .translator-image-status {
        margin:8px 0;
        overflow-wrap:anywhere;
        font-size:13px;
      }

      .translator-conversation {
        width:100%;
        min-width:0;
        box-sizing:border-box;
      }

      .translator-conversation img {
        max-width:100%;
      }

      @media(max-width:600px) {
        .translator-image-tools {
          gap:6px;
        }

        .translator-image-tools > button {
          min-height:34px;
          padding:6px 9px;
          font-size:12px;
        }

        .translator-uploaded-image {
          max-height:145px;
        }

        .translator-image-result {
          padding:7px;
        }

        .translator-image-viewport {
          max-height:55vh;
        }

        .translator-image-viewport img {
          max-height:52vh;
        }
      }
    `;

    document.head.appendChild(style);
  }

  function extractTranslation(result) {
    if (!result) return "";

    if (typeof result === "string") return result.trim();

    if (Array.isArray(result)) {
      return result.map(extractTranslation).filter(Boolean).join("\n");
    }

    if (typeof result === "object") {
      const fields = [
        "text",
        "output",
        "translation",
        "translatedText",
        "response",
        "answer",
        "content",
        "result"
      ];

      for (const field of fields) {
        const value = result[field];

        if (typeof value === "string" && value.trim()) {
          return value.trim();
        }

        if (value && typeof value === "object") {
          const extracted = extractTranslation(value);
          if (extracted) return extracted;
        }
      }

      const choice = result.choices?.[0]?.message?.content;

      if (typeof choice === "string") return choice.trim();

      if (Array.isArray(choice)) {
        return choice.map(part => part?.text || "").join("\n").trim();
      }

      const parts = result.candidates?.[0]?.content?.parts;

      if (Array.isArray(parts)) {
        return parts.map(part => part?.text || "").join("\n").trim();
      }

      if (result.data) return extractTranslation(result.data);
    }

    return "";
  }

  function showStatus(message) {
    const status = getElement("translatorStatus");
    if (status) status.textContent = message || "";
  }

  const AUTO = "Auto Detect";

  // The ⇄ button: the two languages change places
  function setUpSwap() {
    const source = getElement("translatorSourceLang");
    const target = getElement("translatorTargetLang");
    const swap = getElement("translatorSwapBtn");

    if (!source || !target || !swap || swap.dataset.translatorReady === "true") return;
    swap.dataset.translatorReady = "true";

    // there is nothing to swap while the first language is "Detect language"
    const refresh = () => {
      swap.disabled = source.value === AUTO;
      swap.style.opacity = swap.disabled ? ".35" : "1";
      swap.style.cursor = swap.disabled ? "default" : "pointer";
    };

    swap.addEventListener("click", () => {
      if (source.value === AUTO) return;

      const first = source.value;
      source.value = target.value;
      target.value = first;
      source.dispatchEvent(new Event("change", { bubbles: true }));
      target.dispatchEvent(new Event("change", { bubbles: true }));
    });

    source.addEventListener("change", refresh);
    refresh();
  }

  function fillLanguages(select, selected) {
    if (!select) return;

    const available = Array.isArray(languages) ? languages : [];

    if (!available.length) {
      console.error("Translator language list is empty.");
      return;
    }

    select.replaceChildren();

    // Only the language you write or speak can be left to the AI to find out
    if (select.id === "translatorSourceLang") {
      const auto = document.createElement("option");
      auto.value = AUTO;
      auto.textContent = "Detect language";
      select.appendChild(auto);
    }

    available.forEach(language => {
      const option = document.createElement("option");
      option.value = language;
      option.textContent = language;
      select.appendChild(option);
    });

    select.value = selected;

    if (!select.value && select.options.length) {
      select.selectedIndex = 0;
    }
  }

  function setBusy(value, buttonText) {
    busy = value;

    const button = getElement("translatorRunBtn");

    if (button) {
      button.disabled = value;
      button.textContent = value ? buttonText || "Processing..." : "Send ↑";
    }

    const imageButton = getElement("translatorImageButton");
    if (imageButton) imageButton.disabled = value;
  }

  function createMessage(text, className, labelText) {
    const message = document.createElement("div");
    message.className = "translator-message " + className;

    const label = document.createElement("div");
    label.className = "translator-message-label";
    label.textContent = labelText;

    const content = document.createElement("div");
    content.className = "translator-message-content";
    content.textContent = text || "";
    content.dir = "auto";

    message.append(label, content);

    return { message, content };
  }

  async function copyText(text, statusElement) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        if (statusElement) statusElement.textContent = "Copied to clipboard.";
        return;
      }

      throw new Error("Clipboard unavailable");

    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.left = "-9999px";

      document.body.appendChild(area);
      area.select();

      let copied = false;

      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      }

      area.remove();

      if (statusElement) {
        statusElement.textContent = copied ? "Copied to clipboard." : "Copy failed.";
      }
    }
  }

  function addImageElement(container, src, className) {
    if (!container || !src) return null;

    const image = document.createElement("img");
    image.src = src;
    image.alt = "TinVin AI image";
    image.className = className || "translator-result-image";
    image.loading = "lazy";

    container.appendChild(image);

    return image;
  }

  function getImageSource(result) {
    if (!result) return "";

    const raw =
      result.image ||
      result.imageUrl ||
      result.image_url ||
      result.url ||
      result.base64 ||
      "";

    if (typeof raw !== "string" || !raw.trim()) return "";

    const value = raw.trim();

    if (
      value.startsWith("data:image/") ||
      value.startsWith("https://") ||
      value.startsWith("http://")
    ) {
      return value;
    }

    return `data:${result.mimeType || "image/png"};base64,${value}`;
  }

  function createImageControls() {
    const input = getElement("translatorInput");

    if (!input || input.dataset.imageControlsReady === "true") return;

    input.dataset.imageControlsReady = "true";

    const wrapper = document.createElement("div");
    wrapper.className = "translator-image-tools";
    wrapper.id = "translatorImageTools";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/png,image/jpeg,image/webp";
    fileInput.hidden = true;
    fileInput.id = "translatorImageInput";

    const cameraInput = document.createElement("input");
    cameraInput.type = "file";
    cameraInput.accept = "image/*";
    cameraInput.setAttribute("capture", "environment");
    cameraInput.hidden = true;

    const attachButton = document.createElement("button");
    attachButton.type = "button";
    attachButton.className = "secondary-btn";
    attachButton.textContent = "📎 Attach image";

    const cameraButton = document.createElement("button");
    cameraButton.type = "button";
    cameraButton.className = "secondary-btn";
    cameraButton.textContent = "📷 Camera";

    const preview = document.createElement("div");
    preview.className = "translator-image-preview";
    preview.id = "translatorImagePreview";

    wrapper.append(
      attachButton,
      cameraButton,
      fileInput,
      cameraInput,
      preview
    );

    input.parentElement?.insertBefore(wrapper, input);

    attachButton.addEventListener("click", () => fileInput.click());
    cameraButton.addEventListener("click", () => cameraInput.click());

    fileInput.addEventListener("change", () => {
      selectImage(fileInput.files?.[0]);
      fileInput.value = "";
    });

    cameraInput.addEventListener("change", () => {
      selectImage(cameraInput.files?.[0]);
      cameraInput.value = "";
    });
  }

  function selectImage(file) {
    if (!file) return;

    const allowed = ["image/png", "image/jpeg", "image/webp"];

    if (!allowed.includes(file.type)) {
      showStatus("Please select a PNG, JPG or WebP image.");
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      showStatus("Image must be smaller than 8 MB.");
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      selectedImage = {
        name: file.name,
        type: file.type,
        data: reader.result
      };

      renderImagePreview();
      showStatus("Image attached. Ready to translate.");
    };

    reader.onerror = () => showStatus("Could not read the selected image.");

    reader.readAsDataURL(file);
  }

  function renderImagePreview() {
    const preview = getElement("translatorImagePreview");
    if (!preview) return;

    preview.replaceChildren();
    if (!selectedImage) return;

    const image = document.createElement("img");
    image.src = selectedImage.data;
    image.alt = "Selected image";
    image.className = "translator-uploaded-image";

    const name = document.createElement("span");
    name.textContent = selectedImage.name;
    name.style.overflowWrap = "anywhere";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.title = "Remove image";

    remove.addEventListener("click", () => {
      selectedImage = null;
      renderImagePreview();
      showStatus("");
    });

    preview.append(image, name, remove);
  }

  function renderTranslatedImage(container, src) {
    container.replaceChildren();
    container.classList.add("translator-image-result");

    const toolbar = document.createElement("div");
    toolbar.className = "translator-image-toolbar";

    const minus = document.createElement("button");
    minus.type = "button";
    minus.className = "secondary-btn";
    minus.textContent = "−";

    const zoomLabel = document.createElement("span");
    zoomLabel.textContent = "100%";
    zoomLabel.setAttribute("aria-live", "polite");

    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "secondary-btn";
    plus.textContent = "+";

    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "secondary-btn";
    reset.textContent = "Reset";

    const viewport = document.createElement("div");
    viewport.className = "translator-image-viewport";

    const image = document.createElement("img");
    image.src = src;
    image.alt = "Translated image";
    image.loading = "lazy";

    let zoom = 1;

    function updateZoom() {
      zoom = Math.max(0.5, Math.min(3, zoom));
      image.style.transform = `scale(${zoom})`;
      zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    }

    minus.addEventListener("click", () => {
      zoom -= 0.2;
      updateZoom();
    });

    plus.addEventListener("click", () => {
      zoom += 0.2;
      updateZoom();
    });

    reset.addEventListener("click", () => {
      zoom = 1;
      updateZoom();
      viewport.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    });

    toolbar.append(minus, zoomLabel, plus, reset);
    viewport.appendChild(image);
    container.append(toolbar, viewport);
  }

  // Adds one translation to the screen.
  // Returns { setText } so streaming can keep updating the text.
  function addTranslation(message, translated, source, target, imageAttachment = null) {
    const history = getElement("translatorHistory");

    if (!history) {
      throw new Error("Translator history container is missing from index.html.");
    }

    const conversation = document.createElement("div");
    conversation.className = "translator-conversation";

    const user = createMessage(
      message || "Image text translation",
      "translator-user-message",
      "You · " + (source === AUTO ? "Detect language" : source)
    );

    if (imageAttachment) {
      addImageElement(user.message, imageAttachment.data, "translator-uploaded-image");
    }

    const ai = createMessage(
      translated,
      "translator-ai-message",
      "🌍 Translation · " + target
    );

    const actions = document.createElement("div");
    actions.className = "translator-result-actions";

    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "secondary-btn";
    copyButton.textContent = "Copy";

    const copyStatus = document.createElement("span");
    copyStatus.className = "translator-copy-status";
    copyStatus.setAttribute("role", "status");

    // Copies whatever text is on screen right now
    copyButton.addEventListener("click", () => {
      copyText(ai.content.textContent, copyStatus);
    });

    actions.append(copyButton, copyStatus);

    // Speaker button: reads the translation in the target language (speak.js)
    const speakButton = window.TinVinSpeak?.attach(actions, () => ai.content.textContent, () => target);
    ai.message.appendChild(actions);

    conversation.append(user.message, ai.message);

    if (imageAttachment) {
      const createImageButton = document.createElement("button");
      createImageButton.type = "button";
      createImageButton.className = "secondary-btn";
      createImageButton.textContent = "🖼️ Create translated image";

      const imageStatus = document.createElement("div");
      imageStatus.className = "translator-image-status";

      const imageResult = document.createElement("div");
      imageResult.className = "translator-image-result";

      createImageButton.addEventListener("click", () => {
        createTranslatedImage(
          imageAttachment,
          "Auto Detect",
          target,
          imageResult,
          imageStatus,
          createImageButton
        );
      });

      conversation.append(createImageButton, imageStatus, imageResult);
    }

    history.appendChild(conversation);

    requestAnimationFrame(() => {
      conversation.scrollIntoView({ behavior: "smooth", block: "end" });
    });

    return {
      speakButton,
      setText(text) {
        ai.content.textContent = text;
        history.scrollTop = history.scrollHeight;
      }
    };
  }

  async function createTranslatedImage(
    attachment,
    sourceLanguage,
    targetLanguage,
    resultContainer,
    statusElement,
    button
  ) {
    if (busy) return;

    setBusy(true, "Creating image...");
    button.disabled = true;
    button.textContent = "Creating translated image...";

    if (statusElement) {
      statusElement.textContent = "Detecting image language and translating...";
    }

    try {
      const result = await postJSON(IMAGE_PATH, {
        mode: "translate",
        sourceLanguage: "Auto Detect",
        targetLanguage,
        attachments: [attachment]
      });

      const image = getImageSource(result);

      if (!image) {
        throw new Error("The server did not return the translated image.");
      }

      renderTranslatedImage(resultContainer, image);

      if (statusElement) {
        statusElement.textContent = "Translated image created.";
      }

      button.textContent = "Create again";

    } catch (error) {
      console.error("Translated image creation failed:", error);

      if (statusElement) {
        const paidText = error.message === "limit_reached"
          ? await paidLimitMessage(error)
          : "";

        if (paidText) {
          statusElement.textContent = paidText;
        } else if (error.message === "limit_reached") {
          statusElement.textContent = await (
            window.TinVinI18n?.t?.(LIMIT_MESSAGE) ?? LIMIT_MESSAGE
          );
          window.TinVinPremium?.open?.();
        } else if (error.message === "images_for_paid_plans") {
          statusElement.textContent = await (
            window.TinVinI18n?.t?.(IMAGE_PLAN_MESSAGE) ?? IMAGE_PLAN_MESSAGE
          );
          window.TinVinPremium?.open?.();
        } else {
          statusElement.textContent =
            "Image creation failed: " + (error.message || "Please try again.");
        }
      }

      button.textContent = "Try again";

    } finally {
      button.disabled = false;
      setBusy(false);
    }
  }

  /* Streaming translation.
     The server sends the translation word by word; onText gets the full
     text so far each time. If the server answers with normal JSON instead
     (fallback, or an error), that is handled too. */
  async function streamTranslation(payload, onText) {
    const response = await fetch(API_BASE + API_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const type = response.headers.get("content-type") || "";

    if (type.includes("application/json")) {
      let data;

      try {
        data = await response.json();
      } catch {
        throw new Error("The server returned an unreadable response.");
      }

      if (!response.ok || data.ok === false) {
        const failure = new Error(
          data.error ||
          data.message ||
          ("Request failed (" + response.status + ")")
        );

        // the whole answer of the server, for example when the points come back
        failure.data = data;
        failure.status = response.status;

        throw failure;
      }

      const text = extractTranslation(data);

      if (!text) {
        throw new Error("The AI server returned an empty translation.");
      }

      onText(text);
      return text;
    }

    if (!response.ok || !response.body) {
      throw new Error("Request failed (" + response.status + ")");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let full = "";

    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      full += decoder.decode(value, { stream: true });
      onText(full);
    }

    full += decoder.decode();
    full = full.trim();

    if (!full) {
      throw new Error("The AI server returned an empty translation.");
    }

    onText(full);
    return full;
  }

  // options.speak: the text came from the microphone, so the translation is read aloud
  async function run(options) {
    if (busy) return;

    const speakAfter = options?.speak === true;
    let view = null;

    const input = getElement("translatorInput");
    const runButton = getElement("translatorRunBtn");

    if (!input || !runButton) {
      console.error("Translator input or Send button is missing.");
      return;
    }

    const message = input.value.trim();

    const selectedSourceLanguage =
      getElement("translatorSourceLang")?.value || "English";

    const targetLanguage =
      getElement("translatorTargetLang")?.value || "Sorani Kurdish";

    const imageAttachment = selectedImage ? { ...selectedImage } : null;

    // For images, detect the actual source language automatically.
    // For normal text, use the language selected by the user.
    const sourceLanguage = imageAttachment
      ? "Auto Detect"
      : selectedSourceLanguage;

    if (!message && !imageAttachment) {
      showStatus("Enter text or attach an image to translate.");
      input.focus();
      return;
    }

    // Same-language validation applies only to text translation.
    // An image's source language is detected automatically.
    if (!imageAttachment && sourceLanguage === targetLanguage) {
      showStatus("Please choose two different languages.");
      return;
    }

    if (!getElement("translatorHistory")) {
      showStatus("Translation history is missing. Check index.html.");
      return;
    }

    setBusy(true, "Translating...");
    showStatus(
      imageAttachment
        ? "Detecting image language and translating..."
        : "Translating..."
    );

    try {
      let translated = "";

      if (imageAttachment) {
        // Image: one answer at the end (no streaming)
        if (typeof postJSON !== "function") {
          throw new Error("TinVin AI connection function is not available.");
        }

        // Give the AI explicit multilingual OCR instructions.
        // Do not assume that the image contains English text.
        const imagePrompt = [
          "You are a multilingual OCR and translation expert.",
          "Examine the attached image carefully.",
          "Read and extract ALL visible text from the image.",
          "Automatically identify the actual source language and writing system.",
          "Do NOT assume that the source language is English.",
          "Support any language, alphabet, script, and direction of writing.",
          "This includes Kurdish Sorani, Kurdish Kurmanji, Arabic, Persian, Turkish, English, German, Korean, Japanese, Chinese, French, Spanish, and other languages.",
          `Translate all detected text into ${targetLanguage}.`,
          "Preserve the original meaning, names, numbers, dates, and formatting as accurately as possible.",
          "Do not skip text just because it is written in a non-Latin script.",
          "Return the translated text only, without unnecessary explanations.",
          message
            ? `Additional user instruction: ${message}`
            : "Translate all readable text in the image."
        ].join("\n");

        const result = await postJSON(API_PATH, {
          tool: "translator",
          message: imagePrompt,
          sourceLanguage,
          targetLanguage,
          attachments: [imageAttachment]
        });

        translated = extractTranslation(result);

        if (!translated) {
          throw new Error("The AI server returned an empty translation.");
        }

        view = addTranslation(
          message || "Read and translate image text",
          translated,
          sourceLanguage,
          targetLanguage,
          imageAttachment
        );

      } else {
        // Text: the translation appears word by word
        translated = await streamTranslation(
          {
            tool: "translator",
            message,
            sourceLanguage,
            targetLanguage,
            attachments: [],
            stream: true
          },
          text => {
            if (!view) {
              view = addTranslation(
                message,
                text,
                sourceLanguage,
                targetLanguage,
                null
              );
              showStatus("");
            } else {
              view.setText(text);
            }
          }
        );
      }

      lastTranslation = translated;

      if (typeof setLastOutput === "function") {
        setLastOutput(translated);
      }

      input.value = "";
      selectedImage = null;

      renderImagePreview();
      showStatus("");

      if (speakAfter) {
        view?.speakButton?.click();
      } else {
        input.focus();
      }

    } catch (error) {
      console.error("TinVin Translator error:", error);

      if (error?.message === "limit_reached") {
        // Premium or Pro: say when the points (or the messages) come back
        const paidText = await paidLimitMessage(error);

        if (paidText) {
          showStatus(paidText);
        } else {
          const limitText = await (
            window.TinVinI18n?.t?.(LIMIT_MESSAGE) ?? LIMIT_MESSAGE
          );

          showStatus(limitText);
          window.TinVinPremium?.open?.();
        }
      } else if (error?.message === "images_for_paid_plans") {
        const imageText = await (
          window.TinVinI18n?.t?.(IMAGE_PLAN_MESSAGE) ?? IMAGE_PLAN_MESSAGE
        );

        showStatus(imageText);
        window.TinVinPremium?.open?.();
      } else {
        showStatus("Translation failed: " + (error?.message || "Please try again."));
      }

    } finally {
      setBusy(false);
    }
  }

  function clearTranslator() {
    if (busy) return;

    const input = getElement("translatorInput");
    const history = getElement("translatorHistory");

    if (input) input.value = "";
    if (history) history.replaceChildren();

    selectedImage = null;
    lastTranslation = "";

    renderImagePreview();

    if (typeof setLastOutput === "function") {
      setLastOutput("");
    }

    showStatus("");

    const oldStatus = getElement("translatorResultStatus");
    if (oldStatus) oldStatus.textContent = "";

    input?.focus();
  }

  function initialize() {
    injectImageStyles();

    const input = getElement("translatorInput");
    const sendButton = getElement("translatorRunBtn");
    const clearButton = getElement("translatorClearBtn");
    const history = getElement("translatorHistory");

    if (!input || !sendButton || !clearButton || !history) {
      console.error("Translator HTML elements are missing.", {
        input: !!input,
        sendButton: !!sendButton,
        clearButton: !!clearButton,
        history: !!history
      });
      return;
    }

    fillLanguages(getElement("translatorSourceLang"), "English");
    fillLanguages(getElement("translatorTargetLang"), "Sorani Kurdish");
    setUpSwap();

    createImageControls();

    if (sendButton.dataset.translatorReady !== "true") {
      sendButton.dataset.translatorReady = "true";
      sendButton.addEventListener("click", run);
    }

    if (clearButton.dataset.translatorReady !== "true") {
      clearButton.dataset.translatorReady = "true";
      clearButton.addEventListener("click", clearTranslator);
    }

    if (input.dataset.translatorReady !== "true") {
      input.dataset.translatorReady = "true";

      input.addEventListener("keydown", event => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          run();
        }
      });
    }

    window.TinVinTools = window.TinVinTools || {};

    window.TinVinTools.translator = {
      run,
      clear: clearTranslator
    };

    console.log("TinVin AI Translator initialized.");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }

})();
