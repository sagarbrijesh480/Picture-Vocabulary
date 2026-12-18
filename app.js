const SRS_KEY = "vocab_studio_srs_v1";
const CUSTOM_KEY = "vocab_studio_custom_v1";

const state = {
  words: [...INITIAL_VOCABULARY, ...loadJson(CUSTOM_KEY, [])],
  srs: loadJson(SRS_KEY, {}),
  category: "All",
  search: "",
  index: 0,
  lang: "hindi",
  recallMode: false,
  revealed: false,
  rate: 1.0,
  autoSlider: false
};

let seqTimer = null;
let autoTimer = null;

function loadJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function escapeHtml(str = "") {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[m]));
}

function getFilteredWords() {
  const q = state.search.trim().toLowerCase();
  return state.words.filter((w) => {
    const matchCat = state.category === "All" || w.category === state.category;
    const matchSearch =
      !q ||
      w.word.toLowerCase().includes(q) ||
      w.hindiWord.toLowerCase().includes(q) ||
      w.hindiNote.toLowerCase().includes(q) ||
      (w.definition || "").toLowerCase().includes(q);
    return matchCat && matchSearch;
  });
}

function getCurrentWord() {
  const list = getFilteredWords();
  if (!list.length) return null;
  if (state.index >= list.length) state.index = 0;
  if (state.index < 0) state.index = list.length - 1;
  return list[state.index];
}

// Pure SRS interval calculation (does not mutate attempt counters)
function computeNextCard(card, rating, recordAttempt = false) {
  const prev = card || {
    reps: 0,
    days: 0,
    ease: 2.5,
    againCount: 0,
    hardCount: 0,
    goodCount: 0,
    easyCount: 0
  };

  let { reps, days, ease } = prev;
  const counts = {
    againCount: (prev.againCount || 0) + (recordAttempt && rating === "again" ? 1 : 0),
    hardCount: (prev.hardCount || 0) + (recordAttempt && rating === "hard" ? 1 : 0),
    goodCount: (prev.goodCount || 0) + (recordAttempt && rating === "good" ? 1 : 0),
    easyCount: (prev.easyCount || 0) + (recordAttempt && rating === "easy" ? 1 : 0),
    ...(recordAttempt ? { lastReviewed: Date.now() } : {})
  };

  if (rating === "again") {
    return {
      ...counts,
      reps: 0,
      days: 0,
      ease: Math.max(1.3, ease - 0.2),
      last: "again",
      dueAt: Date.now() + 600000
    };
  }
  if (rating === "hard") {
    days = reps === 0 ? 4 : Math.max(1, Math.round(days * 1.2));
    return {
      ...counts,
      reps: reps + 1,
      days,
      ease: Math.max(1.3, ease - 0.15),
      last: "hard",
      dueAt: Date.now() + days * 86400000
    };
  }
  if (rating === "good") {
    days = reps === 0 ? 12 : reps === 1 ? 30 : Math.round(days * ease);
    return {
      ...counts,
      reps: reps + 1,
      days,
      ease,
      last: "good",
      dueAt: Date.now() + days * 86400000
    };
  }
  // easy
  days = reps === 0 ? 36 : Math.round((days || 12) * ease * 1.3);
  return {
    ...counts,
    reps: reps + 1,
    days,
    ease: Math.min(3.2, ease + 0.15),
    last: "easy",
    dueAt: Date.now() + days * 86400000
  };
}

function formatDays(days) {
  if (!days) return "<10m";
  if (days < 30) return `${days}d`;
  return `${(days / 30).toFixed(1)}mo`;
}

function getWordStatus(srsRecord) {
  if (!srsRecord || !srsRecord.last) return "new";
  if (srsRecord.last === "again") return "forgot";
  if (srsRecord.days >= 12 || srsRecord.reps >= 2) return "mastered";
  return "learning";
}

// --- Text-to-Speech (TTS) ---
function stopSpeech(keepAuto = false) {
  clearTimeout(seqTimer);
  clearTimeout(autoTimer);
  if (!keepAuto) state.autoSlider = false;
  if ("speechSynthesis" in window) speechSynthesis.cancel();

  document.getElementById("speakingIndicator").classList.add("opacity-0");
  document.querySelectorAll(".stage-box").forEach((el) => el.classList.remove("tts-highlight"));
  updateAutoSliderButton();
}

