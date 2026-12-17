# E-Com Margin, Fee & ROAS Calculator

**Calculate Amazon FBA, Etsy, Shopify, TikTok Shop & Shopee net profit, fees & break-even ROAS live while browsing any product listing.**

## Chrome Web Store Listing Copy

### Summary
Instant multi-marketplace unit economics calculator for e-commerce sellers, media buyers, and product researchers. Auto-detect product titles and selling prices on live listings, compute exact marketplace referral, payment processing, FBA/fulfillment, return loss, and VAT costs, view your real-time profit waterfall, solve for a 30% net margin target price, and export SKU comparisons to CSV.

### Key Features
- **6 Built-In Marketplace Fee Presets**
  - **Amazon US (FBA)**: 15% referral fee ($0.30 minimum), FBA size-tier & weight-based pick/pack fees, and 80% referral credit on returns.
  - **Shopify (Shopify Payments)**: 0% platform transaction fee + 2.9% + $0.30 card processing.
  - **Etsy Standard**: 6.5% transaction fee + $0.20 listing fee + 3.0% + $0.25 Etsy Payments processing.
  - **Etsy + Offsite Ads (15%)**: Includes the 15% Offsite Ads fee (capped at $100/order) on top of standard Etsy fees.
  - **TikTok Shop US**: 6.0% standard US marketplace referral commission.
  - **Shopee Mall**: 6.0% Mall commission + 2.0% transaction/payment fee.
- **Auto-Detect Active Product Listings**: Reads structured JSON-LD (`Product`), OpenGraph/Meta price tags, and Amazon/Etsy/Shopify/TikTok/Shopee DOM pricing non-intrusively via `activeTab` + `scripting`.
- **Break-Even ROAS, Max CPA & 30% Target Price Solver**: Instantly see the maximum CPA you can afford before losing money, minimum break-even ROAS, ROI on COGS, and one-click target pricing for 30% net margin.
- **Optional Floating Page Badge**: Toggle a clean Shadow-DOM Margin Live badge directly on the product page that updates as you adjust COGS or Ad CPA.
- **SKU Comparison & 1-Click CSV Export**: Save products to `chrome.storage.local` to compare margins side-by-side and export clean RFC-4180 CSV reports.

## Permissions Rationale
- `activeTab`: Grants temporary read access only to the currently active tab when you click the extension icon to detect listing price and title.
- `scripting`: Injects the lightweight read-only page extractor (`content.js`) on demand when opening the popup or toggling the optional floating badge—requiring **zero** broad `<all_urls>` host permissions.
- `storage`: Persists your saved SKU comparisons and last entered cost assumptions locally in your browser (`chrome.storage.local`).

## Local Development & Verification

```bash
# Run automated unit tests (Node 20+ native test runner)
node --test tests/calculator.test.mjs
```

### Load Unpacked in Chrome
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select this folder (`ecom-margin-fee-calculator`).
3. Visit any Amazon, Etsy, Shopify, TikTok Shop, or Shopee product listing and click the extension icon.
