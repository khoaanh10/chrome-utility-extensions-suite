/**
 * Deterministic Table & Invoice Parsing + Zero-Dependency OOXML XLSX / CSV / TSV Export Engine.
 * Works identically in Chrome Extension MV3 ES modules and Node.js (--test).
 */

const CURRENCY_SYMBOL_MAP = new Map([
  ['$', 'USD'],
  ['US$', 'USD'],
  ['CA$', 'CAD'],
  ['C$', 'CAD'],
  ['AU$', 'AUD'],
  ['A$', 'AUD'],
  ['NZ$', 'NZD'],
  ['HK$', 'HKD'],
  ['S$', 'SGD'],
  ['R$', 'BRL'],
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['¥', 'JPY'],
  ['₹', 'INR'],
  ['₩', 'KRW'],
  ['₫', 'VND'],
  ['zł', 'PLN'],
  ['₴', 'UAH'],
  ['₺', 'TRY'],
  ['₽', 'RUB'],
  ['₪', 'ILS'],
  ['₱', 'PHP'],
  ['฿', 'THB']
]);

const ISO_CURRENCY_CODES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY', 'RMB',
  'INR', 'VND', 'KRW', 'SGD', 'HKD', 'NZD', 'SEK', 'NOK', 'DKK',
  'PLN', 'BRL', 'MXN', 'ZAR', 'AED', 'SAR', 'TRY', 'THB', 'PHP',
  'IDR', 'MYR', 'TWD', 'CZK', 'HUF', 'ILS', 'CLP', 'COP', 'PEN'
]);

const CURRENCY_REGEX_TOKENS = [
  'US\\$', 'CA\\$', 'AU\\$', 'NZ\\$', 'HK\\$', 'R\\$', 'C\\$', 'A\\$', 'S\\$',
  '\\$', '€', '£', '¥', '₹', '₩', '₫', 'zł', '₴', '₺', '₽', '₪', '₱', '฿',
  'CHF', 'RMB',
  ...Array.from(ISO_CURRENCY_CODES).filter((c) => c !== 'CHF' && c !== 'RMB')
];

const CURRENCY_TOKEN_PATTERN = CURRENCY_REGEX_TOKENS.join('|');
const LEADING_CURRENCY_RE = new RegExp(`^(${CURRENCY_TOKEN_PATTERN})(?=\\s|\\d|[.,(+\\-])`, 'i');
const TRAILING_CURRENCY_RE = new RegExp(`(?:^|\\s|(?<=\\d|\\)))(${CURRENCY_TOKEN_PATTERN})$`, 'i');

const MAX_ROWSPAN = 500;
const MAX_COLSPAN = 200;

/**
 * Normalizes whitespace in cell text while preserving single spaces.
 * @param {unknown} raw
 * @param {boolean} [preserveWhitespace=false]
 * @returns {string}
 */
