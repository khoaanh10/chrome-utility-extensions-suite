import {
  MARKETPLACE_PRESETS,
  calculateUnitEconomics,
  detectListingFromMetadata,
  exportHistoryToCsv,
} from './src/calculator.mjs';

const STORAGE_KEYS = {
  SAVED_SKUS: 'savedSkuAnalyses',
  LAST_STATE: 'lastCalculatorState',
};

const els = {
  detectBanner: document.getElementById('detect-banner'),
  detectText: document.getElementById('detect-text'),
  btnRescan: document.getElementById('btn-rescan'),
  btnToggleBadge: document.getElementById('btn-toggle-badge'),

  inputTitle: document.getElementById('input-title'),
  selectCurrency: document.getElementById('select-currency'),
  selectMarketplace: document.getElementById('select-marketplace'),
  marketplaceNote: document.getElementById('marketplace-note'),

  inputPrice: document.getElementById('input-price'),
  inputCogs: document.getElementById('input-cogs'),
  inputShipping: document.getElementById('input-shipping'),
  inputAdCost: document.getElementById('input-ad-cost'),
  inputReturnRate: document.getElementById('input-return-rate'),
  inputVatRate: document.getElementById('input-vat-rate'),

  fbaTierField: document.getElementById('fba-tier-field'),
  selectFbaTier: document.getElementById('select-fba-tier'),
  fbaWeightField: document.getElementById('fba-weight-field'),
  inputFbaWeight: document.getElementById('input-fba-weight'),
  inputReferralOverride: document.getElementById('input-referral-override'),

  kpiNetProfit: document.getElementById('kpi-net-profit'),
  kpiStatusPill: document.getElementById('kpi-status-pill'),
  kpiNetMargin: document.getElementById('kpi-net-margin'),
  kpiRoi: document.getElementById('kpi-roi'),
  kpiBreakevenRoas: document.getElementById('kpi-breakeven-roas'),
  kpiMaxCpa: document.getElementById('kpi-max-cpa'),
  btnApplyTargetPrice: document.getElementById('btn-apply-target-price'),
  kpiTargetPrice: document.getElementById('kpi-target-price'),

  wfTotalFeesChip: document.getElementById('wf-total-fees-chip'),
  waterfallBar: document.getElementById('waterfall-bar'),
  wfRevenue: document.getElementById('wf-revenue'),
  wfReferral: document.getElementById('wf-referral'),
  wfPayment: document.getElementById('wf-payment'),
  wfFulfillment: document.getElementById('wf-fulfillment'),
  wfReturns: document.getElementById('wf-returns'),
  wfVat: document.getElementById('wf-vat'),
  wfCogs: document.getElementById('wf-cogs'),
  wfAds: document.getElementById('wf-ads'),
  wfNetProfit: document.getElementById('wf-net-profit'),

  savedCount: document.getElementById('saved-count'),
  btnSaveSku: document.getElementById('btn-save-sku'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  btnClearSkus: document.getElementById('btn-clear-skus'),
  savedList: document.getElementById('saved-list'),
};

let activeTabId = null;
let activeTabUrl = '';
let badgeVisible = false;
let currentMetrics = null;
let savedRecords = [];

async function storageGet(key, fallback) {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      chrome.storage.local.get([key], (result) => {
        if (chrome.runtime && chrome.runtime.lastError) {
          resolve(fallback);
          return;
        }
        resolve(result && key in result ? result[key] : fallback);
      });
    });
  }
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function storageSet(key, value) {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [key]: value }, () => resolve());
    });
  }
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in non-extension preview mode
  }
}

function formatMoney(amount, symbol, { signed = false, deduction = false } = {}) {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) {
    return '—';
  }
  const num = Number(amount);
  const abs = Math.abs(num);
  const formatted = symbol === '₫'
    ? Math.round(abs).toLocaleString('en-US')
    : abs.toFixed(2);

  if (deduction) {
    return abs === 0 ? `${symbol}${formatted}` : `-${symbol}${formatted}`;
  }
  if (signed && num > 0) {
    return `+${symbol}${formatted}`;
  }
  if (num < 0) {
    return `-${symbol}${formatted}`;
  }
  return `${symbol}${formatted}`;
}

