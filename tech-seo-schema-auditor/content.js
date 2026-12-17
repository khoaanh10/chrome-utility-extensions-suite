(() => {
  "use strict";

  function getMetaContentMap() {
    const byName = Object.create(null);
    const ogTags = Object.create(null);
    const twitterTags = Object.create(null);
    const robotsValues = [];

    const metas = document.querySelectorAll("meta");
    for (const meta of metas) {
      const nameAttr = (meta.getAttribute("name") || "").trim().toLowerCase();
      const propAttr = (meta.getAttribute("property") || "").trim().toLowerCase();
      const content = meta.getAttribute("content");
      if (content === null) continue;

      if (nameAttr) {
        if (nameAttr === "robots") {
          robotsValues.push(content.trim());
        } else if (!(nameAttr in byName)) {
          byName[nameAttr] = content.trim();
        }
        if (nameAttr.startsWith("og:") && !(nameAttr in ogTags)) {
          ogTags[nameAttr] = content.trim();
        }
        if (nameAttr.startsWith("twitter:") && !(nameAttr in twitterTags)) {
          twitterTags[nameAttr] = content.trim();
        }
      }

      if (propAttr) {
        if (propAttr.startsWith("og:") && !(propAttr in ogTags)) {
          ogTags[propAttr] = content.trim();
        }
        if (propAttr.startsWith("twitter:") && !(propAttr in twitterTags)) {
          twitterTags[propAttr] = content.trim();
        }
      }
    }

    return {
      metaDescription: byName.description || "",
      viewport: byName.viewport || "",
      robots: robotsValues.filter(Boolean).join(", "),
      ogTags,
      twitterTags
    };
  }

  function getCanonicalInfo() {
    const links = Array.from(document.querySelectorAll("link[rel]"));
    const canonicals = [];
    const hreflang = [];

    for (const link of links) {
      const relTokens = (link.getAttribute("rel") || "")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      const href = (link.getAttribute("href") || "").trim();

      if (relTokens.includes("canonical")) {
        canonicals.push(href);
      }

      if (relTokens.includes("alternate") && link.hasAttribute("hreflang")) {
        const lang = (link.getAttribute("hreflang") || "").trim();
        hreflang.push({
          lang,
          href: link.href || href
        });
      }
    }

    return {
      canonical: canonicals[0] || "",
      canonicalCount: canonicals.length,
      hreflang
    };
  }

  function getHeadings() {
    const elements = document.querySelectorAll("h1, h2, h3, h4, h5, h6");
    return Array.from(elements).map((el) => ({
      level: Number(el.tagName.slice(1)),
      text: (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim(),
      id: el.id || ""
    }));
  }

  function getImages() {
    const elements = document.querySelectorAll("img");
    return Array.from(elements).map((img) => {
      const hasAlt = img.hasAttribute("alt");
      return {
        src: img.currentSrc || img.getAttribute("src") || "",
        hasAlt,
        alt: hasAlt ? img.getAttribute("alt") : null
      };
    });
  }

  function getJsonLdBlocks() {
    const scripts = document.querySelectorAll('script[type="application/ld+json" i]');
    return Array.from(scripts).map((el) => (el.textContent || "").trim());
  }

  function getLinks() {
    const origin = window.location.origin;
    const anchors = document.querySelectorAll("a[href]");
    return Array.from(anchors).map((anchor) => {
      const rawHref = (anchor.getAttribute("href") || "").trim();
      const resolvedHref = anchor.href || rawHref;
      let isExternal = false;
      try {
        const parsed = new URL(resolvedHref, window.location.href);
        isExternal = parsed.origin !== origin;
      } catch {
        isExternal = false;
      }
      return {
        href: resolvedHref,
        rawHref,
        text: (anchor.innerText || anchor.textContent || "").replace(/\s+/g, " ").trim().slice(0, 140),
        rel: (anchor.getAttribute("rel") || "").toLowerCase(),
        isExternal
      };
    });
  }

  function extractSeoSnapshot() {
    const meta = getMetaContentMap();
    const canonicalInfo = getCanonicalInfo();

    return {
      url: window.location.href,
      title: (document.title || "").trim(),
      metaDescription: meta.metaDescription,
      canonical: canonicalInfo.canonical,
      canonicalCount: canonicalInfo.canonicalCount,
      robots: meta.robots,
      lang: (document.documentElement?.getAttribute("lang") || "").trim(),
      viewport: meta.viewport,
      headings: getHeadings(),
      images: getImages(),
      ogTags: meta.ogTags,
      twitterTags: meta.twitterTags,
      jsonLdBlocks: getJsonLdBlocks(),
      links: getLinks(),
      hreflang: canonicalInfo.hreflang
    };
  }

  if (!globalThis.__techSeoAuditorListenerAttached && typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    globalThis.__techSeoAuditorListenerAttached = true;
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message && message.type === "TECH_SEO_GET_SNAPSHOT") {
        try {
          sendResponse({ ok: true, snapshot: extractSeoSnapshot() });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      }
      return false;
    });
  }

  return extractSeoSnapshot();
})();
