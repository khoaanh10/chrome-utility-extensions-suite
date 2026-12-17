/**
 * Core deterministic Email Header, Link Phishing, and DNS-over-HTTPS Security Analyzer.
 * Zero external dependencies; runs identically in Chrome Extension MV3 (ES modules) and Node.js.
 */

const MULTI_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'me.uk', 'ac.uk', 'gov.uk', 'ltd.uk', 'plc.uk', 'net.uk',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'gr.jp',
  'com.br', 'org.br', 'net.br', 'gov.br',
  'com.mx', 'org.mx', 'gob.mx',
  'co.in', 'net.in', 'org.in', 'ac.in', 'gov.in',
  'co.nz', 'org.nz', 'net.nz', 'govt.nz',
  'com.sg', 'org.sg', 'edu.sg', 'gov.sg',
  'com.hk', 'org.hk', 'edu.hk', 'gov.hk',
  'com.tw', 'org.tw', 'net.tw', 'gov.tw',
  'com.vn', 'net.vn', 'org.vn', 'edu.vn', 'gov.vn',
  'co.kr', 'or.kr', 'ne.kr', 'go.kr',
  'co.za', 'org.za', 'gov.za',
  'com.cn', 'org.cn', 'net.cn', 'gov.cn',
  'com.tr', 'org.tr', 'gov.tr',
  'com.pl', 'com.ar', 'com.co', 'co.id', 'co.th',
  'com.my', 'com.ph', 'com.sa', 'com.eg', 'com.ng', 'co.ke'
]);

const URL_SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly',
  'rb.gy', 'cutt.ly', 'shorturl.at', 'tiny.cc', 'rebrand.ly', 's.id', 'v.gd',
  'bl.ink', 'lnkd.in', 'clk.im', 'tr.im', 'urlz.fr', 'short.io', 'x.co',
  'soo.gd', 'clicky.me', 'adf.ly', 'mcaf.ee', 'su.pr', 'fb.me', 'aka.ms'
]);

const BRAND_DOMAINS = [
  { name: 'PayPal', tokens: ['paypal', 'paypa1'], domains: ['paypal.com', 'paypal.me', 'paypalobjects.com'] },
  { name: 'Stripe', tokens: ['stripe', 'str1pe'], domains: ['stripe.com', 'stripecdn.com'] },
  { name: 'Microsoft', tokens: ['microsoft', 'micros0ft', 'office365', 'onedrive', 'sharepoint'], domains: ['microsoft.com', 'office.com', 'office365.com', 'outlook.com', 'live.com', 'hotmail.com', 'microsoftonline.com', 'sharepoint.com', 'aka.ms'] },
  { name: 'Apple', tokens: ['apple', 'app1e', 'icloud'], domains: ['apple.com', 'icloud.com', 'me.com'] },
  { name: 'Google', tokens: ['google', 'g00gle', 'gmail'], domains: ['google.com', 'gmail.com', 'googlemail.com', 'youtube.com', 'accounts.google.com'] },
  { name: 'Amazon', tokens: ['amazon', 'amaz0n', 'aws'], domains: ['amazon.com', 'amazon.co.uk', 'amazon.de', 'amazon.ca', 'amazon.co.jp', 'amazonses.com'] },
  { name: 'DocuSign', tokens: ['docusign'], domains: ['docusign.com', 'docusign.net'] },
  { name: 'Chase', tokens: ['chase', 'jpmorgan'], domains: ['chase.com', 'jpmorgan.com', 'jpmorganchase.com'] },
  { name: 'Bank of America', tokens: ['bankofamerica', 'bank of america'], domains: ['bankofamerica.com', 'bofa.com'] },
  { name: 'Wells Fargo', tokens: ['wellsfargo', 'wells fargo'], domains: ['wellsfargo.com'] },
  { name: 'Citibank', tokens: ['citibank', 'citi'], domains: ['citi.com', 'citibank.com'] },
  { name: 'FedEx', tokens: ['fedex'], domains: ['fedex.com'] },
  { name: 'DHL', tokens: ['dhl'], domains: ['dhl.com'] },
  { name: 'UPS', tokens: ['ups'], domains: ['ups.com'] },
  { name: 'USPS', tokens: ['usps'], domains: ['usps.com'] },
  { name: 'Netflix', tokens: ['netflix', 'netf1ix'], domains: ['netflix.com'] },
  { name: 'Coinbase', tokens: ['coinbase'], domains: ['coinbase.com'] },
  { name: 'Binance', tokens: ['binance'], domains: ['binance.com', 'binance.us'] },
  { name: 'LinkedIn', tokens: ['linkedin'], domains: ['linkedin.com', 'lnkd.in'] },
  { name: 'Dropbox', tokens: ['dropbox'], domains: ['dropbox.com'] },
  { name: 'Adobe', tokens: ['adobe'], domains: ['adobe.com'] },
  { name: 'Slack', tokens: ['slack'], domains: ['slack.com'] },
  { name: 'Zoom', tokens: ['zoom'], domains: ['zoom.us', 'zoom.com'] },
  { name: 'GitHub', tokens: ['github'], domains: ['github.com', 'githubusercontent.com'] }
];

const KNOWN_ESP_RELAY_DOMAINS = new Set([
  'sendgrid.net', 'amazonses.com', 'mailgun.org', 'mailgun.net', 'rsgsv.net',
  'mcsv.net', 'mcdlv.net', 'mandrillapp.com', 'postmarkapp.com', 'mtasv.net',
  'hubspotemail.net', 'salesforce.com', 'exacttarget.com', 'bounces.google.com',
  'protection.outlook.com', 'sparkpostmail.com', 'constantcontact.com', 'klaviyomail.com'
]);

const CREDENTIAL_HARVEST_REGEX = /(?:^|[/?&._-])(login|signin|sign-in|log-in|verify|verification|confirm|password|reset|credential|oauth|sso|webscr|billing|suspend|suspended|locked|unlock|wallet|seed|recovery|2fa|mfa|update-account|security-check|auth)(?:[/?&._-]|$)/i;
const DANGEROUS_EXT_REGEX = /\.(?:exe|scr|bat|cmd|ps1|vbs|iso|img|hta|msi)(?:\?|$)/i;

/**
 * Checks whether a host string is an IPv4, integer/hex IP, or bracketed IPv6 literal.
 * @param {string} host
 * @returns {boolean}
 */
export function isIpLiteral(host) {
  if (!host) return false;
  const h = host.trim().toLowerCase();
  if (/^\[[0-9a-f:]+\]$/.test(h) || /^[0-9a-f:]+:[0-9a-f:]+$/.test(h)) {
    return true;
  }
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    return ipv4Match.slice(1).every((oct) => Number(oct) <= 255);
  }
  if (/^(0x[0-9a-f]+|\d{7,10})$/.test(h)) {
    return true;
  }
  return false;
}

/**
 * Normalizes a domain or URL input into a clean lowercase hostname.
 * @param {string} input
 * @returns {string}
 */
