import {
  normalizeTableMatrix,
  toCsv,
  toTsv,
  buildXlsxBytes,
  parsePastedInput
} from './src/core.mjs';

const STORAGE_KEY = 'tiee_preferences_v1';

const SAMPLE_INVOICE_HTML = `<div class="invoice-doc">
  <div><strong>Northwind Logistics LLC</strong> &mdash; Invoice #: INV-2026-4819 | Issue Date: 2026-12-15</div>
  <table>
    <thead>
      <tr>
        <th>SKU / Item</th>
        <th>Qty</th>
        <th>Unit Price</th>
        <th>Discount</th>
        <th>Line Total</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Dedicated Cloud Compute Cluster (c7g.4xlarge)</td>
        <td>2</td>
        <td>$1,240.50</td>
        <td>0%</td>
        <td>$2,481.00</td>
      </tr>
      <tr>
        <td>Managed PostgreSQL High-Availability Replica</td>
        <td>1</td>
        <td>$680.00</td>
        <td>10.0%</td>
        <td>$612.00</td>
      </tr>
      <tr>
        <td>Annual Bandwidth Credit Adjustment</td>
        <td>1</td>
        <td>($150.00)</td>
        <td>0%</td>
        <td>($150.00)</td>
      </tr>
      <tr>
        <td colspan="4">Subtotal</td>
        <td>$2,943.00</td>
      </tr>
      <tr>
        <td colspan="4">Tax (8.5%)</td>
        <td>$250.16</td>
      </tr>
      <tr>
        <td colspan="4">Total Due</td>
        <td>$3,193.16</td>
      </tr>
    </tbody>
  </table>
</div>`;

const SAMPLE_SPAN_HTML = `<table>
  <caption>Regional Revenue Breakdown (EUR)</caption>
  <thead>
    <tr>
      <th rowspan="2">Region</th>
      <th colspan="2">Q4 SaaS Subscriptions</th>
      <th rowspan="2">Growth</th>
    </tr>
    <tr>
      <th>Recurring</th>
      <th>Recurring</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td rowspan="2">DACH Enterprise</td>
      <td>EUR 1.234,56</td>
      <td>EUR 2.450,00</td>
      <td>12.5%</td>
    </tr>
    <tr>
      <td>EUR 890,40</td>
      <td>EUR 1.120,00</td>
      <td>8.25%</td>
    </tr>
    <tr>
      <td>Nordics Mid-Market</td>
      <td>EUR 3.410,80</td>
      <td>EUR 3.980,20</td>
      <td>(2.5%)</td>
    </tr>
  </tbody>
</table>`;

const el = {
  tabPageBtn: document.getElementById('tabPageBtn'),
  tabSandboxBtn: document.getElementById('tabSandboxBtn'),
  tableCountBadge: document.getElementById('tableCountBadge'),
  pagePanel: document.getElementById('pagePanel'),
  sandboxPanel: document.getElementById('sandboxPanel'),
  pageStatusText: document.getElementById('pageStatusText'),
  rescanBtn: document.getElementById('rescanBtn'),
  tableList: document.getElementById('tableList'),
  emptyPageState: document.getElementById('emptyPageState'),
  emptyPageMessage: document.getElementById('emptyPageMessage'),
  switchToSandboxBtn: document.getElementById('switchToSandboxBtn'),
  sandboxInput: document.getElementById('sandboxInput'),
  sandboxSelectorRow: document.getElementById('sandboxSelectorRow'),
  sandboxTableSelect: document.getElementById('sandboxTableSelect'),
  loadInvoiceSampleBtn: document.getElementById('loadInvoiceSampleBtn'),
  loadSpanSampleBtn: document.getElementById('loadSpanSampleBtn'),
  clearSandboxBtn: document.getElementById('clearSandboxBtn'),
  optAutoClean: document.getElementById('optAutoClean'),
  optHasHeader: document.getElementById('optHasHeader'),
  optRepeatMerged: document.getElementById('optRepeatMerged'),
  optIncludeSummarySheet: document.getElementById('optIncludeSummarySheet'),
  summarySheetToggleWrap: document.getElementById('summarySheetToggleWrap'),
  kpiStrip: document.getElementById('kpiStrip'),
  kpiInvNo: document.getElementById('kpiInvNo'),
  kpiInvDate: document.getElementById('kpiInvDate'),
  kpiSubtotal: document.getElementById('kpiSubtotal'),
  kpiTax: document.getElementById('kpiTax'),
  kpiTotal: document.getElementById('kpiTotal'),
  previewMeta: document.getElementById('previewMeta'),
  numericMeta: document.getElementById('numericMeta'),
  previewTable: document.getElementById('previewTable'),
  downloadXlsxBtn: document.getElementById('downloadXlsxBtn'),
  downloadCsvBtn: document.getElementById('downloadCsvBtn'),
  copyTsvBtn: document.getElementById('copyTsvBtn'),
  toastBar: document.getElementById('toastBar')
};

