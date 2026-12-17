import {
  parsePastedInput,
  normalizeTableMatrix,
  toCsv,
  toTsv,
  buildXlsxBytes
} from "./table-invoice-excel-exporter/src/core.mjs";

import {
  MARKETPLACE_PRESETS,
  FBA_SIZE_TIERS,
  calculateUnitEconomics
} from "./ecom-margin-fee-calculator/src/calculator.mjs";

import {
  lookupDomainViaDoh,
  parseEmailHeaders,
  extractSuspiciousLinks,
  buildMarkdownReport
} from "./email-dmarc-phishing-inspector/src/inspector.mjs";

import {
  auditDocumentSnapshot,
  exportAuditReport
} from "./tech-seo-schema-auditor/src/auditor.mjs";

import {
  parseManualLookupInput,
  parseAuthorName,
  fetchCrossrefWork,
  fetchArxivPaper,
  formatBibtex,
  formatApa7,
  formatIeee,
  exportLibraryToBib
} from "./academic-bibtex-citation-collector/src/citation.mjs";

// ============================================================================
// Shared UI Helpers
// ============================================================================

const EXTENSIONS_META = {
  table: {
    slug: "table-invoice-excel-exporter",
    title: "Table & Invoice Excel Exporter"
  },
  ecom: {
    slug: "ecom-margin-fee-calculator",
    title: "E-Com Margin, Fee & ROAS Calculator"
  },
  dmarc: {
    slug: "email-dmarc-phishing-inspector",
    title: "Email DMARC & Phishing Inspector"
  },
  seo: {
    slug: "tech-seo-schema-auditor",
    title: "Tech SEO & JSON-LD Schema Auditor"
  },
  bibtex: {
    slug: "academic-bibtex-citation-collector",
    title: "Academic BibTeX & DOI Collector"
  }
};

const toastEl = document.getElementById("toast");
let toastTimer = null;

function showToast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 3200);
}

async function copyToClipboard(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const tmp = document.createElement("textarea");
    tmp.value = text;
    tmp.style.position = "fixed";
    tmp.style.opacity = "0";
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand("copy");
    tmp.remove();
    showToast(successMsg);
  }
}

function downloadBlob(data, mimeType, filename) {
  const blob = new Blob([data], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 4000);
}

function addKpiTile(container, label, value, tone = "") {
  const tile = document.createElement("div");
  tile.className = tone ? `kpi-tile ${tone}` : "kpi-tile";
  const span = document.createElement("span");
  span.textContent = label;
  const strong = document.createElement("strong");
  strong.textContent = value;
  tile.append(span, strong);
  container.appendChild(tile);
}

function activateSandbox(key) {
  document.querySelectorAll("[data-sandbox-tab]").forEach((btn) => {
    const active = btn.dataset.sandboxTab === key;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll("[data-sandbox-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.sandboxPanel !== key);
  });
}

// ============================================================================
// Card Filters, Navigation & Manifest Modal
// ============================================================================

document.querySelectorAll("[data-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const filter = btn.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".ext-card").forEach((card) => {
      const visible = filter === "all" || card.dataset.category === filter;
      card.classList.toggle("hidden", !visible);
    });
  });
});

document.querySelectorAll("[data-sandbox-tab]").forEach((btn) => {
  btn.addEventListener("click", () => activateSandbox(btn.dataset.sandboxTab));
});

