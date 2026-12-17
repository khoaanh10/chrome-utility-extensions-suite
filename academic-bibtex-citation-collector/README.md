# Academic BibTeX & DOI Collector

A Manifest V3 Chrome extension for researchers, graduate students, and engineers to capture academic paper identifiers in one click and export deterministic **BibTeX**, **APA 7th**, **IEEE**, and **CSV** bibliographies.

## Features

- **Automatic Page Detection**: Scans active research tabs across ArXiv (including PDF views), Nature, IEEE Xplore, ACM Digital Library, PubMed, Google Scholar, ScienceDirect, bioRxiv, and other Highwire-enabled journals for `citation_*` meta tags, DOIs, ArXiv IDs, and PubMed IDs.
- **Manual Identifier Lookup**: Resolve any DOI (`10.1038/s41586-021-03819-2`), `doi:` URI, DataCite ArXiv DOI (`10.48550/arXiv.1706.03762`), or ArXiv ID/URL (`1706.03762`) directly from the popup.
- **Live Authoritative Metadata**: Queries the Crossref REST API (`https://api.crossref.org/works/`) and ArXiv Atom API (`https://export.arxiv.org/api/query`), with deterministic fallback to Highwire `citation_*` meta tags when offline or when a page provides local metadata only.
- **Deterministic Citation Formatting**:
  - **BibTeX**: `@article`, `@inproceedings`, and `@misc` entries with clean `AuthorLastNameYearKeyword` keys, single-pass LaTeX escaping (`&`, `%`, `_`, `#`, `$`), and en-dash page ranges (`583--589`).
  - **APA 7th Edition**: Handles 1, 2, 3–20, and 21+ author ellipsis formatting rules.
  - **IEEE Style**: Formats author initials, quoted titles, conference/journal metadata, and `et al.` for >6 authors.
- **Reading List & Batch Export**: Save papers locally in `chrome.storage.local`, preview or copy any saved entry, and batch-export your entire reading list to a collision-free `.bib` file or RFC 4180 `.csv` spreadsheet.

## Project Structure

```text
academic-bibtex-citation-collector/
├── manifest.json          # Chrome Extension Manifest V3 definition
├── popup.html             # Researcher popup UI
├── popup.css              # Dark obsidian & indigo/coral styling
├── popup.js               # ES module popup controller & storage logic
├── content.js             # Self-contained DOM scanner for academic tabs
├── src/
│   └── citation.mjs       # Zero-dependency metadata resolver & citation formatter
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── tests/
│   └── citation.test.mjs  # Node.js built-in test runner suite (unit + live API)
├── PRIVACY.md
└── README.md
```

## Loading Unpacked in Chrome

1. Open `chrome://extensions` in Google Chrome or Chromium.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select this directory (`academic-bibtex-citation-collector`).
4. Open any research paper (for example `https://arxiv.org/abs/1706.03762` or a Nature/PubMed article) and click the **Academic BibTeX & DOI Collector** toolbar icon.

## Running Automated Tests

Requires Node.js 18+ (tested on Node v24.15.0) with zero external npm dependencies:

```bash
node --test tests/citation.test.mjs
```

The suite covers identifier extraction/sanitization, Highwire meta tag parsing, LaTeX escaping, BibTeX/APA 7th/IEEE formatting, `.bib` key deduplication, RFC 4180 `.csv` export, offline fallback resolution, and live network requests against `api.crossref.org` and `export.arxiv.org`.
