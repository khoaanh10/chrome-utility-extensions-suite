# Table & Invoice Excel Exporter (Chrome MV3)

**Extract HTML tables, ARIA data grids, and invoice line items into clean `.xlsx` spreadsheets, UTF-8 `.csv`, or Excel/Google Sheets TSV in 1 click — 100% locally in your browser.**

## Key Features

- **Universal Webpage Table Detection**: Automatically discovers native `<table>` elements, ARIA grids (`[role="grid"]`, `[role="table"]`), shadow-DOM tables, and semantic invoice line-item containers.
- **Live Page Highlighting**: Hovering or selecting any table highlights its exact boundaries on the active page with a non-intrusive emerald overlay and row × column badge.
- **True `rowspan` & `colspan` Expansion**: Reconstructs merged multi-row headers and spanned category cells into flat, analysis-ready columns without broken column shifts.
- **Smart Numeric Auto-Cleanup**: Converts US/EU formatted currency (`$1,240.50`, `EUR 1.234,56`, `2 450,75 €`), accounting negatives (`(450.00)`), and percentages (`12.5%`) into native Excel numeric values while protecting dates, invoice IDs, and leading-zero ZIP/SKU codes.
- **Automatic Invoice KPI Summary**: Detects `Invoice #`, `Invoice Date`, `Subtotal`, `Tax`, `Total`, and `Currency`, optionally writing a dedicated **Invoice Summary** sheet inside the `.xlsx` workbook.
- **Zero-Dependency Native `.xlsx` Builder**: Generates genuine OOXML `.xlsx` archives directly in memory with styled frozen headers, auto-sized columns, numeric types (`t="n"`), and XML-escaped inline strings (`t="inlineStr"`).
- **Interactive Paste Sandbox**: Paste raw HTML `<table>` snippets, Excel/Sheets TSV, CSV, or plain invoice text directly inside the popup — ideal for email templates, restricted pages, or quick cleanup.

## Chrome Web Store Permissions Justification

- `activeTab` & `scripting`: Used strictly when you open the popup and scan or highlight tables on the currently active tab. Zero background script injection on pages you do not inspect.
- `storage`: Saves your local formatting preferences (numeric cleanup, header freeze, span expansion).
- `host_permissions`: None (`[]`). Zero external network requests.

## Project Structure

- `manifest.json` — Manifest V3 extension definition
- `src/core.mjs` — Pure ES module parsing, normalization, CSV/TSV & OOXML `.xlsx` ZIP engine
- `content.js` — On-demand DOM inspector & floating highlight overlay
- `popup.html`, `popup.css`, `popup.js` — Dark-mode Pro UI + Paste Sandbox
- `icons/` — `16x16`, `48x48`, and `128x128` PNG icons
- `tests/exporter.test.mjs` — Automated Node (`node --test`) verification suite

## Local Verification

```bash
node --test tests/exporter.test.mjs
```

## Pro Suite

Looking for batch multi-page table exports, PDF invoice OCR, and scheduled automation? Visit the [Chrome Utility Extensions Suite](https://khoaanh10.github.io/chrome-utility-extensions-suite/).
