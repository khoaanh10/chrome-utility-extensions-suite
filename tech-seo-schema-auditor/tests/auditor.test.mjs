import test from "node:test";
import assert from "node:assert/strict";

import {
  auditDocumentSnapshot,
  checkLinksStatus,
  exportAuditReport
} from "../src/auditor.mjs";

function buildHealthySnapshot() {
  return {
    url: "https://northstar-optics.co/guides/cinema-lenses",
    title: "Cinema Lens Calibration Guide | Northstar",
    metaDescription: "Learn step-by-step cinema lens calibration, focus breathing checks, and optical alignment methods used by field camera technicians.",
    canonical: "https://northstar-optics.co/guides/cinema-lenses",
    canonicalCount: 1,
    robots: "index, follow",
    lang: "en",
    headings: [
      { level: 1, text: "Cinema Lens Calibration Guide" },
      { level: 2, text: "Optical Bench Setup" },
      { level: 3, text: "Back-Focus Verification" },
      { level: 2, text: "Field Checklist" }
    ],
    images: [
      { src: "https://northstar-optics.co/img/bench.webp", hasAlt: true, alt: "Optical collimator bench setup" },
      { src: "https://northstar-optics.co/img/chart.webp", hasAlt: true, alt: "Resolution test chart at 4K" }
    ],
    ogTags: {
      "og:title": "Cinema Lens Calibration Guide",
      "og:description": "Practical optical calibration guide for camera technicians.",
      "og:image": "https://northstar-optics.co/img/og-guide.jpg",
      "og:url": "https://northstar-optics.co/guides/cinema-lenses",
      "og:type": "article"
    },
    twitterTags: {
      "twitter:card": "summary_large_image",
      "twitter:title": "Cinema Lens Calibration Guide",
      "twitter:description": "Practical optical calibration guide for camera technicians.",
      "twitter:image": "https://northstar-optics.co/img/og-guide.jpg"
    },
    jsonLdBlocks: [
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "Cinema Lens Calibration Guide",
        url: "https://northstar-optics.co/guides/cinema-lenses",
        description: "Comprehensive cinema lens calibration guide.",
        inLanguage: "en",
        isPartOf: { "@id": "https://northstar-optics.co/#website" },
        breadcrumb: { "@id": "https://northstar-optics.co/guides/cinema-lenses#breadcrumb" },
        dateModified: "2026-11-10"
      }),
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Northstar Optics",
        url: "https://northstar-optics.co",
        logo: "https://northstar-optics.co/logo.png",
        sameAs: ["https://github.com/northstar-optics"],
        contactPoint: { "@type": "ContactPoint", contactType: "technical support" },
        description: "Precision cinema optics manufacturer."
      })
    ],
    links: [
      { href: "https://northstar-optics.co/products", text: "Products", rel: "", isExternal: false },
      { href: "https://gridcraft.app/docs", text: "GridCraft Docs", rel: "noopener", isExternal: true }
    ],
    hreflang: [
      { lang: "en", href: "https://northstar-optics.co/guides/cinema-lenses" },
      { lang: "x-default", href: "https://northstar-optics.co/guides/cinema-lenses" }
    ]
  };
}

test("auditDocumentSnapshot awards 100/100 for a fully compliant page", () => {
  const audit = auditDocumentSnapshot(buildHealthySnapshot());

  assert.equal(audit.score, 100);
  assert.equal(audit.grade, "Excellent");
  assert.equal(audit.summary.critical, 0);
  assert.equal(audit.summary.warning, 0);
  assert.ok(audit.summary.pass >= 8);
  assert.equal(audit.meta.canonical.status, "match");
  assert.equal(audit.meta.robots.noindex, false);
  assert.equal(audit.headingsSummary.skips.length, 0);
  assert.equal(audit.imagesSummary.missingAltCount, 0);
  assert.equal(audit.openGraph.completeness, 100);
  assert.equal(audit.twitter.completeness, 100);
});