const state = {
  mode: 'page', // 'page' | 'sandbox'
  activeTabId: null,
  pageHostname: '',
  pageTitle: '',
  pageTables: [],
  selectedPageIndex: -1,
  sandboxTables: [],
  selectedSandboxIndex: 0,
  normalized: null,
  prefs: {
    autoCleanNumbers: true,
    hasHeader: true,
    repeatMerged: true,
    includeSummarySheet: true
  },
  toastTimer: null
};

function hasChromeTabApi() {
  return typeof chrome !== 'undefined' && Boolean(chrome.tabs && chrome.scripting && chrome.runtime);
}

async function loadPrefs() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const stored = await chrome.storage.local.get(STORAGE_KEY);
      if (stored && stored[STORAGE_KEY]) {
        Object.assign(state.prefs, stored[STORAGE_KEY]);
      }
    } else if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) Object.assign(state.prefs, JSON.parse(raw));
    }
  } catch (_err) {
    // Ignore storage read errors in restricted frames
  }

  el.optAutoClean.checked = Boolean(state.prefs.autoCleanNumbers);
  el.optHasHeader.checked = Boolean(state.prefs.hasHeader);
  el.optRepeatMerged.checked = Boolean(state.prefs.repeatMerged);
  el.optIncludeSummarySheet.checked = Boolean(state.prefs.includeSummarySheet);
}

async function savePrefs() {
  state.prefs = {
    autoCleanNumbers: el.optAutoClean.checked,
    hasHeader: el.optHasHeader.checked,
    repeatMerged: el.optRepeatMerged.checked,
    includeSummarySheet: el.optIncludeSummarySheet.checked
  };
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      await chrome.storage.local.set({ [STORAGE_KEY]: state.prefs });
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.prefs));
    }
  } catch (_err) {
    // Ignore storage write errors
  }
}

function showToast(msg) {
  if (state.toastTimer) clearTimeout(state.toastTimer);
  el.toastBar.textContent = msg;
  el.toastBar.classList.remove('hidden');
  state.toastTimer = setTimeout(() => {
    el.toastBar.classList.add('hidden');
  }, 2400);
}

function setMode(nextMode) {
  state.mode = nextMode;
  const isPage = nextMode === 'page';
  el.tabPageBtn.classList.toggle('active', isPage);
  el.tabPageBtn.setAttribute('aria-selected', String(isPage));
  el.tabSandboxBtn.classList.toggle('active', !isPage);
  el.tabSandboxBtn.setAttribute('aria-selected', String(!isPage));
  el.pagePanel.classList.toggle('hidden', !isPage);
  el.sandboxPanel.classList.toggle('hidden', isPage);

  if (!isPage && state.activeTabId !== null && hasChromeTabApi()) {
    chrome.tabs.sendMessage(state.activeTabId, { type: 'CLEAR_HIGHLIGHT' }).catch(() => {});
  }
  recomputeAndRenderPreview();
}

function getActiveRawCandidate() {
  if (state.mode === 'page') {
    if (state.selectedPageIndex < 0 || !state.pageTables[state.selectedPageIndex]) return null;
    return state.pageTables[state.selectedPageIndex];
  }
  if (!state.sandboxTables[state.selectedSandboxIndex]) return null;
  return state.sandboxTables[state.selectedSandboxIndex];
}

