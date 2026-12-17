# Privacy Policy — Academic BibTeX & DOI Collector

**Effective Date:** December 17, 2026

Academic BibTeX & DOI Collector is built with strict data minimization. Your browsing history, full page contents, and saved bibliographies never leave your device unless you explicitly look up an academic identifier against public scholarly metadata APIs.

## 1. Data Accessed & Stored Locally

- **Active Tab Inspection (`activeTab`, `scripting`, academic site `content_scripts`)**: When you open the extension popup or visit supported scholarly domains (`arxiv.org`, `nature.com`, `ieeexplore.ieee.org`, `dl.acm.org`, `pubmed.ncbi.nlm.nih.gov`, `scholar.google.com`, `sciencedirect.com`, `biorxiv.org`), `content.js` reads only the current tab's URL, `<meta>` citation tags, scholarly links, and visible identifier snippets to extract DOIs, ArXiv IDs, PubMed IDs, and Highwire metadata.
- **Reading List Storage (`storage`)**: Papers you explicitly save to your Reading List are stored strictly on your local device using `chrome.storage.local`. No remote database, telemetry server, or cloud sync is used.

## 2. External Network Requests

The extension communicates exclusively with two public academic metadata APIs when resolving a detected or manually entered identifier:

- **Crossref REST API (`https://api.crossref.org/*`)**: Receives only the sanitized DOI string (for example `10.1038/s41586-021-03819-2`) to retrieve bibliographic metadata.
- **ArXiv Export API (`https://export.arxiv.org/*`)**: Receives only the normalized ArXiv ID (for example `1706.03762`) to retrieve Atom XML bibliographic metadata.

No cookies, authentication tokens, analytics identifiers, or unrelated page content are transmitted to Crossref, ArXiv, or any third party.

## 3. Data Retention & Deletion

Saved papers remain in your browser's local storage until you remove individual entries or click **Clear Reading List** inside the popup (or uninstall the extension).

## 4. Third-Party Sharing & Monetization

Academic BibTeX & DOI Collector contains **no advertising SDKs, no user tracking, no analytics, and no sale or transfer of user data** to third parties.