document.querySelectorAll("[data-jump-sandbox]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.jumpSandbox;
    activateSandbox(target);
    document.getElementById("sandboxes")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

const copyChromeUrlBtn = document.getElementById("copy-chrome-ext-url");
if (copyChromeUrlBtn) {
  copyChromeUrlBtn.addEventListener("click", () => {
    copyToClipboard("chrome://extensions", "Copied chrome://extensions to clipboard!");
  });
}

const modalBackdrop = document.getElementById("manifest-modal");
const modalTitle = document.getElementById("manifest-modal-title");
const modalPre = document.getElementById("manifest-modal-pre");
const modalZip = document.getElementById("manifest-modal-zip");
const modalReadme = document.getElementById("manifest-modal-readme");
const modalClose = document.getElementById("manifest-modal-close");

async function openManifestModal(key) {
  const meta = EXTENSIONS_META[key];
  if (!meta || !modalBackdrop) return;
  modalTitle.textContent = `${meta.title} — manifest.json`;
  modalPre.textContent = "Loading manifest.json...";
  modalZip.href = `dist/${meta.slug}.zip`;
  modalReadme.href = `${meta.slug}/README.md`;
  modalBackdrop.classList.remove("hidden");

  try {
    const res = await fetch(`./${meta.slug}/manifest.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = await res.json();
    modalPre.textContent = JSON.stringify(parsed, null, 2);
  } catch (err) {
    modalPre.textContent = `Could not fetch ./${meta.slug}/manifest.json (${err.message}).`;
  }
}

document.querySelectorAll("[data-inspect-manifest]").forEach((btn) => {
  btn.addEventListener("click", () => openManifestModal(btn.dataset.inspectManifest));
});

modalClose?.addEventListener("click", () => modalBackdrop.classList.add("hidden"));
modalBackdrop?.addEventListener("click", (e) => {
  if (e.target === modalBackdrop) modalBackdrop.classList.add("hidden");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && modalBackdrop && !modalBackdrop.classList.contains("hidden")) {
    modalBackdrop.classList.add("hidden");
  }
});

// ============================================================================
// Sandbox 1: Table & Invoice Excel Exporter
// ============================================================================

const TABLE_PRESETS = {
  invoice: `<!-- Invoice INV-2026-8841 | Date: 2026-12-17 -->
<table>
  <caption>Invoice INV-2026-8841 — Enterprise Cloud & Audit Services</caption>
  <thead>
    <tr>
      <th>SKU</th>
      <th>Description</th>
      <th>Qty</th>
      <th>Unit Price</th>
      <th>Discount</th>
      <th>Line Total</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>00419</td><td>DMARC &amp; Deliverability Suite License</td><td>5</td><td>$299.00</td><td>(50.00)</td><td>$1,445.00</td></tr>
    <tr><td>00822</td><td>Schema.org Audit Connector (EU)</td><td>2</td><td>EUR 450,00</td><td>0%</td><td>EUR 900,00</td></tr>
    <tr><td>01095</td><td>Annual Priority Support</td><td>1</td><td>$350.00</td><td>10.0%</td><td>$315.00</td></tr>
  </tbody>
  <tfoot>
    <tr><td colspan="5">Subtotal</td><td>$2,660.00</td></tr>
    <tr><td colspan="5">Tax (8.5%)</td><td>$226.10</td></tr>
    <tr><td colspan="5">Total Due</td><td>$2,886.10</td></tr>
  </tfoot>
</table>`,
  colspan: `<table>
  <caption>Q4 Regional Revenue Matrix</caption>
  <thead>
    <tr>
      <th rowspan="2">Region</th>
      <th colspan="2">Gross Revenue</th>
      <th rowspan="2">YoY Growth</th>
    </tr>
    <tr>
      <th>Q3 2026</th>
      <th>Q4 2026</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>North America</td><td>$148,200.00</td><td>$184,950.50</td><td>24.8%</td></tr>
    <tr><td>Europe (DACH)</td><td>EUR 92.400,00</td><td>EUR 112.850,75</td><td>22.1%</td></tr>
    <tr><td>APAC</td><td>$64,120.00</td><td>$79,400.00</td><td>23.8%</td></tr>
  </tbody>
</table>`,
  markdown: `| Order ID | Channel | Units | Gross Sales | Net Margin |
| --- | --- | --- | --- | --- |
| 000912 | Amazon US FBA | 42 | $2,099.58 | 28.4% |
| 000913 | Shopify DTC | 31 | $1,798.00 | 41.2% |
| 000914 | Etsy Offsite Ads | 19 | $722.00 | 18.7% |`
};

const sbTableInput = document.getElementById("sb-table-input");
const sbTableCleanNums = document.getElementById("sb-table-clean-nums");
const sbTableHasHeader = document.getElementById("sb-table-has-header");
const sbTableRepeatMerged = document.getElementById("sb-table-repeat-merged");
const sbTableSummarySheet = document.getElementById("sb-table-summary-sheet");
const sbTableKpis = document.getElementById("sb-table-kpis");
const sbTablePreview = document.getElementById("sb-table-preview");

let currentNormalizedTable = null;

function renderTableSandbox() {
  if (!sbTableInput) return;
  const parsed = parsePastedInput(sbTableInput.value);
  const candidate = parsed.tables?.[0];

  sbTableKpis.textContent = "";
  sbTablePreview.textContent = "";

  if (!candidate || !candidate.rows.length) {
    currentNormalizedTable = null;
    addKpiTile(sbTableKpis, "Status", "No table parsed", "warn");
    return;
  }

  const normalized = normalizeTableMatrix(candidate.rows, {
    hasHeader: sbTableHasHeader.checked,
    autoCleanNumbers: sbTableCleanNums.checked,
    repeatMerged: sbTableRepeatMerged.checked,
    contextText: candidate.contextText || sbTableInput.value
  });

  currentNormalizedTable = normalized;
  const s = normalized.summary;
  addKpiTile(sbTableKpis, "Dimensions", `${normalized.rowCount} × ${normalized.colCount}`, "good");
  addKpiTile(sbTableKpis, "Numeric Cells", String(s.numericCellCount), "good");
  if (s.invoiceNumber) addKpiTile(sbTableKpis, "Invoice #", s.invoiceNumber);
  if (s.total !== null) addKpiTile(sbTableKpis, "Total", `${s.currency || ""}${s.total}`, "good");
  else if (s.subtotal !== null) addKpiTile(sbTableKpis, "Subtotal", `${s.currency || ""}${s.subtotal}`);

  const thead = document.createElement("thead");
  const tbody = document.createElement("tbody");
  const hasHdr = sbTableHasHeader.checked;

  normalized.typedMatrix.slice(0, 25).forEach((row, rIdx) => {
    const tr = document.createElement("tr");
    row.forEach((cell) => {
      const el = document.createElement(hasHdr && rIdx === 0 ? "th" : "td");
      el.textContent = String(cell.value ?? "");
      if (cell.isNumeric && !(hasHdr && rIdx === 0)) {
        el.className = "num-cell";
        el.title = `Parsed numeric (${cell.raw})`;
      }
      tr.appendChild(el);
    });
    if (hasHdr && rIdx === 0) thead.appendChild(tr);
    else tbody.appendChild(tr);
  });

  if (thead.childElementCount) sbTablePreview.appendChild(thead);
  sbTablePreview.appendChild(tbody);
}

document.querySelectorAll("[data-table-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    sbTableInput.value = TABLE_PRESETS[btn.dataset.tablePreset] || "";
    renderTableSandbox();
  });
});

[sbTableInput, sbTableCleanNums, sbTableHasHeader, sbTableRepeatMerged].forEach((el) => {
  el?.addEventListener("input", renderTableSandbox);
  el?.addEventListener("change", renderTableSandbox);
});

document.getElementById("sb-table-dl-xlsx")?.addEventListener("click", () => {
  if (!currentNormalizedTable || !currentNormalizedTable.rowCount) return;
  const s = currentNormalizedTable.summary;
  const sheets = [
    {
      name: "Extracted Data",
      typedMatrix: currentNormalizedTable.typedMatrix,
      hasHeader: sbTableHasHeader.checked
    }
  ];
  const hasKpis = s.invoiceNumber || s.invoiceDate || s.total !== null || s.subtotal !== null;
  if (sbTableSummarySheet.checked && hasKpis) {
    sheets.push({
      name: "Invoice Summary",
      rows: [
        ["Invoice KPI", "Value"],
        ["Invoice Number", s.invoiceNumber || ""],
        ["Invoice Date", s.invoiceDate || ""],
        ["Currency", s.currency || ""],
        ["Subtotal", s.subtotal !== null ? s.subtotal : ""],
        ["Tax", s.tax !== null ? s.tax : ""],
        ["Total", s.total !== null ? s.total : ""],
        ["Rows", s.rowCount],
        ["Columns", s.colCount]
      ],
      hasHeader: true
    });
  }
  const bytes = buildXlsxBytes(sheets);
  const name = s.invoiceNumber ? `invoice-${s.invoiceNumber.toLowerCase()}.xlsx` : "table-export.xlsx";
  downloadBlob(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name);
  showToast(`Downloaded ${name}`);
});

document.getElementById("sb-table-dl-csv")?.addEventListener("click", () => {
  if (!currentNormalizedTable || !currentNormalizedTable.rowCount) return;
  const csv = toCsv(currentNormalizedTable.matrix, { bom: true });
  downloadBlob(csv, "text/csv;charset=utf-8", "table-export.csv");
  showToast("Downloaded UTF-8 CSV (table-export.csv)");
});

document.getElementById("sb-table-copy-tsv")?.addEventListener("click", () => {
  if (!currentNormalizedTable || !currentNormalizedTable.rowCount) return;
  copyToClipboard(toTsv(currentNormalizedTable.matrix), "Copied TSV for Excel & Google Sheets!");
});

if (sbTableInput) {
  sbTableInput.value = TABLE_PRESETS.invoice;
  renderTableSandbox();
}

// ============================================================================
// Sandbox 2: E-Com Margin, Fee & ROAS Calculator
// ============================================================================

const sbEcomMarket = document.getElementById("sb-ecom-marketplace");
const sbEcomFbaTier = document.getElementById("sb-ecom-fba-tier");
const sbEcomPrice = document.getElementById("sb-ecom-price");
const sbEcomCogs = document.getElementById("sb-ecom-cogs");
const sbEcomShip = document.getElementById("sb-ecom-shipping");
const sbEcomCpa = document.getElementById("sb-ecom-cpa");
const sbEcomReturn = document.getElementById("sb-ecom-return");
const sbEcomVat = document.getElementById("sb-ecom-vat");
const sbEcomRefOverride = document.getElementById("sb-ecom-ref-override");
const sbEcomKpis = document.getElementById("sb-ecom-kpis");
const sbEcomWaterfall = document.getElementById("sb-ecom-waterfall");

let lastEcomResult = null;

if (sbEcomMarket && sbEcomFbaTier) {
  Object.values(MARKETPLACE_PRESETS).forEach((preset) => {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = preset.name;
    sbEcomMarket.appendChild(opt);
  });
  Object.values(FBA_SIZE_TIERS).forEach((tier) => {
    const opt = document.createElement("option");
    opt.value = tier.id;
    opt.textContent = `${tier.label} ($${tier.fee.toFixed(2)})`;
    if (tier.id === "large_standard_1lb") opt.selected = true;
    sbEcomFbaTier.appendChild(opt);
  });
}

function renderEcomSandbox() {
  if (!sbEcomMarket) return;
  const preset = MARKETPLACE_PRESETS[sbEcomMarket.value];
  sbEcomFbaTier.disabled = !preset?.hasFbaSchedule;

  const res = calculateUnitEconomics({
    price: Number(sbEcomPrice.value || 0),
    cogs: Number(sbEcomCogs.value || 0),
    shippingCost: Number(sbEcomShip.value || 0),
    adCostPerOrder: Number(sbEcomCpa.value || 0),
    marketplace: sbEcomMarket.value,
    referralPctOverride: sbEcomRefOverride.value === "" ? null : Number(sbEcomRefOverride.value),
    fbaTierOrWeightKg: sbEcomFbaTier.value,
    returnRatePct: Number(sbEcomReturn.value || 0),
    vatRatePct: Number(sbEcomVat.value || 0)
  });

  lastEcomResult = res;
  sbEcomKpis.textContent = "";
  const statusTone = res.profitStatus === "profitable" ? "good" : res.profitStatus === "thin" ? "warn" : "bad";

  addKpiTile(sbEcomKpis, "Net Profit", `$${res.netProfit.toFixed(2)}`, statusTone);
  addKpiTile(sbEcomKpis, "Net Margin", `${res.netMarginPct.toFixed(1)}%`, statusTone);
  addKpiTile(sbEcomKpis, "Break-Even ROAS", res.breakEvenRoas !== null ? `${res.breakEvenRoas.toFixed(2)}x` : "N/A");
  addKpiTile(sbEcomKpis, "Max CPA", `$${res.maxCpa.toFixed(2)}`);
  addKpiTile(sbEcomKpis, "ROI on COGS", res.roiOnCogsPct !== null ? `${res.roiOnCogsPct.toFixed(0)}%` : "N/A");
  addKpiTile(
    sbEcomKpis,
    "30% Target Price",
    res.recommendedPriceFor30PctMargin !== null ? `$${res.recommendedPriceFor30PctMargin.toFixed(2)}` : "Impossible"
  );

  sbEcomWaterfall.textContent = "";
  const lines = [
    ["Gross Selling Price", `+$${res.grossRevenue.toFixed(2)}`],
    ["Marketplace Referral Fee", `-$${res.referralFee.toFixed(2)}`],
    ["Payment Processing Fee", `-$${res.paymentProcessingFee.toFixed(2)}`],
    ["Fulfillment / FBA + Ship", `-$${res.fulfillmentFee.toFixed(2)}`],
    ["Effective Return Loss", `-$${res.effectiveReturnLoss.toFixed(2)}`],
    ["VAT / Sales Tax Adjustment", `-$${res.vatAmount.toFixed(2)}`],
    ["Landed COGS", `-$${res.cogs.toFixed(2)}`],
    ["Ad Spend (CPA)", `-$${res.adCostPerOrder.toFixed(2)}`],
    ["Net Unit Profit", `$${res.netProfit.toFixed(2)} (${res.profitStatus.toUpperCase()})`, true]
  ];

  lines.forEach(([label, val, isTotal]) => {
    const row = document.createElement("div");
    row.className = isTotal ? "waterfall-row total" : "waterfall-row";
    const s1 = document.createElement("span");
    s1.textContent = label;
    const s2 = document.createElement("span");
    s2.className = "mono-val";
    s2.textContent = val;
    row.append(s1, s2);
    sbEcomWaterfall.appendChild(row);
  });
}

const ECOM_PRESETS = {
  amazon: { market: "amazon_us_fba", price: 49.99, cogs: 11.5, ship: 0, cpa: 9.0, ret: 4, vat: 0, tier: "large_standard_1lb" },
  etsy_ads: { market: "etsy_offsite_ads", price: 38.0, cogs: 8.25, ship: 4.5, cpa: 0, ret: 2, vat: 0, tier: "large_standard_1lb" },
  shopify: { market: "shopify_payments", price: 58.0, cogs: 10.5, ship: 4.9, cpa: 14.0, ret: 3, vat: 0, tier: "large_standard_1lb" },
  tiktok: { market: "tiktok_shop_us", price: 24.9, cogs: 5.4, ship: 3.6, cpa: 4.5, ret: 5, vat: 0, tier: "large_standard_1lb" }
};

document.querySelectorAll("[data-ecom-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const p = ECOM_PRESETS[btn.dataset.ecomPreset];
    if (!p) return;
    sbEcomMarket.value = p.market;
    sbEcomFbaTier.value = p.tier;
    sbEcomPrice.value = p.price;
    sbEcomCogs.value = p.cogs;
    sbEcomShip.value = p.ship;
    sbEcomCpa.value = p.cpa;
    sbEcomReturn.value = p.ret;
    sbEcomVat.value = p.vat;
    sbEcomRefOverride.value = "";
    renderEcomSandbox();
  });
});

[sbEcomMarket, sbEcomFbaTier, sbEcomPrice, sbEcomCogs, sbEcomShip, sbEcomCpa, sbEcomReturn, sbEcomVat, sbEcomRefOverride].forEach((el) => {
  el?.addEventListener("input", renderEcomSandbox);
  el?.addEventListener("change", renderEcomSandbox);
});

document.getElementById("sb-ecom-apply-target")?.addEventListener("click", () => {
  if (lastEcomResult?.recommendedPriceFor30PctMargin) {
    sbEcomPrice.value = lastEcomResult.recommendedPriceFor30PctMargin.toFixed(2);
    renderEcomSandbox();
    showToast(`Updated price to $${sbEcomPrice.value} for 30% net margin`);
  }
});

renderEcomSandbox();

// ============================================================================
// Sandbox 3: Email DMARC & Phishing Inspector
// ============================================================================

const sbDmarcDomain = document.getElementById("sb-dmarc-domain");
const sbDmarcRunBtn = document.getElementById("sb-dmarc-run");
const sbDmarcRecordsPre = document.getElementById("sb-dmarc-records");
const sbDmarcTitle = document.getElementById("sb-dmarc-domain-title");
const sbDmarcProviderLine = document.getElementById("sb-dmarc-provider-line");
const sbDmarcGradePill = document.getElementById("sb-dmarc-grade-pill");
const sbDmarcKpis = document.getElementById("sb-dmarc-kpis");
const sbDmarcRecs = document.getElementById("sb-dmarc-recs");
const sbDmarcCopyMdBtn = document.getElementById("sb-dmarc-copy-md");

let lastDmarcAnalysis = null;

async function runLiveDmarcLookup(domainInput) {
  const domain = String(domainInput || "").trim();
  if (!domain) return;
  sbDmarcRunBtn.disabled = true;
  sbDmarcRunBtn.textContent = "Querying...";
  sbDmarcTitle.textContent = `Querying dns.google for ${domain}...`;
  sbDmarcRecs.textContent = "";

  try {
    const res = await lookupDomainViaDoh(domain);
    const a = res.analysis;
    lastDmarcAnalysis = a;

    sbDmarcTitle.textContent = a.domain;
    sbDmarcProviderLine.textContent = `Provider: ${a.provider} · Score: ${a.score}/100`;
    sbDmarcGradePill.textContent = a.grade;
    sbDmarcGradePill.className = `grade-pill grade-${a.grade}`;
    sbDmarcCopyMdBtn.disabled = false;

    sbDmarcKpis.textContent = "";
    addKpiTile(sbDmarcKpis, "Score", `${a.score}/100`, a.score >= 85 ? "good" : a.score >= 65 ? "warn" : "bad");
    addKpiTile(
      sbDmarcKpis,
      "DMARC",
      a.dmarc.present ? `p=${a.dmarc.policy} (${a.dmarc.pct}%)` : "Missing",
      a.dmarc.policy === "reject" ? "good" : a.dmarc.present ? "warn" : "bad"
    );
    addKpiTile(
      sbDmarcKpis,
      "SPF",
      a.spf.present ? `${a.spf.qualifier} (${a.spf.estimatedLookups}/10)` : "Missing",
      a.spf.qualifier === "-all" ? "good" : "warn"
    );
    addKpiTile(sbDmarcKpis, "MX Hosts", String(a.mx.records.length), a.mx.present ? "good" : "bad");
    addKpiTile(sbDmarcKpis, "CAA", a.caa.present ? "Restricted" : "Open", a.caa.present ? "good" : "warn");

    const mxText = a.mx.records.length
      ? a.mx.records.map((r) => `${r.priority} ${r.exchange}`).join("\n  ")
      : "None";

    sbDmarcRecordsPre.textContent = [
      `Domain: ${a.domain} (queried ${res.queriedAt})`,
      `MX Records:\n  ${mxText}`,
      `SPF Record:\n  ${a.spf.raw || "None"}`,
      `DMARC Record${a.dmarcInheritedFrom ? ` (inherited from ${a.dmarcInheritedFrom})` : ""}:\n  ${a.dmarc.raw || "None"}`,
      `CAA Authorized CAs:\n  ${a.caa.present ? a.caa.authorizedCAs.join(", ") : "None"}`
    ].join("\n\n");

    sbDmarcRecs.textContent = "";
    if (!a.recommendations.length) {
      const item = document.createElement("div");
      item.className = "issue-item pass";
      const strong = document.createElement("strong");
      strong.textContent = "Hardened Email Security Posture";
      const span = document.createElement("span");
      span.textContent = "DMARC enforcement, SPF limits, MX routing, and CAA certificate checks passed cleanly.";
      item.append(strong, span);
      sbDmarcRecs.appendChild(item);
    } else {
      a.recommendations.forEach((rec) => {
        const item = document.createElement("div");
        const sevClass = rec.severity === "critical" || rec.severity === "high" ? "critical" : "warning";
        item.className = `issue-item ${sevClass}`;
        const strong = document.createElement("strong");
        strong.textContent = `[${rec.severity.toUpperCase()}] ${rec.title}`;
        const desc = document.createElement("div");
        desc.textContent = rec.action;
        item.append(strong, desc);
        if (rec.exampleRecord) {
          const code = document.createElement("code");
          code.textContent = rec.exampleRecord;
          code.style.display = "block";
          code.style.marginTop = "0.35rem";
          item.appendChild(code);
        }
        sbDmarcRecs.appendChild(item);
      });
    }
  } catch (err) {
    sbDmarcTitle.textContent = "Lookup Error";
    sbDmarcProviderLine.textContent = err.message || "Failed querying dns.google";
    sbDmarcGradePill.textContent = "!";
    sbDmarcGradePill.className = "grade-pill grade-F";
  } finally {
    sbDmarcRunBtn.disabled = false;
    sbDmarcRunBtn.textContent = "Inspect Live";
  }
}

sbDmarcRunBtn?.addEventListener("click", () => runLiveDmarcLookup(sbDmarcDomain.value));
sbDmarcDomain?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") runLiveDmarcLookup(sbDmarcDomain.value);
});
document.querySelectorAll("[data-dmarc-sample]").forEach((btn) => {
  btn.addEventListener("click", () => {
    sbDmarcDomain.value = btn.dataset.dmarcSample;
    runLiveDmarcLookup(sbDmarcDomain.value);
  });
});
sbDmarcCopyMdBtn?.addEventListener("click", () => {
  if (!lastDmarcAnalysis) return;
  copyToClipboard(buildMarkdownReport(lastDmarcAnalysis), "Copied DMARC Markdown Audit Report!");
});

// DMARC sub-mode switcher & Header Forensics
document.querySelectorAll("[data-dmarc-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.dmarcMode;
    document.querySelectorAll("[data-dmarc-mode]").forEach((b) => b.classList.toggle("active", b === btn));
    document.getElementById("sb-dmarc-doh-pane").classList.toggle("hidden", mode !== "doh");
    document.getElementById("sb-dmarc-headers-pane").classList.toggle("hidden", mode !== "headers");
  });
});

const HEADER_PRESETS = {
  phishing: `From: "PayPal Security <support@paypal.com>" <alerts@xn--pypal-4ve.com>
Reply-To: verify-desk@billing-help-center.co.uk
Return-Path: <bounce@untrusted-relay.ru>
Subject: =?UTF-8?B?VVJHRU5UOiBBY2NvdW50IFN1c3BlbmRlZA==?=
Authentication-Results: mx.google.com; spf=fail smtp.mailfrom=untrusted-relay.ru; dkim=fail; dmarc=fail (p=REJECT)
Received: from mail.untrusted-relay.ru ([185.220.101.4]) by mx.google.com; Thu, 17 Dec 2026 10:15:00 +0000

Please verify immediately:
<a href="http://192.0.2.55/login/paypal-verify">https://www.paypal.com/security</a>
Or update here: https://paypal.com@evil-login.example/auth/reset`,
  clean: `From: Stripe Billing <receipts@stripe.com>
Return-Path: <bounces@stripe.com>
Subject: Your Stripe invoice #2026-8841
Authentication-Results: mx.google.com; dkim=pass header.i=@stripe.com; spf=pass smtp.mailfrom=stripe.com; dmarc=pass (p=REJECT)
Received: from o1.mail.stripe.com ([167.89.115.10]) by mx.google.com; Thu, 17 Dec 2026 10:10:00 +0000

View your receipt at https://dashboard.stripe.com/invoices`
};

const sbHeadersInput = document.getElementById("sb-headers-input");
const sbHeadersKpis = document.getElementById("sb-headers-kpis");
const sbHeadersFindings = document.getElementById("sb-headers-findings");

function analyzeHeadersSandbox() {
  if (!sbHeadersInput) return;
  const parsed = parseEmailHeaders(sbHeadersInput.value);
  const links = extractSuspiciousLinks(sbHeadersInput.value);

  sbHeadersKpis.textContent = "";
  const tone = parsed.riskScore >= 60 ? "bad" : parsed.riskScore >= 20 ? "warn" : "good";
  addKpiTile(sbHeadersKpis, "Risk Score", `${parsed.riskScore}/100 (${parsed.riskLevel.toUpperCase()})`, tone);
  addKpiTile(sbHeadersKpis, "SPF / DKIM / DMARC", `${parsed.authenticationResults.spf.status}/${parsed.authenticationResults.dkim.status}/${parsed.authenticationResults.dmarc.status}`);
  addKpiTile(sbHeadersKpis, "Flagged Links", `${links.suspiciousCount}/${links.totalLinks}`, links.suspiciousCount > 0 ? "bad" : "good");
  addKpiTile(sbHeadersKpis, "Received Hops", String(parsed.receivedHops.length));

  sbHeadersFindings.textContent = "";
  const combined = [
    ...parsed.findings.map((f) => ({ sev: f.severity === "low" ? "warning" : f.severity, title: f.title, detail: f.detail })),
    ...links.suspiciousLinks.map((l) => ({ sev: l.severity === "high" ? "critical" : "warning", title: `Suspicious Link: ${l.hostname}`, detail: `${l.reasons.join(" ")} (${l.url})` }))
  ];

  if (!combined.length) {
    const ok = document.createElement("div");
    ok.className = "issue-item pass";
    const s = document.createElement("strong");
    s.textContent = "Zero Spoofing or Phishing Indicators Detected";
    const d = document.createElement("div");
    d.textContent = "Header alignment and extracted URLs passed local forensic checks.";
    ok.append(s, d);
    sbHeadersFindings.appendChild(ok);
  } else {
    combined.forEach((entry) => {
      const box = document.createElement("div");
      const cls = entry.sev === "critical" || entry.sev === "high" ? "critical" : "warning";
      box.className = `issue-item ${cls}`;
      const s = document.createElement("strong");
      s.textContent = entry.title;
      const d = document.createElement("div");
      d.textContent = entry.detail;
      box.append(s, d);
      sbHeadersFindings.appendChild(box);
    });
  }
}

document.querySelectorAll("[data-header-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    sbHeadersInput.value = HEADER_PRESETS[btn.dataset.headerPreset] || "";
    analyzeHeadersSandbox();
  });
});
document.getElementById("sb-headers-analyze")?.addEventListener("click", analyzeHeadersSandbox);
if (sbHeadersInput) {
  sbHeadersInput.value = HEADER_PRESETS.phishing;
  analyzeHeadersSandbox();
}