function formatMoneyKpi(num, currency) {
  if (num === null || num === undefined || !Number.isFinite(num)) return '—';
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return currency ? `${currency} ${formatted}` : formatted;
}

function hasAnyInvoiceKpi(summary) {
  if (!summary) return false;
  return Boolean(
    summary.invoiceNumber ||
    summary.invoiceDate ||
    summary.subtotal !== null ||
    summary.tax !== null ||
    summary.total !== null
  );
}

function renderKpiStrip(summary) {
  if (!hasAnyInvoiceKpi(summary)) {
    el.kpiStrip.classList.add('hidden');
    return;
  }
  el.kpiStrip.classList.remove('hidden');
  el.kpiInvNo.textContent = summary.invoiceNumber || '—';
  el.kpiInvDate.textContent = summary.invoiceDate || '—';
  el.kpiSubtotal.textContent = formatMoneyKpi(summary.subtotal, summary.currency);
  el.kpiTax.textContent = formatMoneyKpi(summary.tax, summary.currency);
  el.kpiTotal.textContent = formatMoneyKpi(summary.total, summary.currency);
}

function renderPreviewTable(normalized) {
  el.previewTable.textContent = '';

  if (!normalized || normalized.rowCount === 0 || normalized.colCount === 0) {
    el.previewMeta.textContent = 'Select or paste a table to preview';
    el.numericMeta.textContent = '';
    el.kpiStrip.classList.add('hidden');
    el.downloadXlsxBtn.disabled = true;
    el.downloadCsvBtn.disabled = true;
    el.copyTsvBtn.disabled = true;
    return;
  }

  const { typedMatrix, summary, rowCount, colCount } = normalized;
  const maxPreviewRows = 30;
  const maxPreviewCols = 14;
  const shownRows = Math.min(rowCount, maxPreviewRows);
  const shownCols = Math.min(colCount, maxPreviewCols);
  const hasHeader = el.optHasHeader.checked;

  const thead = document.createElement('thead');
  const tbody = document.createElement('tbody');

  for (let r = 0; r < shownRows; r++) {
    const tr = document.createElement('tr');
    const isHeaderRow = hasHeader && r === 0;

    for (let c = 0; c < shownCols; c++) {
      const cellMeta = typedMatrix[r][c];
      const cellEl = document.createElement(isHeaderRow ? 'th' : 'td');
      const displayText = cellMeta.isNumeric
        ? String(cellMeta.value)
        : (cellMeta.value === null || cellMeta.value === undefined ? '' : String(cellMeta.value));

      cellEl.textContent = displayText;
      cellEl.title = cellMeta.raw && cellMeta.raw !== displayText
        ? `${displayText} (raw: ${cellMeta.raw})`
        : displayText;

      if (!isHeaderRow && cellMeta.isNumeric) {
        cellEl.classList.add('num-cell');
      }
      tr.appendChild(cellEl);
    }

    if (isHeaderRow) {
      thead.appendChild(tr);
    } else {
      tbody.appendChild(tr);
    }
  }

  if (thead.childNodes.length > 0) el.previewTable.appendChild(thead);
  el.previewTable.appendChild(tbody);

  const truncNote = rowCount > maxPreviewRows || colCount > maxPreviewCols
    ? ` (showing ${shownRows}×${shownCols})`
    : '';
  el.previewMeta.textContent = `${rowCount} rows × ${colCount} cols${truncNote}`;
  el.numericMeta.textContent = summary.numericCellCount > 0
    ? `${summary.numericCellCount} numeric cell${summary.numericCellCount === 1 ? '' : 's'}`
    : '';

  renderKpiStrip(summary);

  el.downloadXlsxBtn.disabled = false;
  el.downloadCsvBtn.disabled = false;
  el.copyTsvBtn.disabled = false;
}

