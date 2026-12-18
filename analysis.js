const SRS_KEY = "vocab_studio_srs_v1";
const CUSTOM_KEY = "vocab_studio_custom_v1";

function loadJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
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

function csvEscape(val) {
  const s = String(val ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

let words = [];
let srs = {};
let analyzedWords = [];

const filterState = {
  search: "",
  category: "All",
  status: "all"
};

function getWordStatus(rec) {
  if (!rec || !rec.last) return "new";
  if (rec.last === "again") return "forgot";
  if (rec.days >= 12 || rec.reps >= 2) return "mastered";
  return "learning";
}

function getRecallScore(rec) {
  if (!rec || !rec.last) return 0;

  const again = rec.againCount || (rec.last === "again" ? 1 : 0);
  const hard = rec.hardCount || (rec.last === "hard" ? 1 : 0);
  const good = rec.goodCount || (rec.last === "good" ? 1 : 0);
  const easy = rec.easyCount || (rec.last === "easy" ? 1 : 0);
  const total = again + hard + good + easy;

  if (total === 0) return rec.last === "again" ? 15 : 65;

  const weighted = (easy * 100 + good * 85 + hard * 50 + again * 10) / total;
  const intervalBonus = Math.min(15, Math.round((rec.days || 0) / 3));
  return Math.min(100, Math.round(weighted * 0.85 + intervalBonus));
}

function formatDueTime(rec) {
  if (!rec || !rec.dueAt) return "Not started";
  const diff = rec.dueAt - Date.now();
  if (diff <= 0) return "Due Now";
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `In ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `In ${hrs}h`;
  const days = Math.round(hrs / 24);
  return `In ${days}d`;
}

function rebuildDataset() {
  words = [...INITIAL_VOCABULARY, ...loadJson(CUSTOM_KEY, [])];
  srs = loadJson(SRS_KEY, {});

  analyzedWords = words.map((w) => {
    const rec = srs[w.id] || null;
    const status = getWordStatus(rec);
    const score = getRecallScore(rec);

    const again = rec ? (rec.againCount || (rec.last === "again" ? 1 : 0)) : 0;
    const hard = rec ? (rec.hardCount || (rec.last === "hard" ? 1 : 0)) : 0;
    const good = rec ? (rec.goodCount || (rec.last === "good" ? 1 : 0)) : 0;
    const easy = rec ? (rec.easyCount || (rec.last === "easy" ? 1 : 0)) : 0;

    return {
      ...w,
      rec,
      status,
      score,
      successCount: good + easy,
      struggleCount: again + hard,
      totalAttempts: again + hard + good + easy,
      isDue: !rec || !rec.dueAt || rec.dueAt <= Date.now()
    };
  });
}

function renderOverview() {
  const total = analyzedWords.length;
  const mastered = analyzedWords.filter((w) => w.status === "mastered").length;
  const learning = analyzedWords.filter((w) => w.status === "learning").length;
  const forgot = analyzedWords.filter((w) => w.status === "forgot").length;
  const fresh = analyzedWords.filter((w) => w.status === "new").length;

  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

  document.getElementById("kpiTotal").textContent = total;
  document.getElementById("kpiMastered").textContent = mastered;
  document.getElementById("kpiMasteredPct").textContent = `${pct(mastered)}%`;

  document.getElementById("kpiLearning").textContent = learning;
  document.getElementById("kpiLearningPct").textContent = `${pct(learning)}%`;

  document.getElementById("kpiForgot").textContent = forgot;
  document.getElementById("kpiForgotPct").textContent = `${pct(forgot)}%`;

  document.getElementById("kpiNew").textContent = fresh;
  document.getElementById("kpiNewPct").textContent = `${pct(fresh)}%`;

  document.getElementById("barMastered").style.width = `${pct(mastered)}%`;
  document.getElementById("barMastered").textContent = pct(mastered) >= 10 ? `${pct(mastered)}%` : "";

  document.getElementById("barLearning").style.width = `${pct(learning)}%`;
  document.getElementById("barLearning").textContent = pct(learning) >= 10 ? `${pct(learning)}%` : "";

  document.getElementById("barForgot").style.width = `${pct(forgot)}%`;
  document.getElementById("barForgot").textContent = pct(forgot) >= 10 ? `${pct(forgot)}%` : "";

  document.getElementById("barNew").style.width = `${pct(fresh)}%`;
  document.getElementById("barNew").textContent = pct(fresh) >= 10 ? `${pct(fresh)}%` : "";

  const retention = total ? Math.round(((mastered * 1 + learning * 0.5) / total) * 100) : 0;
  document.getElementById("overallRetentionScore").textContent = `Retention Score: ${retention}%`;

  const advisorText = document.getElementById("advisorText");
  const btnWeakest = document.getElementById("btnPracticeWeakest");

  const firstForgot = analyzedWords.find((w) => w.status === "forgot");
  const firstDue = analyzedWords.find((w) => w.isDue);

  btnWeakest.href = "index.html";
  btnWeakest.textContent = "Start Revision →";

  if (forgot > 0 && firstForgot) {
    advisorText.textContent = `Aapke ${forgot} shabd "Forgot" list mein hain (jaise "${firstForgot.word}"). Pehle inhe Recall Mode ON karke revise karein.`;
    btnWeakest.href = `index.html?word=${encodeURIComponent(firstForgot.id)}`;
    btnWeakest.textContent = `Revise "${firstForgot.word}" →`;
  } else if (fresh === total) {
    advisorText.textContent = "Abhi tak aapne kisi word ko rate nahi kiya hai. Studio mein jakar Recall Mode ON karein aur 1-4 buttons se test dein.";
  } else if (mastered === total) {
    advisorText.textContent = `Shandaar! Aapko sabhi ${total} words achhe se yaad ho gaye hain. Naye words add karke vocabulary badhayein.`;
  } else {
    advisorText.textContent = `Aapko ${mastered} words pakke yaad hain aur ${learning} words practice mein hain. Agla due word "${firstDue ? firstDue.word : analyzedWords[0].word}" revise karein.`;
    if (firstDue) btnWeakest.href = `index.html?word=${encodeURIComponent(firstDue.id)}`;
  }
}

function renderCategoryBreakdown() {
  const box = document.getElementById("categoryAnalysisBox");
  const cats = [...new Set(analyzedWords.map((w) => w.category))];

  box.innerHTML = cats
    .map((cat) => {
      const items = analyzedWords.filter((w) => w.category === cat);
      const mCount = items.filter((w) => w.status === "mastered").length;
      const lCount = items.filter((w) => w.status === "learning").length;
      const fCount = items.filter((w) => w.status === "forgot").length;
      const mPct = Math.round((mCount / items.length) * 100);
      const lPct = Math.round((lCount / items.length) * 100);
      const fPct = Math.round((fCount / items.length) * 100);

      return `
        <div>
          <div class="d-flex justify-content-between small fw-semibold mb-1">
            <span>${escapeHtml(cat)} <span class="text-muted">(${mCount}/${items.length} याद)</span></span>
            <span>${mPct}% Mastered</span>
          </div>
          <div class="progress" style="height: 10px;">
            <div class="progress-bar bg-success" style="width: ${mPct}%"></div>
            <div class="progress-bar bg-warning" style="width: ${lPct}%"></div>
            <div class="progress-bar bg-danger" style="width: ${fPct}%"></div>
          </div>
        </div>`;
    })
    .join("");
}

function renderWeakSpotlight() {
  const box = document.getElementById("weakWordsSpotlight");
  const weakList = analyzedWords
    .filter((w) => w.status === "forgot" || w.status === "learning" || w.struggleCount > 0)
    .sort((a, b) => a.score - b.score)
    .slice(0, 5);

  if (!weakList.length) {
    box.innerHTML = `
      <div class="p-4 text-center bg-light rounded-3 text-muted small">
        Abhi koi weak ya bhoola hua shabd nahi hai!<br/>
        Vocabulary Studio mein jakar words par 1-4 rating dein.
      </div>`;
    return;
  }

  box.innerHTML = weakList
    .map((w) => {
      const badge = w.status === "forgot"
        ? `<span class="badge bg-danger">Bhool Gaye</span>`
        : `<span class="badge bg-warning text-dark">Learning (${w.score}%)</span>`;

      return `
        <div class="p-2.5 border rounded-3 bg-light d-flex justify-content-between align-items-center gap-2">
          <div>
            <div class="fw-bold">${escapeHtml(w.word)} <span class="text-success small">(${escapeHtml(w.hindiWord)})</span> ${badge}</div>
            <div class="small text-muted">${escapeHtml(w.hindiNote)}</div>
          </div>
          <a href="index.html?word=${encodeURIComponent(w.id)}" class="btn btn-sm btn-outline-danger text-nowrap">
            Practice Now
          </a>
        </div>`;
    })
    .join("");
}

function renderCategoryFilterDropdown() {
  const catSelect = document.getElementById("analysisCatFilter");
  const allCats = ["All", ...new Set(analyzedWords.map((w) => w.category))];
  if (!allCats.includes(filterState.category)) filterState.category = "All";

  catSelect.innerHTML = allCats
    .map((c) => `<option value="${escapeHtml(c)}" ${c === filterState.category ? "selected" : ""}>${escapeHtml(c)}</option>`)
    .join("");
}

function renderTable() {
  const tbody = document.getElementById("analysisTableBody");
  const q = filterState.search.trim().toLowerCase();

  const filtered = analyzedWords.filter((w) => {
    const matchCat = filterState.category === "All" || w.category === filterState.category;
    const matchStatus = filterState.status === "all" || w.status === filterState.status;
    const matchQuery =
      !q ||
      w.word.toLowerCase().includes(q) ||
      w.hindiWord.toLowerCase().includes(q) ||
      w.hindiNote.toLowerCase().includes(q);
    return matchCat && matchStatus && matchQuery;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-muted">Is filter mein koi word nahi mila.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((w) => {
      let statusBadge = `<span class="badge bg-secondary">New (अनदेखा)</span>`;
      if (w.status === "mastered") statusBadge = `<span class="badge bg-success">Yaad Hai (Mastered)</span>`;
      else if (w.status === "learning") statusBadge = `<span class="badge bg-warning text-dark">Learning</span>`;
      else if (w.status === "forgot") statusBadge = `<span class="badge bg-danger">Bhool Gaye (Forgot)</span>`;

      const barColor = w.score >= 75 ? "bg-success" : w.score >= 40 ? "bg-warning" : "bg-danger";

      return `
        <tr>
          <td>
            <div class="fw-bold">${escapeHtml(w.word)} <span class="text-success">(${escapeHtml(w.hindiWord)})</span></div>
            <div class="text-muted">${escapeHtml(w.hindiNote)}</div>
          </td>
          <td><span class="badge bg-light text-dark border">${escapeHtml(w.category)}</span></td>
          <td>${statusBadge}</td>
          <td style="min-width: 120px;">
            <div class="d-flex align-items-center gap-2">
              <div class="progress flex-grow-1" style="height: 7px;">
                <div class="progress-bar ${barColor}" style="width: ${w.score}%"></div>
              </div>
              <span class="fw-semibold">${w.score}%</span>
            </div>
          </td>
          <td>
            <span class="text-success fw-semibold">${w.successCount} याद</span> /
            <span class="text-danger fw-semibold">${w.struggleCount} भूले</span>
          </td>
          <td><span class="text-muted fw-semibold">${escapeHtml(formatDueTime(w.rec))}</span></td>
          <td class="text-end">
            <a href="index.html?word=${encodeURIComponent(w.id)}" class="btn btn-sm btn-outline-primary py-0 px-2">
              Open
            </a>
          </td>
        </tr>`;
    })
    .join("");
}

function renderAnalysisAll() {
  rebuildDataset();
  renderCategoryFilterDropdown();
  renderOverview();
  renderCategoryBreakdown();
  renderWeakSpotlight();
  renderTable();
}

// Event Listeners
document.getElementById("analysisSearch").addEventListener("input", (e) => {
  filterState.search = e.target.value;
  renderTable();
});

document.getElementById("analysisCatFilter").addEventListener("change", (e) => {
  filterState.category = e.target.value;
  renderTable();
});

document.querySelectorAll(".status-filter-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".status-filter-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filterState.status = btn.dataset.status;
    renderTable();
  });
});

document.getElementById("btnExportCsv").addEventListener("click", () => {
  const headers = ["Word", "Hindi", "Meaning", "Category", "Status", "Recall_Score_%", "Remembered_Count", "Forgot_Count"];
  const rows = analyzedWords.map((w) => [
    csvEscape(w.word),
    csvEscape(w.hindiWord),
    csvEscape(w.hindiNote),
    csvEscape(w.category),
    csvEscape(w.status),
    w.score,
    w.successCount,
    w.struggleCount
  ]);

  const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `vocab-recall-analysis-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// Live update when index.html updates localStorage
window.addEventListener("storage", (e) => {
  if (e.key === SRS_KEY || e.key === CUSTOM_KEY || e.key === null) {
    renderAnalysisAll();
  }
});

// Init
renderAnalysisAll();