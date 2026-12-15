// TinVin AI - Google sign-in, user profile and saved chats
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  getRedirectResult, signOut, onAuthStateChanged,
  deleteUser, reauthenticateWithPopup
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, setDoc, deleteDoc, collection, getDocs,
  query, orderBy, limit, serverTimestamp, writeBatch, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCSzbjGrI3qRfFv8AyU0DySgy7Q69BYzM8",
  authDomain: "tinvinai.firebaseapp.com",
  projectId: "tinvinai",
  storageBucket: "tinvinai.firebasestorage.app",
  messagingSenderId: "740437279999",
  appId: "1:740437279999:web:040ac1a6ffb1cfd850f8ca"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

window.TinVinTools = window.TinVinTools || {};

let currentUser = null;
let currentChatId = null;
const accountListeners = new Set();   // Settings page listens here
let stopSessionWatch = null;

const $ = id => document.getElementById(id);

/* ---------- Send the sign-in token to the TinVin server ----------
   The server uses it to know who you are (Free / Premium / Pro)
   and to count your daily messages. */

const API_HOST = "https://tinvin-ai-server.aslan89aslan1.workers.dev";

// Resolves after Firebase has finished restoring the saved sign-in
const authReady = new Promise(resolve => {
  const stop = onAuthStateChanged(auth, () => {
    stop();
    resolve();
  });
});

const nativeFetch = window.fetch.bind(window);

window.fetch = async (input, init = {}) => {
  try {
    const url = typeof input === "string" ? input : (input && input.url) || "";

    if (url.startsWith(API_HOST)) {
      await authReady;

      if (auth.currentUser) {
        const token = await auth.currentUser.getIdToken();
        const headers = new Headers(
          init.headers || (typeof input !== "string" ? input.headers : undefined)
        );

        headers.set("Authorization", "Bearer " + token);

        return nativeFetch(input, { ...init, headers });
      }
    }
  } catch (error) {
    console.error("Could not attach sign-in token:", error);
  }

  return nativeFetch(input, init);
};

function setStatus(text) {
  const el = $("chatStatus");
  if (el) el.textContent = text || "";
}

function makeButton(text, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "auth-btn";
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

/* ---------- Sidebar UI ---------- */

function buildSidebarUI() {
  const menu = document.querySelector(".sidebar-menu");
  if (!menu || $("authBox")) return;

  const box = document.createElement("div");
  box.id = "authBox";

  const list = document.createElement("div");
  list.id = "historyList";
  list.hidden = true;

  menu.after(box);
  box.after(list);

  menu.querySelector('[data-menu="history"]')?.addEventListener("click", () => {
    list.hidden = !list.hidden;
    if (!list.hidden) loadHistory();
  });
}

function renderAuthBox(user) {
  const box = $("authBox");
  if (!box) return;
  box.replaceChildren();

  if (user) {
    const name = document.createElement("div");
    name.className = "auth-name";
    name.textContent = user.displayName || user.email || "User";
    box.append(name, makeButton("Sign out", () => signOut(auth)));
  } else {
    box.append(makeButton("Sign in with Google", signIn));
  }
}

/* ---------- Sign in / out ---------- */

async function signIn() {
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    // Some iPhone browsers block popups, so fall back to a full redirect
    if (error.code === "auth/popup-blocked" ||
        error.code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, provider);
    } else {
      setStatus("Sign-in failed: " + error.code);
    }
  }
}

getRedirectResult(auth).catch(() => {});

