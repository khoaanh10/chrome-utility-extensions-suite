import {
  normalizeDomain,
  getRegistrableDomain,
  isValidDomainName,
  parseEmailHeaders,
  extractSuspiciousLinks,
  lookupDomainViaDoh,
  lookupDomainRdap,
  buildMarkdownReport
} from './src/inspector.mjs';

const STORAGE_RECENT_KEY = 'edpi_recent_domains';
const MAX_RECENT_DOMAINS = 5;

const SAMPLE_PHISHING_EML = [
  'Return-Path: <bounce-8841@xn--pypal-verify-9bb.invalid>',
  'Received: by mail-edge-01.northstar-ops.org with ESMTPS id m8192z',
  '        for <billing@northstar-ops.org>; Wed, 16 Dec 2026 09:12:09 -0800 (PST)',
  'Received: from unknown (HELO relay-node.fast-relay-drop.invalid [198.51.100.77])',
  '        by mx-inbound-02.northstar-ops.org with SMTP id k9210a;',
  '        Wed, 16 Dec 2026 09:12:04 -0800 (PST)',
  'Authentication-Results: mx.northstar-ops.org;',
  '       spf=fail (mx.northstar-ops.org: domain of bounce-8841@xn--pypal-verify-9bb.invalid does not designate 198.51.100.77) smtp.mailfrom=bounce-8841@xn--pypal-verify-9bb.invalid;',
  '       dkim=fail header.d=paypal-account-audit.invalid header.s=s1;',
  '       dmarc=fail (p=REJECT) header.from=paypal-account-audit.invalid',
  'From: "PayPal Security Desk" <alerts@paypal-account-audit.invalid>',
  'Reply-To: "Resolution Team" <claims@fast-relay-drop.invalid>',
  'To: billing@northstar-ops.org',
  'Subject: Urgent: Account Verification Required Within 24 Hours',
  'Date: Wed, 16 Dec 2026 09:11:58 -0800',
  '',
  '<p>Your commercial merchant payout is temporarily paused.</p>',
  '<p>Verify immediately at <a href="http://198.51.100.77/webscr/login">https://www.paypal.com/security/verify</a></p>',
  '<p>Backup status link: https://bit.ly/3xMerchantUnlock</p>'
].join('\n');

const state = {
  currentAudit: null,
  activeTabContext: null,
  recentDomains: []
};

const els = {
  dohStatusChip: document.getElementById('doh-status-chip'),
  tabBtnDomain: document.getElementById('tab-btn-domain'),
  tabBtnForensics: document.getElementById('tab-btn-forensics'),
  panelDomain: document.getElementById('panel-domain'),
  panelForensics: document.getElementById('panel-forensics'),
  domainForm: document.getElementById('domain-audit-form'),
  domainInput: document.getElementById('domain-input'),
  contextQuickActions: document.getElementById('context-quick-actions'),
  recentDomainsBar: document.getElementById('recent-domains-bar'),
  domainError: document.getElementById('domain-error'),
  domainLoading: document.getElementById('domain-loading'),
  domainResults: document.getElementById('domain-results'),
  resultGrade: document.getElementById('result-grade'),
  resultDomain: document.getElementById('result-domain'),
  resultScore: document.getElementById('result-score'),
  resultProvider: document.getElementById('result-provider'),
  resultRdap: document.getElementById('result-rdap'),
  resultDmarcInherited: document.getElementById('result-dmarc-inherited'),
  spfBadge: document.getElementById('spf-badge'),
  spfMeta: document.getElementById('spf-meta'),
  spfRaw: document.getElementById('spf-raw'),
  dmarcBadge: document.getElementById('dmarc-badge'),
  dmarcMeta: document.getElementById('dmarc-meta'),
  dmarcRaw: document.getElementById('dmarc-raw'),
  mxBadge: document.getElementById('mx-badge'),
  mxList: document.getElementById('mx-list'),
  caaBadge: document.getElementById('caa-badge'),
  caaList: document.getElementById('caa-list'),
  recommendationsList: document.getElementById('recommendations-list'),
  exportJsonBtn: document.getElementById('export-json-btn'),
  copyMdBtn: document.getElementById('copy-md-btn'),
  exportFeedback: document.getElementById('export-feedback'),
  rescanTabBtn: document.getElementById('rescan-tab-btn'),
  pageContextBody: document.getElementById('page-context-body'),
  pageLinksResults: document.getElementById('page-links-results'),
  rawHeadersInput: document.getElementById('raw-headers-input'),
  loadSampleBtn: document.getElementById('load-sample-btn'),
  clearHeadersBtn: document.getElementById('clear-headers-btn'),
  analyzeHeadersBtn: document.getElementById('analyze-headers-btn'),
  forensicsResults: document.getElementById('forensics-results'),
  forensicsVerdictCard: document.getElementById('forensics-verdict-card'),
  forensicsVerdictTitle: document.getElementById('forensics-verdict-title'),
  forensicsVerdictSub: document.getElementById('forensics-verdict-sub'),
  auditFromDomainBtn: document.getElementById('audit-from-domain-btn'),
  forensicsAuthMatrix: document.getElementById('forensics-auth-matrix'),
  forensicsFindingsList: document.getElementById('forensics-findings-list'),
  forensicsHopsList: document.getElementById('forensics-hops-list'),
  forensicsLinksList: document.getElementById('forensics-links-list')
};