// Trigger default live DMARC query automatically for stripe.com on initial load
runLiveDmarcLookup("stripe.com");

// ============================================================================
// Sandbox 4: Tech SEO & JSON-LD Schema Auditor
// ============================================================================

const sbSeoTitle = document.getElementById("sb-seo-title");
const sbSeoCanonical = document.getElementById("sb-seo-canonical");
const sbSeoDesc = document.getElementById("sb-seo-desc");
const sbSeoJsonLd = document.getElementById("sb-seo-jsonld");
const sbSeoKpis = document.getElementById("sb-seo-kpis");
const sbSeoIssues = document.getElementById("sb-seo-issues");

let lastSeoAudit = null;
let currentSeoSnapshotExtras = null;

function captureCurrentPageSnapshot() {
  const ogTags = {};
  const twitterTags = {};
  document.querySelectorAll("meta").forEach((m) => {
    const prop = m.getAttribute("property") || "";
    const name = m.getAttribute("name") || "";
    const content = m.getAttribute("content") || "";
    if (prop.startsWith("og:")) ogTags[prop] = content;
    if (name.startsWith("twitter:")) twitterTags[name] = content;
  });

  const canonicalEls = [...document.querySelectorAll('link[rel="canonical"]')];
  const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((h) => ({
    level: Number(h.tagName.slice(1)),
    text: h.textContent.trim(),
    id: h.id || ""
  }));
  const images = [...document.querySelectorAll("img")].map((img) => ({
    src: img.getAttribute("src") || "",
    alt: img.getAttribute("alt"),
    hasAlt: img.hasAttribute("alt")
  }));
  const jsonLdBlocks = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent);
  const links = [...document.querySelectorAll("a[href]")].map((a) => ({
    href: a.href,
    text: a.textContent.trim(),
    rel: a.getAttribute("rel") || ""
  }));

  return {
    url: window.location.href,
    title: document.title,
    metaDescription: document.querySelector('meta[name="description"]')?.getAttribute("content") || "",
    canonical: canonicalEls[0]?.getAttribute("href") || "",
    canonicalCount: canonicalEls.length,
    robots: document.querySelector('meta[name="robots"]')?.getAttribute("content") || "",
    lang: document.documentElement.getAttribute("lang") || "",
    viewport: document.querySelector('meta[name="viewport"]')?.getAttribute("content") || "",
    headings,
    images,
    ogTags,
    twitterTags,
    jsonLdBlocks,
    links
  };
}

