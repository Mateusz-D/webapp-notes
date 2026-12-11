const API = "/api";
let token = localStorage.getItem("token");
let notes = [];
let currentNote = null;   // full note object currently open
let mode = "view";        // "view" | "edit"
let dirty = false;

const $ = (id) => document.getElementById(id);

// ---------- API helper ----------

async function api(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && token) {
    logout();
    throw new Error("Session expired, please log in again");
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail || "Request failed");
  }
  return res.status === 204 ? null : res.json();
}

// ---------- Auth ----------

document.querySelectorAll("#auth-form button[data-mode]").forEach((btn) => {
  btn.addEventListener("click", (e) => { e.preventDefault(); submitAuth(btn.dataset.mode); });
});

async function submitAuth(kind) {
  $("auth-error").textContent = "";
  const username = $("username").value.trim();
  const password = $("password").value;
  try {
    const data = await api("POST", kind === "login" ? "/login" : "/register", { username, password });
    token = data.token;
    localStorage.setItem("token", token);
    $("password").value = "";
    startApp(data.username);
  } catch (err) {
    $("auth-error").textContent = err.message;
  }
}

function logout() {
  localStorage.removeItem("token");
  token = null;
  notes = [];
  currentNote = null;
  $("app-view").classList.add("hidden");
  $("auth-view").classList.remove("hidden");
}

$("logout-btn").addEventListener("click", logout);

// ---------- App startup ----------

async function startApp(username) {
  $("auth-view").classList.add("hidden");
  $("app-view").classList.remove("hidden");
  $("current-user").textContent = username;
  await loadNotes();
  showEmptyState();
}

async function init() {
  if (!token) return;
  try {
    const me = await api("GET", "/me");
    startApp(me.username);
  } catch {
    logout();
  }
}

// ---------- Sidebar ----------

async function loadNotes() {
  notes = await api("GET", "/notes");
  renderList();
}

function renderList() {
  const list = $("note-list");
  list.innerHTML = "";
  for (const note of notes) {
    const li = document.createElement("li");
    li.dataset.id = note.id;
    if (currentNote && currentNote.id === note.id) li.classList.add("active");
    li.textContent = note.title || "Untitled";
    const small = document.createElement("small");
    small.textContent = new Date(note.updated_at).toLocaleString();
    li.appendChild(small);
    li.addEventListener("click", () => openNote(note.id));
    list.appendChild(li);
  }
}

$("new-btn").addEventListener("click", async () => {
  if (!(await confirmDiscard())) return;
  try {
    const note = await api("POST", "/notes", { title: "Untitled", content: "" });
    await loadNotes();
    currentNote = note;
    setMode("edit");
    renderList();
    fillEditor();
    $("title-input").focus();
    setStatus("New note created");
  } catch (err) {
    setStatus(err.message);
  }
});

// ---------- Open / view ----------

async function openNote(id) {
  if (currentNote && currentNote.id === id) return;
  if (!(await confirmDiscard())) return;
  try {
    currentNote = await api("GET", `/notes/${id}`);
    dirty = false;
    setMode("view");
    renderViewer();
    renderList();
    setStatus("");
  } catch (err) {
    setStatus(err.message);
  }
}

function renderViewer() {
  const viewer = $("viewer");
  viewer.innerHTML = "";
  if (!currentNote) {
    showEmptyState();
    return;
  }
  const h1 = document.createElement("h1");
  h1.textContent = currentNote.title || "Untitled";
  const body = document.createElement("div");
  body.className = "content";
  body.textContent = currentNote.content;  // textContent keeps it safe from HTML injection
  viewer.append(h1, body);
}

function showEmptyState() {
  $("viewer").innerHTML = '<p class="empty">Select a note or create a new one.</p>';
  currentNote = null;
  setMode("view");
  $("toggle-btn").disabled = true;
  $("save-btn").disabled = true;
  $("delete-btn").disabled = true;
}

// ---------- Editor ----------

function fillEditor() {
  $("title-input").value = currentNote ? currentNote.title : "";
  $("content-input").value = currentNote ? currentNote.content : "";
  dirty = false;
}

function markDirty() {
  dirty = true;
  setStatus("Unsaved changes");
}

$("title-input").addEventListener("input", markDirty);
$("content-input").addEventListener("input", markDirty);

function setMode(newMode) {
  mode = newMode;
  const editing = mode === "edit";
  $("viewer").classList.toggle("hidden", editing);
  $("editor").classList.toggle("hidden", !editing);
  $("toggle-btn").textContent = editing ? "View" : "Edit";
  $("save-btn").classList.toggle("hidden", !editing);
  $("toggle-btn").disabled = !currentNote;
  $("delete-btn").disabled = !currentNote;
  if (editing) fillEditor();
}

$("toggle-btn").addEventListener("click", async () => {
  if (!currentNote) return;
  if (mode === "edit") {
    // Leaving the editor: save first if there are changes.
    if (dirty) await saveNote();
    setMode("view");
    renderViewer();
  } else {
    setMode("edit");
  }
});

$("save-btn").addEventListener("click", saveNote);

async function saveNote() {
  if (!currentNote) return;
  try {
    const updated = await api("PUT", `/notes/${currentNote.id}`, {
      title: $("title-input").value.trim() || "Untitled",
      content: $("content-input").value,
    });
    currentNote = updated;
    dirty = false;
    await loadNotes();
    renderList();
    setStatus("Saved " + new Date().toLocaleTimeString());
  } catch (err) {
    setStatus(err.message);
  }
}

// Ctrl/Cmd+S to save
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && mode === "edit") {
    e.preventDefault();
    saveNote();
  }
});

// ---------- Delete ----------

$("delete-btn").addEventListener("click", async () => {
  if (!currentNote) return;
  if (!confirm(`Delete "${currentNote.title}"?`)) return;
  try {
    await api("DELETE", `/notes/${currentNote.id}`);
    currentNote = null;
    dirty = false;
    await loadNotes();
    showEmptyState();
    setStatus("Deleted");
  } catch (err) {
    setStatus(err.message);
  }
});

// ---------- Helpers ----------

// Returns true if it is safe to switch notes (no unsaved changes or user agreed to discard).
async function confirmDiscard() {
  if (mode === "edit" && dirty) {
    return confirm("You have unsaved changes. Discard them?");
  }
  return true;
}

function setStatus(text) {
  $("status").textContent = text;
}

init();