/**
 * Helper to create DOM elements safely without innerHTML.
 */
function createEl(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null && text !== '') node.textContent = String(text);
  return node;
}

function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function switchTab(tabName) {
  const isDomain = tabName === 'domain';
  els.tabBtnDomain.classList.toggle('active', isDomain);
  els.tabBtnForensics.classList.toggle('active', !isDomain);
  els.tabBtnDomain.setAttribute('aria-selected', String(isDomain));
  els.tabBtnForensics.setAttribute('aria-selected', String(!isDomain));
  els.panelDomain.classList.toggle('hidden', !isDomain);
  els.panelForensics.classList.toggle('hidden', isDomain);
}

function setBadge(el, text, variant) {
  el.textContent = text;
  el.className = `badge badge-${variant}`;
}

async function loadRecentDomains() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return [];
  try {
    const res = await chrome.storage.local.get(STORAGE_RECENT_KEY);
    return Array.isArray(res?.[STORAGE_RECENT_KEY]) ? res[STORAGE_RECENT_KEY] : [];
  } catch {
    return [];
  }
}

async function saveRecentDomain(domain) {
  const clean = normalizeDomain(domain);
  if (!clean) return;
  const next = [clean, ...state.recentDomains.filter((d) => d !== clean)].slice(0, MAX_RECENT_DOMAINS);
  state.recentDomains = next;
  renderRecentDomains();
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      await chrome.storage.local.set({ [STORAGE_RECENT_KEY]: next });
    } catch {
      // Ignore storage quota errors
    }
  }
}

function renderRecentDomains() {
  clearNode(els.recentDomainsBar);
  if (!state.recentDomains.length) {
    els.recentDomainsBar.classList.add('hidden');
    return;
  }
  els.recentDomainsBar.classList.remove('hidden');
  els.recentDomainsBar.appendChild(createEl('span', 'recent-label', 'Recent:'));
  for (const dom of state.recentDomains) {
    const btn = createEl('button', 'chip-btn', dom);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      els.domainInput.value = dom;
      runDomainAudit(dom);
    });
    els.recentDomainsBar.appendChild(btn);
  }
}