function updateCurrencyPrefixes() {
  const symbol = els.selectCurrency.value || '$';
  document.querySelectorAll('.currency-prefix').forEach((node) => {
    node.textContent = symbol;
  });
}

function updateMarketplaceControls() {
  const marketId = els.selectMarketplace.value;
  const preset = MARKETPLACE_PRESETS[marketId];
  if (!preset) return;

  els.marketplaceNote.textContent = preset.notes;
  const defaultRefPct = (preset.referralPct * 100).toFixed(1).replace(/\.0$/, '');
  els.inputReferralOverride.placeholder = `Auto (${defaultRefPct}%)`;

  const isAmazon = preset.hasFbaSchedule;
  els.fbaTierField.classList.toggle('hidden', !isAmazon);
  const showCustomWeight = isAmazon && els.selectFbaTier.value === 'custom_weight';
  els.fbaWeightField.classList.toggle('hidden', !showCustomWeight);
}

function readFormState() {
  const marketplace = els.selectMarketplace.value;
  const tierVal = els.selectFbaTier.value;
  const fbaTierOrWeightKg =
    marketplace === 'amazon_us_fba'
      ? (tierVal === 'custom_weight' ? Number(els.inputFbaWeight.value || 0.45) : tierVal)
      : null;

  const refRaw = els.inputReferralOverride.value.trim();

  return {
    title: els.inputTitle.value.trim(),
    url: activeTabUrl,
    currencySymbol: els.selectCurrency.value || '$',
    marketplace,
    price: Number(els.inputPrice.value || 0),
    cogs: Number(els.inputCogs.value || 0),
    shippingCost: Number(els.inputShipping.value || 0),
    adCostPerOrder: Number(els.inputAdCost.value || 0),
    returnRatePct: Number(els.inputReturnRate.value || 0),
    vatRatePct: Number(els.inputVatRate.value || 0),
    fbaTier: tierVal,
    fbaWeightKg: Number(els.inputFbaWeight.value || 0.5),
    fbaTierOrWeightKg,
    referralPctOverride: refRaw === '' ? null : Number(refRaw),
  };
}

function renderWaterfallBar(metrics) {
  const rev = metrics.grossRevenue;
  const setWidth = (segName, val) => {
    const el = els.waterfallBar.querySelector(`[data-seg="${segName}"]`);
    if (!el) return;
    const pct = rev > 0 ? Math.max(0, Math.min(100, (val / rev) * 100)) : 0;
    el.style.width = `${pct.toFixed(2)}%`;
  };

  setWidth('fees', metrics.referralFee + metrics.paymentProcessingFee);
  setWidth('fulfillment', metrics.fulfillmentFee);
  setWidth('risk', metrics.effectiveReturnLoss + metrics.vatAmount);
  setWidth('cogs', metrics.cogs);
  setWidth('ads', metrics.adCostPerOrder);
  setWidth('profit', Math.max(0, metrics.netProfit));
}

function updateBadgeButtonUI() {
  els.btnToggleBadge.classList.toggle('active', badgeVisible);
  els.btnToggleBadge.textContent = badgeVisible ? 'Badge On' : 'Badge Off';
}