export function normalizeDomain(input) {
  if (typeof input !== 'string') return '';
  let value = input.trim().toLowerCase();
  if (!value) return '';

  if (value.includes('@') && !value.includes('://')) {
    value = value.split('@').pop() || '';
  }
  value = value.replace(/^mailto:/i, '');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      value = new URL(value).hostname.toLowerCase();
    } catch {
      value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0];
    }
  } else {
    value = value.split(/[/?#]/)[0];
  }

  value = value.replace(/:\d+$/, '').replace(/^\.+|\.+$/g, '').replace(/[<>]/g, '');
  return value;
}

/**
 * Validates that a normalized string looks like a queryable DNS domain name.
 * @param {string} domain
 * @returns {boolean}
 */
export function isValidDomainName(domain) {
  if (!domain || domain.length > 253 || isIpLiteral(domain)) return false;
  if (!domain.includes('.')) return false;
  const labels = domain.split('.');
  return labels.every(
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[a-z0-9_-]+$/i.test(label) &&
      !label.startsWith('-') &&
      !label.endsWith('-')
  );
}

/**
 * Extracts the organizational / registrable domain (eTLD+1) accounting for common multi-part suffixes.
 * @param {string} hostname
 * @returns {string}
 */
export function getRegistrableDomain(hostname) {
  const clean = normalizeDomain(hostname);
  if (!clean || isIpLiteral(clean)) return clean;
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

/**
 * Checks whether a domain matches an official brand domain or subdomain of it.
 * @param {string} domain
 * @param {string[]} officialDomains
 * @returns {boolean}
 */
function matchesOfficialDomain(domain, officialDomains) {
  const clean = normalizeDomain(domain);
  if (!clean) return false;
  return officialDomains.some((official) => clean === official || clean.endsWith(`.${official}`));
}

/**
 * Decodes RFC 2047 encoded words (=?charset?B|Q?...?=) used in email Display Names and Subjects.
 * @param {string} text
 * @returns {string}
 */
export function decodeRfc2047(text) {
  if (!text || typeof text !== 'string') return '';
  // Collapse whitespace strictly between adjacent RFC 2047 encoded words
  const collapsed = text.replace(/(\?=)\s+(=\?)/g, '$1$2');
  return collapsed.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (match, charset, encoding, payload) => {
    try {
      const upperEnc = encoding.toUpperCase();
      let bytes;
      if (upperEnc === 'B') {
        const binary = atob(payload.trim());
        bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      } else {
        const qp = payload.replace(/_/g, ' ');
        const out = [];
        for (let i = 0; i < qp.length; i += 1) {
          if (qp[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(qp.slice(i + 1, i + 3))) {
            out.push(parseInt(qp.slice(i + 1, i + 3), 16));
            i += 2;
          } else {
            out.push(qp.charCodeAt(i) & 0xff);
          }
        }
        bytes = new Uint8Array(out);
      }
      const normCharset = charset.trim().toLowerCase();
      try {
        return new TextDecoder(normCharset).decode(bytes);
      } catch {
        return new TextDecoder('utf-8').decode(bytes);
      }
    } catch {
      return match;
    }
  });
}

/**
 * Checks whether a string mixes Latin with Cyrillic or Greek scripts (homoglyph spoofing).
 * @param {string} value
 * @returns {boolean}
 */
function hasMixedConfusableScript(value) {
  if (!value) return false;
  const hasLatin = /[A-Za-z]/.test(value);
  const hasCyrillic = /[\u0400-\u04FF]/.test(value);
  const hasGreek = /[\u0370-\u03FF]/.test(value);
  return hasLatin && (hasCyrillic || hasGreek);
}

/**
 * Checks whether a domain uses punycode (xn--) or non-ASCII IDN characters.
 * @param {string} domain
 * @returns {boolean}
 */
function isPunycodeOrIdn(domain) {
  if (!domain) return false;
  return /(?:^|\.)xn--/i.test(domain) || /[^\x00-\x7F]/.test(domain);
}

/**
 * Splits a comma-separated email address header respecting quoted display names.
 * @param {string} raw
 * @returns {string[]}
 */
function splitAddressList(raw) {
  if (!raw) return [];
  const parts = [];
  let current = '';
  let inQuotes = false;
  let angleDepth = 0;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '"' && raw[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '<') {
      angleDepth += 1;
      current += ch;
    } else if (!inQuotes && ch === '>') {
      angleDepth = Math.max(0, angleDepth - 1);
      current += ch;
    } else if (!inQuotes && angleDepth === 0 && ch === ',') {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Parses a single RFC 5322 address field such as `"Display Name" <user@domain.org>`.
 * @param {string} raw
 * @returns {object|null}
 */
function parseSingleAddress(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const decoded = decodeRfc2047(raw.trim());
  if (decoded === '<>') {
    return {
      raw: raw.trim(),
      displayName: '',
      address: '<>',
      localPart: '',
      domain: '',
      registrableDomain: '',
      isPunycode: false,
      isNullReversePath: true
    };
  }

  let displayName = '';
  let address = '';

  const angleMatch = decoded.match(/^(.*?)<([^<>@\s]+@[^<>@\s]+)>\s*$/);
  if (angleMatch) {
    displayName = angleMatch[1].trim().replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"').trim();
    address = angleMatch[2].trim().toLowerCase();
  } else {
    const bareMatch = decoded.match(/([^\s<>,"']+@[^\s<>,"']+)/);
    if (bareMatch) {
      address = bareMatch[1].trim().toLowerCase();
      displayName = decoded
        .replace(bareMatch[0], '')
        .replace(/[<>()"]/g, '')
        .trim();
    }
  }

  const atIdx = address.lastIndexOf('@');
  const localPart = atIdx > 0 ? address.slice(0, atIdx) : '';
  const domain = atIdx > 0 ? normalizeDomain(address.slice(atIdx + 1)) : '';

  return {
    raw: raw.trim(),
    displayName,
    address,
    localPart,
    domain,
    registrableDomain: getRegistrableDomain(domain),
    isPunycode: isPunycodeOrIdn(domain),
    isNullReversePath: false
  };
}

/**
 * Parses a Received header into structured hop details.
 * @param {string} raw
 * @returns {object}
 */
function parseReceivedHop(raw) {
  const fromMatch = raw.match(/\bfrom\s+([^\s(;]+)/i);
  const byMatch = raw.match(/\bby\s+([^\s(;]+)/i);
  const withMatch = raw.match(/\bwith\s+([A-Za-z0-9_-]+)/i);

  // Extract IPv4 or IPv6 inside brackets (e.g. [209.85.220.41] or [IPv6:2001:...])
  const bracketMatches = [...raw.matchAll(/\[(?:IPv6:)?([0-9a-fA-F.:]+)\]/gi)];
  const ips = bracketMatches
    .map((m) => m[1])
    .filter((ip) => /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) || ip.includes(':'));

  const semiIdx = raw.lastIndexOf(';');
  let timestampRaw = '';
  let timestampIso = null;
  let timestampMs = null;

  if (semiIdx !== -1) {
    timestampRaw = raw.slice(semiIdx + 1).trim();
    const cleanedDate = timestampRaw.replace(/\s+\([A-Za-z0-9_+-]+\)\s*$/, '').trim();
    const parsedMs = Date.parse(cleanedDate);
    if (!Number.isNaN(parsedMs)) {
      timestampMs = parsedMs;
      timestampIso = new Date(parsedMs).toISOString();
    }
  }

  return {
    fromHost: fromMatch ? normalizeDomain(fromMatch[1]) : '',
    fromIp: ips[0] || '',
    byHost: byMatch ? normalizeDomain(byMatch[1]) : '',
    protocol: withMatch ? withMatch[1].toUpperCase() : '',
    tls: /\b(?:ESMTPS|SMTPS|TLS|TLSv1|version=TLS)/i.test(raw),
    timestampRaw,
    timestampIso,
    timestampMs,
    delaySeconds: null,
    raw
  };
}

/**
 * Parses Authentication-Results, ARC-Authentication-Results, Received-SPF, and DKIM-Signature headers.
 * @param {Map<string, string[]>} headerMap
 * @returns {object}
 */
function parseAuthHeaders(headerMap) {
  const authResults = [
    ...(headerMap.get('authentication-results') || []),
    ...(headerMap.get('arc-authentication-results') || [])
  ];
  const receivedSpf = headerMap.get('received-spf') || [];
  const dkimSigs = headerMap.get('dkim-signature') || [];

  const result = {
    spf: { status: 'unknown', smtpMailFrom: '', details: '' },
    dkim: { status: 'unknown', domains: [], selectors: [], clauses: [], details: '' },
    dmarc: { status: 'unknown', policy: '', headerFrom: '', details: '' },
    rawCount: authResults.length
  };

  for (const header of authResults) {
    // Split on semicolons into individual auth method statements
    const segments = header.split(';').map((s) => s.trim()).filter(Boolean);
    for (const seg of segments) {
      const spfMatch = seg.match(/^spf=(pass|fail|softfail|neutral|none|temperror|permerror)\b/i);
      if (spfMatch && result.spf.status === 'unknown') {
        result.spf.status = spfMatch[1].toLowerCase();
        result.spf.details = seg;
        const mailFromMatch = seg.match(/smtp\.mailfrom=([^\s;]+)/i);
        if (mailFromMatch) {
          result.spf.smtpMailFrom = mailFromMatch[1].replace(/^<|>$/g, '');
        }
      }

      const dkimMatch = seg.match(/^dkim=(pass|fail|neutral|policy|temperror|permerror|none)\b/i);
      if (dkimMatch) {
        const status = dkimMatch[1].toLowerCase();
        const domainMatch = seg.match(/header\.d=([^\s;]+)/i);
        const selectorMatch = seg.match(/header\.s=([^\s;]+)/i);
        const domain = domainMatch ? normalizeDomain(domainMatch[1]) : '';
        const selector = selectorMatch ? selectorMatch[1].trim() : '';
        if (domain && !result.dkim.domains.includes(domain)) result.dkim.domains.push(domain);
        if (selector && !result.dkim.selectors.includes(selector)) result.dkim.selectors.push(selector);
        result.dkim.clauses.push({ status, domain, selector, raw: seg });
      }

      const dmarcMatch = seg.match(/^dmarc=(pass|fail|bestguesspass|none|temperror|permerror)\b/i);
      if (dmarcMatch && result.dmarc.status === 'unknown') {
        result.dmarc.status = dmarcMatch[1].toLowerCase();
        result.dmarc.details = seg;
        const policyMatch = seg.match(/\bp=([a-z]+)/i) || seg.match(/action=([a-z]+)/i);
        const fromMatch = seg.match(/header\.from=([^\s;]+)/i);
        if (policyMatch) result.dmarc.policy = policyMatch[1].toLowerCase();
        if (fromMatch) result.dmarc.headerFrom = normalizeDomain(fromMatch[1]);
      }
    }
  }

  // Determine overall DKIM status across clauses (pass wins if any aligned or valid pass exists, unless none passed)
  if (result.dkim.clauses.length > 0) {
    const statuses = result.dkim.clauses.map((c) => c.status);
    if (statuses.includes('pass')) {
      result.dkim.status = 'pass';
    } else if (statuses.includes('fail')) {
      result.dkim.status = 'fail';
    } else {
      result.dkim.status = statuses[0];
    }
    result.dkim.details = result.dkim.clauses.map((c) => c.raw).join('; ');
  }

  // Fallback to Received-SPF if Authentication-Results lacked SPF
  if (result.spf.status === 'unknown' && receivedSpf.length > 0) {
    const m = receivedSpf[0].match(/^(pass|fail|softfail|neutral|none|temperror|permerror)\b/i);
    if (m) {
      result.spf.status = m[1].toLowerCase();
      result.spf.details = receivedSpf[0];
    }
  }

  // Extract DKIM-Signature d= and s= tags if not already captured
  for (const sig of dkimSigs) {
    const dMatch = sig.match(/(?:^|[;\s])d=([^;\s]+)/i);
    const sMatch = sig.match(/(?:^|[;\s])s=([^;\s]+)/i);
    if (dMatch) {
      const dom = normalizeDomain(dMatch[1]);
      if (dom && !result.dkim.domains.includes(dom)) result.dkim.domains.push(dom);
    }
    if (sMatch) {
      const sel = sMatch[1].trim();
      if (sel && !result.dkim.selectors.includes(sel)) result.dkim.selectors.push(sel);
    }
  }

  return result;
}

/**
 * Checks display name against embedded email spoofing, brand impersonation, or mixed scripts.
 * @param {object|null} fromAddr
 * @returns {{ spoofed: boolean, reasons: string[], impersonatedBrand: string|null }}
 */
function detectDisplayNameSpoofing(fromAddr) {
  if (!fromAddr || !fromAddr.displayName) {
    return { spoofed: false, reasons: [], impersonatedBrand: null };
  }

  const reasons = [];
  let impersonatedBrand = null;
  const displayName = fromAddr.displayName;
  const fromRegDomain = fromAddr.registrableDomain;

  // 1. Embedded email address inside display name (e.g., "billing@stripe.com <attacker@evil.invalid>")
  const embeddedEmailMatch = displayName.match(/([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i);
  if (embeddedEmailMatch) {
    const embeddedDomain = normalizeDomain(embeddedEmailMatch[1]);
    const embeddedReg = getRegistrableDomain(embeddedDomain);
    if (embeddedReg && fromRegDomain && embeddedReg !== fromRegDomain) {
      reasons.push(`Display name impersonates email "${embeddedEmailMatch[1]}" while actual sender is "${fromAddr.domain}".`);
    }
  }

  // 2. Mixed Latin + Cyrillic/Greek script homoglyphs
  if (hasMixedConfusableScript(displayName)) {
    reasons.push('Display name mixes Latin and Cyrillic/Greek homoglyph characters.');
  }

  // 3. Brand keyword impersonation with non-official sender domain
  const lowerName = displayName.toLowerCase().normalize('NFKD');
  for (const brand of BRAND_DOMAINS) {
    const tokenMatched = brand.tokens.some((tok) => {
      const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(lowerName);
    });
    if (tokenMatched && fromAddr.domain && !matchesOfficialDomain(fromAddr.domain, brand.domains)) {
      impersonatedBrand = brand.name;
      reasons.push(`Display name references "${brand.name}" but sender domain "${fromAddr.domain}" is not an official ${brand.name} domain.`);
      break;
    }
  }

  return {
    spoofed: reasons.length > 0,
    reasons,
    impersonatedBrand
  };
}

/**
 * Parses raw RFC 5322 email headers (e.g., Gmail "Show original" or `.eml`) and detects spoofing & auth anomalies.
 * @param {string} rawHeaders
 * @returns {object}
 */
export function parseEmailHeaders(rawHeaders) {
  if (typeof rawHeaders !== 'string' || !rawHeaders.trim()) {
    return {
      headersParsed: 0,
      from: null,
      replyTo: null,
      replyToList: [],
      returnPath: null,
      to: '',
      subject: '',
      date: '',
      messageId: '',
      authenticationResults: {
        spf: { status: 'unknown', smtpMailFrom: '', details: '' },
        dkim: { status: 'unknown', domains: [], selectors: [], clauses: [], details: '' },
        dmarc: { status: 'unknown', policy: '', headerFrom: '', details: '' },
        rawCount: 0
      },
      receivedHops: [],
      fromReplyToMismatch: false,
      fromReturnPathMismatch: false,
      punycodeDetected: false,
      punycodeDomains: [],
      displayNameSpoofing: false,
      displayNameSpoofReasons: [],
      dkimUnaligned: false,
      riskScore: 0,
      riskLevel: 'low',
      findings: [],
      bodyText: ''
    };
  }

  const normalized = rawHeaders.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');

  // Extract header block (stopping at first blank line after headers start)
  const headerLines = [];
  let started = false;
  let bodyStartIdx = lines.length;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!started && line.trim() === '') continue;
    if (started && line.trim() === '') {
      bodyStartIdx = i + 1;
      break;
    }
    started = true;
    headerLines.push(line);
  }

  const bodyText = bodyStartIdx < lines.length ? lines.slice(bodyStartIdx).join('\n') : '';

  // Unfold RFC 5322 continuation lines
  const unfolded = [];
  for (const line of headerLines) {
    if (/^[ \t]+/.test(line) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += ` ${line.trim()}`;
    } else {
      unfolded.push(line);
    }
  }

  const headerMap = new Map();
  let parsedHeaderCount = 0;
  for (const line of unfolded) {
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const name = line.slice(0, colonIdx).trim().toLowerCase();
    if (!/^[a-z0-9-]+$/i.test(name)) continue;
    const value = line.slice(colonIdx + 1).trim();
    if (!headerMap.has(name)) headerMap.set(name, []);
    headerMap.get(name).push(value);
    parsedHeaderCount += 1;
  }

  const fromRaw = (headerMap.get('from') || [])[0] || '';
  const replyToRaws = headerMap.get('reply-to') || [];
  const returnPathRaw = (headerMap.get('return-path') || [])[0] || '';

  const from = parseSingleAddress(fromRaw);
  const replyToList = replyToRaws.flatMap(splitAddressList).map(parseSingleAddress).filter(Boolean);
  const replyTo = replyToList[0] || null;
  const returnPath = parseSingleAddress(returnPathRaw);

  const subject = decodeRfc2047((headerMap.get('subject') || [])[0] || '');
  const to = decodeRfc2047((headerMap.get('to') || []).join(', '));
  const date = (headerMap.get('date') || [])[0] || '';
  const messageId = (headerMap.get('message-id') || [])[0] || '';

  const authenticationResults = parseAuthHeaders(headerMap);

  // Parse Received hops in chronological origin -> recipient order
  const rawReceived = headerMap.get('received') || [];
  const receivedHops = rawReceived
    .slice()
    .reverse()
    .map((raw, idx) => ({ hopNumber: idx + 1, ...parseReceivedHop(raw) }));

  for (let i = 1; i < receivedHops.length; i += 1) {
    const prev = receivedHops[i - 1].timestampMs;
    const curr = receivedHops[i].timestampMs;
    if (prev !== null && curr !== null) {
      receivedHops[i].delaySeconds = Math.round((curr - prev) / 1000);
    }
  }

  // Anomaly checks
  const fromReplyToMismatch = Boolean(
    from &&
      from.registrableDomain &&
      replyToList.some((rt) => rt.registrableDomain && rt.registrableDomain !== from.registrableDomain)
  );

  const fromReturnPathMismatch = Boolean(
    from &&
      from.registrableDomain &&
      returnPath &&
      !returnPath.isNullReversePath &&
      returnPath.registrableDomain &&
      returnPath.registrableDomain !== from.registrableDomain
  );

  const returnPathIsKnownEsp = Boolean(
    returnPath &&
      returnPath.domain &&
      matchesOfficialDomain(returnPath.domain, [...KNOWN_ESP_RELAY_DOMAINS])
  );

  const punycodeDomains = [];
  const candidateDomains = [
    from?.domain,
    ...replyToList.map((r) => r.domain),
    returnPath?.domain,
    ...authenticationResults.dkim.domains,
    ...receivedHops.flatMap((h) => [h.fromHost, h.byHost])
  ].filter(Boolean);

  for (const dom of candidateDomains) {
    if (isPunycodeOrIdn(dom) && !punycodeDomains.includes(dom)) {
      punycodeDomains.push(dom);
    }
  }
  const punycodeDetected = punycodeDomains.length > 0;

  const spoofCheck = detectDisplayNameSpoofing(from);
  const displayNameSpoofing = spoofCheck.spoofed;

  const dkimUnaligned = Boolean(
    from &&
      from.registrableDomain &&
      authenticationResults.dkim.domains.length > 0 &&
      !authenticationResults.dkim.domains.some(
        (d) => getRegistrableDomain(d) === from.registrableDomain
      )
  );

  // Build deterministic findings & risk score (0..100)
  const findings = [];
  let riskScore = 0;

  if (displayNameSpoofing) {
    riskScore += 35;
    findings.push({
      severity: 'critical',
      code: 'DISPLAY_NAME_SPOOF',
      title: 'Display-Name Spoofing Detected',
      detail: spoofCheck.reasons.join(' ')
    });
  }

  if (fromReplyToMismatch) {
    riskScore += 25;
    const rtDomains = [...new Set(replyToList.map((r) => r.address || r.domain))].join(', ');
    findings.push({
      severity: 'high',
      code: 'REPLY_TO_MISMATCH',
      title: 'From / Reply-To Domain Mismatch',
      detail: `Replies go to "${rtDomains}" instead of sender domain "${from.domain}".`
    });
  }

  if (punycodeDetected) {
    riskScore += 25;
    findings.push({
      severity: 'high',
      code: 'PUNYCODE_HEADER_DOMAIN',
      title: 'Punycode / IDN Domain in Headers',
      detail: `Detected internationalized/punycode domains (${punycodeDomains.join(', ')}) which may indicate homograph spoofing.`
    });
  }

  if (authenticationResults.dmarc.status === 'fail') {
    riskScore += 30;
    findings.push({
      severity: 'critical',
      code: 'DMARC_FAIL',
      title: 'DMARC Authentication Failed',
      detail: authenticationResults.dmarc.details || 'Message failed DMARC alignment and authentication.'
    });
  } else if (authenticationResults.dmarc.status === 'none') {
    riskScore += 10;
    findings.push({
      severity: 'medium',
      code: 'DMARC_NONE',
      title: 'No DMARC Policy Found for Sender',
      detail: 'Authentication-Results reported dmarc=none.'
    });
  }

  if (['fail', 'softfail', 'permerror'].includes(authenticationResults.spf.status)) {
    riskScore += authenticationResults.spf.status === 'fail' ? 25 : 15;
    findings.push({
      severity: authenticationResults.spf.status === 'fail' ? 'high' : 'medium',
      code: `SPF_${authenticationResults.spf.status.toUpperCase()}`,
      title: `SPF ${authenticationResults.spf.status.toUpperCase()}`,
      detail: authenticationResults.spf.details || `Sending server did not pass SPF (${authenticationResults.spf.status}).`
    });
  }

  if (authenticationResults.dkim.status === 'fail') {
    riskScore += 25;
    findings.push({
      severity: 'high',
      code: 'DKIM_FAIL',
      title: 'DKIM Signature Verification Failed',
      detail: authenticationResults.dkim.details || 'Cryptographic DKIM signature failed verification.'
    });
  } else if (dkimUnaligned) {
    riskScore += 10;
    findings.push({
      severity: 'medium',
      code: 'DKIM_UNALIGNED',
      title: 'Third-Party / Unaligned DKIM Signature',
      detail: `Signed by ${authenticationResults.dkim.domains.join(', ')} rather than "${from.domain}".`
    });
  }

  if (fromReturnPathMismatch) {
    riskScore += returnPathIsKnownEsp ? 5 : 15;
    findings.push({
      severity: returnPathIsKnownEsp ? 'low' : 'medium',
      code: 'RETURN_PATH_MISMATCH',
      title: 'From / Return-Path Domain Mismatch',
      detail: `Envelope Return-Path "${returnPath.domain}" differs from visible From "${from.domain}"${
        returnPathIsKnownEsp ? ' (recognized ESP bounce relay, requires aligned DKIM for DMARC).' : '.'
      }`
    });
  }

  riskScore = Math.min(100, riskScore);
  const riskLevel =
    riskScore >= 60 ? 'critical' : riskScore >= 35 ? 'high' : riskScore >= 15 ? 'medium' : 'low';

  return {
    headersParsed: parsedHeaderCount,
    from,
    replyTo,
    replyToList,
    returnPath,
    to,
    subject,
    date,
    messageId,
    authenticationResults,
    receivedHops,
    fromReplyToMismatch,
    fromReturnPathMismatch,
    punycodeDetected,
    punycodeDomains,
    displayNameSpoofing,
    displayNameSpoofReasons: spoofCheck.reasons,
    dkimUnaligned,
    riskScore,
    riskLevel,
    findings,
    bodyText
  };
}

/**
 * Evaluates a single extracted URL + optional anchor text for phishing signals.
 * @param {string} rawUrl
 * @param {string} anchorText
 * @returns {object|null}
 */
function inspectSingleUrl(rawUrl, anchorText = '') {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  let cleanedUrl = rawUrl.trim();
  if (!/^https?:\/\//i.test(cleanedUrl)) return null;

  // Detect userinfo "@" trick in raw authority before URL normalization hides it
  const authorityMatch = cleanedUrl.match(/^https?:\/\/([^/?#]+)/i);
  const authority = authorityMatch ? authorityMatch[1] : '';
  const hasUserinfoAt = authority.includes('@');

  let parsed;
  try {
    parsed = new URL(cleanedUrl);
  } catch {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\.+|\.+$/g, '');
  const registrableDomain = getRegistrableDomain(hostname);
  const flags = [];
  const reasons = [];

  if (isIpLiteral(hostname)) {
    flags.push('ip_url');
    reasons.push(`Direct IP address URL (${hostname}) instead of a verifiable domain name.`);
  }

  if (isPunycodeOrIdn(hostname)) {
    flags.push('punycode_idn');
    reasons.push(`Punycode / internationalized domain (${hostname}) may disguise homograph lookalike characters.`);
  }

  if (hasUserinfoAt) {
    flags.push('userinfo_at_trick');
    reasons.push(`URL embeds "@" in authority ("${authority}"), masking the true destination host "${hostname}".`);
  }

  if (URL_SHORTENERS.has(hostname) || URL_SHORTENERS.has(registrableDomain)) {
    flags.push('url_shortener');
    reasons.push(`Uses URL shortener (${hostname}) which obscures the final landing domain.`);
  }

  // Detect mismatched domain in visible anchor text
  let anchorDomain = '';
  if (anchorText) {
    const cleanAnchor = anchorText.trim();
    const urlInAnchor = cleanAnchor.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/i);
    const domainInAnchor =
      urlInAnchor?.[1] ||
      cleanAnchor.match(/(?:^|[\s(])([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|co|ai|gov|edu|bank|co\.uk|com\.au|de|fr|jp))(?:$|[\s/,:)!?])/i)?.[1];

    if (domainInAnchor) {
      anchorDomain = normalizeDomain(domainInAnchor);
      const anchorReg = getRegistrableDomain(anchorDomain);
      if (anchorReg && registrableDomain && anchorReg !== registrableDomain) {
        flags.push('mismatched_anchor');
        reasons.push(`Anchor text displays "${anchorDomain}" but actually links to "${hostname}".`);
      }
    }
  }

  // Check credential-harvest path/query or dangerous attachment download
  const pathAndQuery = `${parsed.pathname}${parsed.search}`;
  if (CREDENTIAL_HARVEST_REGEX.test(pathAndQuery) || CREDENTIAL_HARVEST_REGEX.test(hostname) || DANGEROUS_EXT_REGEX.test(pathAndQuery)) {
    flags.push('credential_harvest_path');
    reasons.push(`URL contains sensitive authentication/credential or executable keywords ("${parsed.pathname}").`);
  }

  // Check brand typosquatting / lookalike domain names
  for (const brand of BRAND_DOMAINS) {
    const matchesBrandToken = brand.tokens.some((tok) => {
      const compactHost = hostname.replace(/[^a-z0-9]/g, '');
      return hostname.includes(tok) || (tok.length >= 5 && compactHost.includes(tok));
    });
    if (matchesBrandToken && !matchesOfficialDomain(hostname, brand.domains)) {
      flags.push('lookalike_brand_domain');
      reasons.push(`Hostname "${hostname}" resembles ${brand.name} but is not an official ${brand.name} domain.`);
      break;
    }
  }

  if (parsed.protocol === 'http:') {
    flags.push('insecure_http');
    reasons.push('Uses unencrypted HTTP instead of HTTPS.');
  }

  // Calculate severity & suspicious boolean
  const highRiskFlags = ['ip_url', 'punycode_idn', 'mismatched_anchor', 'userinfo_at_trick', 'lookalike_brand_domain'];
  const medRiskFlags = ['url_shortener', 'credential_harvest_path'];

  let severity = 'info';
  if (flags.some((f) => ['ip_url', 'mismatched_anchor', 'userinfo_at_trick', 'punycode_idn'].includes(f)) &&
      flags.some((f) => ['credential_harvest_path', 'lookalike_brand_domain', 'insecure_http'].includes(f))) {
    severity = 'critical';
  } else if (flags.some((f) => highRiskFlags.includes(f))) {
    severity = 'high';
  } else if (flags.some((f) => medRiskFlags.includes(f))) {
    severity = flags.includes('insecure_http') ? 'high' : 'medium';
  } else if (flags.includes('insecure_http')) {
    severity = 'low';
  }

  const suspicious = flags.some((f) => f !== 'insecure_http');

  return {
    url: cleanedUrl,
    hostname,
    registrableDomain,
    anchorText: anchorText.trim(),
    anchorDomain,
    flags,
    severity,
    reasons,
    suspicious
  };
}

/**
 * Strips balanced trailing punctuation from a raw plaintext URL match.
 * @param {string} url
 * @returns {string}
 */
function trimTrailingPunctuation(url) {
  let clean = url.replace(/[.,;:!?'"`>\]}]+$/g, '');
  while (clean.endsWith(')')) {
    const opens = (clean.match(/\(/g) || []).length;
    const closes = (clean.match(/\)/g) || []).length;
    if (closes > opens) {
      clean = clean.slice(0, -1);
    } else {
      break;
    }
  }
  return clean;
}

/**
 * Extracts and analyzes URLs from raw email text, HTML bodies, or DOM link arrays.
 * Flags IP URLs, punycode/IDN homographs, mismatched anchor domains, URL shorteners,
 * userinfo `@` tricks, lookalike domains, and credential-harvest paths.
 * @param {string|Array<{href?: string, url?: string, text?: string}>} input
 * @returns {object}
 */
export function extractSuspiciousLinks(input) {
  const candidates = [];
  const seenKeys = new Set();

  const pushCandidate = (url, anchorText = '') => {
    const clean = trimTrailingPunctuation(url || '');
    if (!/^https?:\/\//i.test(clean)) return;
    const key = `${clean}::${anchorText.trim().toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidates.push({ url: clean, anchorText: anchorText.trim() });
  };

  if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string') {
        pushCandidate(item, '');
      } else if (item && typeof item === 'object') {
        pushCandidate(item.href || item.url || '', item.text || item.anchorText || '');
      }
    }
  } else if (typeof input === 'string' && input.trim()) {
    // Handle common quoted-printable artifacts in pasted .eml HTML without corrupting query strings
    const normalizedText = input
      .replace(/=\r?\n/g, '')
      .replace(/(href|src)=3D(["'])/gi, '$1=$2');

    // 1. HTML <a href="...">text</a> (strip matched anchor blocks so decoy inner URLs aren't double-counted)
    const anchorRegex = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
    let remainingText = normalizedText.replace(anchorRegex, (_full, dq, sq, bare, rawInner) => {
      const href = (dq || sq || bare || '').replace(/&amp;/gi, '&').trim();
      const innerText = (rawInner || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (/^https?:\/\//i.test(href)) {
        pushCandidate(href, innerText);
      }
      return ' ';
    });

    // 2. Markdown [text](https://...)
    const mdRegex = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/gi;
    remainingText = remainingText.replace(mdRegex, (_full, text, href) => {
      pushCandidate(href, text);
      return ' ';
    });

    // 3. Strip remaining HTML markup tags (e.g. <img>, <p>) before extracting bare plaintext URLs
    const plainRemainder = remainingText.replace(/<[^>]+>/g, ' ');
    const urlRegex = /https?:\/\/[^\s<>"'`]+/gi;
    let match;
    while ((match = urlRegex.exec(plainRemainder)) !== null) {
      const clean = trimTrailingPunctuation(match[0]).replace(/&amp;/gi, '&');
      pushCandidate(clean, '');
    }
  }

  const links = candidates.map((c) => inspectSingleUrl(c.url, c.anchorText)).filter(Boolean);
  const suspiciousLinks = links.filter((l) => l.suspicious);

  const countFlag = (flag) => links.filter((l) => l.flags.includes(flag)).length;

  return {
    totalLinks: links.length,
    suspiciousCount: suspiciousLinks.length,
    links,
    suspiciousLinks,
    summaryFlags: {
      ipUrls: countFlag('ip_url'),
      punycodeUrls: countFlag('punycode_idn'),
      mismatchedAnchors: countFlag('mismatched_anchor'),
      shorteners: countFlag('url_shortener'),
      credentialHarvestPaths: countFlag('credential_harvest_path'),
      userinfoTricks: countFlag('userinfo_at_trick'),
      lookalikeDomains: countFlag('lookalike_brand_domain')
    }
  };
}

/**
 * Extracts raw data strings from either Google DoH JSON, Answer arrays, or plain string arrays.
 * @param {object|Array|undefined} input
 * @returns {string[]}
 */
function normalizeDnsAnswers(input) {
  if (!input) return [];
  const arr = Array.isArray(input) ? input : Array.isArray(input.Answer) ? input.Answer : [];
  return arr
    .map((entry) => {
      if (typeof entry === 'string') return entry.trim();
      if (entry && typeof entry.data === 'string') return entry.data.trim();
      return '';
    })
    .filter(Boolean);
}

/**
 * Unquotes and joins multi-segment DNS TXT records (e.g., `"v=spf1 " "include:_spf.google.com -all"`).
 * @param {string} rawTxt
 * @returns {string}
 */
function unwrapTxtRecord(rawTxt) {
  const trimmed = rawTxt.trim();
  const quotedSegments = [...trimmed.matchAll(/"((?:[^"\\]|\\.)*)"/g)];
  if (quotedSegments.length > 0) {
    return quotedSegments.map((m) => m[1].replace(/\\"/g, '"')).join('');
  }
  return trimmed.replace(/^"|"$/g, '');
}

/**
 * Classifies email hosting provider from parsed MX exchange hostnames (and optional SPF hints).
 * Canonical categories: Google Workspace, Microsoft 365, Proofpoint, Mimecast, Cloudflare Email, Zoho, Proton, Custom.
 * @param {Array<{exchange: string}>} mxRecords
 * @param {string[]} spfIncludes
 * @returns {string}
 */
export function classifyEmailProvider(mxRecords = [], spfIncludes = []) {
  const hosts = mxRecords.map((r) => r.exchange.toLowerCase()).filter((h) => h && h !== '.');
  if (hosts.length === 0) {
    if (mxRecords.some((r) => r.exchange === '.')) return 'Null MX (No Inbound Mail)';
    return 'None';
  }

  const matchesAny = (patterns) =>
    hosts.some((h) => patterns.some((p) => (typeof p === 'string' ? h === p || h.endsWith(`.${p}`) : p.test(h))));

  if (matchesAny(['pphosted.com', 'proofpoint.com'])) return 'Proofpoint';
  if (matchesAny(['mimecast.com', 'mimecast-offshore.com'])) return 'Mimecast';
  if (matchesAny(['aspmx.l.google.com', 'google.com', 'googlemail.com'])) return 'Google Workspace';
  if (matchesAny(['mail.protection.outlook.com', 'olc.protection.outlook.com', 'mx.microsoft'])) return 'Microsoft 365';
  if (matchesAny(['mx.cloudflare.net'])) return 'Cloudflare Email';
  if (matchesAny(['zoho.com', 'zoho.eu', 'zoho.in', 'zoho.com.au'])) return 'Zoho';
  if (matchesAny(['protonmail.ch', 'proton.ch'])) return 'Proton';

  // Secondary hint if MX uses custom gateway fronting Google Workspace or M365
  const includesLower = spfIncludes.map((s) => s.toLowerCase());
  if (includesLower.includes('_spf.google.com') && hosts.length === 0) return 'Google Workspace';
  if (includesLower.includes('spf.protection.outlook.com') && hosts.length === 0) return 'Microsoft 365';

  return 'Custom';
}

/**
 * Parses SPF TXT records and computes mechanism breakdown, lookup count, and qualifier strength.
 * @param {string[]} txtRecords
 * @returns {object}
 */
function parseSpfRecords(txtRecords) {
  const spfStrings = txtRecords
    .map(unwrapTxtRecord)
    .filter((txt) => /^v=spf1(?:\s|$)/i.test(txt));

  if (spfStrings.length === 0) {
    return {
      present: false,
      valid: false,
      multipleRecords: false,
      raw: '',
      qualifier: 'missing',
      includes: [],
      ipCount: 0,
      estimatedLookups: 0,
      exceedsLookupLimit: false,
      usesDeprecatedPtr: false,
      issues: ['No SPF (v=spf1) TXT record found.']
    };
  }

  const primary = spfStrings[0];
  const multipleRecords = spfStrings.length > 1;
  const tokens = primary.split(/\s+/).slice(1);

  const includes = [];
  let ipCount = 0;
  let estimatedLookups = 0;
  let usesDeprecatedPtr = false;
  let qualifier = 'implicit-neutral';
  let hasRedirect = false;

  for (const tok of tokens) {
    const lower = tok.toLowerCase();
    if (/^[+\-~?]?all$/.test(lower)) {
      const prefix = lower[0];
      if (prefix === '-') qualifier = '-all';
      else if (prefix === '~') qualifier = '~all';
      else if (prefix === '?') qualifier = '?all';
      else qualifier = '+all';
    } else if (/^[+\-~?]?include:(.+)$/.test(lower)) {
      const inc = tok.replace(/^[+\-~?]?include:/i, '');
      includes.push(inc);
      estimatedLookups += 1;
    } else if (/^redirect=(.+)$/.test(lower)) {
      hasRedirect = true;
      estimatedLookups += 1;
    } else if (/^[+\-~?]?(?:a|mx|exists)(?::|\/|$)/.test(lower)) {
      estimatedLookups += 1;
    } else if (/^[+\-~?]?ptr(?::|$)/.test(lower)) {
      usesDeprecatedPtr = true;
      estimatedLookups += 1;
    } else if (/^[+\-~?]?ip[46]:/.test(lower)) {
      ipCount += 1;
    }
  }

  if (hasRedirect && qualifier === 'implicit-neutral') {
    qualifier = 'redirect';
  }

  const exceedsLookupLimit = estimatedLookups > 10;
  const issues = [];
  if (multipleRecords) {
    issues.push(`Multiple SPF records (${spfStrings.length}) violate RFC 7208 and cause SPF PermError.`);
  }
  if (qualifier === '+all') {
    issues.push('CRITICAL: "+all" allows any server worldwide to send email as this domain.');
  } else if (qualifier === '?all' || qualifier === 'implicit-neutral') {
    issues.push('Weak SPF terminator ("?all" or missing "all") provides no spoofing protection.');
  }
  if (exceedsLookupLimit) {
    issues.push(`SPF requires ${estimatedLookups} direct DNS lookups (RFC 7208 limit is 10 total).`);
  }
  if (usesDeprecatedPtr) {
    issues.push('SPF uses deprecated "ptr" mechanism (RFC 7208 discourages ptr).');
  }

  return {
    present: true,
    valid: !multipleRecords && qualifier !== '+all' && !exceedsLookupLimit,
    multipleRecords,
    raw: primary,
    allRecords: spfStrings,
    qualifier,
    includes,
    ipCount,
    estimatedLookups,
    exceedsLookupLimit,
    usesDeprecatedPtr,
    issues
  };
}

/**
 * Parses _dmarc TXT records and extracts policy, subdomain policy, percentage, and reporting URIs.
 * @param {string[]} txtRecords
 * @returns {object}
 */
function parseDmarcRecords(txtRecords) {
  const dmarcStrings = txtRecords
    .map(unwrapTxtRecord)
    .filter((txt) => /^v=DMARC1(?:\s*;|$)/i.test(txt));

  if (dmarcStrings.length === 0) {
    return {
      present: false,
      valid: false,
      multipleRecords: false,
      raw: '',
      policy: 'missing',
      subdomainPolicy: null,
      pct: null,
      rua: [],
      ruf: [],
      adkim: 'r',
      aspf: 'r',
      enforcing: false,
      issues: ['No DMARC (v=DMARC1) record found at _dmarc subdomain.']
    };
  }

  const primary = dmarcStrings[0];
  const multipleRecords = dmarcStrings.length > 1;
  const tags = {};

  for (const part of primary.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim().toLowerCase();
    const val = part.slice(eqIdx + 1).trim();
    tags[key] = val;
  }

  const policy = (tags.p || '').toLowerCase() || 'invalid';
  const subdomainPolicy = tags.sp ? tags.sp.toLowerCase() : null;
  const pct = tags.pct !== undefined ? Number.parseInt(tags.pct, 10) : 100;
  const validPct = Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : 100;
  const rua = tags.rua ? tags.rua.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const ruf = tags.ruf ? tags.ruf.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const adkim = (tags.adkim || 'r').toLowerCase();
  const aspf = (tags.aspf || 'r').toLowerCase();
  const enforcing = policy === 'reject' || policy === 'quarantine';

  const issues = [];
  if (multipleRecords) {
    issues.push(`Multiple DMARC records (${dmarcStrings.length}) violate RFC 7489.`);
  }
  if (!['reject', 'quarantine', 'none'].includes(policy)) {
    issues.push('DMARC record is missing a valid p= tag (reject, quarantine, or none).');
  } else if (policy === 'none') {
    issues.push('DMARC policy is p=none (monitoring only) — spoofed emails are not quarantined or rejected.');
  }
  if (enforcing && validPct < 100) {
    issues.push(`DMARC enforcement applies to only pct=${validPct}% of failing messages.`);
  }
  if (rua.length === 0) {
    issues.push('No aggregate reporting URI (rua=) configured for DMARC telemetry.');
  }

  return {
    present: true,
    valid: !multipleRecords && ['reject', 'quarantine', 'none'].includes(policy),
    multipleRecords,
    raw: primary,
    policy,
    subdomainPolicy,
    pct: validPct,
    rua,
    ruf,
    adkim,
    aspf,
    enforcing,
    issues
  };
}

/**
 * Parses MX records from answer strings.
 * @param {string[]} mxStrings
 * @returns {object}
 */
function parseMxRecords(mxStrings) {
  const records = [];
  for (const raw of mxStrings) {
    const m = raw.trim().match(/^(\d+)\s+(.+)$/);
    if (m) {
      const priority = Number.parseInt(m[1], 10);
      const exchange = m[2].trim() === '.' ? '.' : normalizeDomain(m[2]);
      records.push({ priority, exchange });
    } else if (raw.trim()) {
      records.push({ priority: 10, exchange: normalizeDomain(raw) });
    }
  }
  records.sort((a, b) => a.priority - b.priority);
  const isNullMx = records.length === 1 && records[0].exchange === '.';
  return {
    present: records.length > 0,
    isNullMx,
    records
  };
}

/**
 * Parses DNS CAA records (`0 issue "letsencrypt.org"`).
 * @param {string[]} caaStrings
 * @returns {object}
 */
function parseCaaRecords(caaStrings) {
  const records = [];
  const authorizedCAs = [];
  let hasWildcardRestriction = false;
  let hasIodef = false;

  for (const raw of caaStrings) {
    const m = raw.trim().match(/^(\d+)\s+([a-z0-9-]+)\s+(.+)$/i);
    if (!m) continue;
    const flags = Number.parseInt(m[1], 10);
    const tag = m[2].toLowerCase();
    const value = unwrapTxtRecord(m[3]).trim();
    records.push({ flags, tag, value });
    if ((tag === 'issue' || tag === 'issuewild') && value && value !== ';') {
      const caDomain = value.split(';')[0].trim().toLowerCase();
      if (caDomain && !authorizedCAs.includes(caDomain)) authorizedCAs.push(caDomain);
    }
    if (tag === 'issuewild') hasWildcardRestriction = true;
    if (tag === 'iodef') hasIodef = true;
  }

  return {
    present: records.length > 0,
    records,
    authorizedCAs,
    hasWildcardRestriction,
    hasIodef
  };
}

/**
 * Analyzes MX, SPF, DMARC, and CAA DNS answers to classify provider, score (0..100), grade (A..F),
 * and produce prioritized remediation recommendations.
 * @param {object} params
 * @returns {object}
 */
export function analyzeDnsRecords({
  domain = '',
  mxAnswers = [],
  spfAnswers = [],
  dmarcAnswers = [],
  caaAnswers = [],
  dmarcInheritedFrom = null,
  rdap = null
} = {}) {
  const cleanDomain = normalizeDomain(domain);
  const mx = parseMxRecords(normalizeDnsAnswers(mxAnswers));
  const spf = parseSpfRecords(normalizeDnsAnswers(spfAnswers));
  const dmarc = parseDmarcRecords(normalizeDnsAnswers(dmarcAnswers));
  const caa = parseCaaRecords(normalizeDnsAnswers(caaAnswers));
  const provider = classifyEmailProvider(mx.records, spf.includes);

  let score = 0;

  // 1. SPF (max 30 points)
  if (spf.present) {
    score += 10;
    if (spf.qualifier === '-all') score += 20;
    else if (spf.qualifier === '~all' || spf.qualifier === 'redirect') score += 16;
    else if (spf.qualifier === '?all' || spf.qualifier === 'implicit-neutral') score += 4;
    else if (spf.qualifier === '+all') score -= 10;

    if (spf.multipleRecords) score -= 10;
    if (spf.exceedsLookupLimit) score -= 5;
  }

  // 2. DMARC (max 45 points)
  if (dmarc.present) {
    score += 10;
    if (dmarc.policy === 'reject') {
      score += 25;
      score += dmarc.pct === 100 ? 4 : Math.round((dmarc.pct / 100) * 3);
    } else if (dmarc.policy === 'quarantine') {
      score += 18;
      score += dmarc.pct === 100 ? 4 : Math.round((dmarc.pct / 100) * 3);
    } else if (dmarc.policy === 'none') {
      score += 5;
    }

    if (dmarc.rua.length > 0) score += 6;
    if (dmarc.multipleRecords) score -= 10;
  }

  // 3. MX Hygiene (max 15 points)
  if (mx.present) {
    score += 15;
  }

  // 4. CAA Certificate Restriction (max 10 points)
  if (caa.present) {
    score += 10;
  }

  score = Math.max(0, Math.min(100, score));

  // Enforce security caps so dangerous configs cannot receive inflated grades
  if (spf.qualifier === '+all') {
    score = Math.min(score, 35);
  }
  if (!dmarc.present || dmarc.policy === 'none' || dmarc.policy === 'invalid') {
    score = Math.min(score, 74);
  }

  let grade = 'F';
  if (score >= 90) grade = 'A';
  else if (score >= 80) grade = 'B';
  else if (score >= 65) grade = 'C';
  else if (score >= 50) grade = 'D';

  // Generate tailored remediation recommendations
  const recommendations = [];
  const sampleHost = cleanDomain || 'yourdomain.tld';

  if (!dmarc.present) {
    recommendations.push({
      severity: 'critical',
      title: 'Publish a DMARC Record',
      action: `Create a TXT record at _dmarc.${sampleHost} starting with monitoring and progressing to p=quarantine / p=reject.`,
      exampleRecord: `v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc-reports@${sampleHost}; adkim=r; aspf=r`
    });
  } else {
    if (dmarc.policy === 'none') {
      recommendations.push({
        severity: 'high',
        title: 'Upgrade DMARC Policy from p=none to Enforcement',
        action: 'p=none only collects reports and does not block spoofed email. Move to p=quarantine then p=reject once legitimate senders align.',
        exampleRecord: `v=DMARC1; p=reject; pct=100; rua=mailto:dmarc-reports@${sampleHost}`
      });
    } else if (dmarc.policy === 'quarantine') {
      recommendations.push({
        severity: 'medium',
        title: 'Tighten DMARC Policy to p=reject',
        action: 'Upgrading p=quarantine to p=reject ensures unauthenticated spoofed mail is dropped at the gateway rather than delivered to spam.'
      });
    }
    if (dmarc.enforcing && dmarc.pct < 100) {
      recommendations.push({
        severity: 'medium',
        title: `Raise DMARC Enforcement Coverage from pct=${dmarc.pct}% to 100%`,
        action: 'Remove pct= or set pct=100 so every unauthenticated message is covered by policy.'
      });
    }
    if (dmarc.rua.length === 0) {
      recommendations.push({
        severity: 'low',
        title: 'Add DMARC Aggregate Reporting (rua=)',
        action: 'Configure rua=mailto:... so mail receivers report spoofing attempts and alignment gaps.'
      });
    }
    if (dmarc.multipleRecords) {
      recommendations.push({
        severity: 'critical',
        title: 'Consolidate Duplicate DMARC Records',
        action: 'Remove duplicate v=DMARC1 TXT records so only a single record exists at _dmarc.'
      });
    }
  }

  if (!spf.present) {
    recommendations.push({
      severity: 'critical',
      title: 'Publish an SPF Record',
      action: `Authorize your legitimate mail servers with a v=spf1 TXT record ending in -all (or -all if non-sending domain: "v=spf1 -all").`,
      exampleRecord: mx.isNullMx ? 'v=spf1 -all' : `v=spf1 include:_spf.google.com -all`
    });
  } else {
    if (spf.qualifier === '+all') {
      recommendations.push({
        severity: 'critical',
        title: 'Immediately Replace "+all" in SPF',
        action: '"+all" authorizes every IP address on the internet to spoof your domain. Change to "-all" or "~all" immediately.'
      });
    } else if (spf.qualifier === '~all') {
      recommendations.push({
        severity: 'low',
        title: 'Consider Tightening SPF "~all" to "-all" (Hardfail)',
        action: 'Once all outbound senders are verified, switching from ~all (softfail) to -all (hardfail) strengthens sender authorization.'
      });
    } else if (spf.qualifier === '?all' || spf.qualifier === 'implicit-neutral') {
      recommendations.push({
        severity: 'high',
        title: 'Enforce Strict SPF Terminator (-all)',
        action: 'Replace neutral/missing terminator with "-all" or "~all".'
      });
    }
    if (spf.multipleRecords) {
      recommendations.push({
        severity: 'critical',
        title: 'Merge Multiple SPF TXT Records into One',
        action: 'RFC 7208 permits only one v=spf1 record per domain. Merge includes into a single TXT entry.'
      });
    }
    if (spf.exceedsLookupLimit) {
      recommendations.push({
        severity: 'medium',
        title: 'Reduce SPF DNS Lookups Below 10',
        action: `Flatten nested include/a/mx mechanisms (${spf.estimatedLookups} direct lookups detected) to prevent SPF PermError.`
      });
    }
  }

  if (!caa.present) {
    recommendations.push({
      severity: 'low',
      title: 'Add DNS CAA Records to Restrict TLS Certificate Issuance',
      action: 'Publish CAA records specifying which Certificate Authorities (e.g. letsencrypt.org, digicert.com) may issue certs for your domain.',
      exampleRecord: '0 issue "letsencrypt.org"'
    });
  }

  if (!mx.present && (spf.present || dmarc.present)) {
    recommendations.push({
      severity: 'info',
      title: 'Publish Null MX ("0 .") if Domain Does Not Receive Email',
      action: 'RFC 7505 Null MX signals mailers not to attempt inbound delivery to defensive/non-receiving domains.'
    });
  }

  return {
    domain: cleanDomain,
    dmarcInheritedFrom,
    score,
    grade,
    provider,
    mx,
    spf,
    dmarc,
    caa,
    rdap,
    recommendations
  };
}

/**
 * Fetches JSON from Google DNS-over-HTTPS (`/resolve`) for a given name and RR type.
 * @param {string} name
 * @param {string} type
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<object>}
 */
async function fetchDohRecord(name, type, fetchImpl) {
  const url = `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
  const res = await fetchImpl(url, {
    headers: { Accept: 'application/dns-json' }
  });
  if (!res.ok) {
    throw new Error(`dns.google HTTP ${res.status} for ${type} ${name}`);
  }
  return res.json();
}

/**
 * Best-effort RDAP registration lookup (domain age, registrar, status) via rdap.org.
 * Never throws; returns `{ available: false }` if unreachable or unsupported by TLD.
 * @param {string} domain
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<object>}
 */
export async function lookupDomainRdap(domain, fetchImpl = fetch) {
  const regDomain = getRegistrableDomain(domain);
  if (!isValidDomainName(regDomain)) return { available: false };

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
    const res = await fetchImpl(`https://rdap.org/domain/${encodeURIComponent(regDomain)}`, {
      headers: { Accept: 'application/rdap+json, application/json' },
      signal: controller?.signal
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) return { available: false, status: res.status };

    const data = await res.json();
    const events = Array.isArray(data.events) ? data.events : [];
    const regEvent = events.find((e) => e.eventAction === 'registration');
    const expEvent = events.find((e) => e.eventAction === 'expiration');

    let ageDays = null;
    if (regEvent?.eventDate) {
      const createdMs = Date.parse(regEvent.eventDate);
      if (!Number.isNaN(createdMs)) {
        ageDays = Math.max(0, Math.floor((Date.now() - createdMs) / 86400000));
      }
    }

    let registrar = '';
    const entities = Array.isArray(data.entities) ? data.entities : [];
    const registrarEntity = entities.find((e) => Array.isArray(e.roles) && e.roles.includes('registrar'));
    if (registrarEntity?.vcardArray && Array.isArray(registrarEntity.vcardArray[1])) {
      const fnProp = registrarEntity.vcardArray[1].find((item) => Array.isArray(item) && item[0] === 'fn');
      if (fnProp && typeof fnProp[3] === 'string') {
        registrar = fnProp[3].trim();
      }
    }

    return {
      available: true,
      domain: regDomain,
      registrar,
      createdAt: regEvent?.eventDate || null,
      expiresAt: expEvent?.eventDate || null,
      ageDays,
      statuses: Array.isArray(data.status) ? data.status : []
    };
  } catch {
    return { available: false };
  }
}

/**
 * Queries live DNS records (MX, TXT, _dmarc, CAA) via https://dns.google/resolve
 * and produces a complete security audit. Automatically checks RFC 7489 organizational domain
 * DMARC fallback when auditing a subdomain.
 * @param {string} domain
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<object>}
 */
export async function lookupDomainViaDoh(domain, fetchImpl = fetch) {
  const cleanDomain = normalizeDomain(domain);
  if (!isValidDomainName(cleanDomain)) {
    throw new Error(`Invalid domain name: "${domain}"`);
  }

  const dmarcHost = `_dmarc.${cleanDomain}`;
  const [mxRes, txtRes, dmarcRes, caaRes] = await Promise.all([
    fetchDohRecord(cleanDomain, 'MX', fetchImpl),
    fetchDohRecord(cleanDomain, 'TXT', fetchImpl),
    fetchDohRecord(dmarcHost, 'TXT', fetchImpl),
    fetchDohRecord(cleanDomain, 'CAA', fetchImpl)
  ]);

  let dmarcAnswers = normalizeDnsAnswers(dmarcRes);
  let dmarcInheritedFrom = null;

  // RFC 7489 Section 6.6.3 Organizational Domain DMARC fallback
  const orgDomain = getRegistrableDomain(cleanDomain);
  const hasDmarcTxt = dmarcAnswers.some((txt) => /^v=DMARC1/i.test(unwrapTxtRecord(txt)));
  if (!hasDmarcTxt && orgDomain && orgDomain !== cleanDomain) {
    try {
      const orgDmarcRes = await fetchDohRecord(`_dmarc.${orgDomain}`, 'TXT', fetchImpl);
      const orgAnswers = normalizeDnsAnswers(orgDmarcRes);
      if (orgAnswers.some((txt) => /^v=DMARC1/i.test(unwrapTxtRecord(txt)))) {
        dmarcAnswers = orgAnswers;
        dmarcInheritedFrom = orgDomain;
      }
    } catch {
      // Keep original empty DMARC if fallback fails
    }
  }

  const analysis = analyzeDnsRecords({
    domain: cleanDomain,
    mxAnswers: mxRes.Answer || [],
    spfAnswers: txtRes.Answer || [],
    dmarcAnswers,
    caaAnswers: caaRes.Answer || [],
    dmarcInheritedFrom
  });

  return {
    domain: cleanDomain,
    registrableDomain: orgDomain,
    queriedAt: new Date().toISOString(),
    rawDoh: {
      mx: mxRes,
      txt: txtRes,
      dmarc: dmarcRes,
      caa: caaRes
    },
    analysis
  };
}

/**
 * Formats a live DNS security audit into a shareable Markdown report.
 * @param {object} analysis
 * @returns {string}
 */
export function buildMarkdownReport(analysis) {
  if (!analysis) return '';
  const lines = [
    `# Domain Email Security Audit: ${analysis.domain || 'Unknown'}`,
    '',
    `- **Grade:** ${analysis.grade} (${analysis.score}/100)`,
    `- **Email Provider:** ${analysis.provider}`,
    `- **SPF:** ${analysis.spf.present ? `${analysis.spf.qualifier} (${analysis.spf.estimatedLookups}/10 lookups)` : 'Missing'}`,
    `- **DMARC:** ${analysis.dmarc.present ? `p=${analysis.dmarc.policy}, pct=${analysis.dmarc.pct}%${analysis.dmarcInheritedFrom ? ` (inherited from ${analysis.dmarcInheritedFrom})` : ''}` : 'Missing'}`,
    `- **CAA:** ${analysis.caa.present ? analysis.caa.authorizedCAs.join(', ') || 'Configured' : 'Not configured'}`
  ];

  if (analysis.rdap?.available) {
    lines.push(`- **Registration:** ${analysis.rdap.registrar || 'Unknown registrar'}${analysis.rdap.ageDays !== null ? ` (${analysis.rdap.ageDays} days old)` : ''}`);
  }

  lines.push('', '## DNS Records', '');
  lines.push(`- **MX:** ${analysis.mx.records.length ? analysis.mx.records.map((r) => `${r.priority} ${r.exchange}`).join('; ') : 'None'}`);
  lines.push(`- **SPF TXT:** \`${analysis.spf.raw || 'None'}\``);
  lines.push(`- **DMARC TXT:** \`${analysis.dmarc.raw || 'None'}\``);

  if (analysis.recommendations.length > 0) {
    lines.push('', '## Prioritized Recommendations', '');
    for (const rec of analysis.recommendations) {
      lines.push(`- **[${rec.severity.toUpperCase()}] ${rec.title}**: ${rec.action}`);
      if (rec.exampleRecord) {
        lines.push(`  - Suggested Record: \`${rec.exampleRecord}\``);
      }
    }
  }

  lines.push('', '_Generated by Email DMARC & Phishing Inspector (dns.google DoH)_');
  return lines.join('\n');
}