function renderContextQuickActions(ctx) {
  clearNode(els.contextQuickActions);
  if (!ctx) {
    els.contextQuickActions.classList.add('hidden');
    return;
  }

  const actions = [];
  const senderDom = ctx.email?.senderEmail ? normalizeDomain(ctx.email.senderEmail) : '';
  const tabHost = ctx.hostname ? normalizeDomain(ctx.hostname) : '';
  const tabRoot = tabHost ? getRegistrableDomain(tabHost) : '';

  if (senderDom && isValidDomainName(senderDom)) {
    actions.push({ label: `Email Sender: ${senderDom}`, domain: senderDom, highlight: true });
  }
  if (tabRoot && isValidDomainName(tabRoot) && tabRoot !== senderDom) {
    actions.push({ label: `Active Site: ${tabRoot}`, domain: tabRoot, highlight: false });
  }
  if (tabHost && tabHost !== tabRoot && isValidDomainName(tabHost)) {
    actions.push({ label: `Subdomain: ${tabHost}`, domain: tabHost, highlight: false });
  }

  if (actions.length === 0) {
    els.contextQuickActions.classList.add('hidden');
    return;
  }

  els.contextQuickActions.classList.remove('hidden');
  for (const item of actions) {
    const btn = createEl(
      'button',
      `chip-btn${item.highlight ? ' chip-btn-highlight' : ''}`,
      item.label
    );
    btn.type = 'button';
    btn.addEventListener('click', () => {
      els.domainInput.value = item.domain;
      runDomainAudit(item.domain);
    });
    els.contextQuickActions.appendChild(btn);
  }
}

/**
 * Executes content.js safely on the current active tab via activeTab + scripting permissions.
 */
async function inspectActiveTabContext() {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
    return null;
  }

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
      return {
        restricted: true,
        hostname: '',
        url: tab?.url || '',
        pageTitle: tab?.title || 'Browser internal page'
      };
    }

    const tabHost = normalizeDomain(tab.url);

    // Execute self-contained content.js snapshot collector via activeTab + scripting
    if (chrome.scripting?.executeScript) {
      try {
        const execResults = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content.js']
        });
        const snapshot = execResults?.[0]?.result;
        if (snapshot) return snapshot;
      } catch {
        // Fallback to message if already injected on Gmail/Outlook
      }
    }

    try {
      const msgResp = await chrome.tabs.sendMessage(tab.id, { type: 'EDPI_EXTRACT_CONTEXT' });
      if (msgResp?.ok && msgResp.data) return msgResp.data;
    } catch {
      // Content script not reachable on restricted host (e.g. Chrome Web Store)
    }

    return {
      client: 'web',
      hostname: tabHost,
      url: tab.url,
      pageTitle: tab.title || tabHost,
      emailDetected: false,
      links: []
    };
  } catch {
    return null;
  }
}

