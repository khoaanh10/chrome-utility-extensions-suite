(() => {
  if (window.__ecomMarginCalculatorLoaded) {
    return;
  }
  window.__ecomMarginCalculatorLoaded = true;

  const BADGE_HOST_ID = 'ecom-margin-badge-host';
  let lastBadgePayload = null;

  function cleanText(value) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  }

  function queryText(selectors) {
    for (const selector of selectors) {
      try {
        const el = document.querySelector(selector);
        if (!el) continue;
        const text = cleanText(el.textContent);
        if (text) return text;
      } catch {
        // Ignore invalid selector in unusual documents
      }
    }
    return '';
  }

  function queryAttr(selectors, attr = 'content') {
    for (const selector of selectors) {
      try {
        const el = document.querySelector(selector);
        if (!el) continue;
        const val = cleanText(el.getAttribute(attr) || el.textContent);
        if (val) return val;
      } catch {
        // Ignore invalid selector
      }
    }
    return '';
  }

  function findProductInJsonLdNode(node) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = findProductInJsonLdNode(item);
        if (found) return found;
      }
      return null;
    }

    const typeVal = node['@type'];
    const isProduct = Array.isArray(typeVal)
      ? typeVal.some((t) => String(t).toLowerCase() === 'product')
      : String(typeVal || '').toLowerCase() === 'product';

    if (isProduct) return node;

    if (Array.isArray(node['@graph'])) {
      const fromGraph = findProductInJsonLdNode(node['@graph']);
      if (fromGraph) return fromGraph;
    }

    return null;
  }

  function extractJsonLdProduct() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      const raw = script.textContent;
      if (!raw || !raw.trim()) continue;
      try {
        const parsed = JSON.parse(raw);
        const product = findProductInJsonLdNode(parsed);
        if (!product) continue;

        let offers = product.offers;
        if (Array.isArray(offers)) {
          offers = offers[0] || null;
        }
        if (offers && Array.isArray(offers.offers)) {
          offers = offers.offers[0] || offers;
        }

        const rawPrice = offers
          ? (offers.price ?? offers.lowPrice ?? offers.highPrice ?? '')
          : '';
        const priceText = rawPrice !== '' && rawPrice !== null && rawPrice !== undefined
          ? String(rawPrice)
          : '';
        const currency = offers && offers.priceCurrency ? String(offers.priceCurrency) : '';
        const name = product.name ? cleanText(String(product.name)) : '';

        if (name || priceText) {
          return { name, priceText, currency };
        }
      } catch {
        // Ignore malformed JSON-LD blocks on third-party pages
      }
    }
    return { name: '', priceText: '', currency: '' };
  }

  function detectIsShopify() {
    try {
      if (typeof window.Shopify === 'object' && window.Shopify !== null) return true;
      if (document.querySelector('meta[name="shopify-checkout-api-token"]')) return true;
      if (document.querySelector('link[href*="cdn.shopify.com"], script[src*="cdn.shopify.com"]')) {
        return true;
      }
    } catch {
      // Ignore DOM inspection failure
    }
    return false;
  }

  function extractListingMetadata() {
    const jsonLd = extractJsonLdProduct();

    const title =
      queryText([
        '#productTitle',
        '#title #productTitle',
        'h1[data-buy-box-listing-title]',
        '[data-testid="pdp-product-title"]',
        '.product-single__title',
        '.product__title h1',
        '.product__title',
        'h1[itemprop="name"]',
        'h1',
      ]) ||
      jsonLd.name ||
      queryAttr(['meta[property="og:title"]', 'meta[name="twitter:title"]']) ||
      cleanText(document.title);

    // Price extraction prioritizes visible primary price boxes, then structured metadata
    let priceText =
      queryText([
        '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen',
        '#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen',
        '.apexPriceToPay .a-offscreen',
        '#priceblock_dealprice',
        '#priceblock_ourprice',
        '#price_inside_buybox',
        '[data-buy-box-region="price"] p.wt-text-title-larger',
        '[data-buy-box-region="price"] [data-selector="price-only"]',
        '[data-selector="price-only"]',
        '.price__sale .price-item--sale',
        '.price__regular .price-item--regular',
        '.product__price .money',
        '.product-price',
        '[data-product-price]',
        'div.pqTWkA',
        '[data-testid="pdp_product_price"]',
        '[data-e2e="pdp-price"]',
      ]) ||
      queryAttr([
        'meta[property="product:price:amount"]',
        'meta[property="og:price:amount"]',
        '[itemprop="price"]',
      ]) ||
      jsonLd.priceText;

    // Combine currency code with bare numeric meta/JSON-LD prices so currency is preserved
    const currency =
      queryAttr([
        'meta[property="product:price:currency"]',
        'meta[property="og:price:currency"]',
        '[itemprop="priceCurrency"]',
      ]) ||
      jsonLd.currency ||
      '';

    if (priceText && currency && /^\d[\d.,\s]*$/.test(priceText)) {
      priceText = `${currency} ${priceText}`;
    }

    return {
      url: window.location.href,
      title,
      priceText,
      currency,
      isShopify: detectIsShopify(),
    };
  }

  function formatBadgeCurrency(value, symbol = '$') {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) {
      return '—';
    }
    const num = Number(value);
    const abs = Math.abs(num);
    const formatted = abs >= 1000 && symbol === '₫'
      ? Math.round(abs).toLocaleString('en-US')
      : abs.toFixed(2);
    return `${num < 0 ? '-' : ''}${symbol}${formatted}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getBadgeHost() {
    return document.getElementById(BADGE_HOST_ID);
  }

  function removeBadge() {
    const host = getBadgeHost();
    if (host) {
      host.remove();
    }
  }

  function renderBadge(metrics) {
    if (!metrics || typeof metrics !== 'object') return;
    lastBadgePayload = metrics;

    let host = getBadgeHost();
    let shadow;
    if (!host) {
      host = document.createElement('div');
      host.id = BADGE_HOST_ID;
      host.style.cssText = 'all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;';
      shadow = host.attachShadow({ mode: 'open' });
      document.documentElement.appendChild(host);
    } else {
      shadow = host.shadowRoot;
    }

    const symbol = metrics.currencySymbol || '$';
    const status = metrics.profitStatus || 'loss';
    const statusConfig = {
      profitable: { label: 'PROFITABLE', bg: 'rgba(16, 185, 129, 0.18)', fg: '#34d399', border: 'rgba(52, 211, 153, 0.35)' },
      thin: { label: 'THIN MARGIN', bg: 'rgba(255, 194, 51, 0.18)', fg: '#ffc233', border: 'rgba(255, 194, 51, 0.38)' },
      loss: { label: 'LOSS', bg: 'rgba(244, 63, 94, 0.2)', fg: '#fb7185', border: 'rgba(251, 113, 133, 0.4)' },
    }[status] || { label: 'STATUS', bg: 'rgba(0, 200, 255, 0.15)', fg: '#00c8ff', border: 'rgba(0, 200, 255, 0.3)' };

    const roasText = metrics.breakEvenRoas !== null && metrics.breakEvenRoas !== undefined
      ? `${Number(metrics.breakEvenRoas).toFixed(2)}x`
      : 'N/A';

    shadow.innerHTML = `
      <style>
        .ecom-badge {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          width: 268px;
          background: linear-gradient(160deg, #0d1628 0%, #111d35 100%);
          color: #f1f5f9;
          border: 1px solid rgba(0, 200, 255, 0.28);
          border-radius: 12px;
          box-shadow: 0 14px 36px rgba(3, 8, 20, 0.55);
          padding: 12px 14px;
          box-sizing: border-box;
          font-variant-numeric: tabular-nums;
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 10px;
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.03em;
          color: #00c8ff;
          text-transform: uppercase;
        }
        .status-pill {
          font-size: 10px;
          font-weight: 700;
          padding: 2px 7px;
          border-radius: 999px;
          background: ${statusConfig.bg};
          color: ${statusConfig.fg};
          border: 1px solid ${statusConfig.border};
        }
        .close-btn {
          background: transparent;
          border: none;
          color: #94a3b8;
          cursor: pointer;
          font-size: 16px;
          line-height: 1;
          padding: 0 2px;
        }
        .close-btn:hover {
          color: #ffffff;
        }
        .hero {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          padding-bottom: 9px;
          border-bottom: 1px solid rgba(148, 163, 184, 0.16);
          margin-bottom: 9px;
        }
        .profit-val {
          font-size: 20px;
          font-weight: 800;
          color: ${statusConfig.fg};
        }
        .margin-val {
          font-size: 13px;
          font-weight: 700;
          color: #e2e8f0;
        }
        .grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 7px 10px;
          font-size: 11px;
        }
        .cell-label {
          color: #94a3b8;
          font-size: 10px;
        }
        .cell-val {
          color: #f8fafc;
          font-weight: 600;
          margin-top: 1px;
        }
        .market-note {
          margin-top: 9px;
          padding-top: 7px;
          border-top: 1px solid rgba(148, 163, 184, 0.14);
          font-size: 10px;
          color: #94a3b8;
          display: flex;
          justify-content: space-between;
        }
      </style>
      <div class="ecom-badge" role="region" aria-label="E-Com Margin Summary">
        <div class="header">
          <span class="brand">Margin Live</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="status-pill">${escapeHtml(statusConfig.label)}</span>
            <button class="close-btn" type="button" title="Hide margin badge" aria-label="Close">×</button>
          </div>
        </div>
        <div class="hero">
          <div>
            <div class="cell-label">Net Profit / Unit</div>
            <div class="profit-val">${escapeHtml(formatBadgeCurrency(metrics.netProfit, symbol))}</div>
          </div>
          <div style="text-align:right;">
            <div class="cell-label">Net Margin</div>
            <div class="margin-val">${Number(metrics.netMarginPct || 0).toFixed(1)}%</div>
          </div>
        </div>
        <div class="grid">
          <div>
            <div class="cell-label">Break-Even ROAS</div>
            <div class="cell-val" style="color:#ffc233;">${escapeHtml(roasText)}</div>
          </div>
          <div>
            <div class="cell-label">Max CPA</div>
            <div class="cell-val">${escapeHtml(formatBadgeCurrency(metrics.maxCpa, symbol))}</div>
          </div>
          <div>
            <div class="cell-label">Total Fees &amp; VAT</div>
            <div class="cell-val">${escapeHtml(formatBadgeCurrency(metrics.totalFees, symbol))}</div>
          </div>
          <div>
            <div class="cell-label">30% Target Price</div>
            <div class="cell-val">${escapeHtml(formatBadgeCurrency(metrics.recommendedPriceFor30PctMargin, symbol))}</div>
          </div>
        </div>
        <div class="market-note">
          <span>${escapeHtml(metrics.marketplaceName || 'Marketplace')}</span>
          <span>Price: ${escapeHtml(formatBadgeCurrency(metrics.grossRevenue, symbol))}</span>
        </div>
      </div>
    `;

    const closeBtn = shadow.querySelector('.close-btn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        removeBadge();
      });
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') {
      sendResponse({ ok: false });
      return false;
    }

    if (message.type === 'GET_LISTING') {
      sendResponse({
        ok: true,
        listing: extractListingMetadata(),
        badgeVisible: Boolean(getBadgeHost()),
      });
      return false;
    }

    if (message.type === 'TOGGLE_BADGE') {
      if (getBadgeHost()) {
        removeBadge();
        sendResponse({ ok: true, badgeVisible: false });
      } else {
        renderBadge(message.metrics || lastBadgePayload);
        sendResponse({ ok: true, badgeVisible: true });
      }
      return false;
    }

    if (message.type === 'UPDATE_BADGE') {
      if (getBadgeHost() && message.metrics) {
        renderBadge(message.metrics);
      }
      sendResponse({ ok: true, badgeVisible: Boolean(getBadgeHost()) });
      return false;
    }

    if (message.type === 'HIDE_BADGE') {
      removeBadge();
      sendResponse({ ok: true, badgeVisible: false });
      return false;
    }

    sendResponse({ ok: false });
    return false;
  });
})();
