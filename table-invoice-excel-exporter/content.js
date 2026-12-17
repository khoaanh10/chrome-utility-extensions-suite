(() => {
  if (window.__tieeContentReady) {
    return;
  }
  window.__tieeContentReady = true;

  const OVERLAY_ID = '__tiee_highlight_overlay__';
  let detectedRefs = [];
  let highlightTimer = null;

  function querySelectorAllDeep(selector, root = document) {
    const results = [];
    const seen = new Set();
    const walk = (node) => {
      if (!node || typeof node.querySelectorAll !== 'function') return;
      for (const el of node.querySelectorAll(selector)) {
        if (!seen.has(el)) {
          seen.add(el);
          results.push(el);
        }
      }
      for (const el of node.querySelectorAll('*')) {
        if (el.shadowRoot) {
          walk(el.shadowRoot);
        }
      }
    };
    walk(root);
    return results;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 4 && rect.height > 4;
  }

  function cleanText(raw) {
    return String(raw || '')
      .replace(/\u00A0/g, ' ')
      .replace(/[\t\r\n]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function extractCellText(cellEl) {
    if (!cellEl) return '';
    // Handle single form controls inside table cells (editable invoices / timesheets)
    const directInput = cellEl.querySelector('input:not([type="hidden"]), textarea');
    if (directInput && cleanText(cellEl.textContent) === '') {
      return cleanText(directInput.value);
    }
    const selectEl = cellEl.querySelector('select');
    if (selectEl && selectEl.selectedIndex >= 0 && cleanText(cellEl.textContent) === '') {
      const opt = selectEl.options[selectEl.selectedIndex];
      return cleanText(opt ? opt.textContent : selectEl.value);
    }
    return cleanText(cellEl.innerText !== undefined ? cellEl.innerText : cellEl.textContent);
  }

  /**
   * Local span expansion so content.js computes accurate rowCount, colCount, and previewRows.
   */
  function expandSpanRows(rawRows) {
    if (!Array.isArray(rawRows) || rawRows.length === 0) return [];
    const grid = [];
    let maxCols = 0;

    for (let r = 0; r < rawRows.length; r++) {
      if (!grid[r]) grid[r] = [];
      const row = rawRows[r];
      let cIdx = 0;
      for (let i = 0; i < row.length; i++) {
        while (grid[r][cIdx] !== undefined) {
          cIdx++;
        }
        const cell = row[i];
        const isObj = cell !== null && typeof cell === 'object';
        const text = cleanText(isObj ? cell.text : cell);
        const rs = isObj ? Math.min(500, Math.max(1, Number(cell.rowspan) || 1)) : 1;
        const cs = isObj ? Math.min(200, Math.max(1, Number(cell.colspan) || 1)) : 1;

        for (let dr = 0; dr < rs; dr++) {
          const tr = r + dr;
          if (!grid[tr]) grid[tr] = [];
          for (let dc = 0; dc < cs; dc++) {
            const tc = cIdx + dc;
            if (grid[tr][tc] === undefined) {
              grid[tr][tc] = text;
            }
            if (tc + 1 > maxCols) maxCols = tc + 1;
          }
        }
        cIdx += cs;
      }
      if (grid[r].length > maxCols) maxCols = grid[r].length;
    }

    return grid.map((row) => {
      const out = new Array(maxCols);
      for (let c = 0; c < maxCols; c++) {
        out[c] = row[c] !== undefined ? row[c] : '';
      }
      return out;
    });
  }

  function findNearbyLabel(el) {
    if (el.tagName === 'TABLE') {
      const caption = el.querySelector('caption');
      if (caption && cleanText(caption.textContent)) {
        return cleanText(caption.textContent);
      }
    }
    const ariaLabel = cleanText(el.getAttribute('aria-label'));
    if (ariaLabel) return ariaLabel;

    const labelledBy = cleanText(el.getAttribute('aria-labelledby'));
    if (labelledBy) {
      const target = document.getElementById(labelledBy.split(/\s+/)[0]);
      if (target && cleanText(target.textContent)) {
        return cleanText(target.textContent);
      }
    }

    let cursor = el;
    for (let depth = 0; depth < 3 && cursor; depth++) {
      let prev = cursor.previousElementSibling;
      let steps = 0;
      while (prev && steps < 4) {
        if (/^H[1-6]$/.test(prev.tagName)) {
          const txt = cleanText(prev.textContent);
          if (txt && txt.length <= 90) return txt;
        }
        const headingInside = prev.querySelector && prev.querySelector('h1, h2, h3, h4');
        if (headingInside && cleanText(headingInside.textContent)) {
          const txt = cleanText(headingInside.textContent);
          if (txt.length <= 90) return txt;
        }
        prev = prev.previousElementSibling;
        steps++;
      }
      cursor = cursor.parentElement;
    }
    return '';
  }

  function gatherInvoiceContextText(el) {
    const container =
      el.closest('[class*="invoice" i], [id*="invoice" i], [data-testid*="invoice" i], [class*="receipt" i], [class*="billing" i], main, article, section') ||
      el.parentElement;
    if (!container) return '';
    const txt = cleanText(container.innerText !== undefined ? container.innerText : container.textContent);
    return txt.slice(0, 6000);
  }

  function looksLikeInvoiceData(expandedRows, contextText) {
    const sampleText = expandedRows
      .slice(0, 15)
      .map((r) => r.join(' '))
      .join(' ');
    const hasCurrency = /([$€£¥₹₩₫]|\b(?:USD|EUR|GBP|CAD|AUD|JPY)\b)\s*-?\d/i.test(sampleText);
    const hasInvoiceTerms = /\b(invoice|subtotal|sub-total|tax|vat|gst|qty|quantity|unit price|amount due|total due|line total)\b/i.test(
      `${sampleText} ${contextText.slice(0, 1200)}`
    );
    return hasCurrency || hasInvoiceTerms;
  }

  function compactCell(text, rowspan, colspan) {
    if (rowspan > 1 || colspan > 1) {
      return { text, rowspan, colspan };
    }
    return text;
  }

  function extractNativeTable(tableEl) {
    const role = cleanText(tableEl.getAttribute('role')).toLowerCase();
    // Skip presentation layout wrappers containing nested tables
    if ((role === 'presentation' || role === 'none') && tableEl.querySelector('table')) {
      return null;
    }

    const allTr = Array.from(tableEl.querySelectorAll('tr')).filter(
      (tr) => tr.closest('table') === tableEl
    );
    if (allTr.length === 0) return null;

    const rawRows = [];
    for (const tr of allTr) {
      const cells = Array.from(tr.children).filter(
        (child) => (child.tagName === 'TD' || child.tagName === 'TH') && child.closest('table') === tableEl
      );
      if (cells.length === 0) continue;
      const row = cells.map((cell) => {
        const rs = Number.parseInt(cell.getAttribute('rowspan') || '1', 10) || 1;
        const cs = Number.parseInt(cell.getAttribute('colspan') || '1', 10) || 1;
        return compactCell(extractCellText(cell), rs, cs);
      });
      if (row.some((c) => (typeof c === 'string' ? c !== '' : c.text !== ''))) {
        rawRows.push(row);
      }
    }

    if (rawRows.length === 0) return null;
    const expanded = expandSpanRows(rawRows);
    const rowCount = expanded.length;
    const colCount = expanded[0] ? expanded[0].length : 0;
    if (rowCount < 2 && colCount < 2) return null;

    return { rawRows, expanded, rowCount, colCount, sourceType: 'table' };
  }

  function extractAriaGrid(gridEl) {
    const rowsEls = Array.from(gridEl.querySelectorAll('[role="row"]')).filter(
      (r) => r.closest('[role="table"], [role="grid"], [role="treegrid"]') === gridEl
    );
    if (rowsEls.length === 0) return null;

    const rawRows = [];
    for (const rowEl of rowsEls) {
      const cellEls = Array.from(
        rowEl.querySelectorAll('[role="columnheader"], [role="rowheader"], [role="gridcell"], [role="cell"]')
      ).filter((c) => c.closest('[role="row"]') === rowEl);

      if (cellEls.length === 0) continue;
      const row = cellEls.map((cell) => {
        const rs = Number.parseInt(cell.getAttribute('aria-rowspan') || '1', 10) || 1;
        const cs = Number.parseInt(cell.getAttribute('aria-colspan') || '1', 10) || 1;
        return compactCell(extractCellText(cell), rs, cs);
      });
      if (row.some((c) => (typeof c === 'string' ? c !== '' : c.text !== ''))) {
        rawRows.push(row);
      }
    }

    if (rawRows.length < 2) return null;
    const expanded = expandSpanRows(rawRows);
    return {
      rawRows,
      expanded,
      rowCount: expanded.length,
      colCount: expanded[0] ? expanded[0].length : 0,
      sourceType: 'aria-grid'
    };
  }

  function extractDivInvoiceBlocks(coveredElements) {
    const blocks = [];
    const candidates = querySelectorAllDeep(
      '[class*="invoice" i], [class*="line-item" i], [class*="lineItem" i], [data-testid*="invoice" i], [id*="invoice" i], [class*="receipt" i]'
    );

    const isCovered = (el) =>
      coveredElements.some((cov) => cov === el || cov.contains(el) || el.contains(cov));

    for (const container of candidates) {
      if (!isElementVisible(container) || isCovered(container)) continue;
      if (container.querySelector('table, [role="grid"], [role="table"]')) continue;

      // Strategy A: Find a repeating child list where sibling rows have >= 2 visible column children
      const subContainers = [container, ...Array.from(container.querySelectorAll('div, ul, section'))].slice(0, 25);
      let extracted = false;

      for (const listEl of subContainers) {
        const children = Array.from(listEl.children).filter((ch) => isElementVisible(ch));
        if (children.length < 2 || children.length > 500) continue;

        const candidateRows = [];
        for (const ch of children) {
          const cols = Array.from(ch.children).filter((cell) => isElementVisible(cell));
          if (cols.length >= 2 && cols.length <= 12) {
            const vals = cols.map((c) => extractCellText(c));
            if (vals.some(Boolean)) candidateRows.push(vals);
          }
        }

        if (candidateRows.length >= 2) {
          const colCounts = candidateRows.map((r) => r.length);
          const firstCols = colCounts[0];
          const consistent = colCounts.filter((c) => c === firstCols).length >= Math.ceil(candidateRows.length * 0.7);
          const joined = candidateRows.map((r) => r.join(' ')).join(' ');
          const hasNumbers = /\d/.test(joined);

          if (consistent && hasNumbers) {
            const expanded = expandSpanRows(candidateRows);
            blocks.push({
              el: listEl,
              rawRows: candidateRows,
              expanded,
              rowCount: expanded.length,
              colCount: expanded[0] ? expanded[0].length : 0,
              sourceType: 'invoice-block'
            });
            coveredElements.push(listEl);
            extracted = true;
            break;
          }
        }
      }

      if (extracted) continue;

      // Strategy B: <dl> definition list summary inside invoice block
      const dl = container.querySelector('dl');
      if (dl && isElementVisible(dl)) {
        const dts = Array.from(dl.querySelectorAll('dt'));
        const dds = Array.from(dl.querySelectorAll('dd'));
        if (dts.length >= 2 && dts.length === dds.length) {
          const rows = [['Field', 'Value']];
          for (let i = 0; i < dts.length; i++) {
            rows.push([extractCellText(dts[i]), extractCellText(dds[i])]);
          }
          const expanded = expandSpanRows(rows);
          blocks.push({
            el: dl,
            rawRows: rows,
            expanded,
            rowCount: expanded.length,
            colCount: 2,
            sourceType: 'invoice-block'
          });
          coveredElements.push(dl);
        }
      }
    }

    return blocks;
  }

  function buildTableLabel(el, expanded, sourceType, index) {
    const nearby = findNearbyLabel(el);
    if (nearby) return nearby;
    const headerRow = expanded[0] || [];
    const nonEmpty = headerRow.filter(Boolean).slice(0, 4);
    if (nonEmpty.length > 0) {
      const preview = nonEmpty.join(' · ');
      return preview.length > 52 ? `${preview.slice(0, 49)}...` : preview;
    }
    const kindName =
      sourceType === 'aria-grid' ? 'ARIA Grid' : sourceType === 'invoice-block' ? 'Invoice Block' : 'Table';
    return `${kindName} #${index + 1}`;
  }

  function scanPageTables() {
    detectedRefs = [];
    const results = [];
    const coveredElements = [];

    // 1. HTML <table>
    const nativeTables = querySelectorAllDeep('table');
    for (const tableEl of nativeTables) {
      if (!isElementVisible(tableEl)) continue;
      const parsed = extractNativeTable(tableEl);
      if (!parsed) continue;
      coveredElements.push(tableEl);

      const contextText = gatherInvoiceContextText(tableEl);
      const id = detectedRefs.length;
      detectedRefs.push({ el: tableEl, label: `Table #${id + 1}`, rowCount: parsed.rowCount, colCount: parsed.colCount });
      const label = buildTableLabel(tableEl, parsed.expanded, parsed.sourceType, id);
      detectedRefs[id].label = label;

      results.push({
        id,
        label,
        sourceType: parsed.sourceType,
        rowCount: parsed.rowCount,
        colCount: parsed.colCount,
        isInvoiceLike: looksLikeInvoiceData(parsed.expanded, contextText),
        rawRows: parsed.rawRows,
        previewRows: parsed.expanded.slice(0, 5),
        contextText
      });
    }

    // 2. ARIA grids & tables
    const ariaGrids = querySelectorAllDeep('[role="table"], [role="grid"], [role="treegrid"]');
    for (const gridEl of ariaGrids) {
      if (!isElementVisible(gridEl)) continue;
      if (gridEl.closest('table')) continue;
      const parsed = extractAriaGrid(gridEl);
      if (!parsed) continue;
      coveredElements.push(gridEl);

      const contextText = gatherInvoiceContextText(gridEl);
      const id = detectedRefs.length;
      detectedRefs.push({ el: gridEl, label: `Grid #${id + 1}`, rowCount: parsed.rowCount, colCount: parsed.colCount });
      const label = buildTableLabel(gridEl, parsed.expanded, parsed.sourceType, id);
      detectedRefs[id].label = label;

      results.push({
        id,
        label,
        sourceType: parsed.sourceType,
        rowCount: parsed.rowCount,
        colCount: parsed.colCount,
        isInvoiceLike: looksLikeInvoiceData(parsed.expanded, contextText),
        rawRows: parsed.rawRows,
        previewRows: parsed.expanded.slice(0, 5),
        contextText
      });
    }

    // 3. Semantic invoice / line-item blocks
    const invoiceBlocks = extractDivInvoiceBlocks(coveredElements);
    for (const blk of invoiceBlocks) {
      const contextText = gatherInvoiceContextText(blk.el);
      const id = detectedRefs.length;
      detectedRefs.push({ el: blk.el, label: `Invoice #${id + 1}`, rowCount: blk.rowCount, colCount: blk.colCount });
      const label = buildTableLabel(blk.el, blk.expanded, blk.sourceType, id);
      detectedRefs[id].label = label;

      results.push({
        id,
        label,
        sourceType: blk.sourceType,
        rowCount: blk.rowCount,
        colCount: blk.colCount,
        isInvoiceLike: true,
        rawRows: blk.rawRows,
        previewRows: blk.expanded.slice(0, 5),
        contextText
      });
    }

    return {
      ok: true,
      pageTitle: document.title || '',
      pageUrl: window.location.href || '',
      hostname: window.location.hostname || '',
      tables: results
    };
  }

  function clearHighlight() {
    if (highlightTimer) {
      clearTimeout(highlightTimer);
      highlightTimer = null;
    }
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
  }

  function highlightTable(id, shouldScroll) {
    clearHighlight();
    const target = detectedRefs[id];
    if (!target || !target.el || !document.contains(target.el)) return false;

    if (shouldScroll) {
      try {
        target.el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      } catch (_err) {
        target.el.scrollIntoView();
      }
    }

    const rect = target.el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.style.cssText = [
      'position: fixed',
      `top: ${Math.max(0, rect.top - 3)}px`,
      `left: ${Math.max(0, rect.left - 3)}px`,
      `width: ${Math.min(window.innerWidth, rect.width + 6)}px`,
      `height: ${Math.min(window.innerHeight, rect.height + 6)}px`,
      'border: 2px solid #10b981',
      'background: rgba(16, 185, 129, 0.10)',
      'border-radius: 6px',
      'box-shadow: 0 0 0 2px rgba(15, 23, 42, 0.35)',
      'pointer-events: none',
      'z-index: 2147483647',
      'transition: all 120ms ease-out'
    ].join(';');

    const pill = document.createElement('div');
    pill.textContent = `#${id + 1} · ${target.rowCount}×${target.colCount}`;
    const pillTop = rect.top < 26 ? '4px' : '-22px';
    pill.style.cssText = [
      'position: absolute',
      `top: ${pillTop}`,
      'left: 4px',
      'background: #0f172a',
      'color: #34d399',
      'border: 1px solid #10b981',
      'font: 600 11px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      'padding: 3px 8px',
      'border-radius: 4px',
      'white-space: nowrap'
    ].join(';');

    overlay.appendChild(pill);
    document.documentElement.appendChild(overlay);

    highlightTimer = setTimeout(() => {
      clearHighlight();
    }, 8000);

    return true;
  }

  window.addEventListener('pagehide', clearHighlight);

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || !message.type) return false;

      if (message.type === 'PING') {
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === 'SCAN_TABLES') {
        try {
          sendResponse(scanPageTables());
        } catch (err) {
          sendResponse({ ok: false, error: err && err.message ? err.message : 'Scan failed' });
        }
        return false;
      }

      if (message.type === 'HIGHLIGHT_TABLE') {
        const ok = highlightTable(Number(message.id), Boolean(message.scroll));
        sendResponse({ ok });
        return false;
      }

      if (message.type === 'CLEAR_HIGHLIGHT') {
        clearHighlight();
        sendResponse({ ok: true });
        return false;
      }

      return false;
    });
  }
})();