function speakText(text, lang, stageId, onDone) {
  if (!text) return;
  if (!("speechSynthesis" in window)) {
    if (onDone) onDone();
    return;
  }
  speechSynthesis.cancel();

  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = lang;
  utter.rate = state.rate;

  utter.onstart = () => {
    document.getElementById("speakingIndicator").classList.remove("opacity-0");
    document.querySelectorAll(".stage-box").forEach((el) => el.classList.remove("tts-highlight"));
    if (stageId) document.getElementById(stageId)?.classList.add("tts-highlight");
  };

  utter.onend = () => {
    document.getElementById("speakingIndicator").classList.add("opacity-0");
    document.querySelectorAll(".stage-box").forEach((el) => el.classList.remove("tts-highlight"));
    if (onDone) onDone();
  };

  utter.onerror = () => {
    document.getElementById("speakingIndicator").classList.add("opacity-0");
    document.querySelectorAll(".stage-box").forEach((el) => el.classList.remove("tts-highlight"));
  };

  speechSynthesis.speak(utter);
}

function getSpeechPart(w, part) {
  if (part === "word") {
    return state.lang === "english"
      ? { text: w.word, lang: "en-US" }
      : { text: `${w.hindiWord}. ${w.word}`, lang: "hi-IN" };
  }
  if (part === "meaning") {
    return { text: w.hindiNote, lang: "hi-IN" };
  }
  return state.lang === "english"
    ? { text: `${w.definition}. Example: ${w.example}`, lang: "en-US" }
    : { text: `${w.hindiDefinition}. उदाहरण: ${w.hindiExample}`, lang: "hi-IN" };
}

function playFullSlide() {
  const w = getCurrentWord();
  if (!w) return;
  state.revealed = true;
  renderSlide();

  const s1 = getSpeechPart(w, "word");
  const s2 = getSpeechPart(w, "meaning");
  const s3 = getSpeechPart(w, "description");

  speakText(s1.text, s1.lang, "stageWord", () => {
    seqTimer = setTimeout(() => {
      speakText(s2.text, s2.lang, "stageMeaning", () => {
        seqTimer = setTimeout(() => {
          speakText(s3.text, s3.lang, "stageDesc", () => {
            if (state.autoSlider) {
              const len = getFilteredWords().length;
              if (!len) return;
              autoTimer = setTimeout(() => {
                state.index = (state.index + 1) % len;
                state.revealed = false;
                renderAll();
                playFullSlide();
              }, 900);
            }
          });
        }, 300);
      });
    }, 300);
  });
}

function updateAutoSliderButton() {
  const btn = document.getElementById("btnAutoSlider");
  btn.textContent = state.autoSlider ? "Auto-Slider: ON" : "Auto-Slider: OFF";
  btn.className = state.autoSlider
    ? "btn btn-sm btn-danger fw-semibold"
    : "btn btn-sm btn-success fw-semibold";
}

// --- Render Functions ---
function renderCategories() {
  const select = document.getElementById("categorySelect");
  const cats = ["All", ...new Set(state.words.map((w) => w.category))];
  if (!cats.includes(state.category)) state.category = "All";

  select.innerHTML = cats
    .map((c) => `<option value="${escapeHtml(c)}" ${c === state.category ? "selected" : ""}>${escapeHtml(c)}</option>`)
    .join("");
}

