# Email DMARC & Phishing Inspector (Chrome Extension MV3)

A zero-dependency, commercial-grade **Chrome Manifest V3** security extension for SOC analysts, IT administrators, MSPs, and security-conscious users. Audit any domain's email authentication posture live via **Google Public DNS-over-HTTPS (`dns.google`)** and inspect raw `.eml` / Gmail "Show original" headers and live webmail links for spoofing and phishing indicators.

## Key Capabilities

### 1. Live Domain Security Audit (`dns.google` DoH + RDAP)
- **Zero-server DoH Queries**: Queries `MX`, `TXT` (SPF), `_dmarc` TXT (including RFC 7489 organizational domain fallback), and `CAA` records directly from `https://dns.google/resolve`.
- **Best-Effort Domain Age & Registrar Enrichment**: Queries `https://rdap.org/domain/*` to flag newly registered domains alongside DNS posture.
- **Email Provider Classification**: Identifies `Google Workspace`, `Microsoft 365`, `Proofpoint`, `Mimecast`, `Cloudflare Email`, `Zoho`, `Proton`, `Null MX`, and `Custom` gateways.
- **Deterministic Scoring (`0–100`) & Grade (`A–F`)**:
  - Parses SPF mechanisms, lookup counts (RFC 7208 10-lookup cap), duplicate SPF PermErrors, and terminal qualifiers (`-all`, `~all`, `?all`, unsafe `+all`).
  - Parses DMARC enforcement policies (`p=reject`, `p=quarantine`, `p=none`), percentage (`pct=`), alignment (`adkim`/`aspf`), and reporting URIs (`rua=`).
  - Evaluates CAA certificate issuance restrictions and produces actionable remediation snippets.
- **One-Click Exports**: Download JSON audit payloads or copy formatted Markdown executive summaries.

### 2. Raw Email Header & Phishing Forensics
- **RFC 5322 Header Unfolding & Decoding**: Parses folded headers and RFC 2047 encoded display names/subjects (`=?UTF-8?B?...?=` and `=?UTF-8?Q?...?=`).
- **Spoofing Detection**:
  - `From` vs. `Reply-To` organizational domain mismatch (multi-part suffix aware, e.g., `.co.uk`, `.com.au`).
  - `From` vs. `Return-Path` envelope alignment checks.
  - Display-name spoofing (embedded email impersonation, brand impersonation, and mixed Latin/Cyrillic/Greek homoglyphs).
  - Punycode (`xn--`) and non-ASCII IDN domain detection across headers.
  - `Authentication-Results` & `ARC-Authentication-Results` breakdown (`SPF`, `DKIM`, `DMARC`, alignment).
- **Chronological `Received` Hop Timeline**: Reverses raw `Received` headers into origin-to-inbox delivery hops with IPv4/IPv6 extraction, TLS indicators, and hop-by-hop latency calculations.
- **Suspicious Link & Homograph Scanner**: Extracts URLs from HTML anchors, Markdown, raw text, and live webmail DOM (`mail.google.com`, `outlook.live.com`, `outlook.office.com`, or any webpage) to flag:
  - Literal IP URLs (`ip_url`)
  - Punycode / IDN homographs (`punycode_idn`)
  - Mismatched anchor text domains (`mismatched_anchor`)
  - URL shorteners (`url_shortener`)
  - `@` userinfo authority tricks (`userinfo_at_trick`)
  - Lookalike brand domains (`lookalike_brand_domain`)
  - Credential-harvesting paths and dangerous executable extensions (`credential_harvest_path`)

## Project Structure

```text
email-dmarc-phishing-inspector/
├── manifest.json           # Chrome Manifest V3 configuration
├── popup.html              # Dual-tab inspector popup UI
├── popup.css               # Midnight navy & cyber-mint dark theme
├── popup.js                # MV3 ES module UI controller
├── content.js              # Safe read-only Gmail, Outlook Web & page extractor
├── src/
│   └── inspector.mjs       # Pure deterministic analysis & DoH engine
├── tests/
│   └── inspector.test.mjs  # Automated Node.js test suite (unit + live DoH)
├── icons/                  # Extension icons (16, 48, 128)
├── README.md
└── PRIVACY.md
```

## Permissions Rationale

- `activeTab` & `scripting`: Used strictly when the user opens the popup to read the active tab's hostname and extract visible links/sender metadata from the open page or webmail view (`content.js`). Never bypasses authentication walls.
- `storage`: Persists the user's recent audited domain chips locally in `chrome.storage.local`.
- `https://dns.google/*` & `https://rdap.org/*`: Used solely for live public DNS-over-HTTPS (`MX`, `TXT`, `_dmarc`, `CAA`) and public RDAP domain registration lookups.

## Local Development & Automated Verification

Requires **Node.js 20+** (tested on Node 24) with zero external npm dependencies:

```bash
node --test tests/*.test.mjs
```

Load unpacked in Chrome:
1. Navigate to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `email-dmarc-phishing-inspector` folder.

## Bulk MSP & Portfolio Audits (10,000+ Domains)

Need automated SPF/DMARC/WHOIS grading across thousands of client domains?
- Interactive Bulk Grader: [https://khoaanh10.github.io/domain-security-grader/](https://khoaanh10.github.io/domain-security-grader/)
- Apify MSP Security API: [https://apify.com/murmuring_booth/domain-whois-dns-security](https://apify.com/murmuring_booth/domain-whois-dns-security)