const SEO_PRESETS = {
  saas: {
    url: "https://example.com/pricing",
    title: "Acme Cloud Analytics — Real-Time Enterprise Dashboards",
    canonical: "https://example.com/pricing",
    desc: "Monitor live product telemetry, SQL pipelines, and customer retention metrics in one sub-second cloud workspace with zero setup.",
    jsonLd: JSON.stringify(
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "Acme Cloud Analytics",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        softwareVersion: "2.4.0",
        url: "https://example.com/pricing",
        description: "Enterprise telemetry and SQL analytics platform.",
        offers: { "@type": "Offer", price: "49.00", priceCurrency: "USD" }
      },
      null,
      2
    ),
    headings: [
      { level: 1, text: "Acme Cloud Analytics Pricing" },
      { level: 2, text: "Starter & Enterprise Plans" },
      { level: 3, text: "Security & SOC2 Compliance" }
    ],
    images: [{ src: "/hero.png", alt: "Acme dashboard chart", hasAlt: true }],
    ogTags: {
      "og:title": "Acme Cloud Analytics",
      "og:description": "Monitor live product telemetry and SQL pipelines.",
      "og:image": "https://example.com/og.png",
      "og:url": "https://example.com/pricing",
      "og:type": "website"
    },
    twitterTags: {
      "twitter:card": "summary_large_image",
      "twitter:title": "Acme Cloud Analytics",
      "twitter:description": "Enterprise telemetry platform.",
      "twitter:image": "https://example.com/og.png"
    }
  },
  broken: {
    url: "https://example.com/blog/draft",
    title: "Short",
    canonical: "https://other.example.com/wrong",
    desc: "Too brief.",
    jsonLd: '{"@context": "https://schema.org", "@type": "Product", "name": "Missing Offers & Image"',
    headings: [
      { level: 1, text: "First H1" },
      { level: 1, text: "Duplicate H1" },
      { level: 4, text: "Skipped H2 & H3" }
    ],
    images: [{ src: "/broken.jpg", hasAlt: false }],
    ogTags: {},
    twitterTags: {}
  }
};

