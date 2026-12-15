/* TinVin AI - the "+" button (Translator and AI Chat)

   One tap opens the phone's own picker straight away.
   On iPhone that is: Photo Library / Take Photo / Choose Files.
   (The extra Camera / Gallery / File menu was removed on purpose,
   because the phone already shows those choices itself.) */
(() => {
  function makePlusButton(onTap) {
    const wrap = document.createElement("div");
    wrap.className = "plus-wrap";

    const plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "plus-btn";
    plusBtn.textContent = "+";
    plusBtn.setAttribute("aria-label", "Add photo or file");
    plusBtn.addEventListener("click", onTap);

    wrap.appendChild(plusBtn);
    return wrap;
  }

  function findByText(root, word) {
    return [...root.querySelectorAll("button")]
      .find(b => b.textContent.includes(word));
  }

  /* Translator: "+" opens the picker for the image to translate */
  function setupTranslatorPlus() {
    const composer = document.querySelector("#translatorPage .translator-compose");
    if (!composer) return false;
    if (composer.dataset.plusReady === "true") return true;

    const attach = findByText(composer, "Attach image");
    const camera = findByText(composer, "Camera");
    if (!attach || !camera) return false;

    composer.dataset.plusReady = "true";
    attach.classList.add("tr-hidden");
    camera.classList.add("tr-hidden");

    composer.insertBefore(
      makePlusButton(() => attach.click()),
      composer.firstChild
    );

    return true;
  }

  /* AI Chat: "+" opens the picker for photos and documents */
  function setupChatPlus() {
    const composer = document.querySelector("#chatPage .chat-compose");
    if (!composer) return false;
    if (composer.dataset.plusReady === "true") return true;

    const controls = composer.querySelector(".chat-attachment-controls");
    const fileInput = composer.querySelector('input[type="file"]:not([capture])');
    if (!controls || !fileInput) return false;

    composer.dataset.plusReady = "true";

    composer.insertBefore(
      makePlusButton(() => fileInput.click()),
      composer.firstChild
    );

    composer.insertBefore(controls, document.getElementById("sendBtn"));
    return true;
  }

  /* The pages are built a moment after the app starts: try for ~15 seconds */
  function whenReady(setup) {
    let tries = 0;

    const timer = setInterval(() => {
      tries++;
      if (setup() || tries > 60) clearInterval(timer);
    }, 250);
  }

  whenReady(setupTranslatorPlus);
  whenReady(setupChatPlus);
})();