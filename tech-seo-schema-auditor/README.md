# Tech SEO & JSON-LD Schema Auditor

A Manifest V3 Chrome extension for inspecting on-page Technical SEO health, heading hierarchy, OpenGraph/Twitter metadata, Schema.org JSON-LD structured data, and live HTTP link status directly inside the active browser tab.

## Features

- **Technical SEO Health Score (`0–100`)**: Evaluates `<title>` length (`30–60` optimal), meta description length (`120–160` optimal), `<link rel="canonical">` self-match/mismatch/duplicates, `<meta name="robots">` `noindex` warnings, `<html lang>`, `hreflang` annotations, OpenGraph (`og:*`) and Twitter Card (`twitter:*`) completeness, and image `alt` attribute coverage.
- **Heading Hierarchy Outline**: Builds an indented `H1–H6` tree, verifies single-`<h1>` compliance, flags empty headings, and pinpoints skipped heading levels (such as `H1 -> H3`).
- **JSON-LD Schema.org Inspector & Validator**: Parses every `<script type="application/ld+json">` block (including `@graph`, arrays, and nested `mainEntity`), reports syntax errors cleanly, validates required and recommended properties for `Article`, `Product`, `FAQPage`, `Organization`, `SoftwareApplication`, `WebPage`, and `BreadcrumbList`, and renders an interactive collapsible JSON tree.
- **Live Broken-Link Scanner**: Concurrently verifies discovered `http://` and `https://` links (`concurrency = 5`) using `HEAD` with automatic `GET` fallback (`400`/`403`/`405`/`501`/network errors) and timeout controls, classifying `2xx` OK, `3xx` Redirect, and `4xx`/`5xx`/Error Broken.
- **JSON & CSV Export**: Downloads complete audit snapshots, Schema.org validation nodes, and link scan results in formatted JSON or RFC-4180 CSV.

## Architecture

```text
tech-seo-schema-auditor/
├── manifest.json          # Chrome Extension Manifest V3 configuration
├── content.js             # Self-contained DOM snapshot extractor
├── popup.html             # Tabbed inspector interface
├── popup.css              # Dark obsidian & emerald/violet theme
├── popup.js               # MV3 ES module UI controller & storage cache
├── src/
│   ├── auditor.mjs        # Pure SEO analyzer, link checker & JSON/CSV exporter
│   └── schema-specs.mjs   # Schema.org ruleset & recursive @type extractor
├── icons/                 # 16x16, 48x48, 128x128 PNG extension icons
├── tests/
│   └── auditor.test.mjs   # Automated Node.js unit test suite (node --test)
├── README.md
└── PRIVACY.md
```

## Permissions Rationale

- `activeTab` & `scripting`: Reads the active tab's DOM (`title`, meta tags, headings, images, JSON-LD scripts, and links) only when you open the popup or trigger a re-scan.
- `storage`: Caches recent per-URL audit summaries and link-check results locally in `chrome.storage.local` (bounded to the most recent 8 URLs).
- `host_permissions` (`https://*/*`, `http://*/*`): Required for on-demand live `HEAD`/`GET` status verification of external and internal links when you click **Scan Live Links**.

## Development & Verification

1. Load unpacked in Chrome (`chrome://extensions` -> Enable **Developer mode** -> **Load unpacked** -> select `tech-seo-schema-auditor`).
2. Run the automated test suite (Node.js 20+):

```bash
node --test tests/*.test.mjs
```