function recomputeAndRenderPreview() {
  const candidate = getActiveRawCandidate();
  if (!candidate) {
    state.normalized = null;
    renderPreviewTable(null);
    return;
  }

  state.normalized = normalizeTableMatrix(candidate.rawRows || candidate.rows, {
    hasHeader: el.optHasHeader.checked,
    autoCleanNumbers: el.optAutoClean.checked,
    repeatMerged: el.optRepeatMerged.checked,
    contextText: candidate.contextText || ''
  });

  renderPreviewTable(state.normalized);
}

function renderPageTableList() {
  el.tableList.textContent = '';
  el.tableCountBadge.textContent = String(state.pageTables.length);

  if (state.pageTables.length === 0) {
    el.tableList.classList.add('hidden');
    el.emptyPageState.classList.remove('hidden');
    return;
  }

  el.tableList.classList.remove('hidden');
  el.emptyPageState.classList.add('hidden');

  state.pageTables.forEach((tbl, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'table-item' + (idx === state.selectedPageIndex ? ' selected' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(idx === state.selectedPageIndex));

    const main = document.createElement('div');
    main.className = 'table-item-main';

    const idxSpan = document.createElement('span');
    idxSpan.className = 'table-index';
    idxSpan.textContent = `#${idx + 1}`;

    const titleSpan = document.createElement('span');
    titleSpan.className = 'table-title';
    titleSpan.textContent = tbl.label;
    titleSpan.title = tbl.label;

    main.append(idxSpan, titleSpan);

    const badges = document.createElement('div');
    badges.className = 'table-badges';

    if (tbl.isInvoiceLike) {
      const invBadge = document.createElement('span');
      invBadge.className = 'badge badge-invoice';
      invBadge.textContent = 'Invoice';
      badges.appendChild(invBadge);
    }

    const typeBadge = document.createElement('span');
    typeBadge.className = 'badge';
    typeBadge.textContent =
      tbl.sourceType === 'aria-grid' ? 'Grid' : tbl.sourceType === 'invoice-block' ? 'Block' : 'Table';
    badges.appendChild(typeBadge);

    const dimsBadge = document.createElement('span');
    dimsBadge.className = 'badge badge-dims';
    dimsBadge.textContent = `${tbl.rowCount}×${tbl.colCount}`;
    badges.appendChild(dimsBadge);

    btn.append(main, badges);

    btn.addEventListener('mouseenter', () => {
      if (state.activeTabId !== null && hasChromeTabApi()) {
        chrome.tabs.sendMessage(state.activeTabId, {
          type: 'HIGHLIGHT_TABLE',
          id: tbl.id,
          scroll: false
        }).catch(() => {});
      }
    });

    btn.addEventListener('click', () => {
      state.selectedPageIndex = idx;
      renderPageTableList();
      recomputeAndRenderPreview();
      if (state.activeTabId !== null && hasChromeTabApi()) {
        chrome.tabs.sendMessage(state.activeTabId, {
          type: 'HIGHLIGHT_TABLE',
          id: tbl.id,
          scroll: true
        }).catch(() => {});
      }
    });

    el.tableList.appendChild(btn);
  });

  el.tableList.onmouseleave = () => {
    if (state.activeTabId !== null && hasChromeTabApi()) {
      chrome.tabs.sendMessage(state.activeTabId, { type: 'CLEAR_HIGHLIGHT' }).catch(() => {});
    }
  };
}

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com')
  );
}