function renderDomainAuditResults(audit) {
  const { analysis } = audit;
  els.domainResults.classList.remove('hidden');

  els.resultGrade.textContent = analysis.grade;
  els.resultGrade.className = `grade-badge grade-${analysis.grade}`;
  els.resultDomain.textContent = analysis.domain;
  els.resultScore.textContent = `${analysis.score} / 100`;
  els.resultProvider.textContent = `Provider: ${analysis.provider}`;

  if (analysis.dmarcInheritedFrom) {
    els.resultDmarcInherited.classList.remove('hidden');
    els.resultDmarcInherited.textContent = `DMARC via ${analysis.dmarcInheritedFrom}`;
  } else {
    els.resultDmarcInherited.classList.add('hidden');
  }

  // Update RDAP pill if loaded
  if (analysis.rdap?.available) {
    els.resultRdap.classList.remove('hidden');
    const agePart = analysis.rdap.ageDays !== null ? `${analysis.rdap.ageDays}d old` : 'Registered';
    const regPart = analysis.rdap.registrar ? ` · ${analysis.rdap.registrar}` : '';
    els.resultRdap.textContent = `${agePart}${regPart}`;
  } else {
    els.resultRdap.classList.add('hidden');
  }

  // SPF card
  if (!analysis.spf.present) {
    setBadge(els.spfBadge, 'Missing', 'fail');
    els.spfMeta.textContent = 'No v=spf1 record published';
    els.spfRaw.textContent = 'None';
  } else {
    const q = analysis.spf.qualifier;
    const spfVariant =
      q === '-all' ? 'pass' : q === '~all' || q === 'redirect' ? 'info' : q === '+all' ? 'fail' : 'warn';
    setBadge(els.spfBadge, q === '+all' ? '+all UNSAFE' : q, spfVariant);
    els.spfMeta.textContent = `Lookups: ${analysis.spf.estimatedLookups}/10 · IPs: ${analysis.spf.ipCount}${
      analysis.spf.multipleRecords ? ' · DUPLICATE SPF!' : ''
    }`;
    els.spfRaw.textContent = analysis.spf.raw;
  }

  // DMARC card
  if (!analysis.dmarc.present) {
    setBadge(els.dmarcBadge, 'Missing', 'fail');
    els.dmarcMeta.textContent = 'No _dmarc TXT record published';
    els.dmarcRaw.textContent = 'None';
  } else {
    const p = analysis.dmarc.policy;
    const dmarcVariant = p === 'reject' ? 'pass' : p === 'quarantine' ? 'info' : p === 'none' ? 'warn' : 'fail';
    setBadge(els.dmarcBadge, `p=${p}`, dmarcVariant);
    els.dmarcMeta.textContent = `pct=${analysis.dmarc.pct}% · rua: ${
      analysis.dmarc.rua.length ? `${analysis.dmarc.rua.length} URI` : 'None'
    }`;
    els.dmarcRaw.textContent = analysis.dmarc.raw;
  }

  // MX card
  clearNode(els.mxList);
  if (!analysis.mx.present) {
    setBadge(els.mxBadge, 'None', 'warn');
    els.mxList.appendChild(createEl('span', 'muted-text', 'No MX records returned'));
  } else if (analysis.mx.isNullMx) {
    setBadge(els.mxBadge, 'Null MX', 'info');
    els.mxList.appendChild(createEl('span', '', '0 . (Domain refuses inbound email)'));
  } else {
    setBadge(els.mxBadge, `${analysis.mx.records.length} host${analysis.mx.records.length > 1 ? 's' : ''}`, 'pass');
    for (const rec of analysis.mx.records.slice(0, 6)) {
      els.mxList.appendChild(createEl('div', '', `${rec.priority}  ${rec.exchange}`));
    }
  }

  // CAA card
  clearNode(els.caaList);
  if (!analysis.caa.present) {
    setBadge(els.caaBadge, 'None', 'warn');
    els.caaList.appendChild(createEl('span', 'muted-text', 'Any public CA may issue certs'));
  } else {
    setBadge(els.caaBadge, `${analysis.caa.records.length} rule${analysis.caa.records.length > 1 ? 's' : ''}`, 'pass');
    for (const rec of analysis.caa.records.slice(0, 5)) {
      els.caaList.appendChild(createEl('div', '', `${rec.tag}: ${rec.value}`));
    }
  }

  // Recommendations
  clearNode(els.recommendationsList);
  if (analysis.recommendations.length === 0) {
    const cleanCard = createEl('div', 'finding-item finding-pass');
    cleanCard.appendChild(createEl('div', 'finding-title', 'Optimal Email & Domain Posture'));
    cleanCard.appendChild(
      createEl('div', 'finding-detail', 'SPF, DMARC enforcement, MX, and CAA are properly hardened.')
    );
    els.recommendationsList.appendChild(cleanCard);
  } else {
    for (const rec of analysis.recommendations) {
      const item = createEl('div', `finding-item finding-${rec.severity}`);
      const head = createEl('div', 'finding-head');
      head.appendChild(createEl('span', 'finding-title', rec.title));
      const sevVariant =
        rec.severity === 'critical'
          ? 'fail'
          : rec.severity === 'high' || rec.severity === 'medium'
          ? 'warn'
          : 'info';
      const badge = createEl('span', `badge badge-${sevVariant}`, rec.severity);
      head.appendChild(badge);
      item.appendChild(head);
      item.appendChild(createEl('div', 'finding-detail', rec.action));
      if (rec.exampleRecord) {
        item.appendChild(createEl('code', 'finding-code', rec.exampleRecord));
      }
      els.recommendationsList.appendChild(item);
    }
  }
}

