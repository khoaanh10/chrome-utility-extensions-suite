import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDomain,
  getRegistrableDomain,
  decodeRfc2047,
  parseEmailHeaders,
  extractSuspiciousLinks,
  classifyEmailProvider,
  analyzeDnsRecords,
  lookupDomainViaDoh,
  buildMarkdownReport
} from '../src/inspector.mjs';

test('normalizeDomain & getRegistrableDomain handle URLs, subdomains, and multi-part TLDs', () => {
  assert.equal(normalizeDomain('https://App.Stripe.COM:8443/billing?plan=pro'), 'app.stripe.com');
  assert.equal(normalizeDomain('billing@mail.northstar.co.uk'), 'mail.northstar.co.uk');
  assert.equal(getRegistrableDomain('mail.northstar.co.uk'), 'northstar.co.uk');
  assert.equal(getRegistrableDomain('portal.eu.stripe.com'), 'stripe.com');
});

test('decodeRfc2047 decodes Base64 and Quoted-Printable UTF-8 header values', () => {
  const b64 = '=?UTF-8?B?UGF5UGFsIFNlY3VyaXR5?= <alerts@evil-domain.tld>';
  assert.equal(decodeRfc2047(b64), 'PayPal Security <alerts@evil-domain.tld>');

  const qp = '=?UTF-8?Q?Urgent=3A_Account_Notice?= =?UTF-8?Q?_#402?=';
  assert.equal(decodeRfc2047(qp), 'Urgent: Account Notice #402');
});

test('parseEmailHeaders parses clean folded headers, auth pass, and chronological Received hops', () => {
  const cleanRaw = [
    'Return-Path: <bounces@mail.stripe.com>',
    'Received: by edge02.northstar-ops.org with ESMTPS id def456',
    '        for <finance@northstar-ops.org>; Wed, 16 Dec 2026 10:00:05 -0800 (PST)',
    'Received: from mail-sor-f41.google.com (mail-sor-f41.google.com [209.85.220.41])',
    '        by mx1.northstar-ops.org with ESMTPS id abc123',
    '        for <finance@northstar-ops.org>; Wed, 16 Dec 2026 10:00:00 -0800 (PST)',
    'Authentication-Results: mx1.northstar-ops.org;',
    '       spf=pass (mx1.northstar-ops.org: domain of bounces@mail.stripe.com designates 209.85.220.41 as permitted sender) smtp.mailfrom=bounces@mail.stripe.com;',
    '       dkim=pass header.d=stripe.com header.s=selector1;',
    '       dmarc=pass (p=REJECT sp=REJECT) header.from=stripe.com',
    'From: "Stripe Billing" <billing@stripe.com>',
    'Reply-To: "Stripe Support" <support@mail.stripe.com>',
    'To: finance@northstar-ops.org',
    'Subject: Invoice #ST-88412 Paid',
    'Date: Wed, 16 Dec 2026 09:59:58 -0800'
  ].join('\r\n');

  const parsed = parseEmailHeaders(cleanRaw);
  assert.equal(parsed.from.domain, 'stripe.com');
  assert.equal(parsed.from.displayName, 'Stripe Billing');
  assert.equal(parsed.fromReplyToMismatch, false);
  assert.equal(parsed.fromReturnPathMismatch, false);
  assert.equal(parsed.punycodeDetected, false);
  assert.equal(parsed.displayNameSpoofing, false);
  assert.equal(parsed.dkimUnaligned, false);
  assert.equal(parsed.authenticationResults.spf.status, 'pass');
  assert.equal(parsed.authenticationResults.dkim.status, 'pass');
  assert.equal(parsed.authenticationResults.dmarc.status, 'pass');
  assert.equal(parsed.receivedHops.length, 2);
  assert.equal(parsed.receivedHops[0].hopNumber, 1);
  assert.equal(parsed.receivedHops[0].fromIp, '209.85.220.41');
  assert.equal(parsed.receivedHops[0].tls, true);
  assert.equal(parsed.receivedHops[1].delaySeconds, 5);
  assert.equal(parsed.riskLevel, 'low');
});