function runSeoSandboxAudit() {
  if (!sbSeoTitle) return;
  const base = currentSeoSnapshotExtras || SEO_PRESETS.saas;
  const snapshot = {
    url: base.url,
    title: sbSeoTitle.value,
    metaDescription: sbSeoDesc.value,
    canonical: sbSeoCanonical.value,
    canonicalCount: base.canonicalCount ?? (sbSeoCanonical.value ? 1 : 0),
    robots: base.robots ?? "index, follow",
    lang: base.lang ?? "en",
    viewport: base.viewport ?? "width=device-width, initial-scale=1.0",
    headings: base.headings || [],
    images: base.images || [],
    ogTags: base.ogTags || {},
    twitterTags: base.twitterTags || {},
    jsonLdBlocks: sbSeoJsonLd.value.trim() ? [sbSeoJsonLd.value] : [],
    hreflang: base.hreflang || [],
    links: base.links || []
  };

  const audit = auditDocumentSnapshot(snapshot);
  lastSeoAudit = audit;

  sbSeoKpis.textContent = "";
  const scoreTone = audit.score >= 90 ? "good" : audit.score >= 70 ? "warn" : "bad";
  addKpiTile(sbSeoKpis, "SEO Score", `${audit.score}/100 (${audit.grade})`, scoreTone);
  addKpiTile(sbSeoKpis, "Critical", String(audit.summary.critical), audit.summary.critical ? "bad" : "good");
  addKpiTile(sbSeoKpis, "Warnings", String(audit.summary.warning), audit.summary.warning ? "warn" : "good");
  addKpiTile(sbSeoKpis, "Schema Types", audit.schema.typesDetected.join(", ") || "None");

  sbSeoIssues.textContent = "";
  audit.issues.forEach((issue) => {
    const item = document.createElement("div");
    item.className = `issue-item ${issue.severity}`;
    const strong = document.createElement("strong");
    strong.textContent = `[${issue.severity.toUpperCase()}] ${issue.category}: ${issue.title}`;
    const msg = document.createElement("div");
    msg.textContent = issue.message;
    item.append(strong, msg);
    sbSeoIssues.appendChild(item);
  });
}