async function runDomainAudit(rawDomain) {
  const cleanDomain = normalizeDomain(rawDomain);
  els.domainError.classList.add('hidden');
  els.exportFeedback.textContent = '';

  if (!isValidDomainName(cleanDomain)) {
    els.domainResults.classList.add('hidden');
    els.domainError.textContent = 'Enter a valid domain name (for example: stripe.com).';
    els.domainError.classList.remove('hidden');
    return;
  }

  els.domainInput.value = cleanDomain;
  els.domainLoading.classList.remove('hidden');
  els.domainResults.classList.add('hidden');
  els.dohStatusChip.textContent = 'Querying DoH...';

  try {
    const audit = await lookupDomainViaDoh(cleanDomain);
    state.currentAudit = audit;
    els.domainLoading.classList.add('hidden');
    els.dohStatusChip.textContent = 'dns.google Live';
    renderDomainAuditResults(audit);
    await saveRecentDomain(cleanDomain);

    // Non-blocking best-effort RDAP age/registrar enrichment
    lookupDomainRdap(cleanDomain).then((rdap) => {
      if (state.currentAudit && state.currentAudit.domain === cleanDomain && rdap?.available) {
        state.currentAudit.analysis.rdap = rdap;
        renderDomainAuditResults(state.currentAudit);
      }
    });
  } catch (err) {
    els.domainLoading.classList.add('hidden');
    els.dohStatusChip.textContent = 'DoH Error';
    els.domainError.textContent = `DNS-over-HTTPS lookup failed: ${err?.message || 'Network unavailable'}`;
    els.domainError.classList.remove('hidden');
  }
}

/**
 * Renders extracted link cards into a target container.
 */
function renderLinkFindings(container, linkReport, emptyText) {
  clearNode(container);
  const ordered = [
    ...linkReport.suspiciousLinks,
    ...linkReport.links.filter((l) => !l.suspicious)
  ];

  if (ordered.length === 0) {
    container.appendChild(createEl('p', 'muted-text', emptyText));
    return;
  }

  for (const link of ordered.slice(0, 25)) {
    const sevClass =
      link.severity === 'critical'
        ? 'critical'
        : link.severity === 'high'
        ? 'high'
        : link.severity === 'medium'
        ? 'medium'
        : link.severity === 'low'
        ? 'low'
        : 'pass';

    const card = createEl('div', `finding-item finding-${sevClass}`);
    const head = createEl('div', 'finding-head');
    head.appendChild(createEl('span', 'finding-title', link.hostname || link.url));

    const badgeText = link.suspicious ? link.flags.join(', ').replace(/_/g, ' ') : 'Clean';
    const badgeVariant =
      link.severity === 'critical' || link.severity === 'high'
        ? 'fail'
        : link.severity === 'medium'
        ? 'warn'
        : link.suspicious
        ? 'info'
        : 'pass';
    head.appendChild(createEl('span', `badge badge-${badgeVariant}`, badgeText));
    card.appendChild(head);

    card.appendChild(createEl('code', 'finding-code', link.url));
    if (link.anchorText) {
      card.appendChild(createEl('div', 'finding-detail', `Anchor text: "${link.anchorText}"`));
    }
    if (link.reasons.length > 0) {
      card.appendChild(createEl('div', 'finding-detail', link.reasons.join(' ')));
    }
    container.appendChild(card);
  }
}

