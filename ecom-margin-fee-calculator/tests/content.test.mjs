import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { calculateUnitEconomics, detectListingFromMetadata } from '../src/calculator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_JS_PATH = path.resolve(__dirname, '..', 'content.js');
const contentSource = fs.readFileSync(CONTENT_JS_PATH, 'utf8');

function createMockEnvironment({ url, title = '', selectorMap = {}, jsonLdBlocks = [] }) {
  const listeners = [];
  const elementsById = new Map();

  const createMockElement = (tagName) => {
    const el = {
      tagName: tagName.toUpperCase(),
      id: '',
      style: { cssText: '' },
      shadowRoot: null,
      children: [],
      attachShadow() {
        const root = {
          _html: '',
          set innerHTML(val) {
            this._html = String(val);
          },
          get innerHTML() {
            return this._html;
          },
          querySelector(sel) {
            if (sel === '.close-btn') {
              return { addEventListener() {} };
            }
            return null;
          },
        };
        el.shadowRoot = root;
        return root;
      },
      remove() {
        if (el.id) elementsById.delete(el.id);
      },
    };
    return el;
  };

  const doc = {
    title,
    documentElement: {
      appendChild(node) {
        if (node && node.id) {
          elementsById.set(node.id, node);
        }
      },
    },
    getElementById(id) {
      return elementsById.get(id) || null;
    },
    createElement: createMockElement,
    querySelector(selectorList) {
      if (selectorList in selectorMap) {
        const entry = selectorMap[selectorList];
        return typeof entry === 'string'
          ? { textContent: entry, getAttribute: () => null }
          : entry;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === 'script[type="application/ld+json"]') {
        return jsonLdBlocks.map((textContent) => ({ textContent }));
      }
      return [];
    },
  };

  const win = {
    location: { href: url },
  };

  const context = vm.createContext({
    window: win,
    document: doc,
    chrome: {
      runtime: {
        onMessage: {
          addListener(fn) {
            listeners.push(fn);
          },
        },
      },
    },
  });

  vm.runInContext(contentSource, context);

  return {
    context,
    listeners,
    elementsById,
    dispatch(message) {
      let response = null;
      assert.equal(listeners.length, 1, 'Expected exactly one registered onMessage listener');
      listeners[0](message, {}, (res) => {
        response = res;
      });
      return response;
    },
  };
}

test('content.js extracts Amazon DOM title and price non-intrusively and stays idempotent on re-injection', () => {
  const env = createMockEnvironment({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    title: 'Amazon.com: Noise Cancelling Headphones',
    selectorMap: {
      '#productTitle': 'Sony WH-1000XM5 Wireless Headphones',
      '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen': '$348.00',
    },
  });

  // Re-run content.js to ensure idempotency guard prevents duplicate listeners
  vm.runInContext(contentSource, env.context);
  assert.equal(env.listeners.length, 1);

  const msg = env.dispatch({ type: 'GET_LISTING' });
  assert.equal(msg.ok, true);
  assert.equal(msg.badgeVisible, false);

  const detected = detectListingFromMetadata(msg.listing);
  assert.equal(detected.marketplace, 'amazon_us_fba');
  assert.equal(detected.title, 'Sony WH-1000XM5 Wireless Headphones');
  assert.equal(detected.price, 348);
  assert.equal(env.elementsById.size, 0);
});

test('content.js falls back to JSON-LD Product offers and meta price tags', () => {
  const jsonLdEnv = createMockEnvironment({
    url: 'https://artisanroast.com/products/espresso-grinder',
    title: 'Artisan Roast',
    jsonLdBlocks: [
      JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'Single Dose Espresso Grinder',
        offers: {
          '@type': 'Offer',
          price: '249.00',
          priceCurrency: 'USD',
        },
      }),
    ],
  });

  const jsonRes = jsonLdEnv.dispatch({ type: 'GET_LISTING' });
  const detectedJson = detectListingFromMetadata(jsonRes.listing);
  assert.equal(detectedJson.marketplace, 'shopify_payments');
  assert.equal(detectedJson.title, 'Single Dose Espresso Grinder');
  assert.equal(detectedJson.price, 249);
  assert.equal(detectedJson.currency, 'USD');

  const metaEnv = createMockEnvironment({
    url: 'https://www.etsy.com/listing/88112233/linen-apron',
    title: 'Japanese Crossback Linen Apron - Etsy',
    selectorMap: {
      'meta[property="product:price:amount"]': {
        textContent: '',
        getAttribute: (attr) => (attr === 'content' ? '54.90' : null),
      },
      'meta[property="product:price:currency"]': {
        textContent: '',
        getAttribute: (attr) => (attr === 'content' ? 'EUR' : null),
      },
    },
  });

  const metaRes = metaEnv.dispatch({ type: 'GET_LISTING' });
  const detectedMeta = detectListingFromMetadata(metaRes.listing);
  assert.equal(detectedMeta.marketplace, 'etsy_standard');
  assert.equal(detectedMeta.price, 54.9);
  assert.equal(detectedMeta.currency, 'EUR');
});

test('content.js toggles, updates, and hides floating Shadow-DOM Margin Badge', () => {
  const env = createMockEnvironment({
    url: 'https://www.amazon.com/dp/B09XS7JWHH',
    title: 'Ceramic Pour Over Set',
  });

  const metrics = {
    ...calculateUnitEconomics({
      price: 39.99,
      cogs: 9.5,
      shippingCost: 1.5,
      adCostPerOrder: 6,
      marketplace: 'amazon_us_fba',
    }),
    currencySymbol: '$',
  };

  const shown = env.dispatch({ type: 'TOGGLE_BADGE', metrics });
  assert.equal(shown.ok, true);
  assert.equal(shown.badgeVisible, true);

  const host = env.elementsById.get('ecom-margin-badge-host');
  assert.ok(host && host.shadowRoot);
  assert.ok(host.shadowRoot.innerHTML.includes('PROFITABLE'));
  assert.ok(host.shadowRoot.innerHTML.includes(`$${metrics.netProfit.toFixed(2)}`));

  const updated = env.dispatch({
    type: 'UPDATE_BADGE',
    metrics: { ...metrics, profitStatus: 'loss', netProfit: -4.25 },
  });
  assert.equal(updated.badgeVisible, true);
  assert.ok(host.shadowRoot.innerHTML.includes('LOSS'));
  assert.ok(host.shadowRoot.innerHTML.includes('-$4.25'));

  const hidden = env.dispatch({ type: 'TOGGLE_BADGE' });
  assert.equal(hidden.badgeVisible, false);
  assert.equal(env.elementsById.has('ecom-margin-badge-host'), false);
});
