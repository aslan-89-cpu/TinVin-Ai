/* TinVin AI - full-screen AI Chat with a model picker.
   Reads the model list from the Worker (/api/models) and remembers the
   person's choice. chat.js reads it with window.TinVinChatModel.current(). */
(() => {
  "use strict";

  const KEY = "tinvin_chat_model";
  const PLAN_NAMES = { anonymous: "Not signed in", free: "Free", premium: "Premium", pro: "Pro" };

  let models = [];
  let select = null;
  let note = null;

  function current() {
    return (select && select.value) || localStorage.getItem(KEY) || "auto";
  }

  window.TinVinChatModel = { current, refresh: loadModels };

  function fillSelect() {
    if (!select) return;

    const saved = select.value || localStorage.getItem(KEY) || "auto";
    select.replaceChildren();

    const auto = document.createElement("option");
    auto.value = "auto";
    auto.textContent = "Auto (recommended)";
    select.appendChild(auto);

    models.forEach(m => {
      const option = document.createElement("option");
      option.value = m.key;

      const points = m.points ? " · " + m.points + " pts" : " · free";
      const lock = m.allowed ? "" : " 🔒 " + (m.requires === "pro" ? "Pro" : "Premium");

      option.textContent = m.label + points + lock;
      option.disabled = !m.allowed;
      select.appendChild(option);
    });

    const usable = [...select.options].some(o => o.value === saved && !o.disabled);
    select.value = usable ? saved : "auto";
  }

  function planText(data) {
    let text = (PLAN_NAMES[data.plan] || data.plan) +
      " · messages " + data.messages.used + "/" + data.messages.limit;

    if (data.points) {
      text += " · points " + data.points.used + "/" + data.points.limit;
    }

    if (data.plan === "anonymous") text += " · sign in for more";
    return text;
  }

  async function loadModels() {
    try {
      const response = await fetch(window.TinVinCore.API_BASE + "/api/models");
      const data = await response.json();

      if (!data.ok) return;

      models = data.models || [];
      fillSelect();

      if (note) note.textContent = planText(data);
    } catch (error) {
      console.warn("Could not load the model list:", error);
    }
  }

  // Back to Home (the chat closes, the Home screen opens)
  function goHome() {
    const home = document.getElementById("homePanel");
    const chat = document.getElementById("chatPage");

    if (home) home.hidden = false;
    if (chat) chat.hidden = true;
  }

  function sync(chatPage) {
    const open = !chatPage.hidden;
    chatPage.classList.toggle("cm-fullscreen", open);
    document.body.classList.toggle("cm-on", open);
  }

  function build(chatPage) {
    const layout = chatPage.querySelector(".chat-layout");
    const history = chatPage.querySelector("#chatHistory");

    if (!layout || !history || layout.querySelector(".cm-bar")) return;

    const bar = document.createElement("div");
    bar.className = "cm-bar";

    select = document.createElement("select");
    select.className = "cm-select";
    select.setAttribute("aria-label", "Choose AI model");
    select.addEventListener("focus", loadModels);
    select.addEventListener("change", () => {
      localStorage.setItem(KEY, select.value);
    });

    const close = document.createElement("button");
    close.type = "button";
    close.className = "cm-close";
    close.textContent = "✕";
    close.title = "Home";
    close.setAttribute("aria-label", "Back to Home");
    close.addEventListener("click", goHome);

    bar.append(select, close);

    note = document.createElement("p");
    note.className = "cm-note";

    layout.insertBefore(bar, history);
    layout.insertBefore(note, history);

    fillSelect();
    loadModels();
  }

  function initialize() {
    const chatPage = document.getElementById("chatPage");
    if (!chatPage || !window.TinVinCore) return;

    build(chatPage);
    sync(chatPage);

    // Full screen whenever the chat is shown
    new MutationObserver(() => sync(chatPage))
      .observe(chatPage, { attributes: true, attributeFilter: ["hidden"] });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize);
  } else {
    initialize();
  }
})();