function renderActiveTabForensics(ctx) {
  clearNode(els.pageContextBody);
  clearNode(els.pageLinksResults);
  els.pageLinksResults.classList.add('hidden');

  if (!ctx || ctx.restricted) {
    els.pageContextBody.appendChild(
      createEl(
        'p',
        'muted-text',
        'Active tab is a browser system page. Open any website, Gmail, or Outlook Web tab to scan live links, or paste raw headers below.'
      )
    );
    return;
  }

  if (ctx.loginWallDetected) {
    els.pageContextBody.appendChild(
      createEl(
        'p',
        'muted-text',
        `Login page detected on ${ctx.hostname}. Extension never bypasses logins; inspect after signing in.`
      )
    );
    return;
  }

  const addKv = (key, val) => {
    const row = createEl('div', 'kv-line');
    row.appendChild(createEl('span', 'kv-key', key));
    row.appendChild(createEl('span', '', val));
    els.pageContextBody.appendChild(row);
  };

  addKv('Source', ctx.emailDetected ? `${ctx.client.toUpperCase()} Open Email (${ctx.hostname})` : ctx.hostname);

  if (ctx.emailDetected) {
    if (ctx.email.subject) addKv('Subject', ctx.email.subject);
    if (ctx.email.senderEmail || ctx.email.senderName) {
      addKv(
        'Sender',
        ctx.email.senderName && ctx.email.senderEmail
          ? `${ctx.email.senderName} <${ctx.email.senderEmail}>`
          : ctx.email.senderEmail || ctx.email.senderName
      );
    }
    if (ctx.email.replyTo) addKv('Reply-To', ctx.email.replyTo);
    if (ctx.email.signedBy) addKv('Signed-By', ctx.email.signedBy);

    // Check immediate webmail Reply-To / Sender mismatch if visible
    if (ctx.email.senderEmail && ctx.email.replyTo) {
      const sDom = getRegistrableDomain(normalizeDomain(ctx.email.senderEmail));
      const rDom = getRegistrableDomain(normalizeDomain(ctx.email.replyTo));
      if (sDom && rDom && sDom !== rDom) {
        const warn = createEl('div', 'finding-item finding-high');
        warn.appendChild(createEl('div', 'finding-title', 'Webmail Reply-To Mismatch Detected'));
        warn.appendChild(
          createEl(
            'div',
            'finding-detail',
            `Visible sender is "${ctx.email.senderEmail}" while Reply-To routes to "${ctx.email.replyTo}".`
          )
        );
        els.pageContextBody.appendChild(warn);
      }
    }

    if (ctx.email.senderEmail) {
      const senderDom = normalizeDomain(ctx.email.senderEmail);
      const auditBtn = createEl('button', 'secondary-btn', `Audit Sender Domain (${senderDom})`);
      auditBtn.type = 'button';
      auditBtn.addEventListener('click', () => {
        switchTab('domain');
        els.domainInput.value = senderDom;
        runDomainAudit(senderDom);
      });
      els.pageContextBody.appendChild(auditBtn);
    }
  } else if (ctx.hasPasswordInput) {
    addKv('Form Check', 'Page contains password input field — verify URL & domain carefully.');
  }

  const linkReport = extractSuspiciousLinks(ctx.links || []);
  addKv(
    'Page Links',
    `${linkReport.totalLinks} inspected · ${linkReport.suspiciousCount} flagged`
  );

  if (linkReport.totalLinks > 0) {
    els.pageLinksResults.classList.remove('hidden');
    const itemsToShow = linkReport.suspiciousCount > 0 ? linkReport : { ...linkReport, links: linkReport.links.slice(0, 5) };
    renderLinkFindings(els.pageLinksResults, itemsToShow, 'No hyperlinks found on page.');
  }
}

