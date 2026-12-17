(() => {
  "use strict";

  const RELEVANT_LINK_RE = /(?:doi\.org\/|arxiv\.org\/(?:abs|pdf|html)\/|pubmed\.ncbi\.nlm\.nih\.gov\/|ncbi\.nlm\.nih\.gov\/pubmed\/)/i;
  const IDENTIFIER_SELECTORS = [
    ".identifier.doi",
    ".identifier.pmid",
    ".citation-doi",
    ".arxivid",
    ".stats-document-abstract-doi",
    ".issue-item__doi",
    ".citation__doi",
    ".c-bibliographic-information__value",
    ".article-identifiers",
    ".highwire-cite-metadata-doi",
    ".doi",
    "[data-doi]",
  ];

  function collectMetaTags() {
    const metaTags = {};
    const nodes = document.querySelectorAll("meta[name], meta[property]");
    for (const node of nodes) {
      const key = (node.getAttribute("name") || node.getAttribute("property") || "").trim().toLowerCase();
      const content = (node.getAttribute("content") || "").trim();
      if (!key || !content) continue;
      if (!metaTags[key]) {
        metaTags[key] = [];
      }
      if (!metaTags[key].includes(content)) {
        metaTags[key].push(content);
      }
    }
    return metaTags;
  }

  function collectAcademicLinks() {
    const links = [];
    const seen = new Set();

    const addLink = (href) => {
      if (!href || typeof href !== "string") return;
      const trimmed = href.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      links.push(trimmed);
    };

    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) {
      const href = canonical.getAttribute("href");
      if (href && RELEVANT_LINK_RE.test(href)) addLink(href);
    }

    const anchors = document.querySelectorAll("a[href]");
    for (const anchor of anchors) {
      const href = anchor.href || anchor.getAttribute("href") || "";
      if (RELEVANT_LINK_RE.test(href)) {
        addLink(href);
        if (links.length >= 60) break;
      }
    }

    return links;
  }

  function collectIdentifierText() {
    const chunks = [];

    const selection = window.getSelection ? String(window.getSelection().toString() || "").trim() : "";
    if (selection) {
      chunks.push(selection);
    }

    for (const selector of IDENTIFIER_SELECTORS) {
      const nodes = document.querySelectorAll(selector);
      for (const el of nodes) {
        const dataDoi = el.getAttribute && el.getAttribute("data-doi");
        if (dataDoi) chunks.push(dataDoi.trim());
        const txt = (el.textContent || "").trim();
        if (txt && txt.length < 400) chunks.push(txt);
      }
    }

    const bodyText = document.body && document.body.innerText ? document.body.innerText.slice(0, 12000) : "";
    if (bodyText) {
      chunks.push(bodyText);
    }

    return chunks.join("\n");
  }

  function scanPage() {
    return {
      url: window.location.href,
      title: document.title || "",
      metaTags: collectMetaTags(),
      links: collectAcademicLinks(),
      text: collectIdentifierText(),
    };
  }

  if (!window.__ABCC_CONTENT_READY__ && typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    window.__ABCC_CONTENT_READY__ = true;
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message && message.type === "ABCC_SCAN_PAGE") {
        sendResponse(scanPage());
      }
    });
  }

  return scanPage();
})();
