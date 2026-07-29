const CATEGORIES = [
  { key: "phd", label: "PhD programs", short: "PhD" },
  { key: "ms", label: "MS programs", short: "MS" },
  { key: "fellowship", label: "Fellowships", short: "Fellowship" },
  { key: "job", label: "Jobs", short: "Job" },
];

const STORAGE_KEY = "applicationCounterState";

const els = {
  dateLabel: document.getElementById("dateLabel"),
  setupView: document.getElementById("setupView"),
  mainView: document.getElementById("mainView"),
  setupForm: document.getElementById("setupForm"),
  saveTargetsBtn: document.getElementById("saveTargetsBtn"),
  cancelSetupBtn: document.getElementById("cancelSetupBtn"),
  editTargetsBtn: document.getElementById("editTargetsBtn"),
  counters: document.getElementById("counters"),
  progressText: document.getElementById("progressText"),
  remainingText: document.getElementById("remainingText"),
  progressFill: document.getElementById("progressFill"),
  toggleNoteFormBtn: document.getElementById("toggleNoteFormBtn"),
  noteForm: document.getElementById("noteForm"),
  cancelNoteBtn: document.getElementById("cancelNoteBtn"),
  noteList: document.getElementById("noteList"),
  emptyNotes: document.getElementById("emptyNotes"),
  newDayBtn: document.getElementById("newDayBtn"),
  celebrate: document.getElementById("celebrate"),
  celebrateMessage: document.getElementById("celebrateMessage"),
  dismissCelebrateBtn: document.getElementById("dismissCelebrateBtn"),
};

let state = null;
let editingTargets = false;

function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDisplayDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function emptyTargets() {
  return { phd: 0, ms: 0, fellowship: 0, job: 0 };
}

function createFreshState(targets = emptyTargets()) {
  return {
    date: todayKey(),
    targets: { ...targets },
    remaining: { ...targets },
    applied: emptyTargets(),
    notes: [],
    celebrated: false,
    targetsSet: Object.values(targets).some((n) => n > 0),
  };
}

function totalTarget(s = state) {
  return CATEGORIES.reduce((sum, c) => sum + (s.targets[c.key] || 0), 0);
}

function totalApplied(s = state) {
  return CATEGORIES.reduce((sum, c) => sum + (s.applied[c.key] || 0), 0);
}

function totalRemaining(s = state) {
  return CATEGORIES.reduce((sum, c) => sum + (s.remaining[c.key] || 0), 0);
}

function isTargetHit(s = state) {
  return s.targetsSet && totalTarget(s) > 0 && totalRemaining(s) === 0;
}

async function loadState() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const saved = result[STORAGE_KEY];

  if (!saved) {
    state = createFreshState();
    state.targetsSet = false;
    await saveState();
    return;
  }

  if (saved.date !== todayKey()) {
    // New calendar day: keep notes history optional — reset counters, prompt for targets
    state = createFreshState();
    state.targetsSet = false;
    state.notes = [];
    await saveState();
    return;
  }

  state = {
    ...createFreshState(),
    ...saved,
    targets: { ...emptyTargets(), ...saved.targets },
    remaining: { ...emptyTargets(), ...saved.remaining },
    applied: { ...emptyTargets(), ...saved.applied },
    notes: Array.isArray(saved.notes) ? saved.notes : [],
  };
}

async function saveState() {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
}

function fillSetupForm() {
  for (const cat of CATEGORIES) {
    const input = els.setupForm.elements.namedItem(cat.key);
    if (input) input.value = state.targets[cat.key] ?? 0;
  }
}

function showSetup(isEditing = false) {
  editingTargets = isEditing;
  els.setupView.hidden = false;
  els.mainView.hidden = true;
  els.editTargetsBtn.hidden = true;
  els.cancelSetupBtn.hidden = !isEditing;
  els.saveTargetsBtn.textContent = isEditing ? "Update targets" : "Start counting";
  fillSetupForm();
}

function showMain() {
  editingTargets = false;
  els.setupView.hidden = true;
  els.mainView.hidden = false;
  els.editTargetsBtn.hidden = false;
  renderMain();
}

function renderMain() {
  els.dateLabel.textContent = formatDisplayDate(state.date);

  const target = totalTarget();
  const applied = totalApplied();
  const remaining = totalRemaining();
  const pct = target === 0 ? 0 : Math.min(100, Math.round((applied / target) * 100));

  els.progressText.textContent = `${applied} of ${target} done`;
  els.remainingText.textContent = `${remaining} left`;
  els.progressFill.style.width = `${pct}%`;

  els.counters.innerHTML = CATEGORIES.map((cat) => {
    const rem = state.remaining[cat.key] || 0;
    const tgt = state.targets[cat.key] || 0;
    const done = rem === 0 && tgt > 0;
    const disabled = rem <= 0;
    return `
      <article class="counter-card${done ? " done" : ""}" data-key="${cat.key}">
        <div>
          <p class="counter-label">${cat.label}</p>
          <p class="counter-value" data-value>${rem}</p>
          <p class="counter-sub">${state.applied[cat.key] || 0} applied · target ${tgt}</p>
        </div>
        <button type="button" class="apply-btn" data-apply="${cat.key}" ${disabled ? "disabled" : ""}>
          ${disabled ? (tgt === 0 ? "No target" : "Done") : "I applied"}
        </button>
      </article>
    `;
  }).join("");

  renderNotes();
  maybeCelebrate();
}

