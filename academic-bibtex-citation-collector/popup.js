import {
  buildCitationKey,
  exportLibraryToBib,
  exportLibraryToCsv,
  extractIdentifiersFromPage,
  fetchArxivPaper,
  fetchCrossrefWork,
  formatApa7,
  formatBibtex,
  formatIeee,
  parseManualLookupInput,
  resolvePaperFromExtraction,
} from "./src/citation.mjs";

const STORAGE_KEY = "abcc_saved_papers_v1";

const els = {
  lookupForm: document.getElementById("lookupForm"),
  lookupInput: document.getElementById("lookupInput"),
  resolveBtn: document.getElementById("resolveBtn"),
  rescanBtn: document.getElementById("rescanBtn"),
  statusBanner: document.getElementById("statusBanner"),
  savedBadge: document.getElementById("savedBadge"),
  emptyState: document.getElementById("emptyState"),
  paperSection: document.getElementById("paperSection"),
  paperSourceBadge: document.getElementById("paperSourceBadge"),
  paperKeyBadge: document.getElementById("paperKeyBadge"),
  paperYearBadge: document.getElementById("paperYearBadge"),
  paperTitle: document.getElementById("paperTitle"),
  paperAuthors: document.getElementById("paperAuthors"),
  paperVenue: document.getElementById("paperVenue"),
  detectedIdsRow: document.getElementById("detectedIdsRow"),
  citationPreview: document.getElementById("citationPreview"),
  copyBtn: document.getElementById("copyBtn"),
  saveBtn: document.getElementById("saveBtn"),
  tabButtons: Array.from(document.querySelectorAll(".tab-btn")),
  libraryCount: document.getElementById("libraryCount"),
  libraryEmpty: document.getElementById("libraryEmpty"),
  libraryList: document.getElementById("libraryList"),
  libraryFooter: document.getElementById("libraryFooter"),
  copyAllBibBtn: document.getElementById("copyAllBibBtn"),
  exportBibBtn: document.getElementById("exportBibBtn"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  clearLibraryBtn: document.getElementById("clearLibraryBtn"),
  quickTryButtons: Array.from(document.querySelectorAll("[data-lookup]")),
};

const state = {
  currentPaper: null,
  activeFormat: "bibtex",
  savedPapers: [],
  busy: false,
};

function setStatus(message, tone = "neutral") {
  els.statusBanner.textContent = message;
  els.statusBanner.classList.remove("status-ok", "status-err");
  if (tone === "ok") els.statusBanner.classList.add("status-ok");
  if (tone === "err") els.statusBanner.classList.add("status-err");
}

function setBusy(isBusy) {
  state.busy = isBusy;
  els.resolveBtn.disabled = isBusy;
  els.rescanBtn.disabled = isBusy;
}

function formatAuthorsSummary(authors) {
  if (!Array.isArray(authors) || authors.length === 0) {
    return "Unknown authors";
  }
  const names = authors.map((a) =>
    a.literal ? a.literal : a.given ? `${a.given} ${a.family}`.trim() : a.family
  );
  if (names.length <= 4) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} + ${names.length - 3} more (${names.length} authors)`;
}

function formatCitationByType(paper, format) {
  if (!paper) return "";
  if (format === "apa7") return formatApa7(paper);
  if (format === "ieee") return formatIeee(paper);
  return formatBibtex(paper);
}

function isPaperSaved(paper) {
  if (!paper) return false;
  const targetId = String(paper.id || "").toLowerCase();
  return state.savedPapers.some((item) => String(item.id || "").toLowerCase() === targetId);
}

function updateSaveButtonState() {
  if (!state.currentPaper) return;
  const saved = isPaperSaved(state.currentPaper);
  els.saveBtn.textContent = saved ? "Saved in List ✓" : "Save to Reading List";
}

function renderActivePaper() {
  const paper = state.currentPaper;
  if (!paper) {
    els.paperSection.hidden = true;
    els.emptyState.hidden = false;
    return;
  }

  els.emptyState.hidden = true;
  els.paperSection.hidden = false;

  const sourceLabel =
    paper.source === "crossref"
      ? "Crossref DOI"
      : paper.source === "arxiv"
        ? "ArXiv Atom"
        : paper.source === "highwire"
          ? "Page Meta"
          : "Manual";

  els.paperSourceBadge.textContent = sourceLabel;
  els.paperKeyBadge.textContent = buildCitationKey(paper);
  els.paperYearBadge.textContent = paper.year ? String(paper.year) : "n.d.";

  els.paperTitle.textContent = paper.title || "Untitled Work";
  els.paperAuthors.textContent = formatAuthorsSummary(paper.authors);

  const venueParts = [];
  if (paper.journal || paper.booktitle) venueParts.push(paper.journal || paper.booktitle);
  if (paper.volume) {
    venueParts.push(paper.issue ? `Vol. ${paper.volume} (${paper.issue})` : `Vol. ${paper.volume}`);
  }
  if (paper.pages) venueParts.push(`pp. ${paper.pages}`);
  if (!venueParts.length && paper.primaryClass) venueParts.push(`arXiv [${paper.primaryClass}]`);
  els.paperVenue.textContent = venueParts.join(" · ");

  els.detectedIdsRow.replaceChildren();
  const idTags = [];
  if (paper.doi) idTags.push(`DOI: ${paper.doi}`);
  if (paper.arxivId) idTags.push(`arXiv: ${paper.arxivId}`);
  if (paper.pmid) idTags.push(`PMID: ${paper.pmid}`);

  if (idTags.length > 0) {
    els.detectedIdsRow.hidden = false;
    for (const label of idTags) {
      const span = document.createElement("span");
      span.className = "id-tag";
      span.textContent = label;
      els.detectedIdsRow.appendChild(span);
    }
  } else {
    els.detectedIdsRow.hidden = true;
  }

  els.citationPreview.textContent = formatCitationByType(paper, state.activeFormat);
  updateSaveButtonState();
}

function renderLibrary() {
  const papers = state.savedPapers;
  const count = papers.length;

  els.savedBadge.textContent = `${count} saved`;
  els.libraryCount.textContent = String(count);

  const hasItems = count > 0;
  els.libraryEmpty.hidden = hasItems;
  els.libraryList.hidden = !hasItems;
  els.libraryFooter.hidden = !hasItems;
  els.copyAllBibBtn.disabled = !hasItems;
  els.exportBibBtn.disabled = !hasItems;
  els.exportCsvBtn.disabled = !hasItems;

  els.libraryList.replaceChildren();
  const activeId = state.currentPaper ? String(state.currentPaper.id || "").toLowerCase() : "";

  for (const paper of papers) {
    const li = document.createElement("li");
    li.className = "library-item";
    if (activeId && String(paper.id || "").toLowerCase() === activeId) {
      li.classList.add("selected");
    }

    const main = document.createElement("div");
    main.className = "library-item-main";
    main.title = "Click to preview & copy citations";
    main.addEventListener("click", () => {
      state.currentPaper = paper;
      renderActivePaper();
      renderLibrary();
      setStatus(`Loaded "${buildCitationKey(paper)}" from Reading List.`, "ok");
    });

    const titleEl = document.createElement("div");
    titleEl.className = "library-item-title";
    titleEl.textContent = paper.title || "Untitled Work";

    const subEl = document.createElement("div");
    subEl.className = "library-item-sub";

    const keySpan = document.createElement("span");
    keySpan.className = "library-item-key";
    keySpan.textContent = `[${buildCitationKey(paper)}]`;

    const venueSpan = document.createElement("span");
    const venueName = paper.journal || paper.booktitle || (paper.arxivId ? "arXiv" : "Reference");
    venueSpan.textContent = `${paper.year || "n.d."} · ${venueName}`;

    subEl.append(keySpan, venueSpan);
    main.append(titleEl, subEl);

    const actions = document.createElement("div");
    actions.className = "library-item-actions";

    const quickCopyBtn = document.createElement("button");
    quickCopyBtn.type = "button";
    quickCopyBtn.className = "mini-btn";
    quickCopyBtn.textContent = "Bib";
    quickCopyBtn.title = "Copy BibTeX entry";
    quickCopyBtn.addEventListener("click", async () => {
      await copyTextWithFeedback(formatBibtex(paper), quickCopyBtn, "✓");
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "mini-btn mini-btn-del";
    deleteBtn.textContent = "×";
    deleteBtn.title = "Remove from Reading List";
    deleteBtn.addEventListener("click", async () => {
      await removePaperFromLibrary(paper.id);
    });

    actions.append(quickCopyBtn, deleteBtn);
    li.append(main, actions);
    els.libraryList.appendChild(li);
  }
}

async function loadLibrary() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  const result = await chrome.storage.local.get(STORAGE_KEY);
  state.savedPapers = Array.isArray(result?.[STORAGE_KEY]) ? result[STORAGE_KEY] : [];
  renderLibrary();
}

async function persistLibrary() {
  if (typeof chrome === "undefined" || !chrome.storage?.local) return;
  await chrome.storage.local.set({ [STORAGE_KEY]: state.savedPapers });
  renderLibrary();
  updateSaveButtonState();
}

async function saveCurrentPaper() {
  if (!state.currentPaper) return;
  const targetId = String(state.currentPaper.id || "").toLowerCase();
  const existingIdx = state.savedPapers.findIndex(
    (item) => String(item.id || "").toLowerCase() === targetId
  );

  const entry = {
    ...state.currentPaper,
    savedAt: new Date().toISOString(),
  };

  if (existingIdx >= 0) {
    state.savedPapers[existingIdx] = entry;
  } else {
    state.savedPapers.unshift(entry);
  }

  await persistLibrary();
  setStatus(`Saved "${buildCitationKey(entry)}" to your Reading List.`, "ok");
}

async function removePaperFromLibrary(paperId) {
  const target = String(paperId || "").toLowerCase();
  state.savedPapers = state.savedPapers.filter(
    (item) => String(item.id || "").toLowerCase() !== target
  );
  await persistLibrary();
  setStatus("Removed paper from Reading List.");
}

async function clearLibrary() {
  if (state.savedPapers.length === 0) return;
  state.savedPapers = [];
  await persistLibrary();
  setStatus("Cleared Reading List.");
}

async function copyTextWithFeedback(text, buttonEl, tempLabel = "Copied!") {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (buttonEl) {
      const original = buttonEl.textContent;
      buttonEl.textContent = tempLabel;
      setTimeout(() => {
        buttonEl.textContent = original;
      }, 1200);
    }
  } catch {
    setStatus("Clipboard copy failed. Select text in preview and copy manually.", "err");
  }
}

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

async function handleLookup(rawInput) {
  const parsed = parseManualLookupInput(rawInput);
  if (!parsed.type || !parsed.id) {
    setStatus("Enter a valid DOI (10.xxxx/...) or ArXiv ID (e.g. 1706.03762).", "err");
    return;
  }

  setBusy(true);
  setStatus(`Looking up ${parsed.type.toUpperCase()} ${parsed.id}...`);

  try {
    const paper =
      parsed.type === "doi"
        ? await fetchCrossrefWork(parsed.id)
        : await fetchArxivPaper(parsed.id);
    state.currentPaper = paper;
    renderActivePaper();
    renderLibrary();
    setStatus(`Resolved via ${parsed.type === "doi" ? "Crossref" : "ArXiv"}: ${paper.id}`, "ok");
  } catch (err) {
    setStatus(err instanceof Error ? err.message : "Lookup failed.", "err");
  } finally {
    setBusy(false);
  }
}

async function scanActiveTab() {
  if (typeof chrome === "undefined" || !chrome.tabs?.query) {
    setStatus("Ready for manual DOI or ArXiv lookup.");
    renderActivePaper();
    return;
  }

  setBusy(true);
  setStatus("Scanning active research tab...");

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    if (!tab || !tab.id) {
      setStatus("No active browser tab found.");
      renderActivePaper();
      return;
    }

    const tabUrl = tab.url || "";
    const isRestricted = /^(chrome|edge|about|chrome-extension|devtools):/i.test(tabUrl);
    if (isRestricted) {
      state.currentPaper = null;
      renderActivePaper();
      setStatus("Open a research paper tab or paste a DOI / ArXiv ID above.");
      return;
    }

    let pageData = null;

    try {
      pageData = await chrome.tabs.sendMessage(tab.id, { type: "ABCC_SCAN_PAGE" });
    } catch {
      // Content script may not be pre-injected on non-listed domains or fresh tabs.
    }

    if (!pageData && chrome.scripting?.executeScript) {
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content.js"],
        });
        pageData = results?.[0]?.result || null;
      } catch {
        // Fallback to URL/title inspection (works on built-in PDF viewer URLs like arxiv.org/pdf/...).
      }
    }

    if (!pageData) {
      pageData = { url: tabUrl, title: tab.title || "", text: "", metaTags: {} };
    }

    const extracted = extractIdentifiersFromPage(pageData);
    if (!extracted.primaryType) {
      state.currentPaper = null;
      renderActivePaper();
      setStatus("No DOI or ArXiv ID found on this page. Try manual lookup above.");
      return;
    }

    if (extracted.doi && !els.lookupInput.value) {
      els.lookupInput.value = extracted.doi;
    } else if (extracted.arxivId && !els.lookupInput.value) {
      els.lookupInput.value = extracted.arxivId;
    }

    setStatus(`Detected ${extracted.primaryType.toUpperCase()} (${extracted.primaryId}) — fetching metadata...`);
    const paper = await resolvePaperFromExtraction(extracted);
    state.currentPaper = paper;
    renderActivePaper();
    renderLibrary();
    setStatus(`Captured ${paper.source === "highwire" ? "from page meta tags" : `via ${paper.source}`}.`, "ok");
  } catch (err) {
    state.currentPaper = null;
    renderActivePaper();
    setStatus(err instanceof Error ? err.message : "Failed to extract citation.", "err");
  } finally {
    setBusy(false);
  }
}

function wireEvents() {
  els.lookupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await handleLookup(els.lookupInput.value);
  });

  els.rescanBtn.addEventListener("click", async () => {
    els.lookupInput.value = "";
    await scanActiveTab();
  });

  for (const btn of els.tabButtons) {
    btn.addEventListener("click", () => {
      state.activeFormat = btn.dataset.format || "bibtex";
      for (const item of els.tabButtons) {
        const active = item === btn;
        item.classList.toggle("active", active);
        item.setAttribute("aria-selected", active ? "true" : "false");
      }
      if (state.currentPaper) {
        els.citationPreview.textContent = formatCitationByType(state.currentPaper, state.activeFormat);
      }
    });
  }

  els.copyBtn.addEventListener("click", async () => {
    if (!state.currentPaper) return;
    const text = formatCitationByType(state.currentPaper, state.activeFormat);
    await copyTextWithFeedback(text, els.copyBtn, "Copied ✓");
  });

  els.saveBtn.addEventListener("click", async () => {
    await saveCurrentPaper();
  });

  els.copyAllBibBtn.addEventListener("click", async () => {
    if (state.savedPapers.length === 0) return;
    const bib = exportLibraryToBib(state.savedPapers);
    await copyTextWithFeedback(bib, els.copyAllBibBtn, "Copied ✓");
  });

  els.exportBibBtn.addEventListener("click", () => {
    if (state.savedPapers.length === 0) return;
    const bib = exportLibraryToBib(state.savedPapers);
    triggerDownload("bibliography.bib", bib, "application/x-bibtex;charset=utf-8");
    setStatus(`Exported ${state.savedPapers.length} entries to bibliography.bib`, "ok");
  });

  els.exportCsvBtn.addEventListener("click", () => {
    if (state.savedPapers.length === 0) return;
    const csv = exportLibraryToCsv(state.savedPapers);
    triggerDownload("bibliography.csv", csv, "text/csv;charset=utf-8");
    setStatus(`Exported ${state.savedPapers.length} entries to bibliography.csv`, "ok");
  });

  els.clearLibraryBtn.addEventListener("click", async () => {
    await clearLibrary();
  });

  for (const chip of els.quickTryButtons) {
    chip.addEventListener("click", async () => {
      const id = chip.dataset.lookup || "";
      els.lookupInput.value = id;
      await handleLookup(id);
    });
  }
}

async function init() {
  wireEvents();
  await loadLibrary();
  await scanActiveTab();
}

document.addEventListener("DOMContentLoaded", init);
