# Privacy Policy — Tech SEO & JSON-LD Schema Auditor

Effective Date: 2026-12-17

Tech SEO & JSON-LD Schema Auditor runs entirely locally inside your browser.

## Data Collection & Processing

- **No Analytics or Telemetry**: This extension does not collect, track, transmit, or sell browsing history, page contents, audit reports, or personal information to any developer-operated server or third-party analytics service.
- **Local DOM Inspection**: Page metadata, headings, image attributes, JSON-LD structured data, and anchor URLs are read locally in memory only when inspecting the active tab.
- **Local Storage**: The extension stores recent audit summaries and link-check results locally via `chrome.storage.local` (up to the 8 most recently audited URLs) solely to preserve state across popup reopenings. You can clear this data at any time by clearing extension storage or removing the extension.
- **On-Demand Link Verification**: Network requests (`HEAD` and fallback `GET`) are sent directly from your browser to the URLs present on the inspected page **only** when you explicitly click **Scan Live Links**. No link URLs are routed through external proxy servers.
- **Exports**: JSON and CSV reports are generated locally in the browser and saved directly to your device.
