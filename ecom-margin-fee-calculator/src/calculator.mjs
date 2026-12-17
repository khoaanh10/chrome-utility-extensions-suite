/**
 * Pure deterministic multi-marketplace e-commerce unit economics engine.
 * Zero external dependencies; shared directly by popup.js and Node tests.
 */

export const FBA_SIZE_TIERS = Object.freeze({
  small_standard: Object.freeze({
    id: 'small_standard',
    label: 'Small Standard (≤ 4 oz / 0.11 kg)',
    maxWeightKg: 0.12,
    fee: 3.22,
  }),
  large_standard_light: Object.freeze({
    id: 'large_standard_light',
    label: 'Large Standard (≤ 8 oz / 0.25 kg)',
    maxWeightKg: 0.25,
    fee: 3.86,
  }),
  large_standard_1lb: Object.freeze({
    id: 'large_standard_1lb',
    label: 'Large Standard (≤ 1 lb / 0.46 kg)',
    maxWeightKg: 0.46,
    fee: 4.75,
  }),
  large_standard_2lb: Object.freeze({
    id: 'large_standard_2lb',
    label: 'Large Standard (≤ 2 lb / 0.91 kg)',
    maxWeightKg: 0.91,
    fee: 5.77,
  }),
  large_standard_3lb: Object.freeze({
    id: 'large_standard_3lb',
    label: 'Large Standard (≤ 3 lb / 1.36 kg)',
    maxWeightKg: 1.36,
    fee: 6.49,
  }),
  large_bulky: Object.freeze({
    id: 'large_bulky',
    label: 'Large Bulky (> 3 lb / 1.36+ kg)',
    maxWeightKg: Infinity,
    fee: 9.61,
  }),
});

export const MARKETPLACE_PRESETS = Object.freeze({
  amazon_us_fba: Object.freeze({
    id: 'amazon_us_fba',
    name: 'Amazon US (FBA)',
    shortName: 'Amazon FBA',
    referralPct: 0.15,
    minReferralFee: 0.3,
    fixedListingFee: 0,
    paymentPct: 0,
    paymentFixed: 0,
    hasFbaSchedule: true,
    defaultFbaTier: 'large_standard_1lb',
    referralRefundOnReturnRate: 0.8,
    offsiteAdsPct: 0,
    offsiteAdsCap: Infinity,
    notes: '15% standard referral ($0.30 min) + FBA size/weight pick & pack fee; 80% referral refund on returns.',
  }),
  shopify_payments: Object.freeze({
    id: 'shopify_payments',
    name: 'Shopify (Shopify Payments)',
    shortName: 'Shopify',
    referralPct: 0,
    minReferralFee: 0,
    fixedListingFee: 0,
    paymentPct: 0.029,
    paymentFixed: 0.3,
    hasFbaSchedule: false,
    defaultFbaTier: null,
    referralRefundOnReturnRate: 0,
    offsiteAdsPct: 0,
    offsiteAdsCap: Infinity,
    notes: '0% third-party transaction fee + 2.9% + $0.30 card processing; payment fee is non-refundable on returns.',
  }),
  etsy_standard: Object.freeze({
    id: 'etsy_standard',
    name: 'Etsy Standard',
    shortName: 'Etsy',
    referralPct: 0.065,
    minReferralFee: 0,
    fixedListingFee: 0.2,
    paymentPct: 0.03,
    paymentFixed: 0.25,
    hasFbaSchedule: false,
    defaultFbaTier: null,
    referralRefundOnReturnRate: 1.0,
    offsiteAdsPct: 0,
    offsiteAdsCap: Infinity,
    notes: '6.5% transaction + $0.20 listing fee + 3.0% + $0.25 Etsy Payments US processing.',
  }),
  etsy_offsite_ads: Object.freeze({
    id: 'etsy_offsite_ads',
    name: 'Etsy + Offsite Ads (15%)',
    shortName: 'Etsy Ads',
    referralPct: 0.215,
    baseReferralPct: 0.065,
    minReferralFee: 0,
    fixedListingFee: 0.2,
    paymentPct: 0.03,
    paymentFixed: 0.25,
    hasFbaSchedule: false,
    defaultFbaTier: null,
    referralRefundOnReturnRate: 1.0,
    offsiteAdsPct: 0.15,
    offsiteAdsCap: 100,
    notes: '6.5% transaction + 15% Offsite Ads (capped at $100/order) + $0.20 listing + 3.0% + $0.25 payment.',
  }),
  tiktok_shop_us: Object.freeze({
    id: 'tiktok_shop_us',
    name: 'TikTok Shop US',
    shortName: 'TikTok Shop',
    referralPct: 0.06,
    minReferralFee: 0,
    fixedListingFee: 0,
    paymentPct: 0,
    paymentFixed: 0,
    hasFbaSchedule: false,
    defaultFbaTier: null,
    referralRefundOnReturnRate: 1.0,
    offsiteAdsPct: 0,
    offsiteAdsCap: Infinity,
    notes: '6.0% standard US marketplace referral fee (payment processing included).',
  }),
  shopee_mall: Object.freeze({
    id: 'shopee_mall',
    name: 'Shopee Mall',
    shortName: 'Shopee Mall',
    referralPct: 0.06,
    minReferralFee: 0,
    fixedListingFee: 0,
    paymentPct: 0.02,
    paymentFixed: 0,
    hasFbaSchedule: false,
    defaultFbaTier: null,
    referralRefundOnReturnRate: 1.0,
    offsiteAdsPct: 0,
    offsiteAdsCap: Infinity,
    notes: '6.0% Shopee Mall commission + 2.0% transaction/payment fee.',
  }),
});