test('parseEmailHeaders flags display-name spoofing, reply-to mismatch, return-path mismatch, and punycode', () => {
  const spoofedRaw = [
    'Return-Path: <bounce@xn--pypal-4ve.invalid>',
    'Authentication-Results: mx.northstar-ops.org; spf=fail; dkim=fail header.d=evil-domain.tld; dmarc=fail',
    'From: "PayPal Support" <random@evil-domain.tld>',
    'Reply-To: "Resolution" <drop@collector-box.invalid>',
    'Subject: Action Required'
  ].join('\n');

  const parsed = parseEmailHeaders(spoofedRaw);
  assert.equal(parsed.displayNameSpoofing, true);
  assert.equal(parsed.fromReplyToMismatch, true);
  assert.equal(parsed.fromReturnPathMismatch, true);
  assert.equal(parsed.punycodeDetected, true);
  assert.ok(parsed.punycodeDomains.includes('xn--pypal-4ve.invalid'));
  assert.equal(parsed.riskLevel, 'critical');
  assert.ok(parsed.findings.some((f) => f.code === 'DISPLAY_NAME_SPOOF'));
  assert.ok(parsed.findings.some((f) => f.code === 'REPLY_TO_MISMATCH'));
  assert.ok(parsed.findings.some((f) => f.code === 'PUNYCODE_HEADER_DOMAIN'));
});

test('parseEmailHeaders detects embedded email spoofing and multi-part TLD Reply-To mismatch', () => {
  const raw = [
    'From: "finance@stripe.com" <attacker@northstar.co.uk>',
    'Reply-To: collector@rival-firm.co.uk'
  ].join('\n');

  const parsed = parseEmailHeaders(raw);
  assert.equal(parsed.displayNameSpoofing, true);
  assert.equal(parsed.fromReplyToMismatch, true);
});

test('extractSuspiciousLinks detects IP URLs, punycode, IDN homographs, mismatched anchors, shorteners, userinfo tricks, and clean links', () => {
  const phishingHtml = `
    <p>Docs: <a href="https://stripe.com/docs/api">Stripe API Docs</a></p>
    <p>Verify: <a href="http://198.51.100.25/webscr/login">https://www.paypal.com/account</a></p>
    <p>IDN: https://xn--pple-43d.com/signin</p>
    <p>Homograph: https://p\u0430ypal.com/verify</p>
    <p>Short: https://bit.ly/3xAccountReset</p>
    <p>Userinfo: https://stripe.com@evil-redirect.invalid/oauth/login</p>
    <p>Lookalike: https://microsoft-365-security-check.invalid/portal</p>
  `;

  const report = extractSuspiciousLinks(phishingHtml);
  assert.equal(report.totalLinks, 7);
  assert.equal(report.suspiciousCount, 6);
  assert.equal(report.summaryFlags.ipUrls, 1);
  assert.equal(report.summaryFlags.punycodeUrls, 2);
  assert.equal(report.summaryFlags.mismatchedAnchors, 1);
  assert.equal(report.summaryFlags.shorteners, 1);
  assert.equal(report.summaryFlags.userinfoTricks, 1);
  assert.ok(report.summaryFlags.credentialHarvestPaths >= 4);
  assert.ok(report.summaryFlags.lookalikeDomains >= 1);

  const cleanLink = report.links.find((l) => l.hostname === 'stripe.com');
  assert.equal(cleanLink.suspicious, false);
  assert.deepEqual(cleanLink.flags, []);
});

test('extractSuspiciousLinks accepts DOM link arrays from content.js', () => {
  const report = extractSuspiciousLinks([
    { href: 'https://harvest-box.invalid/login', text: 'https://chase.com/verify' },
    { href: 'https://stripe.com/pricing', text: 'Pricing' }
  ]);
  assert.equal(report.totalLinks, 2);
  assert.equal(report.suspiciousCount, 1);
  assert.ok(report.suspiciousLinks[0].flags.includes('mismatched_anchor'));
  assert.ok(report.suspiciousLinks[0].flags.includes('credential_harvest_path'));
});