test("auditDocumentSnapshot penalizes missing meta, canonical mismatch, noindex, and image alt deficits", () => {
  const audit = auditDocumentSnapshot({
    url: "https://veridian-commerce.io/checkout/promo",
    title: "Short Title",
    metaDescription: "",
    canonical: "https://veridian-commerce.io/products",
    robots: "noindex, nofollow",
    lang: "",
    headings: [],
    images: [
      { src: "/a.png", hasAlt: false, alt: null },
      { src: "/b.png", hasAlt: false, alt: null },
      { src: "/c.png", hasAlt: true, alt: "" },
      { src: "/d.png", hasAlt: true, alt: "" },
      { src: "/e.png", hasAlt: true, alt: "" },
      { src: "/f.png", hasAlt: true, alt: "Checkout lock badge" }
    ],
    ogTags: { "og:title": "Promo" },
    twitterTags: {},
    jsonLdBlocks: [],
    links: []
  });

  assert.ok(audit.score < 60, `Expected score < 60, got ${audit.score}`);
  assert.equal(audit.meta.canonical.status, "mismatch");
  assert.equal(audit.meta.robots.noindex, true);
  assert.equal(audit.meta.robots.nofollow, true);
  assert.equal(audit.imagesSummary.missingAltCount, 2);
  assert.equal(audit.imagesSummary.emptyAltCount, 3);
  assert.equal(audit.imagesSummary.emptyAltRatio, 0.5);

  const ids = new Map(audit.issues.map((i) => [i.id, i]));
  assert.equal(ids.get("title-short")?.severity, "warning");
  assert.equal(ids.get("description-missing")?.severity, "critical");
  assert.equal(ids.get("canonical-mismatch")?.severity, "warning");
  assert.equal(ids.get("robots-noindex")?.severity, "warning");
  assert.equal(ids.get("h1-missing")?.severity, "critical");
  assert.equal(ids.get("images-missing-alt")?.severity, "warning");
  assert.equal(ids.get("images-high-empty-alt")?.severity, "warning");
  assert.equal(ids.get("schema-missing")?.severity, "warning");

  // Priority ordering: critical before warning before pass
  const firstWarningIdx = audit.issues.findIndex((i) => i.severity === "warning");
  const lastCriticalIdx = audit.issues.findLastIndex((i) => i.severity === "critical");
  assert.ok(lastCriticalIdx < firstWarningIdx);
});

test("auditDocumentSnapshot detects multiple H1s and skipped heading levels (H1 -> H3, H2 -> H5)", () => {
  const audit = auditDocumentSnapshot({
    url: "https://docs.gridcraft.app/architecture",
    title: "Architecture & Data Flow Guide | GridCraft",
    metaDescription: "Explore GridCraft architecture, deterministic sync queues, conflict resolution, and modular storage adapters in production.",
    canonical: "https://docs.gridcraft.app/architecture",
    lang: "en",
    headings: [
      { level: 1, text: "Architecture Guide" },
      { level: 3, text: "Sync Engine" },
      { level: 2, text: "Storage Layer" },
      { level: 5, text: "IndexedDB Partitioning" },
      { level: 1, text: "Duplicate Main Heading" }
    ],
    images: [],
    ogTags: {
      "og:title": "Architecture",
      "og:description": "Architecture guide",
      "og:image": "https://docs.gridcraft.app/og.png",
      "og:url": "https://docs.gridcraft.app/architecture",
      "og:type": "article"
    },
    twitterTags: {
      "twitter:card": "summary_large_image",
      "twitter:title": "Architecture",
      "twitter:description": "Architecture guide",
      "twitter:image": "https://docs.gridcraft.app/og.png"
    },
    jsonLdBlocks: []
  });

  assert.equal(audit.headingsSummary.h1Count, 2);
  assert.equal(audit.headingsSummary.skips.length, 2);
  assert.deepEqual(audit.headingsSummary.skips[0].missingLevels, ["H2"]);
  assert.deepEqual(audit.headingsSummary.skips[1].missingLevels, ["H3", "H4"]);
  assert.equal(audit.headingsSummary.outline[1].skippedFrom, 1);
  assert.equal(audit.headingsSummary.outline[3].skippedFrom, 2);

  const issueIds = new Set(audit.issues.map((i) => i.id));
  assert.ok(issueIds.has("h1-multiple"));
  assert.ok(issueIds.has("headings-skipped"));
});