onAuthStateChanged(auth, async user => {
  currentUser = user;
  currentChatId = null;
  renderAuthBox(user);
  notifyAccount(user);
  watchSessions(user);

  if (user) {
    // Keep a small profile document for each user
    try {
      await setDoc(doc(db, "users", user.uid), {
        name: user.displayName || "",
        email: user.email || "",
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (error) {
      console.error("Profile save failed:", error);
    }
  }
});

/* ---------- Saving chats ---------- */

// chat.js calls this after every answer, and with [] when a new chat starts
window.TinVinTools.onChange = async turns => {
  if (!turns.length) {
    currentChatId = null;
    return;
  }

  if (!currentUser) {
    setStatus("Sign in with Google to save your chats.");
    return;
  }

  if (!currentChatId) {
    currentChatId = doc(collection(db, "users", currentUser.uid, "chats")).id;
  }

  const clean = turns.slice(0, 200).map(t => ({
    user: String(t.user || "").slice(0, 4000),
    assistant: String(t.assistant || "").slice(0, 8000)
  }));

  try {
    await setDoc(
      doc(db, "users", currentUser.uid, "chats", currentChatId),
      {
        title: clean[0].user.slice(0, 60),
        turns: clean,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (error) {
    console.error("Chat save failed:", error);
  }
};

/* ---------- History ---------- */

async function loadHistory() {
  const list = $("historyList");
  if (!list) return;
  list.replaceChildren();

  if (!currentUser) {
    list.textContent = "Sign in to see your saved chats.";
    return;
  }

  try {
    const snap = await getDocs(
      query(
        collection(db, "users", currentUser.uid, "chats"),
        orderBy("updatedAt", "desc"),
        limit(30)
      )
    );

    if (snap.empty) {
      list.textContent = "No saved chats yet.";
      return;
    }

    snap.forEach(d => {
      const data = d.data();
      const item = makeButton(data.title || "Chat", () => openChat(d.id, data.turns || []));
      item.classList.add("history-item");
      list.appendChild(item);
    });
  } catch (error) {
    list.textContent = "Could not load chats: " + error.code;
  }
}

function openChat(id, turns) {
  currentChatId = id;
  window.TinVinTools.chat?.setHistory?.(turns);
  window.TinVinCore?.openTool?.("chat");
  $("closeMenu")?.click();
}

/* ---------- Account tools (used by the Settings page) ----------
   window.TinVinAccount gives settings.js: who is signed in, Log out,
   Log out of all devices, Delete all chats and Delete account. */

function accountInfo(user) {
  if (!user) return null;

  return {
    uid: user.uid,
    name: user.displayName || "",
    email: user.email || ""
  };
}

function notifyAccount(user) {
  const info = accountInfo(user);

  accountListeners.forEach(callback => {
    try {
      callback(info);
    } catch (error) {
      console.error("Account listener failed:", error);
    }
  });
}

// "Log out of all devices": the device that asks writes a time stamp into the
// user's profile. Every other signed-in device watches it and logs itself out
// when its sign-in is older than the time stamp.
function watchSessions(user) {
  if (stopSessionWatch) {
    stopSessionWatch();
    stopSessionWatch = null;
  }

  if (!user) return;

  const startedAt = Date.parse(user.metadata?.lastSignInTime || "") || Date.now();

  try {
    stopSessionWatch = onSnapshot(
      doc(db, "users", user.uid),
      snap => {
        const stamp = snap.data()?.signedOutAllAt;
        const at = stamp && typeof stamp.toMillis === "function" ? stamp.toMillis() : 0;

        if (at && at > startedAt && auth.currentUser && auth.currentUser.uid === user.uid) {
          setStatus("You were logged out because you chose Log out of all devices.");
          signOut(auth).catch(() => {});
        }
      },
      error => console.warn("Session watch stopped:", error && error.code)
    );
  } catch (error) {
    console.warn("Session watch failed:", error);
  }
}

async function deleteAllChatDocs(uid) {
  const chats = collection(db, "users", uid, "chats");
  let total = 0;

  for (;;) {
    const snap = await getDocs(query(chats, limit(300)));
    if (snap.empty) break;

    const batch = writeBatch(db);
    snap.forEach(item => batch.delete(item.ref));
    await batch.commit();

    total += snap.size;
    if (snap.size < 300) break;
  }

  return total;
}

function resetChatScreen() {
  currentChatId = null;

  try {
    window.TinVinTools.chat?.newChat?.();
  } catch (error) {
    console.error("Could not clear the chat screen:", error);
  }

  const list = $("historyList");
  if (list && !list.hidden) loadHistory();
}

const account = {
  get user() {
    return accountInfo(auth.currentUser);
  },

  // callback(user | null) now, and again every time the sign-in changes
  onChange(callback) {
    accountListeners.add(callback);

    authReady.then(() => {
      if (accountListeners.has(callback)) callback(accountInfo(auth.currentUser));
    });

    return () => accountListeners.delete(callback);
  },

  signIn,

  async signOut() {
    await signOut(auth);
    resetChatScreen();
  },

  // true = every device will be logged out; false = only this device
  async signOutEverywhere() {
    const user = auth.currentUser;
    if (!user) return false;

    let everywhere = true;

    try {
      await setDoc(
        doc(db, "users", user.uid),
        { signedOutAllAt: serverTimestamp() },
        { merge: true }
      );
    } catch (error) {
      console.error("Log out of all devices failed:", error);
      everywhere = false;
    }

    await signOut(auth);
    resetChatScreen();
    return everywhere;
  },

  // returns how many chats were deleted
  async deleteAllChats() {
    const user = auth.currentUser;
    if (!user) throw Object.assign(new Error("Not signed in"), { code: "auth/no-user" });

    const count = await deleteAllChatDocs(user.uid);
    resetChatScreen();
    return count;
  },

  async deleteAccount() {
    const user = auth.currentUser;
    if (!user) throw Object.assign(new Error("Not signed in"), { code: "auth/no-user" });

    // Firebase only deletes an account after a recent sign-in (a few minutes).
    // Ask for it first, inside the tap, before anything is deleted.
    const last = Date.parse(user.metadata?.lastSignInTime || "") || 0;

    if (Date.now() - last > 4 * 60 * 1000) {
      await reauthenticateWithPopup(user, provider);
    }

    const uid = user.uid;

    await deleteAllChatDocs(uid);

    try {
      await deleteDoc(doc(db, "users", uid));
    } catch (error) {
      console.error("Profile delete failed:", error);
    }

    await deleteUser(auth.currentUser);
    resetChatScreen();
    return true;
  }
};

window.TinVinAccount = account;
document.dispatchEvent(new CustomEvent("tinvin-account-ready"));

buildSidebarUI();