function renderSlide() {
  const list = getFilteredWords();
  const w = getCurrentWord();
  document.getElementById("slideCounter").textContent = list.length ? `${state.index + 1} / ${list.length}` : "0 / 0";

  if (!w) {
    document.getElementById("wordMain").textContent = "कोई शब्द नहीं मिला";
    document.getElementById("wordSub").textContent = "";
    document.getElementById("wordMeaning").textContent = "";
    document.getElementById("wordDef").textContent = "";
    document.getElementById("wordExample").textContent = "";
    document.getElementById("visualBox").innerHTML = "";
    return;
  }


document.getElementById("cardCategory").textContent = w.category;

const visualBox = document.getElementById("visualBox");

visualBox.innerHTML = "";

if (w.image) {
    const img = document.createElement("img");

    img.src = w.image;
    img.alt = w.word || "Vocabulary Image";
    img.className = "vocabulary-image";

    visualBox.appendChild(img);
}

document.getElementById("wordPos").textContent = w.pos || "";
document.getElementById("wordPhonetic").textContent = w.phonetic || "";


  if (state.lang === "hindi") {
    document.getElementById("wordMain").textContent = w.hindiWord;
    document.getElementById("wordSub").textContent = w.word;
    document.getElementById("wordMeaning").textContent = w.hindiNote;
    document.getElementById("wordDef").textContent = w.hindiDefinition || "";
    document.getElementById("wordExample").textContent = w.hindiExample ? `"${w.hindiExample}"` : "";
  } else if (state.lang === "both") {
    document.getElementById("wordMain").textContent = w.word;
    document.getElementById("wordSub").textContent = w.hindiWord;
    document.getElementById("wordMeaning").textContent = w.hindiNote;
    document.getElementById("wordDef").textContent = `${w.hindiDefinition || ""} | ${w.definition || ""}`;
    document.getElementById("wordExample").textContent = `"${w.hindiExample || ""}" — "${w.example || ""}"`;
  } else {
    document.getElementById("wordMain").textContent = w.word;
    document.getElementById("wordSub").textContent = w.hindiWord;
    document.getElementById("wordMeaning").textContent = w.hindiNote;
    document.getElementById("wordDef").textContent = w.definition || "";
    document.getElementById("wordExample").textContent = w.example ? `"${w.example}"` : "";
  }

  // Recall Mode Visibility
  const hideMeaning = state.recallMode && !state.revealed;
  document.getElementById("recallBox").classList.toggle("d-none", !hideMeaning);
  document.getElementById("recallBox").classList.toggle("d-flex", hideMeaning);
  document.getElementById("meaningContainer").classList.toggle("d-none", hideMeaning);

  // SRS Intervals Preview
  const card = state.srs[w.id];
  const status = getWordStatus(card);
  document.getElementById("cardStatus").textContent = status.toUpperCase();
  document.getElementById("intAgain").textContent = formatDays(computeNextCard(card, "again", false).days);
  document.getElementById("intHard").textContent = formatDays(computeNextCard(card, "hard", false).days);
  document.getElementById("intGood").textContent = formatDays(computeNextCard(card, "good", false).days);
  document.getElementById("intEasy").textContent = formatDays(computeNextCard(card, "easy", false).days);
}

function renderStats() {
  const now = Date.now();
  let mastered = 0, learning = 0, weak = 0, due = 0;

  state.words.forEach((w) => {
    const rec = state.srs[w.id];
    const st = getWordStatus(rec);
    if (!rec || !rec.dueAt || rec.dueAt <= now) due++;
    if (st === "mastered") mastered++;
    else if (st === "learning") learning++;
    else weak++;
  });

  document.getElementById("dueBadge").textContent = `Due: ${due}`;
  document.getElementById("miniMastered").textContent = mastered;
  document.getElementById("miniLearning").textContent = learning;
  document.getElementById("miniWeak").textContent = weak;
}

function renderAll() {
  renderSlide();
  renderStats();
}

// --- Event Listeners ---
document.getElementById("searchInput").addEventListener("input", (e) => {
  state.search = e.target.value;
  state.index = 0;
  renderAll();
});

document.getElementById("categorySelect").addEventListener("change", (e) => {
  state.category = e.target.value;
  state.index = 0;
  renderAll();
});

document.querySelectorAll(".lang-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".lang-btn").forEach((b) => {
      b.classList.remove("btn-light", "active");
      b.classList.add("btn-outline-light");
    });
    btn.classList.remove("btn-outline-light");
    btn.classList.add("btn-light", "active");
    state.lang = btn.dataset.lang;
    renderSlide();
  });
});

document.getElementById("btnRecallToggle").addEventListener("click", (e) => {
  state.recallMode = !state.recallMode;
  state.revealed = false;
  e.target.textContent = `Recall Mode: ${state.recallMode ? "ON" : "OFF"}`;
  renderSlide();
});

document.getElementById("btnReveal").addEventListener("click", () => {
  state.revealed = true;
  renderSlide();
});

document.getElementById("btnPrev").addEventListener("click", () => {
  stopSpeech(state.autoSlider);
  state.index--;
  state.revealed = false;
  renderSlide();
});