function loadSeoPreset(key) {
  const p = SEO_PRESETS[key];
  if (!p) return;
  currentSeoSnapshotExtras = p;
  sbSeoTitle.value = p.title;
  sbSeoCanonical.value = p.canonical;
  sbSeoDesc.value = p.desc;
  sbSeoJsonLd.value = p.jsonLd;
  runSeoSandboxAudit();
}

document.querySelectorAll("[data-seo-preset]").forEach((btn) => {
  btn.addEventListener("click", () => loadSeoPreset(btn.dataset.seoPreset));
});

document.getElementById("sb-seo-audit-self")?.addEventListener("click", () => {
  const snap = captureCurrentPageSnapshot();
  currentSeoSnapshotExtras = snap;
  sbSeoTitle.value = snap.title;
  sbSeoCanonical.value = snap.canonical;
  sbSeoDesc.value = snap.metaDescription;
  sbSeoJsonLd.value = snap.jsonLdBlocks[0] || "";
  runSeoSandboxAudit();
  showToast("Audited live suite DOM snapshot!");
});

document.getElementById("sb-seo-run")?.addEventListener("click", runSeoSandboxAudit);
document.getElementById("sb-seo-dl-json")?.addEventListener("click", () => {
  if (!lastSeoAudit) return;
  downloadBlob(exportAuditReport(lastSeoAudit, "json"), "application/json", "seo-audit-report.json");
  showToast("Downloaded seo-audit-report.json");
});
document.getElementById("sb-seo-dl-csv")?.addEventListener("click", () => {
  if (!lastSeoAudit) return;
  downloadBlob(exportAuditReport(lastSeoAudit, "csv"), "text/csv;charset=utf-8", "seo-audit-report.csv");
  showToast("Downloaded seo-audit-report.csv");
});