test("auditDocumentSnapshot validates Product, FAQPage, Article, SoftwareApplication, BreadcrumbList & invalid JSON-LD", () => {
  const productMissingOffers = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Apex Carbon Tripod",
    image: "https://northstar-optics.co/tripod.jpg"
  });

  const faqWithGraphAndWarning = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "FAQPage",
        name: "Tripod FAQ",
        mainEntity: [
          {
            "@type": "Question",
            name: "What is the maximum payload?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Supports up to 18 kg."
            }
          },
          {
            "@type": "Question",
            name: "Is a ball head included?"
          }
        ]
      },
      {
        "@type": "https://schema.org/BlogPosting",
        headline: "Carbon Fiber Rigidity Benchmarks",
        author: { "@type": "Person", name: "Elena Vance" },
        datePublished: "2026-09-14"
      },
      {
        "@type": "SoftwareApplication",
        name: "LensCalc Pro",
        applicationCategory: "PhotographyApplication",
        offers: { "@type": "Offer", price: "29.00", priceCurrency: "USD" }
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: "https://northstar-optics.co" },
          { "@type": "ListItem", position: 2, name: "Tripods" }
        ]
      }
    ]
  });

  const invalidJsonBlock = '{ "@context": "https://schema.org", "@type": "Product", broken_token }';

  const audit = auditDocumentSnapshot({
    ...buildHealthySnapshot(),
    jsonLdBlocks: [productMissingOffers, faqWithGraphAndWarning, invalidJsonBlock]
  });

  assert.equal(audit.schema.totalBlocks, 3);
  assert.equal(audit.schema.validBlockCount, 2);
  assert.equal(audit.schema.invalidBlockCount, 1);
  assert.equal(audit.schema.blocks[2].valid, false);
  assert.ok(audit.schema.blocks[2].error.length > 0);

  const productNode = audit.schema.nodes.find((n) => n.matchedRule === "Product");
  assert.ok(productNode);
  assert.equal(productNode.valid, false);
  assert.deepEqual(productNode.missingRequired, ["offers"]);
  assert.ok(productNode.missingRecommended.includes("sku"));

  const faqNode = audit.schema.nodes.find((n) => n.matchedRule === "FAQPage");
  assert.ok(faqNode);
  assert.equal(faqNode.valid, true);
  assert.ok(faqNode.warnings.some((w) => w.includes("acceptedAnswer.text")));

  const articleNode = audit.schema.nodes.find((n) => n.matchedRule === "Article");
  assert.ok(articleNode);
  assert.equal(articleNode.valid, true);
  assert.ok(articleNode.missingRecommended.includes("publisher"));

  const appNode = audit.schema.nodes.find((n) => n.matchedRule === "SoftwareApplication");
  assert.ok(appNode);
  assert.equal(appNode.valid, true);

  const breadcrumbNode = audit.schema.nodes.find((n) => n.matchedRule === "BreadcrumbList");
  assert.ok(breadcrumbNode);
  assert.equal(breadcrumbNode.valid, true);

  const issueIds = new Set(audit.issues.map((i) => i.id));
  assert.ok(issueIds.has("schema-invalid-json"));
  assert.ok(issueIds.has("schema-missing-required"));
  assert.ok(issueIds.has("schema-recommended-props"));
});