document.getElementById("btnNext").addEventListener("click", () => {
  stopSpeech(state.autoSlider);
  state.index++;
  state.revealed = false;
  renderSlide();
});

document.getElementById("btnSpeakWord").addEventListener("click", () => {
  const w = getCurrentWord();
  if (!w) return;
  const p = getSpeechPart(w, "word");
  speakText(p.text, p.lang, "stageWord");
});

document.getElementById("btnSpeakMeaning").addEventListener("click", () => {
  const w = getCurrentWord();
  if (!w) return;
  const p = getSpeechPart(w, "meaning");
  speakText(p.text, p.lang, "stageMeaning");
});

document.getElementById("btnSpeakDesc").addEventListener("click", () => {
  const w = getCurrentWord();
  if (!w) return;
  const p = getSpeechPart(w, "description");
  speakText(p.text, p.lang, "stageDesc");
});

document.getElementById("btnPlaySequence").addEventListener("click", () => playFullSlide());
document.getElementById("btnStopAudio").addEventListener("click", () => stopSpeech(false));

document.getElementById("btnAutoSlider").addEventListener("click", () => {
  if (state.autoSlider) {
    stopSpeech(false);
  } else {
    state.autoSlider = true;
    updateAutoSliderButton();
    playFullSlide();
  }
});

document.getElementById("speedSelect").addEventListener("change", (e) => {
  state.rate = parseFloat(e.target.value) || 1.0;
});

document.querySelectorAll(".rate-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const w = getCurrentWord();
    if (!w) return;
    state.srs[w.id] = computeNextCard(state.srs[w.id], btn.dataset.rate, true);
    saveJson(SRS_KEY, state.srs);
    state.index++;
    state.revealed = false;
    renderAll();
  });
});

document.getElementById("btnResetSrs").addEventListener("click", () => {
  if (confirm("Kya aap saari progress reset karna chahte hain?")) {
    state.srs = {};
    saveJson(SRS_KEY, {});
    renderAll();
  }
});

document.getElementById("addWordForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const defText = document.getElementById("inpDef").value.trim();
  const exText = document.getElementById("inpExample").value.trim();

  const newWord = {
    id: `custom-${Date.now()}`,
    word: document.getElementById("inpWord").value.trim(),
    hindiWord: document.getElementById("inpHindi").value.trim(),
    category: document.getElementById("inpCategory").value.trim() || "Everyday",
    pos: document.getElementById("inpPos").value.trim() || "noun",
    phonetic: "",
    hindiNote: document.getElementById("inpNote").value.trim(),
    definition: defText,
    hindiDefinition: defText,
    example: exText,
    hindiExample: exText,
    visual: `<svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="70" fill="#e0e7ff"/><text x="100" y="112" text-anchor="middle" font-size="36" font-weight="bold" fill="#4f46e5">★</text></svg>`
  };

  const customList = loadJson(CUSTOM_KEY, []);
  customList.push(newWord);
  saveJson(CUSTOM_KEY, customList);
  state.words.push(newWord);

  e.target.reset();
  const modalEl = document.getElementById("addWordModal");
  const modalInstance = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
  modalInstance.hide();

  renderCategories();
  renderAll();
});

// Keyboard Shortcuts
document.addEventListener("keydown", (e) => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  if (document.querySelector(".modal.show")) return;
  if (e.key === "ArrowLeft") document.getElementById("btnPrev").click();
  if (e.key === "ArrowRight") document.getElementById("btnNext").click();
  if (e.key === "1") document.querySelector('[data-rate="again"]')?.click();
  if (e.key === "2") document.querySelector('[data-rate="hard"]')?.click();
  if (e.key === "3") document.querySelector('[data-rate="good"]')?.click();
  if (e.key === "4") document.querySelector('[data-rate="easy"]')?.click();
  if (e.code === "Space") {
    e.preventDefault();
    if (state.recallMode && !state.revealed) {
      state.revealed = true;
      renderSlide();
    } else {
      document.getElementById("btnSpeakWord").click();
    }
  }
});

// Handle direct word jump from analysis.html (?word=prism)
const params = new URLSearchParams(window.location.search);
const targetWordId = params.get("word");
if (targetWordId) {
  const foundIdx = state.words.findIndex((item) => item.id === targetWordId);
  if (foundIdx !== -1) state.index = foundIdx;
}

// Init
renderCategories();
renderAll();