test('classifyEmailProvider identifies all supported providers accurately', () => {
  assert.equal(classifyEmailProvider([{ exchange: 'aspmx.l.google.com' }]), 'Google Workspace');
  assert.equal(classifyEmailProvider([{ exchange: 'stripe-com.mail.protection.outlook.com' }]), 'Microsoft 365');
  assert.equal(classifyEmailProvider([{ exchange: 'mxa-001.gslb.pphosted.com' }]), 'Proofpoint');
  assert.equal(classifyEmailProvider([{ exchange: 'us-smtp-inbound-1.mimecast.com' }]), 'Mimecast');
  assert.equal(classifyEmailProvider([{ exchange: 'route1.mx.cloudflare.net' }]), 'Cloudflare Email');
  assert.equal(classifyEmailProvider([{ exchange: 'mx.zoho.com' }]), 'Zoho');
  assert.equal(classifyEmailProvider([{ exchange: 'mail.protonmail.ch' }]), 'Proton');
  assert.equal(classifyEmailProvider([{ exchange: 'mx.fastmail-custom-relay.org' }]), 'Custom');
});

test('analyzeDnsRecords grades hardened domain as A and parses multi-segment TXT records', () => {
  const audit = analyzeDnsRecords({
    domain: 'northstar-ops.org',
    mxAnswers: [{ data: '1 smtp.google.com.' }],
    spfAnswers: [{ data: '"v=spf1 " "include:_spf.google.com -all"' }],
    dmarcAnswers: [{ data: '"v=DMARC1; p=reject; pct=100; rua=mailto:dmarc@northstar-ops.org"' }],
    caaAnswers: [{ data: '0 issue "letsencrypt.org"' }]
  });

  assert.equal(audit.provider, 'Google Workspace');
  assert.equal(audit.spf.present, true);
  assert.equal(audit.spf.qualifier, '-all');
  assert.equal(audit.spf.estimatedLookups, 1);
  assert.equal(audit.dmarc.present, true);
  assert.equal(audit.dmarc.policy, 'reject');
  assert.equal(audit.dmarc.pct, 100);
  assert.equal(audit.caa.present, true);
  assert.equal(audit.score, 100);
  assert.equal(audit.grade, 'A');

  const md = buildMarkdownReport(audit);
  assert.ok(md.includes('Grade:** A (100/100)'));
});

test('analyzeDnsRecords caps p=none DMARC at Grade C and flags unsafe SPF +all as Grade F', () => {
  const monitorOnly = analyzeDnsRecords({
    domain: 'monitoring-only.invalid',
    mxAnswers: ['10 mx.zoho.com.'],
    spfAnswers: ['"v=spf1 include:zoho.com ~all"'],
    dmarcAnswers: ['"v=DMARC1; p=none; rua=mailto:sec@monitoring-only.invalid"'],
    caaAnswers: ['0 issue "digicert.com"']
  });
  assert.equal(monitorOnly.provider, 'Zoho');
  assert.equal(monitorOnly.grade, 'C');
  assert.ok(monitorOnly.score <= 74);

  const unsafeSpf = analyzeDnsRecords({
    domain: 'unsafe-mailer.invalid',
    mxAnswers: ['10 mx.custom-relay.invalid.'],
    spfAnswers: ['"v=spf1 +all"'],
    dmarcAnswers: []
  });
  assert.equal(unsafeSpf.spf.qualifier, '+all');
  assert.equal(unsafeSpf.grade, 'F');
  assert.ok(unsafeSpf.score <= 35);
  assert.ok(unsafeSpf.recommendations.some((r) => r.title.includes('+all')));
});