async function scanActiveTab() {
  if (!hasChromeTabApi()) {
    state.pageTables = [];
    state.selectedPageIndex = -1;
    el.pageStatusText.textContent = 'Standalone preview mode (Chrome tabs API unavailable)';
    el.emptyPageMessage.textContent = 'Running outside Chrome extension popup — use Paste Sandbox to test HTML tables, invoices, CSV, or TSV.';
    renderPageTableList();
    // Auto-switch to Sandbox with sample invoice when opened standalone
    el.sandboxInput.value = SAMPLE_INVOICE_HTML;
    parseSandboxText();
    setMode('sandbox');
    return;
  }

  el.pageStatusText.textContent = 'Scanning active webpage...';
  el.rescanBtn.disabled = true;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      el.pageStatusText.textContent = 'No active tab detected';
      el.emptyPageMessage.textContent = 'Open any webpage or switch to Paste Sandbox.';
      state.pageTables = [];
      state.selectedPageIndex = -1;
      renderPageTableList();
      recomputeAndRenderPreview();
      return;
    }

    state.activeTabId = tab.id;
    state.pageTitle = tab.title || '';

    if (isRestrictedUrl(tab.url || '')) {
      el.pageStatusText.textContent = 'Restricted browser page';
      el.emptyPageMessage.textContent = 'Chrome restricts script injection on internal/store pages. Use Paste Sandbox instead!';
      state.pageTables = [];
      state.selectedPageIndex = -1;
      renderPageTableList();
      recomputeAndRenderPreview();
      return;
    }

    // Ensure content.js is injected idempotently
    let alive = false;
    try {
      const pong = await chrome.tabs.sendMessage(tab.id, { type: 'PING' });
      alive = Boolean(pong && pong.ok);
    } catch (_err) {
      alive = false;
    }

    if (!alive) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js']
      });
    }

    const response = await chrome.tabs.sendMessage(tab.id, { type: 'SCAN_TABLES' });
    if (!response || !response.ok) {
      throw new Error((response && response.error) || 'Failed to scan page DOM');
    }

    state.pageHostname = response.hostname || '';
    state.pageTitle = response.pageTitle || state.pageTitle;
    state.pageTables = Array.isArray(response.tables) ? response.tables : [];
    state.selectedPageIndex = state.pageTables.length > 0 ? 0 : -1;

    el.pageStatusText.textContent = state.pageTables.length > 0
      ? `${state.pageTables.length} table${state.pageTables.length === 1 ? '' : 's'} found on ${state.pageHostname || 'page'}`
      : `0 tables found on ${state.pageHostname || 'this page'}`;
    el.emptyPageMessage.textContent = 'No visible HTML tables, ARIA grids, or invoice line-item blocks detected on this tab.';

    renderPageTableList();
    recomputeAndRenderPreview();
  } catch (err) {
    el.pageStatusText.textContent = 'Unable to inspect active tab';
    el.emptyPageMessage.textContent = `${err && err.message ? err.message : 'Script injection blocked on this page.'} Try Paste Sandbox instead.`;
    state.pageTables = [];
    state.selectedPageIndex = -1;
    renderPageTableList();
    recomputeAndRenderPreview();
  } finally {
    el.rescanBtn.disabled = false;
  }
}

function parseSandboxText() {
  const raw = el.sandboxInput.value;
  const parsed = parsePastedInput(raw);
  state.sandboxTables = parsed.tables || [];
  state.selectedSandboxIndex = 0;

  el.sandboxTableSelect.textContent = '';
  if (state.sandboxTables.length > 1) {
    state.sandboxTables.forEach((t, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = `${idx + 1}. ${t.label} (${t.rows.length} rows)`;
      el.sandboxTableSelect.appendChild(opt);
    });
    el.sandboxSelectorRow.classList.remove('hidden');
  } else {
    el.sandboxSelectorRow.classList.add('hidden');
  }

  if (state.mode === 'sandbox') {
    recomputeAndRenderPreview();
  }
}

