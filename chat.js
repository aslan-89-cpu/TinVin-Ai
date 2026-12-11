/* TinVin AI - Chat, Vision, Image Generation and Editing
   + Multi-Model Hub, Fullscreen Chat & Back Button
   + code blocks with a Copy button */

(() => {
  "use strict";

  const MODEL_CATEGORIES = [
    {
      title: "Official bots",
      models: [
        { id: "assistant", name: "Assistant", icon: "💬", bg: "linear-gradient(135deg, #6366f1, #4f46e5)" },
        { id: "gpt-6.2-astra", name: "GPT-6.2-Astra", icon: "✳", bg: "linear-gradient(135deg, #1b2234, #090d16)" },
        { id: "claude-opus-5.5", name: "Claude-Opus-5.5", icon: "✺", bg: "linear-gradient(135deg, #27272a, #ea580c)" },
        { id: "claude-fable", name: "Claude-Fable", icon: "✺", bg: "linear-gradient(135deg, #f8fafc, #fed7aa)", fg: "#0f172a" }
      ]
    },
    {
      title: "Budget-friendly bots",
      models: [
        { id: "gpt-5.4-nano", name: "GPT-5.4-Nano", icon: "✳", bg: "linear-gradient(135deg, #f472b6, #fb923c)" },
        { id: "gpt-4o-mini", name: "GPT-4o-mini", icon: "✳", bg: "linear-gradient(135deg, #10b981, #0284c7)" },
        { id: "gpt-4.1-mini", name: "GPT-4.1-mini", icon: "✳", bg: "linear-gradient(135deg, #38bdf8, #818cf8)" },
        { id: "gemini-flash", name: "Gemini-Flash", icon: "✦", bg: "linear-gradient(135deg, #f8fafc, #e2e8f0)", fg: "#1e293b" }
      ]
    },
    {
      title: "Search bots",
      models: [
        { id: "gemini-3.5-flash", name: "Gemini-3.5-Flash", icon: "✦", bg: "linear-gradient(135deg, #f8fafc, #dbeafe)", fg: "#1e3a8a" },
        { id: "perplexity-pro-search", name: "Perplexity-Pro-Search", icon: "❖", bg: "linear-gradient(135deg, #090d16, #0f172a)", fg: "#22d3ee" },
        { id: "perplexity-adv-deep-research", name: "Perplexity-Adv-Deep-Research", icon: "❖", bg: "linear-gradient(135deg, #090d16, #1e293b)", fg: "#22d3ee" },
        { id: "perplexity-sonar", name: "Perplexity-Sonar", icon: "❖", bg: "linear-gradient(135deg, #f8fafc, #e2e8f0)", fg: "#0f172a" }
      ]
    },
    {
      title: "Image bots",
      models: [
        { id: "gpt-image", name: "GPT-Image", icon: "🖼", bg: "linear-gradient(135deg, #2563eb, #1d4ed8)" },
        { id: "nano-banana", name: "Nano-Banana", icon: "🍌", bg: "linear-gradient(135deg, #facc15, #f59e0b)", fg: "#090a10" },
        { id: "gpt-5.4-image", name: "GPT-5.4-Image", icon: "🎨", bg: "linear-gradient(135deg, #db2777, #9333ea)" },
        { id: "gpt-5.4-nano-img", name: "GPT-5.4-Nano-Img", icon: "✨", bg: "linear-gradient(135deg, #7c3aed, #ec4899)" }
      ]
    }
  ];

  const ALL_MODELS = MODEL_CATEGORIES.flatMap(group => group.models);

  const $ = id => document.getElementById(id);

  async function postJSON(url, payload) {
    if (window.TinVinCore?.postJSON) {
      return window.TinVinCore.postJSON(url, payload);
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return res.json();
  }

  function extractText(result) {
    if (window.TinVinCore?.extractText) {
      return window.TinVinCore.extractText(result);
    }
    if (!result) return "";
    return result.reply || result.response || result.text || result.output || "";
  }

  const history = [];
  let sending = false;
  let selectedFiles = [];
  let selectedModel = ALL_MODELS[0];
  let isChatFullscreen = false;

  const MAX_FILE_SIZE = 8 * 1024 * 1024;
  const MAX_FILES = 4;

  const LIMIT_MESSAGE =
    "You have reached today's limit. Upgrade to Premium for more messages.";

  const IMAGE_PLAN_MESSAGE =
    "Images are available in the Premium and Pro plans. Sign in or upgrade to use them.";

  function setStatus(message) {
    const status = $("chatStatus");
    if (status) status.textContent = message || "";
  }

  function ensureHubDom() {
    const chatPage = $("chatPage");
    if (!chatPage) return;

    let hubView = $("modelHubView");
    let activeView = $("activeChatView");
    const existingLayout = chatPage.querySelector(":scope > .chat-layout");

    if (!hubView) {
      hubView = document.createElement("div");
      hubView.id = "modelHubView";
      hubView.className = "tv-model-hub";

      const head = document.createElement("div");
      head.className = "tv-hub-head";

      const titleWrap = document.createElement("div");
      const h2 = document.createElement("h2");
      h2.textContent = "✧ AI Chat";
      const p = document.createElement("p");
      p.textContent = "Choose an AI model to start chatting";
      titleWrap.append(h2, p);
      head.appendChild(titleWrap);

      const list = document.createElement("div");
      list.id = "modelCategoriesList";
      list.className = "model-categories-list";

      hubView.append(head, list);
      chatPage.prepend(hubView);
    }

    if (!activeView) {
      activeView = document.createElement("div");
      activeView.id = "activeChatView";
      activeView.className = "active-chat-view";
      activeView.hidden = true;

      const fsBar = document.createElement("div");
      fsBar.className = "tv-fs-bar";

      const backBtn = document.createElement("button");
      backBtn.id = "backToModelsBtn";
      backBtn.type = "button";
      backBtn.className = "tv-back-btn";
      backBtn.textContent = "← Models";

      const badge = document.createElement("div");
      badge.className = "tv-active-model-badge";

      const ico = document.createElement("span");
      ico.id = "activeModelIcon";
      ico.textContent = "💬";

      const title = document.createElement("span");
      title.id = "activeModelTitle";
      title.textContent = "Assistant";

      badge.append(ico, title);

      const newBtn = $("newChatBtn");
      if (newBtn) {
        newBtn.classList.add("compact-new-btn");
        fsBar.append(backBtn, badge, newBtn);
      } else {
        fsBar.append(backBtn, badge);
      }

      activeView.appendChild(fsBar);

      if (existingLayout) {
        activeView.appendChild(existingLayout);
      }

      chatPage.appendChild(activeView);
    }
  }

  function updateModelUI() {
    window.TinVinSelectedModel = selectedModel;

    const badge = $("activeModelTitle");
    if (badge) badge.textContent = selectedModel.name;

    const ico = $("activeModelIcon");
    if (ico) {
      ico.textContent = selectedModel.icon;
      ico.style.background = selectedModel.bg;
      ico.style.color = selectedModel.fg || "#ffffff";
    }

    document.querySelectorAll("#chatPage .tv-model-card").forEach(card => {
      card.classList.toggle("is-selected", card.dataset.modelId === selectedModel.id);
    });
  }

  function setFullscreenState(open) {
    ensureHubDom();
    isChatFullscreen = Boolean(open);

    const chatPage = $("chatPage");
    const hubView = $("modelHubView");
    const activeView = $("activeChatView");

    if (chatPage) {
      chatPage.hidden = false;
      chatPage.classList.toggle("tv-chat-fullscreen", isChatFullscreen);
      chatPage.style.setProperty(
        "display",
        isChatFullscreen ? "flex" : "",
        isChatFullscreen ? "important" : ""
      );
      if (isChatFullscreen) {
        chatPage.style.setProperty("position", "fixed", "important");
        chatPage.style.setProperty("inset", "0", "important");
        chatPage.style.setProperty("width", "100vw", "important");
        chatPage.style.setProperty("height", "100dvh", "important");
        chatPage.style.setProperty("z-index", "2147483647", "important");
        chatPage.style.setProperty("background", "#080d1a", "important");
      } else {
        chatPage.style.removeProperty("position");
        chatPage.style.removeProperty("inset");
        chatPage.style.removeProperty("width");
        chatPage.style.removeProperty("height");
        chatPage.style.removeProperty("z-index");
        chatPage.style.removeProperty("background");
      }
    }

    if (hubView) {
      hubView.hidden = isChatFullscreen;
      hubView.style.display = isChatFullscreen ? "none" : "flex";
    }

    if (activeView) {
      activeView.hidden = !isChatFullscreen;
      activeView.style.display = isChatFullscreen ? "flex" : "none";
    }

    document.documentElement.classList.toggle("tv-lock-scroll", isChatFullscreen);
    document.body.classList.toggle("tv-lock-scroll", isChatFullscreen);

    if (isChatFullscreen) {
      updateModelUI();
      setTimeout(() => {
        const chatHistoryEl = $("chatHistory");
        if (chatHistoryEl) chatHistoryEl.scrollTop = chatHistoryEl.scrollHeight;
        $("chatInput")?.focus();
      }, 40);
    }
  }

  function selectModelAndOpenChat(model) {
    if (!model) return;
    selectedModel = model;
    updateModelUI();
    setFullscreenState(true);
  }

  function backToModels() {
    setFullscreenState(false);
  }

  function renderModelHub() {
    ensureHubDom();
    const listContainer = $("modelCategoriesList");
    if (!listContainer) return;

    listContainer.replaceChildren();

    MODEL_CATEGORIES.forEach(category => {
      const section = document.createElement("div");
      section.className = "tv-category-block";

      const header = document.createElement("div");
      header.className = "tv-category-header";

      const heading = document.createElement("h3");
      heading.className = "tv-category-title";
      heading.textContent = category.title;

      header.appendChild(heading);

      const grid = document.createElement("div");
      grid.className = "tv-models-grid";

      category.models.forEach(model => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "tv-model-card";
        card.dataset.modelId = model.id;
        if (model.id === selectedModel.id) {
          card.classList.add("is-selected");
        }

        const avatar = document.createElement("div");
        avatar.className = "tv-model-avatar";
        avatar.style.background = model.bg;
        avatar.style.color = model.fg || "#ffffff";
        avatar.textContent = model.icon;

        const name = document.createElement("span");
        name.className = "tv-model-name";
        name.textContent = model.name;

        card.append(avatar, name);
        card.addEventListener("click", () => selectModelAndOpenChat(model));
        grid.appendChild(card);
      });

      section.append(header, grid);
      listContainer.appendChild(section);
    });
  }

  function getImageSource(result) {
    if (!result) return "";

    const raw =
      result.image ||
      result.imageUrl ||
      result.image_url ||
      result.url ||
      result.base64 ||
      result.data;

    if (typeof raw !== "string" || !raw.trim()) return "";

    const value = raw.trim();

    if (
      value.startsWith("data:image/") ||
      value.startsWith("https://") ||
      value.startsWith("http://")
    ) {
      return value;
    }

    return `data:${result.mimeType || result.mime_type || "image/png"};base64,${value}`;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}

    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);

    let ok = false;

    try {
      ok = document.execCommand("copy");
    } catch {}

    area.remove();
    return ok;
  }

  function appendText(bubble, text) {
    const clean = String(text || "").replace(/^\n+|\n+$/g, "");
    if (!clean) return;

    const message = document.createElement("div");
    message.className = "chat-message";
    message.textContent = clean;
    bubble.appendChild(message);
  }

  function appendCode(bubble, language, code) {
    const block = document.createElement("div");
    block.className = "code-block";

    const head = document.createElement("div");
    head.className = "code-head";

    const label = document.createElement("span");
    label.className = "code-lang";
    label.textContent = language || "code";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy";
    button.textContent = "Copy";

    button.addEventListener("click", async () => {
      const ok = await copyText(code);

      button.textContent = ok ? "Copied ✓" : "Failed";
      button.classList.toggle("copied", ok);

      setTimeout(() => {
        button.textContent = "Copy";
        button.classList.remove("copied");
      }, 1800);
    });

    head.append(label, button);

    const pre = document.createElement("pre");
    const codeEl = document.createElement("code");
    codeEl.textContent = code;
    pre.appendChild(codeEl);

    block.append(head, pre);
    bubble.appendChild(block);
  }

  function appendContent(bubble, content, role) {
    if (role !== "assistant" || !content.includes("```")) {
      const message = document.createElement("div");
      message.className = "chat-message";
      message.textContent = content;
      bubble.appendChild(message);
      return;
    }

    const pattern = /```([^\n`]*)\n([\s\S]*?)```/g;
    let last = 0;
    let match;

    while ((match = pattern.exec(content))) {
      appendText(bubble, content.slice(last, match.index));
      appendCode(bubble, match[1].trim(), match[2].replace(/\n$/, ""));
      last = pattern.lastIndex;
    }

    appendText(bubble, content.slice(last));
  }

  function addBubble(role, content, imageUrl = "", attachments = []) {
    const container = $("chatHistory");
    if (!container) return null;

    const bubble = document.createElement("div");
    bubble.className = "chat-bubble " + role;

    if (content) {
      appendContent(bubble, content, role);
    }

    if (imageUrl) {
      const image = document.createElement("img");
      image.src = imageUrl;
      image.alt = role === "assistant"
        ? "TinVin AI generated image"
        : "Attached image";
      image.className = "chat-image";
      image.loading = "lazy";
      bubble.appendChild(image);
    }

    if (attachments.length) {
      const attachmentList = document.createElement("div");
      attachmentList.className = "chat-message-attachments";

      attachments.forEach(file => {
        if (file.type && file.type.startsWith("image/") && file.data) {
          const image = document.createElement("img");
          image.src = file.data;
          image.alt = file.name || "Attached image";
          image.className = "chat-image chat-user-attachment";
          image.loading = "lazy";
          attachmentList.appendChild(image);
        } else {
          const item = document.createElement("div");
          item.className = "chat-file-item";
          item.textContent = "📎 " + file.name;
          attachmentList.appendChild(item);
        }
      });

      bubble.appendChild(attachmentList);
    }

    container.appendChild(bubble);
    container.scrollTop = container.scrollHeight;
    return bubble;
  }

  function renderHistory() {
    const container = $("chatHistory");
    if (!container) return;

    container.replaceChildren();

    history.forEach(turn => {
      addBubble("user", turn.user, "", turn.userAttachments || []);

      if (turn.assistantImage) {
        addBubble("assistant", turn.assistant || "", turn.assistantImage);
      } else if (turn.assistant) {
        addBubble("assistant", turn.assistant);
      }
    });

    container.scrollTop = container.scrollHeight;
  }

  function getApiHistory() {
    const messages = [];

    history.slice(0, -1).forEach(turn => {
      messages.push({ role: "user", content: turn.user });

      if (turn.assistant) {
        messages.push({ role: "assistant", content: turn.assistant });
      }
    });

    return messages;
  }

  function notifyChanged() {
    window.TinVinTools?.onChange?.(
      history.map(turn => ({ user: turn.user, assistant: turn.assistant || "" }))
    );
  }

  function setHistory(turns) {
    history.length = 0;

    (turns || []).forEach(turn => {
      history.push({
        user: turn.user,
        userAttachments: [],
        assistant: turn.assistant || "",
        assistantImage: ""
      });
    });

    renderHistory();
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => resolve({
        name: file.name,
        type: file.type || "application/octet-stream",
        data: reader.result
      });

      reader.onerror = () => reject(
        new Error("Could not read " + file.name)
      );

      reader.readAsDataURL(file);
    });
  }

  function createAttachmentControls() {
    const composer = document.querySelector("#chatPage .chat-compose");

    if (!composer || composer.dataset.attachmentsReady === "true") return;
    composer.dataset.attachmentsReady = "true";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.doc,.docx";
    fileInput.multiple = true;
    fileInput.hidden = true;

    const cameraInput = document.createElement("input");
    cameraInput.type = "file";
    cameraInput.accept = "image/*";
    cameraInput.setAttribute("capture", "environment");
    cameraInput.hidden = true;

    const controls = document.createElement("div");
    controls.className = "chat-attachment-controls";

    const attachButton = document.createElement("button");
    attachButton.type = "button";
    attachButton.className = "chat-attach-btn";
    attachButton.textContent = "📎";
    attachButton.title = "Attach photo or file";
    attachButton.setAttribute("aria-label", "Attach photo or file");

    const cameraButton = document.createElement("button");
    cameraButton.type = "button";
    cameraButton.className = "chat-attach-btn";
    cameraButton.textContent = "📷";
    cameraButton.title = "Take a photo";
    cameraButton.setAttribute("aria-label", "Take a photo");

    controls.append(attachButton, cameraButton);

    const preview = document.createElement("div");
    preview.className = "chat-attachment-preview";
    preview.id = "chatAttachmentPreview";

    composer.parentNode.insertBefore(preview, composer);
    composer.insertBefore(controls, composer.firstChild);
    composer.append(fileInput, cameraInput);

    attachButton.addEventListener("click", () => fileInput.click());
    cameraButton.addEventListener("click", () => cameraInput.click());

    fileInput.addEventListener("change", () => {
      addSelectedFiles(fileInput.files);
      fileInput.value = "";
    });

    cameraInput.addEventListener("change", () => {
      addSelectedFiles(cameraInput.files);
      cameraInput.value = "";
    });
  }

  async function addSelectedFiles(fileList) {
    const files = Array.from(fileList || []);

    for (const file of files) {
      if (selectedFiles.length >= MAX_FILES) {
        setStatus("You can attach up to 4 files.");
        break;
      }

      if (file.size > MAX_FILE_SIZE) {
        setStatus(file.name + " is larger than 8 MB.");
        continue;
      }

      const supportedImage = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif"
      ].includes(file.type);

      const supportedOther = [
        "application/pdf",
        "text/plain",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      ].includes(file.type);

      if (!supportedImage && !supportedOther) {
        setStatus("This file type is not supported.");
        continue;
      }

      try {
        selectedFiles.push(await readFile(file));
      } catch (error) {
        setStatus(error.message);
      }
    }

    renderAttachmentPreview();
  }

  function renderAttachmentPreview() {
    const preview = $("chatAttachmentPreview");
    if (!preview) return;

    preview.replaceChildren();

    selectedFiles.forEach((file, index) => {
      const item = document.createElement("div");
      item.className = "chat-attachment-item";

      const name = document.createElement("span");
      name.textContent = file.name;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.title = "Remove attachment";

      remove.addEventListener("click", () => {
        selectedFiles.splice(index, 1);
        renderAttachmentPreview();
      });

      item.append(name, remove);
      preview.appendChild(item);
    });
  }

  async function resizeImageForFlux(file) {
    if (!file.type || !file.type.startsWith("image/")) return file;

    return new Promise((resolve, reject) => {
      const image = new Image();
      const objectUrl = URL.createObjectURL(
        new Blob(
          [
            Uint8Array.from(
              atob(file.data.split(",")[1]),
              c => c.charCodeAt(0)
            )
          ],
          { type: file.type }
        )
      );

      image.onload = () => {
        try {
          const maxSide = 511;
          const scale = Math.min(
            1,
            maxSide / Math.max(image.width, image.height)
          );

          const width = Math.max(1, Math.round(image.width * scale));
          const height = Math.max(1, Math.round(image.height * scale));

          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;

          const context = canvas.getContext("2d");
          if (!context) {
            throw new Error("Could not prepare the attached image.");
          }

          context.drawImage(image, 0, 0, width, height);

          resolve({
            name: file.name.replace(/\.[^.]+$/, "") + ".png",
            type: "image/png",
            data: canvas.toDataURL("image/png")
          });
        } catch (error) {
          reject(error);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };

      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Could not process image: " + file.name));
      };

      image.src = objectUrl;
    });
  }

  async function prepareAttachmentsForAPI(attachments) {
    const prepared = [];

    for (const file of attachments) {
      if (file.type && file.type.startsWith("image/")) {
        prepared.push(await resizeImageForFlux(file));
      } else {
        prepared.push(file);
      }
    }

    return prepared;
  }

  async function askAI(message, attachments) {
    const apiAttachments = await prepareAttachmentsForAPI(attachments);

    const result = await postJSON("/api/ai", {
      tool: "chat",
      model: selectedModel.id,
      modelId: selectedModel.id,
      modelName: selectedModel.name,
      message,
      history: getApiHistory(),
      attachments: apiAttachments.map(file => ({
        name: file.name,
        type: file.type,
        data: file.data
      }))
    });

    if (!result || result.ok === false) {
      throw new Error(result?.error || "The AI service failed.");
    }

    if (
      result.type === "image" ||
      result.image ||
      result.imageUrl ||
      result.image_url
    ) {
      const image = getImageSource(result);
      if (!image) {
        throw new Error("The image service returned no image data.");
      }

      return { type: "image", image };
    }

    const answer =
      extractText(result) ||
      result.text ||
      result.output ||
      "";

    if (!answer) {
      throw new Error(result?.error || "The AI returned an empty response.");
    }

    return { type: "text", text: answer };
  }

  async function send() {
    if (sending) return;

    const input = $("chatInput");
    const sendButton = $("sendBtn");

    if (!input) return;

    const message = input.value.trim();

    if (!message && selectedFiles.length === 0) return;

    sending = true;

    if (sendButton) sendButton.disabled = true;

    const attachments = selectedFiles.slice();
    selectedFiles = [];

    renderAttachmentPreview();
    input.value = "";

    const userMessage = message ||
      "Please describe and analyze the attached image.";

    const turn = {
      user: userMessage,
      userAttachments: attachments,
      assistant: "",
      assistantImage: ""
    };

    history.push(turn);
    renderHistory();

    try {
      const hasImage = attachments.some(file =>
        file.type && file.type.startsWith("image/")
      );

      setStatus(
        hasImage
          ? `${selectedModel.name} is checking your image...`
          : `${selectedModel.name} is thinking...`
      );

      const result = await askAI(userMessage, attachments);

      if (result.type === "image") {
        turn.assistantImage = result.image;
        turn.assistant = "";
      } else {
        turn.assistant = result.text;
        turn.assistantImage = "";
      }

      renderHistory();
      setStatus("");
    } catch (error) {
      console.error("TinVin Chat error:", error);

      if (error.message === "limit_reached") {
        const limitText = await (
          window.TinVinI18n?.t?.(LIMIT_MESSAGE) ?? LIMIT_MESSAGE
        );

        turn.assistant = limitText;
        turn.assistantImage = "";

        renderHistory();
        setStatus("");
        window.TinVinPremium?.open?.();
      } else if (error.message === "images_for_paid_plans") {
        const imageText = await (
          window.TinVinI18n?.t?.(IMAGE_PLAN_MESSAGE) ?? IMAGE_PLAN_MESSAGE
        );

        turn.assistant = imageText;
        turn.assistantImage = "";

        renderHistory();
        setStatus("");
        window.TinVinPremium?.open?.();
      } else {
        turn.assistant =
          "Sorry, something went wrong: " +
          (error.message || "Please try again.");

        renderHistory();
        setStatus("Message could not be completed.");
      }
    } finally {
      sending = false;

      if (sendButton) sendButton.disabled = false;
      if (input) input.focus();

      notifyChanged();
    }
  }

  function newChat() {
    if (sending) return;

    history.length = 0;
    selectedFiles = [];

    const container = $("chatHistory");
    if (container) container.replaceChildren();

    const input = $("chatInput");
    if (input) input.value = "";

    renderAttachmentPreview();
    setStatus("");

    notifyChanged();
  }

  function initialize() {
    ensureHubDom();
    renderModelHub();
    updateModelUI();
    setFullscreenState(false);
    createAttachmentControls();

    const backButton = $("backToModelsBtn");
    const sendButton = $("sendBtn");
    const input = $("chatInput");
    const newChatButton = $("newChatBtn");

    if (backButton && backButton.dataset.chatReady !== "true") {
      backButton.dataset.chatReady = "true";
      backButton.addEventListener("click", backToModels);
    }

    if (sendButton && sendButton.dataset.chatReady !== "true") {
      sendButton.dataset.chatReady = "true";
      sendButton.addEventListener("click", send);
    }

    if (input && input.dataset.chatReady !== "true") {
      input.dataset.chatReady = "true";

      input.addEventListener("keydown", event => {
        if (
          event.key === "Enter" &&
          !event.shiftKey &&
          !event.isComposing
        ) {
          event.preventDefault();
          send();
        }
      });
    }

    if (newChatButton && newChatButton.dataset.chatReady !== "true") {
      newChatButton.dataset.chatReady = "true";
      newChatButton.addEventListener("click", newChat);
    }

    document.querySelectorAll('[data-open="chat"]').forEach(trigger => {
      if (trigger.dataset.tvHubHooked === "true") return;
      trigger.dataset.tvHubHooked = "true";
      trigger.addEventListener("click", () => {
        setTimeout(() => {
          renderModelHub();
          setFullscreenState(false);
        }, 30);
      });
    });
  }

  window.TinVinTools = window.TinVinTools || {};

  window.TinVinTools.chat = {
    send,
    newChat,
    addBubble,
    renderHistory,
    setHistory,
    selectModel: selectModelAndOpenChat,
    backToModels,
    getSelectedModel: () => ({ ...selectedModel }),
    getHistory: () => history.map(turn => ({ ...turn }))
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize);
  } else {
    initialize();
  }
})();