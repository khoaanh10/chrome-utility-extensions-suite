# Privacy Policy — E-Com Margin, Fee & ROAS Calculator

**Effective Date:** December 17, 2026

## Overview
**E-Com Margin, Fee & ROAS Calculator** is a client-side browser utility. All profit calculations, page metadata extraction, SKU comparisons, and CSV exports happen **100% locally inside your browser**.

## Data Collection & Storage
- **No Remote Transmission:** This extension does **not** transmit, sell, log, or upload your browsing history, product URLs, pricing, COGS, ad spend, or saved SKU analyses to any external server or third-party analytics service.
- **Local Storage Only:** Saved SKU records and your most recent cost inputs are stored exclusively on your device via Chrome's `chrome.storage.local` API. You can clear all stored entries at any time directly inside the extension popup using the **Clear** button.
- **On-Demand Page Access (`activeTab` & `scripting`):** The extension holds zero persistent `host_permissions`. It inspects product metadata (such as listing title, price, and currency) on the active tab only when you open the extension popup or toggle the optional floating Margin Badge.
- **CSV Exports:** Exporting saved SKUs generates a local `.csv` file directly from in-memory browser data using a local Blob download.

## Changes to This Policy
If future versions introduce optional cloud sync or external features, this privacy policy and the extension's Chrome Web Store disclosures will be updated prior to release.