function sanitizeFilenamePart(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function buildExportBaseFilename() {
  const summary = state.normalized && state.normalized.summary;
  if (summary && summary.invoiceNumber) {
    return `invoice-${sanitizeFilenamePart(summary.invoiceNumber)}`;
  }
  if (state.mode === 'page') {
    const host = sanitizeFilenamePart(state.pageHostname) || 'webpage';
    return `${host}-table-${state.selectedPageIndex + 1}`;
  }
  return 'pasted-table-export';
}

function triggerBlobDownload(bytesOrString, mimeType, filename) {
  const blob = new Blob([bytesOrString], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 4000);
}

function buildSummarySheetMatrix(summary) {
  const rows = [
    ['Invoice KPI', 'Value'],
    ['Invoice Number', summary.invoiceNumber || ''],
    ['Invoice Date', summary.invoiceDate || ''],
    ['Currency', summary.currency || ''],
    ['Subtotal', summary.subtotal !== null ? summary.subtotal : ''],
    ['Tax', summary.tax !== null ? summary.tax : ''],
    ['Total', summary.total !== null ? summary.total : ''],
    ['Extracted Rows', summary.rowCount],
    ['Extracted Columns', summary.colCount]
  ];
  return rows;
}

function handleDownloadXlsx() {
  if (!state.normalized || state.normalized.rowCount === 0) return;

  const sheets = [
    {
      name: 'Extracted Data',
      typedMatrix: state.normalized.typedMatrix,
      hasHeader: el.optHasHeader.checked
    }
  ];

  if (el.optIncludeSummarySheet.checked && hasAnyInvoiceKpi(state.normalized.summary)) {
    sheets.push({
      name: 'Invoice Summary',
      rows: buildSummarySheetMatrix(state.normalized.summary),
      hasHeader: true
    });
  }

  const xlsxBytes = buildXlsxBytes(sheets);
  const filename = `${buildExportBaseFilename()}.xlsx`;
  triggerBlobDownload(
    xlsxBytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename
  );
  showToast(`Downloaded ${filename}`);
}

function handleDownloadCsv() {
  if (!state.normalized || state.normalized.rowCount === 0) return;
  const csvText = toCsv(state.normalized.matrix, { bom: true });
  const filename = `${buildExportBaseFilename()}.csv`;
  triggerBlobDownload(csvText, 'text/csv;charset=utf-8', filename);
  showToast(`Downloaded ${filename}`);
}

async function handleCopyTsv() {
  if (!state.normalized || state.normalized.rowCount === 0) return;
  const tsvText = toTsv(state.normalized.matrix);
  try {
    await navigator.clipboard.writeText(tsvText);
    showToast('Copied TSV for Google Sheets / Excel!');
  } catch (_err) {
    // Fallback copy via temporary textarea
    const tmp = document.createElement('textarea');
    tmp.value = tsvText;
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
    showToast('Copied TSV for Google Sheets / Excel!');
  }
}

function bindEvents() {
  el.tabPageBtn.addEventListener('click', () => setMode('page'));
  el.tabSandboxBtn.addEventListener('click', () => setMode('sandbox'));
  el.switchToSandboxBtn.addEventListener('click', () => {
    if (!el.sandboxInput.value.trim()) {
      el.sandboxInput.value = SAMPLE_INVOICE_HTML;
      parseSandboxText();
    }
    setMode('sandbox');
  });

  el.rescanBtn.addEventListener('click', scanActiveTab);

  el.sandboxInput.addEventListener('input', parseSandboxText);
  el.sandboxTableSelect.addEventListener('change', () => {
    state.selectedSandboxIndex = Number.parseInt(el.sandboxTableSelect.value, 10) || 0;
    recomputeAndRenderPreview();
  });

  el.loadInvoiceSampleBtn.addEventListener('click', () => {
    el.sandboxInput.value = SAMPLE_INVOICE_HTML;
    parseSandboxText();
    setMode('sandbox');
  });

  el.loadSpanSampleBtn.addEventListener('click', () => {
    el.sandboxInput.value = SAMPLE_SPAN_HTML;
    parseSandboxText();
    setMode('sandbox');
  });

  el.clearSandboxBtn.addEventListener('click', () => {
    el.sandboxInput.value = '';
    parseSandboxText();
  });

  [el.optAutoClean, el.optHasHeader, el.optRepeatMerged, el.optIncludeSummarySheet].forEach((chk) => {
    chk.addEventListener('change', async () => {
      await savePrefs();
      recomputeAndRenderPreview();
    });
  });

  el.downloadXlsxBtn.addEventListener('click', handleDownloadXlsx);
  el.downloadCsvBtn.addEventListener('click', handleDownloadCsv);
  el.copyTsvBtn.addEventListener('click', handleCopyTsv);

  window.addEventListener('unload', () => {
    if (state.activeTabId !== null && hasChromeTabApi()) {
      chrome.tabs.sendMessage(state.activeTabId, { type: 'CLEAR_HIGHLIGHT' }).catch(() => {});
    }
  });
}

async function init() {
  await loadPrefs();
  bindEvents();
  await scanActiveTab();
}

init();