test('analyzeDnsRecords detects duplicate SPF PermError and >10 lookup limit', () => {
  const broken = analyzeDnsRecords({
    domain: 'bloated-spf.invalid',
    mxAnswers: ['10 route1.mx.cloudflare.net.'],
    spfAnswers: [
      '"v=spf1 include:a.invalid include:b.invalid include:c.invalid include:d.invalid include:e.invalid include:f.invalid include:g.invalid include:h.invalid include:i.invalid include:j.invalid include:k.invalid ~all"',
      '"v=spf1 include:other.invalid -all"'
    ],
    dmarcAnswers: ['"v=DMARC1; p=quarantine; pct=50"']
  });

  assert.equal(broken.provider, 'Cloudflare Email');
  assert.equal(broken.spf.multipleRecords, true);
  assert.equal(broken.spf.exceedsLookupLimit, true);
  assert.equal(broken.spf.valid, false);
  assert.equal(broken.dmarc.pct, 50);
  assert.ok(broken.recommendations.some((r) => r.title.includes('Merge Multiple SPF')));
});

test('lookupDomainViaDoh queries dns.google URLs and falls back to organizational _dmarc per RFC 7489', async () => {
  const requestedUrls = [];
  const mockFetch = async (url) => {
    requestedUrls.push(url);
    const parsed = new URL(url);
    const name = parsed.searchParams.get('name');
    const type = parsed.searchParams.get('type');

    if (name === 'app.northstar-ops.org' && type === 'MX') {
      return { ok: true, json: async () => ({ Answer: [{ data: '10 mx.protonmail.ch.' }] }) };
    }
    if (name === 'app.northstar-ops.org' && type === 'TXT') {
      return { ok: true, json: async () => ({ Answer: [{ data: '"v=spf1 include:_spf.protonmail.ch -all"' }] }) };
    }
    if (name === '_dmarc.app.northstar-ops.org' && type === 'TXT') {
      return { ok: true, json: async () => ({ Status: 3 }) };
    }
    if (name === '_dmarc.northstar-ops.org' && type === 'TXT') {
      return {
        ok: true,
        json: async () => ({ Answer: [{ data: '"v=DMARC1; p=reject; rua=mailto:dmarc@northstar-ops.org"' }] })
      };
    }
    if (name === 'app.northstar-ops.org' && type === 'CAA') {
      return { ok: true, json: async () => ({ Answer: [{ data: '0 issue "letsencrypt.org"' }] }) };
    }
    return { ok: true, json: async () => ({}) };
  };

  const result = await lookupDomainViaDoh('https://app.northstar-ops.org/login', mockFetch);
  assert.equal(result.domain, 'app.northstar-ops.org');
  assert.equal(result.analysis.provider, 'Proton');
  assert.equal(result.analysis.dmarcInheritedFrom, 'northstar-ops.org');
  assert.equal(result.analysis.dmarc.policy, 'reject');
  assert.equal(result.analysis.grade, 'A');
  assert.ok(requestedUrls.every((u) => u.startsWith('https://dns.google/resolve?')));

  await assert.rejects(() => lookupDomainViaDoh('not a valid domain'), /Invalid domain name/);
});

test('LIVE dns.google DoH lookup for stripe.com parses real MX, SPF, DMARC, and Grade', async () => {
  const result = await lookupDomainViaDoh('stripe.com');
  assert.equal(result.domain, 'stripe.com');
  assert.equal(result.analysis.mx.present, true);
  assert.ok(result.analysis.mx.records.length > 0, 'Expected live MX records for stripe.com');
  assert.equal(result.analysis.spf.present, true, 'Expected live SPF record for stripe.com');
  assert.equal(result.analysis.dmarc.present, true, 'Expected live DMARC record for stripe.com');
  assert.ok(['reject', 'quarantine', 'none'].includes(result.analysis.dmarc.policy));
  assert.ok(['A', 'B', 'C'].includes(result.analysis.grade), `Expected strong grade for stripe.com, got ${result.analysis.grade}`);
  assert.ok(result.analysis.score >= 70);
});