function renderNotes() {
  const notes = [...state.notes].sort((a, b) => b.createdAt - a.createdAt);
  els.emptyNotes.hidden = notes.length > 0;
  els.noteList.innerHTML = notes
    .map((note) => {
      const cat = CATEGORIES.find((c) => c.key === note.category);
      const time = new Date(note.createdAt).toLocaleTimeString(undefined, {
        hour: "numeric",
        minute: "2-digit",
      });
      return `
        <li class="note-item" data-id="${note.id}">
          <div class="note-item-top">
            <span class="note-cat">${cat ? cat.short : note.category}</span>
            <span class="note-time">${time}</span>
          </div>
          <p class="note-text">${escapeHtml(note.text)}</p>
          <button type="button" class="note-delete" data-delete-note="${note.id}">Remove</button>
        </li>
      `;
    })
    .join("");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function applyTo(category) {
  if (!state.remaining[category] || state.remaining[category] <= 0) return;

  state.remaining[category] -= 1;
  state.applied[category] = (state.applied[category] || 0) + 1;
  await saveState();
  renderMain();

  const valueEl = els.counters.querySelector(`[data-key="${category}"] [data-value]`);
  if (valueEl) {
    valueEl.classList.remove("bump");
    void valueEl.offsetWidth;
    valueEl.classList.add("bump");
  }
}

function maybeCelebrate() {
  if (isTargetHit() && !state.celebrated) {
    state.celebrated = true;
    saveState();
    els.celebrateMessage.textContent =
      `You finished all ${totalTarget()} applications for today. That's a solid day.`;
    els.celebrate.hidden = false;
  }
}

function readTargetsFromForm() {
  const targets = emptyTargets();
  for (const cat of CATEGORIES) {
    const raw = Number(els.setupForm.elements.namedItem(cat.key).value);
    targets[cat.key] = Number.isFinite(raw) ? Math.max(0, Math.min(99, Math.floor(raw))) : 0;
  }
  return targets;
}

els.setupForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const targets = readTargetsFromForm();
  const sum = Object.values(targets).reduce((a, b) => a + b, 0);
  if (sum === 0) {
    alert("Set at least one target greater than zero.");
    return;
  }

  if (editingTargets) {
    // Preserve applications already logged; recompute remaining from new targets
    for (const cat of CATEGORIES) {
      const applied = state.applied[cat.key] || 0;
      state.targets[cat.key] = targets[cat.key];
      state.remaining[cat.key] = Math.max(0, targets[cat.key] - applied);
    }
    state.targetsSet = true;
    // If target was expanded after celebrate, allow celebrate again when re-hit
    if (!isTargetHit()) state.celebrated = false;
  } else {
    state = createFreshState(targets);
  }

  await saveState();
  showMain();
});

els.cancelSetupBtn.addEventListener("click", () => {
  showMain();
});

els.editTargetsBtn.addEventListener("click", () => {
  showSetup(true);
});

els.counters.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-apply]");
  if (!btn || btn.disabled) return;
  applyTo(btn.dataset.apply);
});

els.toggleNoteFormBtn.addEventListener("click", () => {
  els.noteForm.hidden = !els.noteForm.hidden;
  if (!els.noteForm.hidden) {
    document.getElementById("noteText").focus();
  }
});

els.cancelNoteBtn.addEventListener("click", () => {
  els.noteForm.reset();
  els.noteForm.hidden = true;
});

els.noteForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const category = els.noteForm.elements.namedItem("category").value;
  const text = els.noteForm.elements.namedItem("text").value.trim();
  if (!text) return;

  state.notes.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    category,
    text,
    createdAt: Date.now(),
  });
  await saveState();
  els.noteForm.reset();
  els.noteForm.hidden = true;
  renderNotes();
});

els.noteList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-delete-note]");
  if (!btn) return;
  const id = btn.dataset.deleteNote;
  state.notes = state.notes.filter((n) => n.id !== id);
  await saveState();
  renderNotes();
});

els.newDayBtn.addEventListener("click", async () => {
  const ok = confirm("Reset counters and start a new day? Today's notes will be cleared.");
  if (!ok) return;
  state = createFreshState();
  state.targetsSet = false;
  await saveState();
  els.celebrate.hidden = true;
  showSetup(false);
});

els.dismissCelebrateBtn.addEventListener("click", () => {
  els.celebrate.hidden = true;
});

async function init() {
  await loadState();
  els.dateLabel.textContent = formatDisplayDate(todayKey());

  if (!state.targetsSet) {
    showSetup(false);
  } else {
    showMain();
  }
}

init();
