(() => {
  'use strict';

  /**
   * Collects safe, read-only visible metadata and hyperlinks from Gmail, Outlook Web,
   * or any active web page without accessing hidden auth tokens or bypassing logins.
   */
  function collectPageSecurityContext() {
    const hostname = (window.location.hostname || '').toLowerCase();
    const href = window.location.href || '';
    const pageTitle = document.title || '';

    let client = 'web';
    if (hostname === 'mail.google.com') {
      client = 'gmail';
    } else if (
      hostname === 'outlook.live.com' ||
      hostname === 'outlook.office.com' ||
      hostname === 'outlook.office365.com'
    ) {
      client = 'outlook';
    }

    const isLoginHost =
      hostname === 'accounts.google.com' ||
      hostname === 'login.microsoftonline.com' ||
      hostname === 'login.live.com';
    const hasPasswordInput = Boolean(document.querySelector('input[type="password"]'));

    const context = {
      client,
      hostname,
      url: href,
      pageTitle,
      loginWallDetected: isLoginHost,
      hasPasswordInput,
      emailDetected: false,
      email: {
        subject: '',
        senderName: '',
        senderEmail: '',
        replyTo: '',
        mailedBy: '',
        signedBy: '',
        bodyTextSnippet: ''
      },
      links: []
    };

    if (isLoginHost) {
      return context;
    }

    if (client === 'gmail') {
      extractGmailContext(context);
    } else if (client === 'outlook') {
      extractOutlookContext(context);
    }

    // Fallback or general page link extraction if not inside an open email message
    if (!context.emailDetected) {
      context.links = collectLinksFromRoot(document.body, 120);
    }

    return context;
  }

  function isElementVisible(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  }

  function collectLinksFromRoot(root, limit = 100) {
    if (!root) return [];
    const seen = new Set();
    const results = [];
    const anchors = root.querySelectorAll('a[href]');

    for (const a of anchors) {
      if (results.length >= limit) break;
      const rawHref = a.getAttribute('href') || '';
      const resolvedHref = a.href || rawHref;
      if (!/^https?:\/\//i.test(resolvedHref)) continue;

      const text = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      const dedupeKey = `${resolvedHref}::${text}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      results.push({ href: resolvedHref, text });
    }
    return results;
  }

  function extractEmailAddress(text) {
    if (!text) return '';
    const match = text.match(/([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i);
    return match ? match[1].toLowerCase() : '';
  }

  function extractGmailContext(context) {
    // Subject heading in Gmail thread view
    const subjectEl = document.querySelector('h2.hP, [data-thread-perm-id] h2');
    // Visible sender element with email attribute
    const senderEls = [...document.querySelectorAll('span.gD[email], [data-hovercard-id*="@"]')].filter(
      isElementVisible
    );
    const activeSender = senderEls[senderEls.length - 1] || null;
    // Visible email body
    const bodyEls = [...document.querySelectorAll('div.a3s.aiL, div.a3s, div.ii.gt')].filter(
      isElementVisible
    );
    const activeBody = bodyEls[bodyEls.length - 1] || null;

    if (!subjectEl && !activeSender && !activeBody) {
      return;
    }

    context.emailDetected = true;
    context.email.subject = (subjectEl?.textContent || '').replace(/\s+/g, ' ').trim();

    if (activeSender) {
      context.email.senderEmail = (
        activeSender.getAttribute('email') ||
        activeSender.getAttribute('data-hovercard-id') ||
        extractEmailAddress(activeSender.textContent || '')
      )
        .trim()
        .toLowerCase();
      context.email.senderName = (
        activeSender.getAttribute('name') ||
        activeSender.textContent ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();
    }

    // Check expanded Gmail header details table (mailed-by, signed-by, reply-to) if open
    const detailRows = document.querySelectorAll('table.ajB tr, div.ajA tr');
    for (const row of detailRows) {
      const text = (row.textContent || '').replace(/\s+/g, ' ').trim();
      const lower = text.toLowerCase();
      if (lower.startsWith('reply-to:') || lower.includes('reply-to:')) {
        context.email.replyTo = extractEmailAddress(text) || text.split(':').slice(1).join(':').trim();
      } else if (lower.startsWith('mailed-by:') || lower.includes('mailed-by:')) {
        context.email.mailedBy = text.split(':').slice(1).join(':').trim();
      } else if (lower.startsWith('signed-by:') || lower.includes('signed-by:')) {
        context.email.signedBy = text.split(':').slice(1).join(':').trim();
      }
    }

    if (activeBody) {
      context.links = collectLinksFromRoot(activeBody, 120);
      context.email.bodyTextSnippet = (activeBody.innerText || activeBody.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 1200);
    }
  }

  function extractOutlookContext(context) {
    const readingPane =
      document.querySelector('[aria-label="Reading Pane"], [data-app-section="ConversationContainer"]') ||
      document.querySelector('[role="main"]');
    if (!readingPane) return;

    const bodyEl =
      readingPane.querySelector('[role="document"], div[aria-label="Message body"], .rps_f4f6') ||
      readingPane.querySelector('[id*="UniqueMessageBody"]');

    const subjectEl = readingPane.querySelector(
      '[role="heading"][aria-level="2"], [data-testid="Subject"], span[title]'
    );

    const senderEl = readingPane.querySelector(
      '[data-testid="SenderPersona"], [aria-label^="From:"], [class*="sender"]'
    );

    if (!bodyEl && !senderEl) {
      return;
    }

    context.emailDetected = true;
    context.email.subject = (subjectEl?.textContent || '').replace(/\s+/g, ' ').trim();

    if (senderEl) {
      const rawSender = (senderEl.getAttribute('aria-label') || senderEl.textContent || '')
        .replace(/^From:\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      context.email.senderEmail = extractEmailAddress(rawSender);
      context.email.senderName = rawSender.replace(/<[^>]+>/g, '').trim();
    }

    if (bodyEl) {
      context.links = collectLinksFromRoot(bodyEl, 120);
      context.email.bodyTextSnippet = (bodyEl.innerText || bodyEl.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 1200);
    }
  }

  if (!globalThis.__edpiContentListenerAdded && typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    globalThis.__edpiContentListenerAdded = true;
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message && message.type === 'EDPI_EXTRACT_CONTEXT') {
        try {
          sendResponse({ ok: true, data: collectPageSecurityContext() });
        } catch (err) {
          sendResponse({ ok: false, error: err?.message || 'Extraction failed' });
        }
      }
      return false;
    });
  }

  return collectPageSecurityContext();
})();
