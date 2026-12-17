import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FBA_SIZE_TIERS,
  MARKETPLACE_PRESETS,
  calculateUnitEconomics,
  detectListingFromMetadata,
  exportHistoryToCsv,
  parsePriceText,
  resolveFbaFee,
} from '../src/calculator.mjs';

function assertClose(actual, expected, tolerance = 0.02, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message} Expected ${actual} to be within ${tolerance} of ${expected}`
  );
}

test('Marketplace presets include all 6 required commercial channels', () => {
  const expectedKeys = [
    'amazon_us_fba',
    'shopify_payments',
    'etsy_standard',
    'etsy_offsite_ads',
    'tiktok_shop_us',
    'shopee_mall',
  ];
  assert.deepEqual(Object.keys(MARKETPLACE_PRESETS), expectedKeys);
  assert.throws(() => calculateUnitEconomics({ price: 25, marketplace: 'unknown_channel' }));
});

test('Amazon US FBA calculation matches fee schedule, weight tiers, and waterfall identity', () => {
  const res = calculateUnitEconomics({
    price: 40,
    cogs: 10,
    shippingCost: 1.5,
    adCostPerOrder: 6,
    marketplace: 'amazon_us_fba',
    fbaTierOrWeightKg: 'large_standard_1lb',
    returnRatePct: 0,
    vatRatePct: 0,
  });

  assert.equal(res.grossRevenue, 40);
  assert.equal(res.referralFee, 6); // 15% of 40
  assert.equal(res.paymentProcessingFee, 0);
  assert.equal(res.marketplaceFulfillmentFee, 4.75);
  assert.equal(res.fulfillmentFee, 6.25); // 4.75 + 1.50
  assert.equal(res.effectiveReturnLoss, 0);
  assert.equal(res.vatAmount, 0);
  assert.equal(res.netProfit, 11.75); // 40 - 6 - 6.25 - 10 - 6
  assert.equal(res.netMarginPct, 29.38);
  assert.equal(res.roiOnCogsPct, 117.5);
  assert.equal(res.maxCpa, 17.75); // 11.75 + 6
  assertClose(res.breakEvenRoas, 40 / 17.75, 0.01);
  assert.equal(res.profitStatus, 'profitable');

  // Minimum $0.30 Amazon referral fee applies on $1.00 item
  const minRef = calculateUnitEconomics({
    price: 1,
    cogs: 0.2,
    marketplace: 'amazon_us_fba',
    fbaTierOrWeightKg: 'small_standard',
  });
  assert.equal(minRef.referralFee, 0.3);

  // Verify numeric kg weight resolution
  assert.equal(resolveFbaFee(0.1), FBA_SIZE_TIERS.small_standard.fee);
  assert.equal(resolveFbaFee(0.45), FBA_SIZE_TIERS.large_standard_1lb.fee);
  assert.equal(resolveFbaFee('auto'), FBA_SIZE_TIERS.large_standard_1lb.fee);
  assert.ok(resolveFbaFee(2.5) > FBA_SIZE_TIERS.large_bulky.fee);
});

test('Shopify Payments applies 0% referral and 2.9% + $0.30 processing', () => {
  const res = calculateUnitEconomics({
    price: 50,
    cogs: 15,
    shippingCost: 5,
    adCostPerOrder: 12,
    marketplace: 'shopify_payments',
  });

  assert.equal(res.referralFee, 0);
  assert.equal(res.paymentProcessingFee, 1.75); // 50 * 0.029 + 0.30
  assert.equal(res.fulfillmentFee, 5);
  assert.equal(res.netProfit, 16.25); // 50 - 1.75 - 5 - 15 - 12
  assert.equal(res.netMarginPct, 32.5);
  assert.equal(res.profitStatus, 'profitable');
});

test('Etsy Standard and Etsy Offsite Ads calculate listing, transaction, payment, and $100 cap', () => {
  const std = calculateUnitEconomics({
    price: 30,
    cogs: 8,
    shippingCost: 4,
    adCostPerOrder: 3,
    marketplace: 'etsy_standard',
  });

  // 6.5% * 30 + $0.20 = 1.95 + 0.20 = 2.15
  assert.equal(std.referralFee, 2.15);
  // 3% * 30 + $0.25 = 0.90 + 0.25 = 1.15
  assert.equal(std.paymentProcessingFee, 1.15);
  assert.equal(std.netProfit, 11.7);

  // High-ticket item triggers Etsy Offsite Ads $100 cap ($1000 * 15% = $150 -> capped at $100)
  const highTicket = calculateUnitEconomics({
    price: 1000,
    cogs: 300,
    shippingCost: 25,
    adCostPerOrder: 0,
    marketplace: 'etsy_offsite_ads',
  });
  // 6.5% * 1000 (65) + $100 cap + $0.20 = 165.20
  assert.equal(highTicket.referralFee, 165.2);
  assert.equal(highTicket.paymentProcessingFee, 30.25);
});

test('TikTok Shop US and Shopee Mall fee presets and referral override (including 0%) work accurately', () => {
  const tiktok = calculateUnitEconomics({
    price: 25,
    cogs: 8,
    shippingCost: 4.5,
    adCostPerOrder: 7.5,
    marketplace: 'tiktok_shop_us',
  });
  assert.equal(tiktok.referralFee, 1.5); // 6% of 25
  assert.equal(tiktok.paymentProcessingFee, 0);
  assert.equal(tiktok.netProfit, 3.5);
  assert.equal(tiktok.netMarginPct, 14);
  assert.equal(tiktok.profitStatus, 'thin');

  const shopee = calculateUnitEconomics({
    price: 100,
    cogs: 40,
    shippingCost: 5,
    adCostPerOrder: 20,
    marketplace: 'shopee_mall',
  });
  assert.equal(shopee.referralFee, 6); // 6%
  assert.equal(shopee.paymentProcessingFee, 2); // 2%
  assert.equal(shopee.netProfit, 27);
  assert.equal(shopee.profitStatus, 'profitable');

  // Explicit 0% referral override must not fall back to preset default
  const zeroOverride = calculateUnitEconomics({
    price: 50,
    cogs: 10,
    shippingCost: 5,
    adCostPerOrder: 5,
    marketplace: 'tiktok_shop_us',
    referralPctOverride: 0,
  });
  assert.equal(zeroOverride.referralFee, 0);
});

test('Return rate and VAT adjustments reduce net profit deterministically', () => {
  const baseline = calculateUnitEconomics({
    price: 60,
    cogs: 15,
    shippingCost: 5,
    adCostPerOrder: 8,
    marketplace: 'shopify_payments',
    returnRatePct: 0,
    vatRatePct: 0,
  });

  const withReturns = calculateUnitEconomics({
    price: 60,
    cogs: 15,
    shippingCost: 5,
    adCostPerOrder: 8,
    marketplace: 'shopify_payments',
    returnRatePct: 10,
    vatRatePct: 0,
  });

  assert.ok(withReturns.effectiveReturnLoss > 0);
  assert.ok(withReturns.netProfit < baseline.netProfit);
  assertClose(
    withReturns.netProfit,
    withReturns.grossRevenue -
      withReturns.referralFee -
      withReturns.paymentProcessingFee -
      withReturns.fulfillmentFee -
      withReturns.effectiveReturnLoss -
      withReturns.vatAmount -
      withReturns.cogs -
      withReturns.adCostPerOrder,
    0.01
  );

  const withVat = calculateUnitEconomics({
    price: 120,
    cogs: 30,
    shippingCost: 5,
    adCostPerOrder: 10,
    marketplace: 'shopify_payments',
    returnRatePct: 0,
    vatRatePct: 20,
  });
  assert.equal(withVat.vatAmount, 20); // 120 - 120/1.20 = 20
});

test('Break-even ROAS and profit status handle zero-margin, loss, and zero-price edge cases cleanly', () => {
  // Exact zero pre-ad margin on Shopify: price 20, fee 0.88, ship 5, cogs 14.12 => profitBeforeAds = 0
  const zeroMargin = calculateUnitEconomics({
    price: 20,
    cogs: 14.12,
    shippingCost: 5,
    adCostPerOrder: 0,
    marketplace: 'shopify_payments',
  });
  assert.equal(zeroMargin.netProfit, 0);
  assert.equal(zeroMargin.maxCpa, 0);
  assert.equal(zeroMargin.breakEvenRoas, null);
  assert.equal(zeroMargin.profitStatus, 'loss');
  assert.ok(!Number.isNaN(zeroMargin.netMarginPct));

  // Negative pre-ad margin (loss before ads)
  const negativePreAd = calculateUnitEconomics({
    price: 15,
    cogs: 12,
    shippingCost: 4,
    adCostPerOrder: 3,
    marketplace: 'amazon_us_fba',
    fbaTierOrWeightKg: 'large_standard_1lb',
  });
  assert.ok(negativePreAd.netProfit < 0);
  assert.equal(negativePreAd.maxCpa, 0);
  assert.equal(negativePreAd.breakEvenRoas, null);
  assert.equal(negativePreAd.profitStatus, 'loss');

  // Zero selling price and zero COGS do not produce NaN or Infinity
  const zeroPrice = calculateUnitEconomics({
    price: 0,
    cogs: 0,
    shippingCost: 2,
    adCostPerOrder: 0,
    marketplace: 'amazon_us_fba',
  });
  assert.equal(zeroPrice.grossRevenue, 0);
  assert.equal(zeroPrice.breakEvenRoas, null);
  assert.equal(zeroPrice.roiOnCogsPct, 0);
  assert.equal(zeroPrice.profitStatus, 'loss');

  // Zero COGS with positive profit yields null ROI instead of Infinity
  const zeroCogs = calculateUnitEconomics({
    price: 30,
    cogs: 0,
    shippingCost: 0,
    adCostPerOrder: 0,
    marketplace: 'tiktok_shop_us',
  });
  assert.equal(zeroCogs.roiOnCogsPct, null);
});

test('Target-price solver finds exact 30% margin price across marketplaces and returns null when impossible', () => {
  const scenarios = [
    {
      marketplace: 'amazon_us_fba',
      cogs: 9.5,
      shippingCost: 1.5,
      adCostPerOrder: 6,
      fbaTierOrWeightKg: 'large_standard_1lb',
      returnRatePct: 4,
      vatRatePct: 0,
    },
    {
      marketplace: 'shopify_payments',
      cogs: 18,
      shippingCost: 5,
      adCostPerOrder: 10,
      returnRatePct: 5,
      vatRatePct: 20,
    },
    {
      marketplace: 'etsy_offsite_ads',
      cogs: 12,
      shippingCost: 4,
      adCostPerOrder: 2,
      returnRatePct: 2,
      vatRatePct: 0,
    },
  ];

  for (const scenario of scenarios) {
    const initial = calculateUnitEconomics({ ...scenario, price: 20 });
    assert.ok(
      typeof initial.recommendedPriceFor30PctMargin === 'number' &&
        initial.recommendedPriceFor30PctMargin > 0,
      `Expected valid target price for ${scenario.marketplace}`
    );

    const verified = calculateUnitEconomics({
      ...scenario,
      price: initial.recommendedPriceFor30PctMargin,
    });
    assert.ok(
      verified.netMarginPct >= 30 && verified.netMarginPct <= 30.2,
      `Expected verified margin ~30% for ${scenario.marketplace}, got ${verified.netMarginPct}%`
    );
  }

  // Impossible 30% margin when return rate + VAT + referral exceed 70%
  const impossible = calculateUnitEconomics({
    price: 50,
    cogs: 10,
    shippingCost: 5,
    adCostPerOrder: 5,
    marketplace: 'etsy_offsite_ads',
    returnRatePct: 60,
    vatRatePct: 20,
  });
  assert.equal(impossible.recommendedPriceFor30PctMargin, null);
});

test('detectListingFromMetadata parses titles, currencies, and prices from Amazon, Etsy, Shopify, TikTok & Shopee', () => {
  const amazon = detectListingFromMetadata({
    url: 'https://www.amazon.com/dp/B0BSHF7WHW',
    title: 'Amazon.com: Insulated Stainless Tumbler 40oz : Home & Kitchen',
    priceText: '$34.99',
  });
  assert.equal(amazon.marketplace, 'amazon_us_fba');
  assert.equal(amazon.title, 'Insulated Stainless Tumbler 40oz');
  assert.equal(amazon.price, 34.99);
  assert.equal(amazon.currency, 'USD');

  const etsy = detectListingFromMetadata({
    url: 'https://www.etsy.com/listing/14829102/leather-journal',
    title: 'Handcrafted Leather Travel Journal - Etsy',
    priceText: '$42.50+',
  });
  assert.equal(etsy.marketplace, 'etsy_standard');
  assert.equal(etsy.title, 'Handcrafted Leather Travel Journal');
  assert.equal(etsy.price, 42.5);

  const shopify = detectListingFromMetadata({
    url: 'https://nordic-brew.com/products/pour-over-kettle',
    title: 'Gooseneck Pour-Over Kettle',
    priceText: '€ 68,90',
  });
  assert.equal(shopify.marketplace, 'shopify_payments');
  assert.equal(shopify.price, 68.9);
  assert.equal(shopify.currency, 'EUR');

  const shopee = detectListingFromMetadata({
    url: 'https://shopee.vn/product/12345/67890',
    title: 'Bàn phím cơ không dây | Shopee Việt Nam',
    priceText: '₫890.000',
  });
  assert.equal(shopee.marketplace, 'shopee_mall');
  assert.equal(shopee.title, 'Bàn phím cơ không dây');
  assert.equal(shopee.price, 890000);
  assert.equal(shopee.currency, 'VND');

  const tiktok = detectListingFromMetadata({
    url: 'https://shop.tiktok.com/view/product/99887766',
    title: 'Portable Espresso Maker | TikTok Shop',
    priceText: '$49.99 - $69.99',
  });
  assert.equal(tiktok.marketplace, 'tiktok_shop_us');
  assert.equal(tiktok.title, 'Portable Espresso Maker');
  assert.equal(tiktok.price, 49.99);

  assert.equal(parsePriceText('FREE'), null);
  assert.equal(parsePriceText('US $1,249.50'), 1249.5);
});

test('exportHistoryToCsv formats records cleanly and escapes commas, quotes, and formulas', () => {
  const emptyCsv = exportHistoryToCsv([]);
  assert.equal(emptyCsv.split('\n').length, 1);
  assert.ok(emptyCsv.startsWith('SKU / Title,Marketplace,Selling Price'));

  const econ = calculateUnitEconomics({
    price: 39.99,
    cogs: 9.5,
    shippingCost: 1.5,
    adCostPerOrder: 6,
    marketplace: 'amazon_us_fba',
  });

  const csv = exportHistoryToCsv([
    {
      title: 'Tumbler, "Pro" Edition',
      marketplace: 'amazon_us_fba',
      returnRatePct: 0,
      vatRatePct: 0,
      economics: econ,
      url: 'https://www.amazon.com/dp/B001',
      savedAt: '2026-12-17T12:00:00.000Z',
    },
    {
      title: '=HYPERLINK("https://bad.invalid","Click")',
      marketplace: 'tiktok_shop_us',
      returnRatePct: 2,
      vatRatePct: 0,
      economics: calculateUnitEconomics({
        price: 25,
        cogs: 7,
        shippingCost: 4,
        adCostPerOrder: 5,
        marketplace: 'tiktok_shop_us',
        returnRatePct: 2,
      }),
      url: 'https://shop.tiktok.com/view/product/1',
      savedAt: '2026-12-17T12:05:00.000Z',
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[1].startsWith('"Tumbler, ""Pro"" Edition",Amazon US (FBA),39.99'));
  assert.ok(lines[2].startsWith('"\'=HYPERLINK(""https://bad.invalid"",""Click"")"'));
});