loadSeoPreset("saas");

// ============================================================================
// Sandbox 5: Academic BibTeX & DOI Collector
// ============================================================================

const sbBibInput = document.getElementById("sb-bib-input");
const sbBibLookupBtn = document.getElementById("sb-bib-lookup");
const sbBibMeta = document.getElementById("sb-bib-meta");
const sbBibStatus = document.getElementById("sb-bib-status");
const sbBibOutput = document.getElementById("sb-bib-output");
const sbBibSaveBtn = document.getElementById("sb-bib-save");
const sbBibLibCount = document.getElementById("sb-bib-lib-count");

let activeBibPaper = null;
let activeBibFormat = "bibtex";
const sessionBibLibrary = [];

async function resolveArxivBrowserSafe(arxivId) {
  try {
    return await fetchArxivPaper(arxivId);
  } catch {
    // export.arxiv.org lacks CORS headers on static web origins; fall back to CORS-enabled OpenAlex / DataCite
    const bareId = arxivId.replace(/v\d+$/i, "");
    const oaRes = await fetch(`https://api.openalex.org/works/https://doi.org/10.48550/arXiv.${encodeURIComponent(bareId)}`);
    if (oaRes.ok) {
      const d = await oaRes.json();
      const authors = (d.authorships || []).map((a) => parseAuthorName(a?.author?.display_name || "")).filter((a) => a.family || a.literal);
      return {
        id: `arXiv:${arxivId}`,
        source: "openalex-arxiv",
        entryType: "misc",
        title: d.title || "Untitled ArXiv Work",
        authors,
        year: d.publication_year || null,
        month: null,
        journal: d.primary_location?.source?.display_name || "",
        booktitle: "",
        publisher: "arXiv",
        volume: "",
        issue: "",
        pages: "",
        doi: `10.48550/arXiv.${bareId}`,
        arxivId,
        pmid: "",
        url: `https://arxiv.org/abs/${arxivId}`,
        primaryClass: ""
      };
    }

    const dcRes = await fetch(`https://api.datacite.org/dois/10.48550/arXiv.${encodeURIComponent(bareId)}`);
    if (!dcRes.ok) {
      throw new Error(`Could not resolve arXiv:${arxivId} via public CORS endpoints.`);
    }
    const dcJson = await dcRes.json();
    const attr = dcJson?.data?.attributes || {};
    const authors = (attr.creators || []).map((c) => {
      if (c.familyName || c.givenName) {
        return { given: c.givenName || "", family: c.familyName || "" };
      }
      return parseAuthorName(c.name || "");
    });
    return {
      id: `arXiv:${arxivId}`,
      source: "datacite-arxiv",
      entryType: "misc",
      title: attr.titles?.[0]?.title || "Untitled ArXiv Work",
      authors,
      year: attr.publicationYear || null,
      month: null,
      journal: "",
      booktitle: "",
      publisher: "arXiv",
      volume: "",
      issue: "",
      pages: "",
      doi: attr.doi || `10.48550/arXiv.${bareId}`,
      arxivId,
      pmid: "",
      url: attr.url || `https://arxiv.org/abs/${arxivId}`,
      primaryClass: ""
    };
  }
}