function renderCalculations() {
  updateCurrencyPrefixes();
  updateMarketplaceControls();

  const state = readFormState();
  const metrics = calculateUnitEconomics(state);
  currentMetrics = {
    ...metrics,
    currencySymbol: state.currencySymbol,
  };

  const sym = state.currencySymbol;
  const statusMap = {
    profitable: { text: 'PROFITABLE', cls: 'status-profitable', valCls: '' },
    thin: { text: 'THIN MARGIN', cls: 'status-thin', valCls: 'is-thin' },
    loss: { text: 'LOSS', cls: 'status-loss', valCls: 'is-loss' },
  };
  const st = statusMap[metrics.profitStatus] || statusMap.loss;

  els.kpiStatusPill.textContent = st.text;
  els.kpiStatusPill.className = `status-pill ${st.cls}`;

  els.kpiNetProfit.textContent = formatMoney(metrics.netProfit, sym, { signed: true });
  els.kpiNetProfit.className = `kpi-value-lg ${st.valCls}`;

  els.kpiNetMargin.textContent = `${metrics.netMarginPct.toFixed(1)}%`;
  els.kpiRoi.textContent = metrics.roiOnCogsPct === null
    ? '—'
    : `${metrics.roiOnCogsPct.toFixed(1)}%`;

  els.kpiBreakevenRoas.textContent = metrics.breakEvenRoas === null
    ? 'N/A'
    : `${metrics.breakEvenRoas.toFixed(2)}x`;
  els.kpiMaxCpa.textContent = formatMoney(metrics.maxCpa, sym);

  if (metrics.recommendedPriceFor30PctMargin === null) {
    els.kpiTargetPrice.textContent = 'N/A';
    els.btnApplyTargetPrice.disabled = true;
    els.btnApplyTargetPrice.dataset.price = '';
  } else {
    els.kpiTargetPrice.textContent = formatMoney(metrics.recommendedPriceFor30PctMargin, sym);
    els.btnApplyTargetPrice.disabled = false;
    els.btnApplyTargetPrice.dataset.price = String(metrics.recommendedPriceFor30PctMargin);
  }

  els.wfTotalFeesChip.textContent = `Fees & VAT: ${formatMoney(metrics.totalFees, sym)}`;
  els.wfRevenue.textContent = formatMoney(metrics.grossRevenue, sym);
  els.wfReferral.textContent = formatMoney(metrics.referralFee, sym, { deduction: true });
  els.wfPayment.textContent = formatMoney(metrics.paymentProcessingFee, sym, { deduction: true });
  els.wfFulfillment.textContent = formatMoney(metrics.fulfillmentFee, sym, { deduction: true });
  els.wfReturns.textContent = formatMoney(metrics.effectiveReturnLoss, sym, { deduction: true });
  els.wfVat.textContent = formatMoney(metrics.vatAmount, sym, { deduction: true });
  els.wfCogs.textContent = formatMoney(metrics.cogs, sym, { deduction: true });
  els.wfAds.textContent = formatMoney(metrics.adCostPerOrder, sym, { deduction: true });
  els.wfNetProfit.textContent = formatMoney(metrics.netProfit, sym, { signed: true });
  els.wfNetProfit.className = `text-${metrics.profitStatus}`;

  renderWaterfallBar(metrics);
  storageSet(STORAGE_KEYS.LAST_STATE, { ...state, lastUrl: activeTabUrl });

  if (badgeVisible && activeTabId !== null) {
    sendTabMessage(activeTabId, { type: 'UPDATE_BADGE', metrics: currentMetrics }).catch(() => {});
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSavedList() {
  els.savedCount.textContent = String(savedRecords.length);
  els.btnExportCsv.disabled = savedRecords.length === 0;
  els.btnClearSkus.disabled = savedRecords.length === 0;

  if (savedRecords.length === 0) {
    els.savedList.innerHTML =
      '<div class="saved-empty">Save SKUs above to compare unit economics &amp; export CSV.</div>';
    return;
  }

  els.savedList.innerHTML = savedRecords
    .map((rec) => {
      const sym = rec.currencySymbol || '$';
      const econ = rec.economics || {};
      const statusCls = `text-${econ.profitStatus || 'loss'}`;
      const roas = econ.breakEvenRoas !== null && econ.breakEvenRoas !== undefined
        ? `${Number(econ.breakEvenRoas).toFixed(2)}x`
        : 'N/A';
      const preset = MARKETPLACE_PRESETS[rec.marketplace];
      const marketLabel = preset ? preset.shortName : (rec.marketplace || '');

      return `
        <div class="saved-item" data-id="${escapeHtml(rec.id)}">
          <div class="saved-item-top">
            <span class="saved-item-title" title="${escapeHtml(rec.title)}">${escapeHtml(rec.title || 'Untitled SKU')}</span>
            <div class="saved-item-actions">
              <button type="button" class="btn-mini btn-load-sku" data-id="${escapeHtml(rec.id)}">Load</button>
              <button type="button" class="btn-del btn-delete-sku" data-id="${escapeHtml(rec.id)}" title="Remove SKU">×</button>
            </div>
          </div>
          <div class="saved-item-metrics">
            <span class="saved-market-tag">${escapeHtml(marketLabel)}</span>
            <span>Price: <strong>${escapeHtml(formatMoney(econ.grossRevenue, sym))}</strong></span>
            <span class="${statusCls}">${escapeHtml(formatMoney(econ.netProfit, sym, { signed: true }))} (${Number(econ.netMarginPct || 0).toFixed(1)}%)</span>
            <span>ROAS: <strong>${escapeHtml(roas)}</strong></span>
          </div>
        </div>
      `;
    })
    .join('');
}

async function handleSaveSku() {
  const state = readFormState();
  const economics = calculateUnitEconomics(state);
  const record = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: state.title || `${MARKETPLACE_PRESETS[state.marketplace]?.shortName || 'SKU'} @ ${formatMoney(state.price, state.currencySymbol)}`,
    url: state.url || '',
    marketplace: state.marketplace,
    currencySymbol: state.currencySymbol,
    price: state.price,
    cogs: state.cogs,
    shippingCost: state.shippingCost,
    adCostPerOrder: state.adCostPerOrder,
    returnRatePct: state.returnRatePct,
    vatRatePct: state.vatRatePct,
    fbaTier: state.fbaTier,
    fbaWeightKg: state.fbaWeightKg,
    fbaTierOrWeightKg: state.fbaTierOrWeightKg,
    referralPctOverride: state.referralPctOverride,
    economics,
    savedAt: new Date().toISOString(),
  };

  savedRecords = [record, ...savedRecords].slice(0, 50);
  await storageSet(STORAGE_KEYS.SAVED_SKUS, savedRecords);
  renderSavedList();
}

function handleExportCsv() {
  if (savedRecords.length === 0) return;
  const csv = exportHistoryToCsv(savedRecords);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `ecom-margin-comparison-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function applySavedRecord(rec) {
  els.inputTitle.value = rec.title || '';
  if (rec.currencySymbol) els.selectCurrency.value = rec.currencySymbol;
  if (rec.marketplace && MARKETPLACE_PRESETS[rec.marketplace]) {
    els.selectMarketplace.value = rec.marketplace;
  }
  els.inputPrice.value = rec.price ?? 0;
  els.inputCogs.value = rec.cogs ?? 0;
  els.inputShipping.value = rec.shippingCost ?? 0;
  els.inputAdCost.value = rec.adCostPerOrder ?? 0;
  els.inputReturnRate.value = rec.returnRatePct ?? 0;
  els.inputVatRate.value = rec.vatRatePct ?? 0;
  if (rec.fbaTier) els.selectFbaTier.value = rec.fbaTier;
  if (rec.fbaWeightKg) els.inputFbaWeight.value = rec.fbaWeightKg;
  els.inputReferralOverride.value =
    rec.referralPctOverride !== null && rec.referralPctOverride !== undefined
      ? rec.referralPctOverride
      : '';
  renderCalculations();
}

function isInjectableUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (!/^https?:\/\//i.test(url)) return false;
  if (url.startsWith('https://chromewebstore.google.com') || url.startsWith('https://chrome.google.com/webstore')) {
    return false;
  }
  return true;
}

function sendTabMessage(tabId, message) {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      reject(new Error('chrome.tabs unavailable'));
      return;
    }
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

async function ensureContentScriptAndQuery(tabId) {
  if (typeof chrome === 'undefined' || !chrome.scripting) return null;
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  });
  return sendTabMessage(tabId, { type: 'GET_LISTING' });
}

function setBanner(detected, text) {
  els.detectBanner.classList.toggle('detected', detected);
  els.detectText.textContent = text;
}

async function scanActiveTab({ forceApply = false } = {}) {
  if (typeof chrome === 'undefined' || !chrome.tabs) {
    setBanner(false, 'Standalone preview mode — edit inputs directly');
    return;
  }

  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (!tab || !tab.id || !isInjectableUrl(tab.url)) {
      activeTabId = null;
      activeTabUrl = '';
      setBanner(false, 'Manual mode — open a product listing page to auto-fill');
      return;
    }

    activeTabId = tab.id;
    activeTabUrl = tab.url;

    const response = await ensureContentScriptAndQuery(tab.id);
    if (!response || !response.ok || !response.listing) {
      setBanner(false, 'Could not read listing metadata — enter price manually');
      return;
    }

    badgeVisible = Boolean(response.badgeVisible);
    updateBadgeButtonUI();

    const detected = detectListingFromMetadata(response.listing);
    const lastState = await storageGet(STORAGE_KEYS.LAST_STATE, null);
    const isSameUrl = lastState && lastState.lastUrl === tab.url;

    if (forceApply || !isSameUrl) {
      if (detected.title) {
        els.inputTitle.value = detected.title;
      }
      if (detected.price !== null) {
        els.inputPrice.value = detected.price;
      }
      if (detected.marketplace && MARKETPLACE_PRESETS[detected.marketplace]) {
        els.selectMarketplace.value = detected.marketplace;
      }
      if (detected.currencySymbol) {
        const hasOption = Array.from(els.selectCurrency.options).some(
          (opt) => opt.value === detected.currencySymbol
        );
        if (hasOption) {
          els.selectCurrency.value = detected.currencySymbol;
        }
      }
    }

    const marketLabel = detected.marketplace
      ? MARKETPLACE_PRESETS[detected.marketplace].shortName
      : 'Web Store';

    if (detected.price !== null) {
      setBanner(
        true,
        `Detected ${marketLabel} • ${formatMoney(detected.price, detected.currencySymbol || '$')}`
      );
    } else if (detected.marketplace) {
      setBanner(true, `Detected ${marketLabel} page — verify selling price`);
    } else {
      setBanner(false, 'Page scanned — confirm marketplace & selling price');
    }

    renderCalculations();
  } catch {
    setBanner(false, 'Manual mode — open a product listing page to auto-fill');
  }
}

async function handleToggleBadge() {
  if (activeTabId === null) {
    setBanner(false, 'Open an http/https product page to show the floating badge');
    return;
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      files: ['content.js'],
    });
    const res = await sendTabMessage(activeTabId, {
      type: 'TOGGLE_BADGE',
      metrics: currentMetrics,
    });
    if (res && res.ok) {
      badgeVisible = Boolean(res.badgeVisible);
      updateBadgeButtonUI();
    }
  } catch {
    setBanner(false, 'Unable to attach badge on this browser page');
  }
}

function attachEventListeners() {
  const liveInputs = [
    els.inputTitle,
    els.selectCurrency,
    els.selectMarketplace,
    els.inputPrice,
    els.inputCogs,
    els.inputShipping,
    els.inputAdCost,
    els.inputReturnRate,
    els.inputVatRate,
    els.selectFbaTier,
    els.inputFbaWeight,
    els.inputReferralOverride,
  ];

  for (const el of liveInputs) {
    el.addEventListener('input', renderCalculations);
    el.addEventListener('change', renderCalculations);
  }

  els.btnApplyTargetPrice.addEventListener('click', () => {
    const target = els.btnApplyTargetPrice.dataset.price;
    if (!target) return;
    els.inputPrice.value = target;
    renderCalculations();
  });

  els.btnRescan.addEventListener('click', () => scanActiveTab({ forceApply: true }));
  els.btnToggleBadge.addEventListener('click', handleToggleBadge);
  els.btnSaveSku.addEventListener('click', handleSaveSku);
  els.btnExportCsv.addEventListener('click', handleExportCsv);

  els.btnClearSkus.addEventListener('click', async () => {
    savedRecords = [];
    await storageSet(STORAGE_KEYS.SAVED_SKUS, savedRecords);
    renderSavedList();
  });

  els.savedList.addEventListener('click', async (event) => {
    const loadBtn = event.target.closest('.btn-load-sku');
    if (loadBtn) {
      const rec = savedRecords.find((r) => r.id === loadBtn.dataset.id);
      if (rec) applySavedRecord(rec);
      return;
    }

    const delBtn = event.target.closest('.btn-delete-sku');
    if (delBtn) {
      savedRecords = savedRecords.filter((r) => r.id !== delBtn.dataset.id);
      await storageSet(STORAGE_KEYS.SAVED_SKUS, savedRecords);
      renderSavedList();
    }
  });
}

async function init() {
  attachEventListeners();

  const [storedSkus, lastState] = await Promise.all([
    storageGet(STORAGE_KEYS.SAVED_SKUS, []),
    storageGet(STORAGE_KEYS.LAST_STATE, null),
  ]);

  if (Array.isArray(storedSkus)) {
    savedRecords = storedSkus;
  }
  if (lastState && typeof lastState === 'object') {
    applySavedRecord(lastState);
  }

  renderSavedList();
  renderCalculations();
  await scanActiveTab({ forceApply: false });
}

init();