test("checkLinksStatus enforces bounded concurrency, HEAD->GET fallback, and 200/301/404 classification", async () => {
  let activeRequests = 0;
  let maxObservedConcurrency = 0;
  const callLog = [];

  const mockFetch = async (url, init = {}) => {
    activeRequests += 1;
    maxObservedConcurrency = Math.max(maxObservedConcurrency, activeRequests);
    callLog.push({ url, method: init.method });

    await new Promise((resolve) => setTimeout(resolve, 15));

    try {
      if (url.includes("/ok")) {
        return { status: 200, ok: true, redirected: false, url };
      }
      if (url.includes("/moved")) {
        return {
          status: 301,
          ok: false,
          redirected: true,
          url,
          headers: new Headers({ location: "https://northstar-optics.co/new-target" })
        };
      }
      if (url.includes("/head-blocked")) {
        if (init.method === "HEAD") {
          return { status: 405, ok: false, redirected: false, url };
        }
        return { status: 200, ok: true, redirected: false, url };
      }
      if (url.includes("/missing")) {
        return { status: 404, ok: false, redirected: false, url };
      }
      if (url.includes("/network-err")) {
        throw new TypeError("DNS lookup failed");
      }
      return { status: 503, ok: false, redirected: false, url };
    } finally {
      activeRequests -= 1;
    }
  };

  const progressUpdates = [];
  const checkResult = await checkLinksStatus(
    [
      "https://northstar-optics.co/ok#intro",
      "https://northstar-optics.co/ok", // duplicate after hash strip
      "mailto:support@northstar-optics.co", // non-http ignored
      "https://northstar-optics.co/moved",
      "https://northstar-optics.co/head-blocked",
      "https://northstar-optics.co/missing",
      "https://northstar-optics.co/network-err"
    ],
    mockFetch,
    2,
    {
      timeoutMs: 2000,
      onProgress: (p) => progressUpdates.push(p.completed)
    }
  );

  assert.ok(maxObservedConcurrency <= 2, `Concurrency exceeded 2: ${maxObservedConcurrency}`);
  assert.equal(checkResult.total, 5);
  assert.deepEqual(progressUpdates, [1, 2, 3, 4, 5]);
  assert.deepEqual(checkResult.summary, {
    total: 5,
    ok: 2,
    redirect: 1,
    broken: 2
  });

  const byUrl = new Map(checkResult.results.map((r) => [r.url, r]));
  assert.equal(byUrl.get("https://northstar-optics.co/ok").category, "ok");
  assert.equal(byUrl.get("https://northstar-optics.co/ok").methodUsed, "HEAD");

  assert.equal(byUrl.get("https://northstar-optics.co/moved").category, "redirect");
  assert.equal(byUrl.get("https://northstar-optics.co/moved").status, 301);

  assert.equal(byUrl.get("https://northstar-optics.co/head-blocked").category, "ok");
  assert.equal(byUrl.get("https://northstar-optics.co/head-blocked").methodUsed, "GET");

  assert.equal(byUrl.get("https://northstar-optics.co/missing").category, "broken");
  assert.equal(byUrl.get("https://northstar-optics.co/missing").status, 404);

  assert.equal(byUrl.get("https://northstar-optics.co/network-err").category, "broken");
  assert.equal(byUrl.get("https://northstar-optics.co/network-err").status, 0);
  assert.match(byUrl.get("https://northstar-optics.co/network-err").error, /DNS lookup failed/);

  // Verify 405 triggered HEAD then GET fallback
  const fallbackCalls = callLog.filter((c) => c.url.includes("/head-blocked")).map((c) => c.method);
  assert.deepEqual(fallbackCalls, ["HEAD", "GET"]);
});

test("exportAuditReport serializes valid JSON and RFC-4180 CSV with link results", async () => {
  const snapshot = buildHealthySnapshot();
  snapshot.title = 'Lens "Pro", Series 2';
  const audit = auditDocumentSnapshot(snapshot);
  const linkChecks = await checkLinksStatus(
    ["https://northstar-optics.co/ok", "https://northstar-optics.co/broken"],
    async (url) => ({ status: url.includes("broken") ? 404 : 200, ok: !url.includes("broken"), url }),
    2
  );

  const enriched = { ...audit, linkChecks };

  const jsonOutput = exportAuditReport(enriched, "json");
  const parsed = JSON.parse(jsonOutput);
  assert.equal(parsed.url, snapshot.url);
  assert.equal(parsed.linkChecks.summary.broken, 1);
  assert.equal(parsed.schema.nodes.length, 2);

  const csvOutput = exportAuditReport(enriched, "csv");
  const lines = csvOutput.split("\r\n");
  assert.ok(lines[0].startsWith("section,severity,category,title,details,recommendation,url,score"));
  assert.ok(lines.some((line) => line.startsWith("summary,info,Score,")));
  assert.ok(lines.some((line) => line.startsWith("schema,")));
  assert.ok(lines.some((line) => line.includes("https://northstar-optics.co/broken")));

  assert.throws(() => exportAuditReport(enriched, "xml"), /Unsupported export format/);
});