export function cleanCellText(raw, preserveWhitespace = false) {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).replace(/\u00A0/g, ' ');
  if (preserveWhitespace) return str;
  return str.replace(/[\t\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function resolveCurrencyCode(token) {
  if (!token) return null;
  const trimmed = token.trim();
  if (CURRENCY_SYMBOL_MAP.has(trimmed)) {
    return CURRENCY_SYMBOL_MAP.get(trimmed);
  }
  const upper = trimmed.toUpperCase();
  if (CURRENCY_SYMBOL_MAP.has(upper)) {
    return CURRENCY_SYMBOL_MAP.get(upper);
  }
  if (ISO_CURRENCY_CODES.has(upper)) {
    return upper === 'RMB' ? 'CNY' : upper;
  }
  return null;
}

function textResult(raw) {
  return {
    isNumeric: false,
    value: null,
    raw,
    kind: 'text',
    currency: null,
    decimals: 0,
    isNegative: false
  };
}

/**
 * Parses a raw table cell into clean numeric values and metadata.
 * Handles US/EU formatted currencies, accounting negatives `(450.00)`, and percentages `12.5%`.
 * Rejects dates, invoice IDs, leading-zero SKUs/ZIPs, versions, and IP addresses.
 * @param {unknown} rawInput
 */
export function parseNumericCell(rawInput) {
  if (typeof rawInput === 'number') {
    if (!Number.isFinite(rawInput)) return textResult(String(rawInput));
    const normalized = rawInput === 0 ? 0 : rawInput;
    const str = String(normalized);
    const dotIdx = str.indexOf('.');
    return {
      isNumeric: true,
      value: normalized,
      raw: str,
      kind: 'number',
      currency: null,
      decimals: dotIdx >= 0 ? str.length - dotIdx - 1 : 0,
      isNegative: normalized < 0
    };
  }

  const raw = cleanCellText(rawInput);
  if (!raw) return textResult('');

  // Quick guardrails for obvious non-numeric strings (dates, ranges, placeholders)
  if (/^[-–—]+$/.test(raw)) return textResult(raw);
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(raw)) return textResult(raw);
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(raw)) return textResult(raw);
  if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(raw)) return textResult(raw);

  let working = raw.replace(/[\u2212\u2013]/g, '-');
  let isNegative = false;
  let isPercent = false;
  let currency = null;

  // Detect accounting parentheses around the whole expression, e.g. "(450.00)", "($1,240.50)", "$(450.00)"
  const prefixCurrencyPreParen = working.match(LEADING_CURRENCY_RE);
  if (prefixCurrencyPreParen && working.slice(prefixCurrencyPreParen[0].length).trim().startsWith('(')) {
    const afterCurr = working.slice(prefixCurrencyPreParen[0].length).trim();
    if (afterCurr.startsWith('(') && afterCurr.endsWith(')')) {
      currency = resolveCurrencyCode(prefixCurrencyPreParen[1]);
      isNegative = true;
      working = afterCurr.slice(1, -1).trim();
    }
  } else if (working.startsWith('(') && working.endsWith(')')) {
    const inner = working.slice(1, -1).trim();
    if (inner && !/[()]/.test(inner)) {
      isNegative = true;
      working = inner;
    }
  }

  // Strip trailing %
  if (working.endsWith('%')) {
    isPercent = true;
    working = working.slice(0, -1).trim();
  }

  // Strip leading sign before currency, e.g. "-$1,200.00" or "+$45.00"
  if (working.startsWith('-')) {
    isNegative = !isNegative;
    working = working.slice(1).trim();
  } else if (working.startsWith('+')) {
    working = working.slice(1).trim();
  }

  // Extract leading or trailing currency if not already captured
  if (!currency) {
    const leadMatch = working.match(LEADING_CURRENCY_RE);
    if (leadMatch) {
      currency = resolveCurrencyCode(leadMatch[1]);
      working = working.slice(leadMatch[0].length).trim();
    }
  }
  if (!currency) {
    const trailMatch = working.match(TRAILING_CURRENCY_RE);
    if (trailMatch) {
      currency = resolveCurrencyCode(trailMatch[1]);
      working = working.slice(0, working.length - trailMatch[1].length).trim();
    }
  }

  // Check sign again after currency (e.g. "$-120.50" or "EUR -450,00")
  if (working.startsWith('-')) {
    isNegative = !isNegative;
    working = working.slice(1).trim();
  } else if (working.startsWith('+')) {
    working = working.slice(1).trim();
  }

  // Re-check trailing % in case currency was after % or vice versa (rare)
  if (!isPercent && working.endsWith('%')) {
    isPercent = true;
    working = working.slice(0, -1).trim();
  }

  if (!working || !/^[0-9.,\s']+$/.test(working)) {
    return textResult(raw);
  }

  // Guard against leading-zero identifiers like ZIP "02138" or SKU "00142"
  // Allow "0", "0.xx", "0,xx", and currency values like "$00" -> only reject multi-digit integer starting with 0 when no currency/percent/decimal
  if (/^0\d+$/.test(working) && !currency && !isPercent) {
    return textResult(raw);
  }

  // Reject IPv4-like patterns (4 dot-separated octets) when no currency
  if (!currency && /^\d{1,3}(\.\d{1,3}){3}$/.test(working)) {
    return textResult(raw);
  }

  // Normalize space or apostrophe thousands grouping: e.g. "1 234,56" or "1'234.50"
  if (/[\s']/.test(working)) {
    if (!/^\d{1,3}(?:[\s']\d{3})+(?:[.,]\d+)?$/.test(working)) {
      return textResult(raw);
    }
    working = working.replace(/[\s']/g, '');
  }

  const dotCount = (working.match(/\./g) || []).length;
  const commaCount = (working.match(/,/g) || []).length;

  let normalizedNumberStr = '';
  let decimals = 0;

  if (dotCount > 0 && commaCount > 0) {
    const lastDot = working.lastIndexOf('.');
    const lastComma = working.lastIndexOf(',');
    if (lastDot > lastComma) {
      // US/UK style: 1,234,567.89
      const intPart = working.slice(0, lastDot);
      const fracPart = working.slice(lastDot + 1);
      if (fracPart.includes(',') || fracPart.length === 0 || !/^\d{1,3}(?:,\d{3})*$/.test(intPart)) {
        return textResult(raw);
      }
      normalizedNumberStr = `${intPart.replace(/,/g, '')}.${fracPart}`;
      decimals = fracPart.length;
    } else {
      // European style: 1.234.567,89
      const intPart = working.slice(0, lastComma);
      const fracPart = working.slice(lastComma + 1);
      if (fracPart.includes('.') || fracPart.length === 0 || !/^\d{1,3}(?:\.\d{3})*$/.test(intPart)) {
        return textResult(raw);
      }
      normalizedNumberStr = `${intPart.replace(/\./g, '')}.${fracPart}`;
      decimals = fracPart.length;
    }
  } else if (commaCount > 0) {
    if (commaCount > 1) {
      if (!/^\d{1,3}(?:,\d{3})+$/.test(working)) return textResult(raw);
      normalizedNumberStr = working.replace(/,/g, '');
      decimals = 0;
    } else {
      const [intPart, fracPart] = working.split(',');
      if (!intPart || !fracPart) return textResult(raw);
      if (fracPart.length === 3 && intPart.length <= 3 && intPart !== '0') {
        // US thousands grouping like "1,250" or "$12,500"
        normalizedNumberStr = `${intPart}${fracPart}`;
        decimals = 0;
      } else {
        // Decimal comma like "12,50" or "0,125" or "1234,56"
        normalizedNumberStr = `${intPart}.${fracPart}`;
        decimals = fracPart.length;
      }
    }
  } else if (dotCount > 0) {
    if (dotCount > 1) {
      // Only treat multi-dot as thousands separator if valid 3-digit grouping (e.g. "1.234.567")
      if (!/^\d{1,3}(?:\.\d{3})+$/.test(working)) return textResult(raw);
      normalizedNumberStr = working.replace(/\./g, '');
      decimals = 0;
    } else {
      const [intPart, fracPart] = working.split('.');
      if (!intPart || !fracPart) return textResult(raw);
      normalizedNumberStr = `${intPart}.${fracPart}`;
      decimals = fracPart.length;
    }
  } else {
    normalizedNumberStr = working;
    decimals = 0;
  }

  const parsed = Number(normalizedNumberStr);
  if (!Number.isFinite(parsed)) {
    return textResult(raw);
  }

  let finalValue = isNegative ? -parsed : parsed;
  if (isPercent) {
    // Avoid IEEE-754 noise such as 12.5 / 100 -> 0.12500000000000003
    finalValue = Number((finalValue / 100).toPrecision(12));
  }
  if (Object.is(finalValue, -0)) finalValue = 0;

  return {
    isNumeric: true,
    value: finalValue,
    raw,
    kind: isPercent ? 'percent' : currency ? 'currency' : 'number',
    currency,
    decimals,
    isNegative: finalValue < 0
  };
}

function normalizeCellDescriptor(cell, preserveWhitespace) {
  if (cell !== null && typeof cell === 'object' && !Array.isArray(cell)) {
    const rawVal = cell.text ?? cell.value ?? cell.label ?? '';
    const rsRaw = Number.parseInt(cell.rowspan ?? cell.rowSpan ?? 1, 10);
    const csRaw = Number.parseInt(cell.colspan ?? cell.colSpan ?? 1, 10);
    return {
      text: cleanCellText(rawVal, preserveWhitespace),
      rowspan: Number.isFinite(rsRaw) && rsRaw > 1 ? Math.min(rsRaw, MAX_ROWSPAN) : 1,
      colspan: Number.isFinite(csRaw) && csRaw > 1 ? Math.min(csRaw, MAX_COLSPAN) : 1
    };
  }
  return {
    text: cleanCellText(cell, preserveWhitespace),
    rowspan: 1,
    colspan: 1
  };
}

/**
 * Expands HTML rowspan/colspan matrices into a rectangular grid of text strings.
 * @param {Array<Array<unknown>>} rows
 * @param {{ repeatMerged?: boolean, preserveWhitespace?: boolean }} [options]
 * @returns {string[][]}
 */
export function expandTableSpans(rows, options = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const repeatMerged = options.repeatMerged !== false;
  const preserveWhitespace = Boolean(options.preserveWhitespace);

  const grid = [];
  let maxCols = 0;

  for (let r = 0; r < rows.length; r++) {
    if (!grid[r]) grid[r] = [];
    const row = Array.isArray(rows[r]) ? rows[r] : [rows[r]];
    let colIdx = 0;

    for (let i = 0; i < row.length; i++) {
      while (grid[r][colIdx] !== undefined) {
        colIdx++;
      }
      const { text, rowspan, colspan } = normalizeCellDescriptor(row[i], preserveWhitespace);

      for (let dr = 0; dr < rowspan; dr++) {
        const targetRow = r + dr;
        if (!grid[targetRow]) grid[targetRow] = [];
        for (let dc = 0; dc < colspan; dc++) {
          const targetCol = colIdx + dc;
          if (grid[targetRow][targetCol] === undefined) {
            grid[targetRow][targetCol] = (dr === 0 && dc === 0) || repeatMerged ? text : '';
          }
          if (targetCol + 1 > maxCols) maxCols = targetCol + 1;
        }
      }
      colIdx += colspan;
    }

    if (grid[r].length > maxCols) maxCols = grid[r].length;
  }

  return grid.map((row) => {
    const padded = new Array(maxCols);
    for (let c = 0; c < maxCols; c++) {
      padded[c] = row[c] !== undefined ? row[c] : '';
    }
    return padded;
  });
}

/**
 * Deduplicates non-empty header labels deterministically (e.g., "Amount", "Amount (2)").
 * @param {string[]} headerRow
 * @returns {string[]}
 */
export function deduplicateHeaders(headerRow) {
  const usedKeys = new Set();
  return headerRow.map((cell) => {
    const base = cleanCellText(cell);
    if (!base) return '';
    let candidate = base;
    let suffix = 2;
    while (usedKeys.has(candidate.toLowerCase())) {
      candidate = `${base} (${suffix})`;
      suffix++;
    }
    usedKeys.add(candidate.toLowerCase());
    return candidate;
  });
}

function roundMoney(num) {
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function pickRightmostNumeric(rowMeta, startCol = 0) {
  for (let c = rowMeta.length - 1; c >= startCol; c--) {
    if (rowMeta[c] && rowMeta[c].isNumeric) {
      return rowMeta[c];
    }
  }
  return null;
}

function extractInlinePattern(text, regex) {
  const m = text.match(regex);
  return m ? m[1].trim() : null;
}

/**
 * Extracts invoice KPI summary metadata from normalized rows & optional surrounding context text.
 */
export function extractInvoiceSummary({ headers, typedMatrix, contextText = '', hasHeader = true }) {
  const rowCount = typedMatrix.length;
  const colCount = rowCount > 0 ? typedMatrix[0].length : 0;

  let invoiceNumber = null;
  let invoiceDate = null;
  let subtotal = null;
  let tax = null;
  let total = null;
  let numericCellCount = 0;

  const currencyCounts = new Map();
  const trackCurrency = (curr) => {
    if (!curr) return;
    currencyCounts.set(curr, (currencyCounts.get(curr) || 0) + 1);
  };

  for (let r = 0; r < rowCount; r++) {
    for (let c = 0; c < colCount; c++) {
      const cell = typedMatrix[r][c];
      if (cell.isNumeric) {
        numericCellCount++;
        trackCurrency(cell.currency);
      }
    }
  }

  const summaryRowIndices = new Set();

  // Scan rows for summary/footer rows and key-value invoice metadata
  for (let r = 0; r < rowCount; r++) {
    const row = typedMatrix[r];
    const nonEmptyIndices = [];
    for (let c = 0; c < colCount; c++) {
      if (row[c].raw !== '') nonEmptyIndices.push(c);
    }
    if (nonEmptyIndices.length === 0) continue;

    // Detect invoice number / date inside table cells (skip multi-col line-item header row if r === 0 && nonEmpty >= 3)
    const isLikelyColumnHeader = hasHeader && r === 0 && colCount >= 3 && nonEmptyIndices.length >= 3;

    for (let idxPos = 0; idxPos < nonEmptyIndices.length; idxPos++) {
      const c = nonEmptyIndices[idxPos];
      const text = row[c].raw;

      if (!invoiceNumber) {
        const inlineInv = extractInlinePattern(
          text,
          /\b(?:invoice|inv\.?|receipt|bill)\s*(?:#|no\.?|number|id)\s*[:\-]\s*([A-Z0-9][A-Z0-9\-_\/]{1,30})/i
        );
        if (inlineInv) {
          invoiceNumber = inlineInv;
        } else if (
          /^(?:invoice|inv\.?|receipt|order)\s*(?:#|no\.?|number|id)\s*:?$/i.test(text) &&
          c + 1 < colCount &&
          row[c + 1].raw
        ) {
          invoiceNumber = row[c + 1].raw;
        }
      }

      if (!invoiceDate) {
        const inlineDate = extractInlinePattern(
          text,
          /\b(?:invoice\s*date|issue\s*date|bill\s*date|date\s*issued)\s*[:\-]\s*([A-Za-z0-9,\-\/\s]{6,28})/i
        );
        if (inlineDate) {
          invoiceDate = inlineDate.replace(/\s{2,}/g, ' ').trim();
        } else if (
          /^(?:invoice\s*date|issue\s*date|bill\s*date|date\s*issued|date)\s*:?$/i.test(text) &&
          c + 1 < colCount &&
          row[c + 1].raw &&
          /\d/.test(row[c + 1].raw)
        ) {
          invoiceDate = row[c + 1].raw;
        }
      }
    }

    if (isLikelyColumnHeader) continue;

    // Look for Subtotal / Tax / Total summary rows
    for (let c = 0; c < colCount; c++) {
      const cellText = row[c].raw;
      if (!cellText) continue;

      const isSubtotalLabel = /^(?:sub[\s-]?total|net\s*(?:amount|total)|merchandise\s*total)(?:\s*[:\-].*)?$/i.test(cellText);
      const isTaxLabel = /^(?:sales\s*tax|estimated\s*tax|tax|vat|gst|hst|pst|iva|mwst|tva)(?:\s*\([^)]*\))?(?:\s*[:\-].*)?$/i.test(cellText);
      const isTotalLabel = /^(?:grand\s*total|invoice\s*total|total\s*due|amount\s*due|balance\s*due|total\s*amount|total)(?:\s*\([^)]*\))?(?:\s*[:\-].*)?$/i.test(cellText);

      if (!isSubtotalLabel && !isTaxLabel && !isTotalLabel) continue;

      // Ensure there is a numeric value either right of this label OR inline in this cell
      let matchedCell = pickRightmostNumeric(row, c + 1);
      if (!matchedCell) {
        const colonIdx = cellText.indexOf(':');
        if (colonIdx !== -1) {
          const parsedInline = parseNumericCell(cellText.slice(colonIdx + 1));
          if (parsedInline.isNumeric) matchedCell = parsedInline;
        }
      }

      if (!matchedCell) continue;

      // Ensure this isn't a normal line item whose description literally says "Tax" with 4+ populated columns and a line-item header
      const numericCountInRow = row.filter((cell) => cell.isNumeric).length;
      const looksLikeSummaryRow = nonEmptyIndices.length <= 3 || numericCountInRow <= 2 || row[0].raw === '';
      if (!looksLikeSummaryRow && r > 0) continue;

      summaryRowIndices.add(r);
      trackCurrency(matchedCell.currency);

      if (isSubtotalLabel && subtotal === null) {
        subtotal = matchedCell.value;
      } else if (isTaxLabel && tax === null) {
        tax = matchedCell.value;
      } else if (isTotalLabel) {
        // Prefer Grand Total / Amount Due if multiple total rows exist, or last total row
        total = matchedCell.value;
      }
      break;
    }
  }

  // Fallback: inspect surrounding contextText (e.g. HTML header/summary outside <table>)
  if (contextText && typeof contextText === 'string') {
    const cleanCtx = contextText.replace(/\u00A0/g, ' ');
    if (!invoiceNumber) {
      invoiceNumber = extractInlinePattern(
        cleanCtx,
        /\b(?:invoice|inv\.?)\s*(?:#|no\.?|number|id)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-_\/]{2,28})/i
      );
    }
    if (!invoiceDate) {
      invoiceDate = extractInlinePattern(
        cleanCtx,
        /\b(?:invoice\s*date|issue\s*date|bill\s*date|date\s*issued)\s*[:\-]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|[A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Z][a-z]{2,8}\s+\d{4})/i
      );
    }
    if (subtotal === null) {
      const mSub = cleanCtx.match(/\bsub[\s-]?total\s*[:\-]?\s*([($€£¥₹₫A-Z]{0,5}\s*[\d.,\s']+[)%€£¥₹₫A-Z]{0,4})/i);
      if (mSub) {
        const p = parseNumericCell(mSub[1]);
        if (p.isNumeric) {
          subtotal = p.value;
          trackCurrency(p.currency);
        }
      }
    }
    if (tax === null) {
      const mTax = cleanCtx.match(/\b(?:sales\s*tax|tax|vat|gst)\b(?:\s*\([^)]{1,12}\))?\s*[:\-]?\s*([($€£¥₹₫A-Z]{0,5}\s*[\d.,\s']+[)%€£¥₹₫A-Z]{0,4})/i);
      if (mTax) {
        const p = parseNumericCell(mTax[1]);
        if (p.isNumeric && p.kind !== 'percent') {
          tax = p.value;
          trackCurrency(p.currency);
        }
      }
    }
    if (total === null) {
      const mTot = cleanCtx.match(/\b(?:grand\s*total|amount\s*due|balance\s*due|invoice\s*total|total)\s*[:\-]?\s*([($€£¥₹₫A-Z]{0,5}\s*[\d.,\s']+[)%€£¥₹₫A-Z]{0,4})/i);
      if (mTot) {
        const p = parseNumericCell(mTot[1]);
        if (p.isNumeric) {
          total = p.value;
          trackCurrency(p.currency);
        }
      }
    }
  }

  // Fallback column summation if line-item table lacks footer rows
  if (hasHeader && headers.length > 0 && rowCount > 1) {
    const startRow = 1;
    if (total === null) {
      const amountColIdx = headers.findIndex((h) =>
        /^(?:line\s*total|total|amount|ext\.?\s*price|extended\s*price|subtotal)$/i.test(h)
      );
      if (amountColIdx !== -1) {
        let sum = 0;
        let count = 0;
        for (let r = startRow; r < rowCount; r++) {
          if (summaryRowIndices.has(r)) continue;
          const cell = typedMatrix[r][amountColIdx];
          if (cell && cell.isNumeric && cell.kind !== 'percent') {
            sum += cell.value;
            count++;
          }
        }
        if (count > 0) total = roundMoney(sum);
      }
    }
    if (tax === null) {
      const taxColIdx = headers.findIndex((h) => /^(?:tax|vat|gst|sales\s*tax)$/i.test(h));
      if (taxColIdx !== -1) {
        let sum = 0;
        let count = 0;
        for (let r = startRow; r < rowCount; r++) {
          if (summaryRowIndices.has(r)) continue;
          const cell = typedMatrix[r][taxColIdx];
          if (cell && cell.isNumeric && cell.kind !== 'percent') {
            sum += cell.value;
            count++;
          }
        }
        if (count > 0) tax = roundMoney(sum);
      }
    }
  }

  // Determine dominant currency
  let dominantCurrency = null;
  let bestCount = 0;
  for (const [curr, count] of currencyCounts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      dominantCurrency = curr;
    }
  }

  return {
    invoiceNumber,
    invoiceDate,
    subtotal,
    tax,
    total,
    currency: dominantCurrency,
    rowCount,
    colCount,
    numericCellCount
  };
}

/**
 * Normalizes a raw HTML/grid table matrix:
 * expands rowspan/colspan, trims whitespace, deduplicates headers,
 * parses numeric cells when enabled, and extracts invoice KPI summary.
 * @param {Array<Array<unknown>>} rows
 * @param {{
 *   hasHeader?: boolean,
 *   autoCleanNumbers?: boolean,
 *   repeatMerged?: boolean,
 *   preserveWhitespace?: boolean,
 *   contextText?: string
 * }} [options]
 */
export function normalizeTableMatrix(rows, options = {}) {
  const hasHeader = options.hasHeader !== false;
  const autoCleanNumbers = options.autoCleanNumbers !== false;
  const expanded = expandTableSpans(rows, {
    repeatMerged: options.repeatMerged,
    preserveWhitespace: options.preserveWhitespace
  });

  if (expanded.length === 0) {
    return {
      headers: [],
      rows: [],
      matrix: [],
      dataRows: [],
      typedMatrix: [],
      summary: {
        invoiceNumber: null,
        invoiceDate: null,
        subtotal: null,
        tax: null,
        total: null,
        currency: null,
        rowCount: 0,
        colCount: 0,
        numericCellCount: 0
      },
      rowCount: 0,
      colCount: 0
    };
  }

  const headers = hasHeader ? deduplicateHeaders(expanded[0]) : [];
  if (hasHeader) {
    expanded[0] = headers;
  }

  const typedMatrix = expanded.map((row, r) => {
    const isHeaderRow = hasHeader && r === 0;
    return row.map((text) => {
      if (isHeaderRow || !autoCleanNumbers) {
        return {
          isNumeric: false,
          value: text,
          raw: text,
          kind: 'text',
          currency: null,
          decimals: 0,
          isNegative: false,
          isHeader: isHeaderRow
        };
      }
      const parsed = parseNumericCell(text);
      return {
        ...parsed,
        value: parsed.isNumeric ? parsed.value : text,
        isHeader: false
      };
    });
  });

  const matrix = typedMatrix.map((row) => row.map((cell) => cell.value));
  const dataRows = hasHeader ? matrix.slice(1) : matrix;

  const kpiTypedMatrix = autoCleanNumbers
    ? typedMatrix
    : expanded.map((row, r) => {
        const isHeaderRow = hasHeader && r === 0;
        return row.map((text) => {
          if (isHeaderRow) {
            return {
              isNumeric: false,
              value: text,
              raw: text,
              kind: 'text',
              currency: null,
              decimals: 0,
              isNegative: false,
              isHeader: true
            };
          }
          const parsed = parseNumericCell(text);
          return {
            ...parsed,
            value: parsed.isNumeric ? parsed.value : text,
            isHeader: false
          };
        });
      });

  const summary = extractInvoiceSummary({
    headers,
    typedMatrix: kpiTypedMatrix,
    contextText: options.contextText || '',
    hasHeader
  });

  return {
    headers,
    rows: matrix,
    matrix,
    dataRows,
    typedMatrix,
    summary,
    rowCount: matrix.length,
    colCount: matrix[0] ? matrix[0].length : 0
  };
}

function resolveMatrixInput(input) {
  if (Array.isArray(input)) return input;
  if (input && Array.isArray(input.matrix)) return input.matrix;
  if (input && Array.isArray(input.rows)) return input.rows;
  return [];
}

function escapeDelimitedField(val, delimiter) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (
    str.includes(delimiter) ||
    str.includes('"') ||
    str.includes('\r') ||
    str.includes('\n')
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Converts a normalized 2D matrix into RFC 4180 CSV with UTF-8 BOM (`\uFEFF`) by default.
 * @param {Array<Array<unknown>> | { matrix: Array<Array<unknown>> }} input
 * @param {{ bom?: boolean, delimiter?: string, lineEnding?: string }} [options]
 * @returns {string}
 */
export function toCsv(input, options = {}) {
  const matrix = resolveMatrixInput(input);
  const bom = options.bom !== false;
  const delimiter = options.delimiter || ',';
  const lineEnding = options.lineEnding || '\r\n';

  const lines = matrix.map((row) =>
    (Array.isArray(row) ? row : [row]).map((cell) => escapeDelimitedField(cell, delimiter)).join(delimiter)
  );
  const body = lines.join(lineEnding);
  return bom ? `\uFEFF${body}` : body;
}

/**
 * Converts a normalized 2D matrix into clean TSV (no BOM) ready for clipboard paste into Google Sheets or Excel.
 * @param {Array<Array<unknown>> | { matrix: Array<Array<unknown>> }} input
 * @param {{ lineEnding?: string }} [options]
 * @returns {string}
 */
export function toTsv(input, options = {}) {
  return toCsv(input, {
    bom: false,
    delimiter: '\t',
    lineEnding: options.lineEnding || '\n'
  });
}

// ============================================================================
// Pure-JS HTML / CSV / TSV / Text Invoice Sandbox Parsers (no DOM required)
// ============================================================================

const HTML_ENTITY_MAP = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['#39', "'"],
  ['nbsp', ' '],
  ['euro', '€'],
  ['pound', '£'],
  ['yen', '¥'],
  ['ndash', '–'],
  ['mdash', '—']
]);

function decodeHtmlEntities(str) {
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (full, entity) => {
    const lower = entity.toLowerCase();
    if (HTML_ENTITY_MAP.has(lower)) return HTML_ENTITY_MAP.get(lower);
    if (lower.startsWith('#x')) {
      const cp = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : full;
    }
    if (lower.startsWith('#')) {
      const cp = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : full;
    }
    return full;
  });
}

function stripTags(html) {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractAttrInt(attrStr, attrName) {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"(\\d+)"|'(\\d+)'|(\\d+))`, 'i');
  const m = attrStr.match(re);
  if (!m) return 1;
  const val = Number.parseInt(m[1] || m[2] || m[3], 10);
  return Number.isFinite(val) && val > 1 ? val : 1;
}

/**
 * Pure-JS HTML <table> extractor for Node tests and clipboard/sandbox HTML snippets.
 * @param {string} html
 * @returns {Array<{ label: string, rows: Array<Array<{text: string, rowspan: number, colspan: number}>> }>}
 */
export function parseHtmlTablesFromString(html) {
  if (!html || typeof html !== 'string') return [];
  const cleanedHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const tableMatches = [...cleanedHtml.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
  const tables = [];

  for (let t = 0; t < tableMatches.length; t++) {
    const inner = tableMatches[t][1];
    const captionMatch = inner.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i);
    const caption = captionMatch ? stripTags(captionMatch[1]) : '';
    const rowMatches = [...inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
    const rows = [];

    for (const rm of rowMatches) {
      const cellMatches = [...rm[1].matchAll(/<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/gi)];
      if (cellMatches.length === 0) continue;
      const row = cellMatches.map((cm) => ({
        text: stripTags(cm[3]),
        rowspan: extractAttrInt(cm[2], 'rowspan'),
        colspan: extractAttrInt(cm[2], 'colspan')
      }));
      rows.push(row);
    }

    if (rows.length > 0) {
      tables.push({
        label: caption || `Pasted HTML Table #${tables.length + 1}`,
        rows
      });
    }
  }

  return tables;
}

function parseDelimitedText(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c !== ''));
}

/**
 * Parses pasted HTML tables, TSV, CSV, or multi-space invoice lines into extractable table candidates.
 * @param {string} rawInput
 * @returns {{ tables: Array<{ label: string, rows: unknown[][], contextText: string }> }}
 */
export function parsePastedInput(rawInput) {
  if (!rawInput || typeof rawInput !== 'string' || !rawInput.trim()) {
    return { tables: [] };
  }

  const trimmed = rawInput.trim();
  if (/<table\b/i.test(trimmed)) {
    const htmlTables = parseHtmlTablesFromString(trimmed);
    const contextText = stripTags(trimmed);
    return {
      tables: htmlTables.map((t) => ({
        label: t.label,
        rows: t.rows,
        contextText
      }))
    };
  }

  const lines = trimmed.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0) return { tables: [] };

  // Detect TSV vs CSV vs pipe-delimited vs 2+ spaces
  const tabCount = (trimmed.match(/\t/g) || []).length;
  const commaLines = lines.filter((l) => l.includes(',')).length;
  const pipeLines = lines.filter((l) => l.includes('|')).length;

  let rows = [];
  let label = 'Pasted Table';

  if (tabCount >= lines.length - 1 && tabCount > 0) {
    rows = parseDelimitedText(trimmed, '\t');
    label = 'Pasted TSV Data';
  } else if (pipeLines >= Math.max(2, Math.floor(lines.length * 0.6))) {
    // Markdown / ASCII pipe table (skip separator lines like |---|---|)
    rows = lines
      .filter((l) => !/^\s*\|?[\s:\-|]+\|?\s*$/.test(l))
      .map((l) => l.replace(/^\s*\||\|\s*$/g, '').split('|').map((c) => c.trim()));
    label = 'Pasted Markdown/Pipe Table';
  } else if (commaLines >= Math.max(2, Math.floor(lines.length * 0.6))) {
    rows = parseDelimitedText(trimmed, ',');
    label = 'Pasted CSV Data';
  } else {
    // Multi-space columnar invoice text or colon key-value lines
    rows = lines.map((line) => {
      if (/\s{2,}/.test(line)) {
        return line.trim().split(/\s{2,}/);
      }
      const colonMatch = line.match(/^([^:]{2,40}):\s+(.+)$/);
      if (colonMatch) {
        return [colonMatch[1].trim(), colonMatch[2].trim()];
      }
      return [line.trim()];
    });
    label = 'Pasted Invoice Text';
  }

  return {
    tables: rows.length > 0 ? [{ label, rows, contextText: trimmed }] : []
  };
}

// ============================================================================
// Zero-Dependency OOXML (.xlsx) + Store ZIP + CRC32 Builder
// ============================================================================

const UTF8_ENCODER = new TextEncoder();

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/**
 * Computes IEEE 802.3 CRC-32 over a Uint8Array.
 * @param {Uint8Array} bytes
 * @returns {number}
 */
export function crc32Bytes(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds an uncompressed Store ZIP archive from `{ name: string, data: Uint8Array | string }` entries.
 * @param {Array<{ name: string, data: Uint8Array | string }>} entries
 * @returns {Uint8Array}
 */
export function buildStoreZip(entries) {
  const now = new Date();
  const dosYear = Math.max(0, now.getUTCFullYear() - 1980);
  const dosDate = (dosYear << 9) | ((now.getUTCMonth() + 1) << 5) | now.getUTCDate();
  const dosTime = (now.getUTCHours() << 11) | (now.getUTCMinutes() << 5) | (now.getUTCSeconds() >> 1);

  const prepared = entries.map((entry) => {
    const nameBytes = UTF8_ENCODER.encode(entry.name);
    const dataBytes = entry.data instanceof Uint8Array
      ? entry.data
      : UTF8_ENCODER.encode(String(entry.data));
    const crc = crc32Bytes(dataBytes);
    return { nameBytes, dataBytes, crc };
  });

  let localTotalSize = 0;
  let centralTotalSize = 0;
  for (const item of prepared) {
    localTotalSize += 30 + item.nameBytes.length + item.dataBytes.length;
    centralTotalSize += 46 + item.nameBytes.length;
  }

  const totalSize = localTotalSize + centralTotalSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  let offset = 0;

  const offsets = [];

  for (const item of prepared) {
    offsets.push(offset);
    // Local file header
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true);          // version needed
    view.setUint16(offset + 6, 0x0800, true);      // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true);           // compression 0 = Store
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, item.crc, true);
    view.setUint32(offset + 18, item.dataBytes.length, true);
    view.setUint32(offset + 22, item.dataBytes.length, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);          // extra len
    out.set(item.nameBytes, offset + 30);
    offset += 30 + item.nameBytes.length;
    out.set(item.dataBytes, offset);
    offset += item.dataBytes.length;
  }

  const centralDirStart = offset;
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);          // version made by
    view.setUint16(offset + 6, 20, true);          // version needed
    view.setUint16(offset + 8, 0x0800, true);      // UTF-8 flag
    view.setUint16(offset + 10, 0, true);          // Store
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, item.crc, true);
    view.setUint32(offset + 20, item.dataBytes.length, true);
    view.setUint32(offset + 24, item.dataBytes.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);          // extra len
    view.setUint16(offset + 32, 0, true);          // comment len
    view.setUint16(offset + 34, 0, true);          // disk start
    view.setUint16(offset + 36, 0, true);          // internal attrs
    view.setUint32(offset + 38, 0, true);          // external attrs
    view.setUint32(offset + 42, offsets[i], true); // local header offset
    out.set(item.nameBytes, offset + 46);
    offset += 46 + item.nameBytes.length;
  }

  // End of central directory
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralTotalSize, true);
  view.setUint32(offset + 16, centralDirStart, true);
  view.setUint16(offset + 20, 0, true);

  return out;
}

/**
 * Converts a 0-based column index to Excel column letters (0 -> A, 25 -> Z, 26 -> AA).
 * @param {number} index
 * @returns {string}
 */
export function colToExcelRef(index) {
  let n = index;
  let ref = '';
  while (n >= 0) {
    ref = String.fromCharCode((n % 26) + 65) + ref;
    n = Math.floor(n / 26) - 1;
  }
  return ref;
}

function sanitizeXmlText(str) {
  // Remove XML 1.0 illegal control characters (preserve \t \n \r)
  return String(str).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');
}

function escapeXml(str) {
  return sanitizeXmlText(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(rawName, usedNames, fallbackIndex) {
  let cleaned = cleanCellText(rawName || '')
    .replace(/[\\/?*\[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.toLowerCase() === 'history') {
    cleaned = `Sheet${fallbackIndex}`;
  }
  cleaned = cleaned.slice(0, 31).trim() || `Sheet${fallbackIndex}`;

  let candidate = cleaned;
  let n = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${n})`;
    candidate = `${cleaned.slice(0, Math.max(1, 31 - suffix.length)).trim()}${suffix}`;
    n++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function buildStylesXml() {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '  <numFmts count="1">',
    '    <numFmt numFmtId="164" formatCode="0.0%"/>',
    '  </numFmts>',
    '  <fonts count="2">',
    '    <font><sz val="11"/><color rgb="FF111827"/><name val="Calibri"/><family val="2"/></font>',
    '    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>',
    '  </fonts>',
    '  <fills count="3">',
    '    <fill><patternFill patternType="none"/></fill>',
    '    <fill><patternFill patternType="gray125"/></fill>',
    '    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/><bgColor indexed="64"/></patternFill></fill>',
    '  </fills>',
    '  <borders count="2">',
    '    <border><left/><right/><top/><bottom/><diagonal/></border>',
    '    <border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>',
    '  </borders>',
    '  <cellStyleXfs count="1">',
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>',
    '  </cellStyleXfs>',
    '  <cellXfs count="8">',
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>',
    '    <xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '    <xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '    <xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '  </cellXfs>',
    '  <cellStyles count="1">',
    '    <cellStyle name="Normal" xfId="0" builtinId="0"/>',
    '  </cellStyles>',
    '</styleSheet>'
  ].join('\n');
}

function resolveNumericStyleIndex(cellMeta) {
  if (!cellMeta) return 4;
  if (cellMeta.kind === 'percent') {
    if (cellMeta.decimals === 0) return 5;
    if (cellMeta.decimals === 1) return 6;
    return 7;
  }
  if (cellMeta.kind === 'currency' || cellMeta.decimals === 2) {
    return 3; // #,##0.00
  }
  if (cellMeta.decimals === 0 && Number.isInteger(cellMeta.value)) {
    return 2; // 0
  }
  return 4; // General float
}

function buildWorksheetXml(sheetInput, isFirstSheet) {
  let matrix = [];
  let typedMatrix = null;
  let hasHeader = true;

  if (Array.isArray(sheetInput)) {
    matrix = sheetInput;
  } else if (sheetInput && typeof sheetInput === 'object') {
    hasHeader = sheetInput.hasHeader !== false;
    if (Array.isArray(sheetInput.typedMatrix)) {
      typedMatrix = sheetInput.typedMatrix;
      matrix = typedMatrix.map((row) => row.map((c) => c.value));
    } else if (Array.isArray(sheetInput.matrix)) {
      matrix = sheetInput.matrix;
    } else if (Array.isArray(sheetInput.rows)) {
      matrix = sheetInput.rows;
    }
  }

  const rowCount = matrix.length;
  const colCount = matrix.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);

  if (rowCount === 0 || colCount === 0) {
    return [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      `  <sheetViews><sheetView tabSelected="${isFirstSheet ? '1' : '0'}" workbookViewId="0"/></sheetViews>`,
      '  <sheetData/>',
      '</worksheet>'
    ].join('\n');
  }

  const colWidths = new Array(colCount).fill(10);
  for (let r = 0; r < rowCount; r++) {
    const row = matrix[r] || [];
    for (let c = 0; c < colCount; c++) {
      const val = row[c];
      const strLen = val === null || val === undefined ? 0 : String(val).length;
      if (strLen + 3 > colWidths[c]) {
        colWidths[c] = Math.min(48, strLen + 3);
      }
    }
  }

  const colsXml = colWidths
    .map((w, idx) => `    <col min="${idx + 1}" max="${idx + 1}" width="${w.toFixed(1)}" customWidth="1"/>`)
    .join('\n');

  const dimRef = `A1:${colToExcelRef(colCount - 1)}${rowCount}`;
  const freezeXml = hasHeader && rowCount > 1
    ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
    : '';

  const rowsXml = [];
  for (let r = 0; r < rowCount; r++) {
    const row = matrix[r] || [];
    const isHeaderRow = hasHeader && r === 0;
    const cellsXml = [];

    for (let c = 0; c < colCount; c++) {
      const ref = `${colToExcelRef(c)}${r + 1}`;
      const val = row[c];
      const meta = typedMatrix && typedMatrix[r] ? typedMatrix[r][c] : null;

      if (val === null || val === undefined || val === '') {
        if (isHeaderRow) {
          cellsXml.push(`<c r="${ref}" s="1" t="inlineStr"><is><t></t></is></c>`);
        }
        continue;
      }

      if (!isHeaderRow && typeof val === 'number' && Number.isFinite(val)) {
        const styleIdx = meta
          ? resolveNumericStyleIndex(meta)
          : Number.isInteger(val) ? 2 : 4;
        cellsXml.push(`<c r="${ref}" s="${styleIdx}" t="n"><v>${val}</v></c>`);
      } else {
        const styleIdx = isHeaderRow ? 1 : 0;
        const escaped = escapeXml(String(val));
        cellsXml.push(`<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${escaped}</t></is></c>`);
      }
    }

    rowsXml.push(`    <row r="${r + 1}">${cellsXml.join('')}</row>`);
  }

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `  <dimension ref="${dimRef}"/>`,
    '  <sheetViews>',
    `    <sheetView tabSelected="${isFirstSheet ? '1' : '0'}" workbookViewId="0">${freezeXml}</sheetView>`,
    '  </sheetViews>',
    '  <sheetFormatPr defaultRowHeight="18"/>',
    '  <cols>',
    colsXml,
    '  </cols>',
    '  <sheetData>',
    rowsXml.join('\n'),
    '  </sheetData>',
    '</worksheet>'
  ].join('\n');
}

/**
 * Builds a complete, valid OOXML `.xlsx` binary (`Uint8Array`) using Store ZIP + CRC32.
 * Numeric cells are emitted as `t="n"`, text cells as XML-escaped `t="inlineStr"`.
 * @param {Array<{ name?: string, rows?: unknown[][], matrix?: unknown[][], typedMatrix?: unknown[][], hasHeader?: boolean }> | { matrix?: unknown[][], rows?: unknown[][] }} sheetsInput
 * @returns {Uint8Array}
 */
export function buildXlsxBytes(sheetsInput) {
  let rawSheets;
  if (Array.isArray(sheetsInput)) {
    if (sheetsInput.length > 0 && Array.isArray(sheetsInput[0])) {
      rawSheets = [{ name: 'Extracted Table', rows: sheetsInput }];
    } else {
      rawSheets = sheetsInput;
    }
  } else if (sheetsInput && typeof sheetsInput === 'object') {
    rawSheets = [sheetsInput];
  } else {
    rawSheets = [{ name: 'Extracted Table', rows: [] }];
  }

  if (rawSheets.length === 0) {
    rawSheets = [{ name: 'Extracted Table', rows: [] }];
  }

  const usedNames = new Set();
  const sheets = rawSheets.map((s, idx) => ({
    name: sanitizeSheetName(s && s.name, usedNames, idx + 1),
    xml: buildWorksheetXml(s, idx === 0)
  }));

  const contentTypeOverrides = [
    '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    ...sheets.map(
      (_, idx) =>
        `  <Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
  ];

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '  <Default Extension="xml" ContentType="application/xml"/>',
    ...contentTypeOverrides,
    '</Types>'
  ].join('\n');

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>'
  ].join('\n');

  const workbookSheetsXml = sheets
    .map((s, idx) => `    <sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('\n');

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '  <sheets>',
    workbookSheetsXml,
    '  </sheets>',
    '</workbook>'
  ].join('\n');

  const stylesRelId = `rId${sheets.length + 1}`;
  const workbookRelsEntries = [
    ...sheets.map(
      (_, idx) =>
        `  <Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    ),
    `  <Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
  ];

  const workbookRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    ...workbookRelsEntries,
    '</Relationships>'
  ].join('\n');

  const zipEntries = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: buildStylesXml() },
    ...sheets.map((s, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: s.xml
    }))
  ];

  return buildStoreZip(zipEntries);
}