function renderActiveCitation() {
  if (!activeBibPaper) return;
  if (activeBibFormat === "apa") {
    sbBibOutput.textContent = formatApa7(activeBibPaper);
  } else if (activeBibFormat === "ieee") {
    sbBibOutput.textContent = formatIeee(activeBibPaper);
  } else {
    sbBibOutput.textContent = formatBibtex(activeBibPaper);
  }
}

async function runCitationLookup(rawInput) {
  const parsed = parseManualLookupInput(rawInput);
  if (!parsed.type || !parsed.id) {
    sbBibStatus.textContent = "Please enter a valid DOI (e.g. 10.1038/s41586-021-03819-2) or ArXiv ID (e.g. 1706.03762).";
    return;
  }

  sbBibLookupBtn.disabled = true;
  sbBibLookupBtn.textContent = "Resolving...";
  sbBibStatus.textContent = `Resolving ${parsed.type.toUpperCase()} "${parsed.id}"...`;

  try {
    const paper =
      parsed.type === "doi"
        ? await fetchCrossrefWork(parsed.id)
        : await resolveArxivBrowserSafe(parsed.id);

    activeBibPaper = paper;
    sbBibMeta.textContent = "";
    addKpiTile(sbBibMeta, "Year", String(paper.year || "n.d."), "good");
    addKpiTile(sbBibMeta, "Authors", String(paper.authors?.length || 0));
    addKpiTile(sbBibMeta, "Type", `@${paper.entryType}`);
    addKpiTile(sbBibMeta, "Source", paper.source);

    sbBibStatus.textContent = paper.title;
    renderActiveCitation();
  } catch (err) {
    sbBibStatus.textContent = `Lookup error: ${err.message}`;
  } finally {
    sbBibLookupBtn.disabled = false;
    sbBibLookupBtn.textContent = "Resolve Paper";
  }
}

document.querySelectorAll("[data-bib-format]").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeBibFormat = btn.dataset.bibFormat;
    document.querySelectorAll("[data-bib-format]").forEach((b) => b.classList.toggle("active", b === btn));
    renderActiveCitation();
  });
});

document.querySelectorAll("[data-bib-sample]").forEach((btn) => {
  btn.addEventListener("click", () => {
    sbBibInput.value = btn.dataset.bibSample;
    runCitationLookup(sbBibInput.value);
  });
});

sbBibLookupBtn?.addEventListener("click", () => runCitationLookup(sbBibInput.value));
sbBibInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") runCitationLookup(sbBibInput.value);
});

document.getElementById("sb-bib-copy")?.addEventListener("click", () => {
  if (!sbBibOutput.textContent) return;
  copyToClipboard(sbBibOutput.textContent, `Copied ${activeBibFormat.toUpperCase()} citation!`);
});

sbBibSaveBtn?.addEventListener("click", () => {
  if (!activeBibPaper) return;
  if (!sessionBibLibrary.some((p) => p.id === activeBibPaper.id)) {
    sessionBibLibrary.push(activeBibPaper);
    sbBibLibCount.textContent = String(sessionBibLibrary.length);
    showToast(`Added "${activeBibPaper.title.slice(0, 42)}..." to session .bib`);
  } else {
    showToast("Paper already in session .bib list");
  }
});

document.getElementById("sb-bib-dl")?.addEventListener("click", () => {
  const list = sessionBibLibrary.length ? sessionBibLibrary : activeBibPaper ? [activeBibPaper] : [];
  if (!list.length) return;
  downloadBlob(exportLibraryToBib(list), "application/x-bibtex;charset=utf-8", "references.bib");
  showToast(`Downloaded references.bib (${list.length} entries)`);
});

runCitationLookup("10.1038/s41586-021-03819-2");