function renderRawHeaderForensics(rawInput) {
  const parsed = parseEmailHeaders(rawInput);
  const linkSource = parsed.bodyText && parsed.bodyText.trim() ? parsed.bodyText : rawInput;
  const linkReport = extractSuspiciousLinks(linkSource);

  els.forensicsResults.classList.remove('hidden');

  // Combine header + link threat score cleanly
  const linkBoost = linkReport.suspiciousLinks.some((l) => l.severity === 'critical' || l.severity === 'high')
    ? 25
    : linkReport.suspiciousCount > 0
    ? 10
    : 0;
  const combinedRisk = Math.min(100, parsed.riskScore + linkBoost);
  const riskLevel =
    combinedRisk >= 60 ? 'critical' : combinedRisk >= 35 ? 'high' : combinedRisk >= 15 ? 'medium' : 'low';

  els.forensicsVerdictCard.className = `verdict-card verdict-${riskLevel}`;
  const labels = {
    critical: 'CRITICAL PHISHING / SPOOFING RISK',
    high: 'HIGH SPOOFING / ANOMALY RISK',
    medium: 'MODERATE WARNING SIGNALS',
    low: 'LOW RISK / AUTHENTICATION CLEAN'
  };
  els.forensicsVerdictTitle.textContent = labels[riskLevel];
  els.forensicsVerdictSub.textContent = `Risk Score: ${combinedRisk}/100 · ${parsed.headersParsed} headers · ${parsed.receivedHops.length} hops · ${linkReport.suspiciousCount}/${linkReport.totalLinks} suspicious links`;

  if (parsed.from?.domain && isValidDomainName(parsed.from.domain)) {
    els.auditFromDomainBtn.classList.remove('hidden');
    els.auditFromDomainBtn.textContent = `Audit ${parsed.from.domain}`;
    els.auditFromDomainBtn.onclick = () => {
      switchTab('domain');
      els.domainInput.value = parsed.from.domain;
      runDomainAudit(parsed.from.domain);
    };
  } else {
    els.auditFromDomainBtn.classList.add('hidden');
  }

  // Auth Matrix (SPF, DKIM, DMARC)
  clearNode(els.forensicsAuthMatrix);
  const authItems = [
    { label: 'SPF', val: parsed.authenticationResults.spf.status },
    { label: 'DKIM', val: parsed.authenticationResults.dkim.status },
    { label: 'DMARC', val: parsed.authenticationResults.dmarc.status }
  ];
  for (const item of authItems) {
    const cell = createEl('div', 'auth-cell');
    cell.appendChild(createEl('span', 'auth-cell-label', item.label));
    const variant =
      item.val === 'pass'
        ? 'pass'
        : ['fail', 'permerror'].includes(item.val)
        ? 'fail'
        : ['softfail', 'none'].includes(item.val)
        ? 'warn'
        : 'info';
    cell.appendChild(createEl('span', `badge badge-${variant}`, item.val));
    els.forensicsAuthMatrix.appendChild(cell);
  }

  // Findings list (include key identity summary + anomaly findings)
  clearNode(els.forensicsFindingsList);
  const summaryCard = createEl('div', 'finding-item finding-info');
  summaryCard.appendChild(createEl('div', 'finding-title', 'Parsed Identity Envelope'));
  const lines = [
    `From: ${parsed.from?.raw || 'Missing'}`,
    `Reply-To: ${parsed.replyTo?.raw || 'Not set (uses From)'}`,
    `Return-Path: ${parsed.returnPath?.raw || 'Not set'}`
  ];
  if (parsed.subject) lines.push(`Subject: ${parsed.subject}`);
  summaryCard.appendChild(createEl('div', 'finding-detail', lines.join(' | ')));
  els.forensicsFindingsList.appendChild(summaryCard);

  if (parsed.findings.length === 0) {
    const ok = createEl('div', 'finding-item finding-pass');
    ok.appendChild(createEl('div', 'finding-title', 'No Spoofing Flags Triggered'));
    ok.appendChild(
      createEl('div', 'finding-detail', 'From, Reply-To, Return-Path, and Authentication headers show no spoofing anomalies.')
    );
    els.forensicsFindingsList.appendChild(ok);
  } else {
    for (const f of parsed.findings) {
      const card = createEl('div', `finding-item finding-${f.severity}`);
      const head = createEl('div', 'finding-head');
      head.appendChild(createEl('span', 'finding-title', f.title));
      const sevVariant = f.severity === 'critical' || f.severity === 'high' ? 'fail' : f.severity === 'medium' ? 'warn' : 'info';
      head.appendChild(createEl('span', `badge badge-${sevVariant}`, f.severity));
      card.appendChild(head);
      card.appendChild(createEl('div', 'finding-detail', f.detail));
      els.forensicsFindingsList.appendChild(card);
    }
  }

  // Received Hop Timeline
  clearNode(els.forensicsHopsList);
  if (parsed.receivedHops.length === 0) {
    els.forensicsHopsList.appendChild(createEl('p', 'muted-text', 'No Received headers found in input.'));
  } else {
    for (const hop of parsed.receivedHops) {
      const hopCard = createEl('div', 'hop-card');
      const top = createEl('div', 'hop-top');
      const delayStr =
        hop.delaySeconds !== null ? ` (+${hop.delaySeconds}s)` : '';
      top.appendChild(createEl('span', '', `Hop ${hop.hopNumber}${delayStr}`));
      top.appendChild(
        createEl(
          'span',
          `badge badge-${hop.tls ? 'pass' : 'warn'}`,
          hop.tls ? hop.protocol || 'TLS' : hop.protocol || 'Plaintext'
        )
      );
      hopCard.appendChild(top);
      const route = `${hop.fromHost || 'unknown'}${hop.fromIp ? ` [${hop.fromIp}]` : ''} -> ${hop.byHost || 'unknown'}`;
      hopCard.appendChild(createEl('div', 'hop-route', route));
      if (hop.timestampIso || hop.timestampRaw) {
        hopCard.appendChild(createEl('div', 'muted-text', hop.timestampIso || hop.timestampRaw));
      }
      els.forensicsHopsList.appendChild(hopCard);
    }
  }

  // Links list
  renderLinkFindings(
    els.forensicsLinksList,
    linkReport,
    'No HTTP/HTTPS links detected in the pasted text.'
  );
}