/**
 * Round a numeric value cleanly to 2 decimal places (currency/percentage precision).
 * @param {number} value
 * @returns {number}
 */
export function round2(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toNonNegativeNumber(val, fallback = 0) {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

function clamp(num, min, max) {
  return Math.min(Math.max(num, min), max);
}

/**
 * Resolve Amazon US FBA fulfillment fee from either a tier key or numeric weight in kg.
 * @param {string|number|undefined|null} fbaTierOrWeightKg
 * @returns {number}
 */
export function resolveFbaFee(fbaTierOrWeightKg) {
  if (fbaTierOrWeightKg === undefined || fbaTierOrWeightKg === null || fbaTierOrWeightKg === '' || fbaTierOrWeightKg === 'auto') {
    return FBA_SIZE_TIERS.large_standard_1lb.fee;
  }

  if (typeof fbaTierOrWeightKg === 'string') {
    const trimmed = fbaTierOrWeightKg.trim();
    if (trimmed in FBA_SIZE_TIERS) {
      return FBA_SIZE_TIERS[trimmed].fee;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return FBA_SIZE_TIERS.large_standard_1lb.fee;
    }
    fbaTierOrWeightKg = parsed;
  }

  const kg = Number(fbaTierOrWeightKg);
  if (!Number.isFinite(kg) || kg <= 0) {
    return FBA_SIZE_TIERS.large_standard_1lb.fee;
  }
  if (kg <= 0.12) return FBA_SIZE_TIERS.small_standard.fee;
  if (kg <= 0.25) return FBA_SIZE_TIERS.large_standard_light.fee;
  if (kg <= 0.46) return FBA_SIZE_TIERS.large_standard_1lb.fee;
  if (kg <= 0.91) return FBA_SIZE_TIERS.large_standard_2lb.fee;
  if (kg <= 1.36) return FBA_SIZE_TIERS.large_standard_3lb.fee;

  // Over 3 lb (1.36 kg): bulky base plus incremental weight surcharge ($0.36 per 0.4536 kg lb)
  const extraLbs = Math.ceil((kg - 1.36) / 0.4536);
  return round2(FBA_SIZE_TIERS.large_bulky.fee + extraLbs * 0.36);
}

function getMarketplacePreset(marketplace) {
  const key = (marketplace === undefined || marketplace === null || marketplace === '')
    ? 'amazon_us_fba'
    : String(marketplace).trim();
  const preset = MARKETPLACE_PRESETS[key];
  if (!preset) {
    throw new Error(`Unsupported marketplace preset: "${key}"`);
  }
  return preset;
}

function computeComponentsForPrice(price, ctx) {
  const {
    preset,
    cogs,
    shippingCost,
    adCostPerOrder,
    hasReferralOverride,
    overrideReferralRate,
    marketplaceFulfillmentFee,
    returnRate,
    vatRate,
  } = ctx;

  if (price <= 0) {
    const netProfit = round2(-cogs - adCostPerOrder);
    return {
      grossRevenue: 0,
      referralFee: 0,
      paymentProcessingFee: 0,
      fulfillmentFee: 0,
      marketplaceFulfillmentFee: 0,
      sellerShippingCost: 0,
      effectiveReturnLoss: 0,
      vatAmount: 0,
      netProfit,
      profitBeforeAds: round2(-cogs),
    };
  }

  let rawReferralFee = 0;
  if (hasReferralOverride) {
    rawReferralFee = price * overrideReferralRate + preset.fixedListingFee;
    if (preset.minReferralFee > 0) {
      rawReferralFee = Math.max(rawReferralFee, preset.minReferralFee);
    }
  } else if (preset.id === 'etsy_offsite_ads') {
    const offsitePart = Math.min(price * preset.offsiteAdsPct, preset.offsiteAdsCap);
    rawReferralFee = price * preset.baseReferralPct + offsitePart + preset.fixedListingFee;
  } else {
    rawReferralFee = price * preset.referralPct + preset.fixedListingFee;
    if (preset.minReferralFee > 0) {
      rawReferralFee = Math.max(rawReferralFee, preset.minReferralFee);
    }
  }

  const referralFee = round2(rawReferralFee);
  const paymentProcessingFee = round2(price * preset.paymentPct + preset.paymentFixed);
  const fulfillmentFee = round2(marketplaceFulfillmentFee + shippingCost);
  const vatAmount = vatRate > 0 ? round2((price * vatRate) / (1 + vatRate)) : 0;

  // Per-order expected return loss: refunded net sales price minus credited referral fee,
  // plus reverse handling allowance (50% of fulfillment cost) weighted by return rate.
  const returnHandlingAllowance = fulfillmentFee * 0.5;
  const nonRecoveredPerReturn = Math.max(
    0,
    price - vatAmount - referralFee * preset.referralRefundOnReturnRate + returnHandlingAllowance
  );
  const effectiveReturnLoss = returnRate > 0 ? round2(returnRate * nonRecoveredPerReturn) : 0;

  const profitBeforeAds = round2(
    price - referralFee - paymentProcessingFee - fulfillmentFee - effectiveReturnLoss - vatAmount - cogs
  );
  const netProfit = round2(profitBeforeAds - adCostPerOrder);

  return {
    grossRevenue: round2(price),
    referralFee,
    paymentProcessingFee,
    fulfillmentFee,
    marketplaceFulfillmentFee: round2(marketplaceFulfillmentFee),
    sellerShippingCost: round2(shippingCost),
    effectiveReturnLoss,
    vatAmount,
    netProfit,
    profitBeforeAds,
  };
}

/**
 * Solve for the lowest selling price (to $0.01 precision) achieving at least 30% net margin.
 * Returns null if marketplace variable deductions + VAT + return rate make 30% margin impossible.
 */
function solveRecommendedPriceForTargetMargin(ctx, targetMargin = 0.3) {
  const {
    preset,
    cogs,
    shippingCost,
    adCostPerOrder,
    hasReferralOverride,
    overrideReferralRate,
    marketplaceFulfillmentFee,
    returnRate,
    vatRate,
  } = ctx;

  const effectiveReferralRate = hasReferralOverride ? overrideReferralRate : preset.referralPct;
  const vatFactor = vatRate > 0 ? vatRate / (1 + vatRate) : 0;

  // Asymptotic variable rate at scale (ignoring Etsy's $100 offsite ads cap first)
  const effectiveFulfillment = marketplaceFulfillmentFee + shippingCost;
  const fixedCosts =
    preset.fixedListingFee * (1 - returnRate * preset.referralRefundOnReturnRate) +
    preset.paymentFixed +
    effectiveFulfillment * (1 + returnRate * 0.5) +
    cogs +
    adCostPerOrder;

  if (fixedCosts <= 0) {
    return 0;
  }

  // Check feasibility both with full referral rate and (for etsy_offsite_ads) post-cap rate
  const computeSlope = (refRate) => {
    const varRate =
      refRate +
      preset.paymentPct +
      vatFactor +
      returnRate * (1 - vatFactor - refRate * preset.referralRefundOnReturnRate);
    return 1 - varRate - targetMargin;
  };

  let slope = computeSlope(effectiveReferralRate);
  let analyticEstimate = null;

  if (slope > 0.0001) {
    analyticEstimate = fixedCosts / slope;
  }

  // Handle Etsy Offsite Ads $100 cap (triggers when price > $666.67)
  if (!hasReferralOverride && preset.id === 'etsy_offsite_ads') {
    const uncappedThreshold = preset.offsiteAdsCap / preset.offsiteAdsPct;
    if (analyticEstimate === null || analyticEstimate > uncappedThreshold) {
      const cappedSlope = computeSlope(preset.baseReferralPct);
      if (cappedSlope > 0.0001) {
        const cappedFixed =
          fixedCosts + preset.offsiteAdsCap * (1 - returnRate * preset.referralRefundOnReturnRate);
        const cappedEstimate = cappedFixed / cappedSlope;
        if (cappedEstimate >= uncappedThreshold) {
          analyticEstimate = cappedEstimate;
          slope = cappedSlope;
        }
      }
    }
  }

  if (analyticEstimate === null || slope <= 0.0001) {
    return null;
  }

  // Check Amazon minimum referral fee kink ($0.30) when estimated price is tiny
  if (preset.minReferralFee > 0 && analyticEstimate * effectiveReferralRate < preset.minReferralFee) {
    const minFeeSlope = computeSlope(0);
    if (minFeeSlope > 0.0001) {
      const minFeeFixed =
        fixedCosts + preset.minReferralFee * (1 - returnRate * preset.referralRefundOnReturnRate);
      analyticEstimate = minFeeFixed / minFeeSlope;
    }
  }

  // Binary search & local cent refinement so returned price strictly satisfies netMarginPct >= 30%
  let low = Math.max(0.01, Math.floor(analyticEstimate * 85) / 100);
  let high = Math.max(low + 1, Math.ceil(analyticEstimate * 125) / 100);

  const marginAt = (p) => {
    const res = computeComponentsForPrice(p, ctx);
    return p > 0 ? res.netProfit / p : -Infinity;
  };

  while (marginAt(high) < targetMargin && high < 1_000_000) {
    high *= 2;
  }
  if (marginAt(high) < targetMargin) {
    return null;
  }

  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (marginAt(mid) >= targetMargin) {
      high = mid;
    } else {
      low = mid;
    }
  }

  let candidate = round2(high);
  // Step cleanly across +/- $0.05 to find the lowest cent meeting >= 30.00%
  let start = Math.max(0.01, round2(candidate - 0.05));
  for (let step = 0; step <= 12; step++) {
    const p = round2(start + step * 0.01);
    const res = computeComponentsForPrice(p, ctx);
    if (round2((res.netProfit / p) * 100) >= round2(targetMargin * 100)) {
      return p;
    }
  }

  return candidate;
}

/**
 * Calculate deterministic unit economics for an e-commerce SKU.
 * All percentage inputs (`referralPctOverride`, `returnRatePct`, `vatRatePct`) use 0-100 scale.
 */
export function calculateUnitEconomics({
  price = 0,
  cogs = 0,
  shippingCost = 0,
  adCostPerOrder = 0,
  marketplace = 'amazon_us_fba',
  referralPctOverride = null,
  fbaTierOrWeightKg = null,
  returnRatePct = 0,
  vatRatePct = 0,
} = {}) {
  const preset = getMarketplacePreset(marketplace);
  const cleanPrice = round2(toNonNegativeNumber(price, 0));
  const cleanCogs = round2(toNonNegativeNumber(cogs, 0));
  const cleanShipping = round2(toNonNegativeNumber(shippingCost, 0));
  const cleanAdCost = round2(toNonNegativeNumber(adCostPerOrder, 0));
  const cleanReturnRatePct = clamp(toNonNegativeNumber(returnRatePct, 0), 0, 100);
  const cleanVatRatePct = clamp(toNonNegativeNumber(vatRatePct, 0), 0, 100);

  const hasReferralOverride =
    referralPctOverride !== undefined &&
    referralPctOverride !== null &&
    referralPctOverride !== '' &&
    Number.isFinite(Number(referralPctOverride)) &&
    Number(referralPctOverride) >= 0;

  const overrideReferralRate = hasReferralOverride
    ? clamp(Number(referralPctOverride), 0, 100) / 100
    : 0;

  const marketplaceFulfillmentFee = preset.hasFbaSchedule
    ? resolveFbaFee(fbaTierOrWeightKg ?? preset.defaultFbaTier)
    : 0;

  const ctx = {
    preset,
    cogs: cleanCogs,
    shippingCost: cleanShipping,
    adCostPerOrder: cleanAdCost,
    hasReferralOverride,
    overrideReferralRate,
    marketplaceFulfillmentFee,
    returnRate: cleanReturnRatePct / 100,
    vatRate: cleanVatRatePct / 100,
  };

  const parts = computeComponentsForPrice(cleanPrice, ctx);

  const netMarginPct = parts.grossRevenue > 0
    ? round2((parts.netProfit / parts.grossRevenue) * 100)
    : 0;

  const roiOnCogsPct = cleanCogs > 0
    ? round2((parts.netProfit / cleanCogs) * 100)
    : parts.netProfit === 0
      ? 0
      : null;

  const maxCpa = round2(Math.max(0, parts.profitBeforeAds));
  const breakEvenRoas = (parts.grossRevenue > 0 && parts.profitBeforeAds > 0)
    ? round2(parts.grossRevenue / parts.profitBeforeAds)
    : null;

  const actualRoas = (parts.grossRevenue > 0 && cleanAdCost > 0)
    ? round2(parts.grossRevenue / cleanAdCost)
    : null;

  const recommendedPriceFor30PctMargin = solveRecommendedPriceForTargetMargin(ctx, 0.3);

  let profitStatus = 'loss';
  if (parts.netProfit > 0) {
    profitStatus = netMarginPct >= 15 ? 'profitable' : 'thin';
  }

  return {
    marketplace: preset.id,
    marketplaceName: preset.name,
    grossRevenue: parts.grossRevenue,
    referralFee: parts.referralFee,
    paymentProcessingFee: parts.paymentProcessingFee,
    fulfillmentFee: parts.fulfillmentFee,
    marketplaceFulfillmentFee: parts.marketplaceFulfillmentFee,
    sellerShippingCost: parts.sellerShippingCost,
    effectiveReturnLoss: parts.effectiveReturnLoss,
    vatAmount: parts.vatAmount,
    cogs: cleanCogs,
    adCostPerOrder: cleanAdCost,
    totalFees: round2(
      parts.referralFee +
      parts.paymentProcessingFee +
      parts.fulfillmentFee +
      parts.effectiveReturnLoss +
      parts.vatAmount
    ),
    netProfit: parts.netProfit,
    netMarginPct,
    roiOnCogsPct,
    breakEvenRoas,
    actualRoas,
    maxCpa,
    recommendedPriceFor30PctMargin,
    profitStatus,
  };
}

const CURRENCY_PATTERNS = [
  { regex: /₫|VND/i, code: 'VND', symbol: '₫', zeroDecimal: true },
  { regex: /£|GBP/i, code: 'GBP', symbol: '£', zeroDecimal: false },
  { regex: /€|EUR/i, code: 'EUR', symbol: '€', zeroDecimal: false },
  { regex: /¥|JPY|CNY/i, code: 'JPY', symbol: '¥', zeroDecimal: true },
  { regex: /S\$|SGD/i, code: 'SGD', symbol: 'S$', zeroDecimal: false },
  { regex: /RM|MYR/i, code: 'MYR', symbol: 'RM', zeroDecimal: false },
  { regex: /₱|PHP/i, code: 'PHP', symbol: '₱', zeroDecimal: false },
  { regex: /฿|THB/i, code: 'THB', symbol: '฿', zeroDecimal: false },
  { regex: /Rp|IDR/i, code: 'IDR', symbol: 'Rp', zeroDecimal: true },
  { regex: /C\$|CAD/i, code: 'CAD', symbol: 'C$', zeroDecimal: false },
  { regex: /A\$|AUD/i, code: 'AUD', symbol: 'A$', zeroDecimal: false },
  { regex: /\$|USD/i, code: 'USD', symbol: '$', zeroDecimal: false },
];

function detectCurrency(priceText, url) {
  const combined = `${priceText || ''}`;
  for (const entry of CURRENCY_PATTERNS) {
    if (entry.regex.test(combined)) {
      return { code: entry.code, symbol: entry.symbol, zeroDecimal: entry.zeroDecimal };
    }
  }
  const lowerUrl = (url || '').toLowerCase();
  if (lowerUrl.includes('.co.uk')) return { code: 'GBP', symbol: '£', zeroDecimal: false };
  if (lowerUrl.includes('.de') || lowerUrl.includes('.fr') || lowerUrl.includes('.es') || lowerUrl.includes('.it')) {
    return { code: 'EUR', symbol: '€', zeroDecimal: false };
  }
  if (lowerUrl.includes('shopee.vn')) return { code: 'VND', symbol: '₫', zeroDecimal: true };
  if (lowerUrl.includes('shopee.sg')) return { code: 'SGD', symbol: 'S$', zeroDecimal: false };
  if (lowerUrl.includes('shopee.com.my')) return { code: 'MYR', symbol: 'RM', zeroDecimal: false };
  if (lowerUrl.includes('shopee.co.id')) return { code: 'IDR', symbol: 'Rp', zeroDecimal: true };
  if (lowerUrl.includes('shopee.ph')) return { code: 'PHP', symbol: '₱', zeroDecimal: false };
  if (lowerUrl.includes('shopee.co.th')) return { code: 'THB', symbol: '฿', zeroDecimal: false };
  return { code: 'USD', symbol: '$', zeroDecimal: false };
}

/**
 * Parse a localized numeric price string (handling ranges, currency symbols, comma decimals, and dot thousands).
 * @param {string|number} priceText
 * @param {{ zeroDecimal?: boolean }} [options]
 * @returns {number|null}
 */
export function parsePriceText(priceText, options = {}) {
  if (typeof priceText === 'number') {
    return Number.isFinite(priceText) && priceText > 0 ? round2(priceText) : null;
  }
  if (!priceText || typeof priceText !== 'string') return null;

  const trimmed = priceText.trim();
  if (!trimmed) return null;

  // Match first plausible numeric token (ignoring leading/trailing currency signs)
  const match = trimmed.match(/\d[\d.,\s]*\d|\d+/);
  if (!match) return null;

  let raw = match[0].replace(/\s+/g, '');

  const hasDot = raw.includes('.');
  const hasComma = raw.includes(',');

  if (hasDot && hasComma) {
    // Whichever separator appears last with <= 2 trailing digits is decimal separator
    const lastDot = raw.lastIndexOf('.');
    const lastComma = raw.lastIndexOf(',');
    if (lastComma > lastDot) {
      raw = raw.replace(/\./g, '').replace(',', '.');
    } else {
      raw = raw.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Single comma with 1-2 trailing digits (e.g. "45,90") is European decimal; 3 digits (e.g. "1,299") is thousands
    if (/^\d+,\d{1,2}$/.test(raw)) {
      raw = raw.replace(',', '.');
    } else {
      raw = raw.replace(/,/g, '');
    }
  } else if (hasDot) {
    // Multiple dots like "299.000" or "1.299.000", or zero-decimal currency like "299.000₫"
    if (/^\d{1,3}(\.\d{3})+$/.test(raw) && (options.zeroDecimal || raw.split('.').length > 2)) {
      raw = raw.replace(/\./g, '');
    }
  }

  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return options.zeroDecimal ? Math.round(num) : round2(num);
}

function detectMarketplaceFromUrl(url, isShopifyHint = false) {
  const lower = (url || '').toLowerCase();
  if (!lower) return isShopifyHint ? 'shopify_payments' : null;

  let hostname = '';
  let pathname = '';
  try {
    const parsed = new URL(lower);
    hostname = parsed.hostname;
    pathname = parsed.pathname;
  } catch {
    hostname = lower;
  }

  if (/(^|\.)amazon\.[a-z.]+$/.test(hostname) || hostname.includes('amzn.to')) {
    return 'amazon_us_fba';
  }
  if (/(^|\.)etsy\.com$/.test(hostname)) {
    return 'etsy_standard';
  }
  if (
    /(^|\.)tiktok\.com$/.test(hostname) ||
    hostname.includes('shop.tiktok') ||
    lower.includes('tiktok.com/shop')
  ) {
    return 'tiktok_shop_us';
  }
  if (/(^|\.)shopee\.[a-z.]+$/.test(hostname)) {
    return 'shopee_mall';
  }
  if (
    isShopifyHint ||
    hostname.endsWith('.myshopify.com') ||
    /\/products\/[^/?#]+/i.test(pathname)
  ) {
    return 'shopify_payments';
  }

  return null;
}

function cleanProductTitle(rawTitle) {
  if (!rawTitle || typeof rawTitle !== 'string') return '';
  let cleaned = rawTitle.replace(/\s+/g, ' ').trim();

  // Strip Amazon prefix "Amazon.com: " and trailing category/site tags
  cleaned = cleaned.replace(/^Amazon\.[a-z.]+\s*:\s*/i, '');
  cleaned = cleaned.replace(/\s*[:|-]\s*(Amazon\.[a-z.]+|Electronics|Home & Kitchen|Clothing, Shoes & Jewelry|Beauty & Personal Care)\s*$/i, '');
  // Strip Etsy / Shopee / TikTok Shop / Shopify title suffixes
  cleaned = cleaned.replace(/\s*[-|–—]\s*(Etsy(\s+[A-Za-z]+)?|Shopee(\s+[^-|]+)?|TikTok\s+Shop)\s*$/i, '');

  return cleaned.trim();
}

/**
 * Extract normalized marketplace, cleaned product title, currency, and numeric price from URL & DOM metadata.
 */
export function detectListingFromMetadata({
  url = '',
  title = '',
  priceText = '',
  currency = '',
  isShopify = false,
} = {}) {
  const detectedCurrency = detectCurrency(currency || priceText, url);
  const price = parsePriceText(priceText, { zeroDecimal: detectedCurrency.zeroDecimal });
  const marketplace = detectMarketplaceFromUrl(url, isShopify);
  const cleanedTitle = cleanProductTitle(title);

  return {
    marketplace,
    title: cleanedTitle,
    price,
    currency: detectedCurrency.code,
    currencySymbol: detectedCurrency.symbol,
    sourceUrl: typeof url === 'string' ? url.trim() : '',
  };
}

function escapeCsvCell(value, neutralizeFormula = false) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (neutralizeFormula && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_HEADERS = [
  'SKU / Title',
  'Marketplace',
  'Selling Price',
  'COGS',
  'Shipping',
  'Ad CPA',
  'Return Rate (%)',
  'VAT Rate (%)',
  'Referral Fee',
  'Payment Fee',
  'Fulfillment Fee',
  'Return Loss',
  'VAT Amount',
  'Net Profit',
  'Net Margin (%)',
  'ROI on COGS (%)',
  'Break-Even ROAS',
  'Max CPA',
  '30% Margin Price',
  'Status',
  'URL',
  'Saved At',
];

/**
 * Export an array of saved SKU margin analysis records to RFC 4180 CSV.
 * @param {Array<object>} records
 * @returns {string}
 */
export function exportHistoryToCsv(records = []) {
  const rows = [CSV_HEADERS.join(',')];

  for (const record of Array.isArray(records) ? records : []) {
    if (!record || typeof record !== 'object') continue;
    const calc = record.economics && typeof record.economics === 'object'
      ? record.economics
      : record;

    const row = [
      escapeCsvCell(record.title || record.sku || 'Untitled SKU', true),
      escapeCsvCell(calc.marketplaceName || calc.marketplace || record.marketplace || '', true),
      escapeCsvCell(calc.grossRevenue ?? record.price ?? ''),
      escapeCsvCell(calc.cogs ?? record.cogs ?? ''),
      escapeCsvCell(calc.sellerShippingCost ?? record.shippingCost ?? ''),
      escapeCsvCell(calc.adCostPerOrder ?? record.adCostPerOrder ?? ''),
      escapeCsvCell(record.returnRatePct ?? 0),
      escapeCsvCell(record.vatRatePct ?? 0),
      escapeCsvCell(calc.referralFee ?? ''),
      escapeCsvCell(calc.paymentProcessingFee ?? ''),
      escapeCsvCell(calc.fulfillmentFee ?? ''),
      escapeCsvCell(calc.effectiveReturnLoss ?? ''),
      escapeCsvCell(calc.vatAmount ?? ''),
      escapeCsvCell(calc.netProfit ?? ''),
      escapeCsvCell(calc.netMarginPct ?? ''),
      escapeCsvCell(calc.roiOnCogsPct ?? ''),
      escapeCsvCell(calc.breakEvenRoas ?? ''),
      escapeCsvCell(calc.maxCpa ?? ''),
      escapeCsvCell(calc.recommendedPriceFor30PctMargin ?? ''),
      escapeCsvCell(calc.profitStatus ?? '', true),
      escapeCsvCell(record.url || record.sourceUrl || '', true),
      escapeCsvCell(record.savedAt || '', true),
    ];

    rows.push(row.join(','));
  }

  return rows.join('\n');
}
