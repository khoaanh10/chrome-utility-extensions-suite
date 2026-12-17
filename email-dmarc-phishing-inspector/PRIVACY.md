# Privacy Policy — Email DMARC & Phishing Inspector

**Last Updated:** December 17, 2026

Email DMARC & Phishing Inspector is designed with a **local-first, zero-telemetry** privacy architecture.

## 1. Data Processed Locally (Never Transmitted Externally)
- **Email Headers, Bodies & Subjects:** All raw `.eml` text, pasted email headers, `Received` hops, and visible Gmail/Outlook metadata inspected in the **Header & Link Forensics** tab are parsed **100% locally in-memory** inside your browser. No email content, sender/recipient addresses, subjects, or message bodies are ever transmitted to any external server.
- **Page Hyperlinks:** Hyperlinks extracted from an active tab or webmail reading pane are analyzed locally using deterministic JavaScript rules inside the extension popup.
- **Recent Domain History:** The list of recently audited domains is stored strictly on your device using `chrome.storage.local` and can be cleared at any time by clearing extension data.

## 2. Network Requests Made by the Extension
When you audit a domain in the **Live Domain Audit** tab, the extension sends only the **domain name** (for example, `stripe.com`) to:
1. **Google Public DNS-over-HTTPS (`https://dns.google/resolve`)** — to retrieve public `MX`, `TXT` (SPF), `_dmarc` `TXT`, and `CAA` DNS records.
2. **RDAP (`https://rdap.org/domain/*`)** — to retrieve public domain registration age and registrar metadata.

No cookies, authentication credentials, browsing history, or user identifiers are attached to these requests.

## 3. Data Collection, Analytics & Third-Party Sharing
- **Zero Analytics or Telemetry:** The extension contains no tracking scripts, analytics SDKs, advertising identifiers, or remote code execution.
- **No Data Sales or Sharing:** We do not collect, store, sell, or share any personal data.

## 4. Permissions Usage
- `activeTab` & `scripting`: Invoked only on user interaction when opening the popup or clicking **Rescan Tab**, strictly to read the current domain and visible page/webmail links without modifying page behavior or bypassing logins.
- `storage`: Stores recent domain quick-chips locally in `chrome.storage.local`.