function bindEvents() {
  els.tabBtnDomain.addEventListener('click', () => switchTab('domain'));
  els.tabBtnForensics.addEventListener('click', () => switchTab('forensics'));

  els.domainForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runDomainAudit(els.domainInput.value);
  });

  els.exportJsonBtn.addEventListener('click', () => {
    if (!state.currentAudit) return;
    const payload = JSON.stringify(state.currentAudit.analysis, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dmarc-audit-${state.currentAudit.domain}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    els.exportFeedback.textContent = 'JSON downloaded';
  });

  els.copyMdBtn.addEventListener('click', async () => {
    if (!state.currentAudit) return;
    const md = buildMarkdownReport(state.currentAudit.analysis);
    try {
      await navigator.clipboard.writeText(md);
      els.exportFeedback.textContent = 'Markdown copied!';
    } catch {
      els.exportFeedback.textContent = 'Clipboard denied';
    }
  });

  els.rescanTabBtn.addEventListener('click', async () => {
    const ctx = await inspectActiveTabContext();
    state.activeTabContext = ctx;
    renderContextQuickActions(ctx);
    renderActiveTabForensics(ctx);
  });

  els.loadSampleBtn.addEventListener('click', () => {
    els.rawHeadersInput.value = SAMPLE_PHISHING_EML;
    renderRawHeaderForensics(SAMPLE_PHISHING_EML);
  });

  els.clearHeadersBtn.addEventListener('click', () => {
    els.rawHeadersInput.value = '';
    els.forensicsResults.classList.add('hidden');
  });

  els.analyzeHeadersBtn.addEventListener('click', () => {
    const raw = els.rawHeadersInput.value.trim();
    if (!raw) return;
    renderRawHeaderForensics(raw);
  });
}

async function init() {
  bindEvents();
  state.recentDomains = await loadRecentDomains();
  renderRecentDomains();

  const ctx = await inspectActiveTabContext();
  state.activeTabContext = ctx;
  renderContextQuickActions(ctx);
  renderActiveTabForensics(ctx);

  // Pick best initial domain: open webmail sender domain > active tab root domain > recent domain
  let initialDomain = '';
  if (ctx && !ctx.restricted) {
    if (ctx.emailDetected && ctx.email?.senderEmail) {
      const senderDom = normalizeDomain(ctx.email.senderEmail);
      if (isValidDomainName(senderDom)) initialDomain = senderDom;
    }
    if (!initialDomain && ctx.hostname) {
      const tabRoot = getRegistrableDomain(ctx.hostname);
      if (isValidDomainName(tabRoot)) initialDomain = tabRoot;
    }
  }
  if (!initialDomain && state.recentDomains.length > 0) {
    initialDomain = state.recentDomains[0];
  }

  if (initialDomain) {
    els.domainInput.value = initialDomain;
    await runDomainAudit(initialDomain);
  }
}

init();