test("checkLinksStatus handles empty URL lists and enforces request timeouts cleanly", async () => {
  const emptyResult = await checkLinksStatus([], async () => ({ status: 200 }));
  assert.deepEqual(emptyResult, {
    total: 0,
    summary: { total: 0, ok: 0, redirect: 0, broken: 0 },
    results: []
  });

  const slowFetch = (_url, init = {}) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve({ status: 200, ok: true }), 250);
      init.signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new Error("Aborted"));
        },
        { once: true }
      );
    });

  const timedOut = await checkLinksStatus(
    ["https://northstar-optics.co/slow-endpoint"],
    slowFetch,
    1,
    { timeoutMs: 25 }
  );

  assert.equal(timedOut.total, 1);
  assert.equal(timedOut.summary.broken, 1);
  assert.equal(timedOut.results[0].category, "broken");
  assert.match(timedOut.results[0].error, /timed out/i);
});

test("auditDocumentSnapshot resolves relative canonicals, flags invalid canonicals, and validates Organization & WebPage", () => {
  const relativeCanon = auditDocumentSnapshot({
    ...buildHealthySnapshot(),
    url: "https://northstar-optics.co/guides/cinema-lenses?view=print",
    canonical: "/guides/cinema-lenses?view=print#top"
  });
  assert.equal(relativeCanon.meta.canonical.status, "match");

  const invalidCanonAndEntities = auditDocumentSnapshot({
    ...buildHealthySnapshot(),
    canonical: "javascript:void(0)",
    canonicalCount: 2,
    jsonLdBlocks: [
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "GridCraft Studio"
      }),
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "Studio Overview"
      }),
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Product",
        name: "Matte Box MK2",
        image: "https://northstar-optics.co/mattebox.jpg",
        offers: { "@type": "Offer", availability: "https://schema.org/InStock" }
      })
    ]
  });

  assert.equal(invalidCanonAndEntities.meta.canonical.status, "invalid");
  const ids = new Set(invalidCanonAndEntities.issues.map((i) => i.id));
  assert.ok(ids.has("canonical-invalid"));
  assert.ok(ids.has("canonical-duplicate"));
  assert.ok(ids.has("schema-missing-required"));

  const orgNode = invalidCanonAndEntities.schema.nodes.find((n) => n.matchedRule === "Organization");
  const webNode = invalidCanonAndEntities.schema.nodes.find((n) => n.matchedRule === "WebPage");
  const prodNode = invalidCanonAndEntities.schema.nodes.find((n) => n.matchedRule === "Product");
  assert.deepEqual(orgNode.missingRequired, ["url"]);
  assert.deepEqual(webNode.missingRequired, ["url"]);
  assert.ok(prodNode.warnings.some((w) => w.includes("missing price or lowPrice")));
  assert.ok(prodNode.warnings.some((w) => w.includes("missing priceCurrency")));
});

test("checkLinksStatus classifies opaqueredirect as redirect and falls back to GET on 403 HEAD", async () => {
  const result = await checkLinksStatus(
    [
      "https://northstar-optics.co/cross-origin-redirect",
      "https://northstar-optics.co/waf-blocks-head"
    ],
    async (url, init = {}) => {
      if (url.includes("cross-origin-redirect")) {
        return { type: "opaqueredirect", status: 0, ok: false, url };
      }
      if (init.method === "HEAD") {
        return { status: 403, ok: false, url };
      }
      return { status: 200, ok: true, url };
    },
    2
  );

  assert.equal(result.summary.redirect, 1);
  assert.equal(result.summary.ok, 1);
  assert.equal(result.results[0].category, "redirect");
  assert.equal(result.results[1].category, "ok");
  assert.equal(result.results[1].methodUsed, "GET");
});


