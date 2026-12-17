import { extractAndValidateNodes } from "./schema-specs.mjs";

const CORE_OG_TAGS = ["og:title", "og:description", "og:image", "og:url", "og:type"];
const CORE_TWITTER_TAGS = ["twitter:card", "twitter:title", "twitter:description", "twitter:image"];
const VALID_TWITTER_CARDS = new Set(["summary", "summary_large_image", "app", "player"]);

const SEVERITY_RANK = {
  critical: 0,
  warning: 1,
  pass: 2
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeTagMap(rawMap, prefix) {
  const normalized = {};
  if (!rawMap || typeof rawMap !== "object") return normalized;
  for (const [rawKey, rawValue] of Object.entries(rawMap)) {
    const cleanKey = String(rawKey || "").trim().toLowerCase();
    if (!cleanKey) continue;
    const key = cleanKey.startsWith(prefix) ? cleanKey : `${prefix}${cleanKey}`;
    const value = typeof rawValue === "string" ? rawValue.trim() : String(rawValue ?? "").trim();
    if (value) normalized[key] = value;
  }
  return normalized;
}

function stripHash(urlObj) {
  const clone = new URL(urlObj.href);
  clone.hash = "";
  return clone.href;
}

function safeParseUrl(rawUrl, baseUrl) {
  try {
    return baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
  } catch {
    return null;
  }
}

function evaluateCanonical(rawCanonical, canonicalCount, pageUrl) {
  const trimmed = String(rawCanonical || "").trim();
  const count = Number.isFinite(canonicalCount) ? canonicalCount : trimmed ? 1 : 0;

  if (!trimmed) {
    return {
      raw: "",
      resolved: null,
      status: "missing",
      count
    };
  }

  const pageUrlObj = pageUrl ? safeParseUrl(pageUrl) : null;
  const canonicalObj = safeParseUrl(trimmed, pageUrlObj ? pageUrlObj.href : undefined);

  if (!canonicalObj || !/^https?:$/i.test(canonicalObj.protocol)) {
    return {
      raw: trimmed,
      resolved: null,
      status: "invalid",
      count
    };
  }

  if (!pageUrlObj) {
    return {
      raw: trimmed,
      resolved: stripHash(canonicalObj),
      status: "present",
      count
    };
  }

  const normalizedPage = stripHash(pageUrlObj);
  const normalizedCanonical = stripHash(canonicalObj);

  return {
    raw: trimmed,
    resolved: normalizedCanonical,
    status: normalizedPage === normalizedCanonical ? "match" : "mismatch",
    count
  };
}

function evaluateHeadings(rawHeadings) {
  const list = Array.isArray(rawHeadings) ? rawHeadings : [];
  const counts = { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 };
  const outline = [];
  const skips = [];
  let emptyCount = 0;

  for (const item of list) {
    const level = Number(item?.level);
    if (!Number.isInteger(level) || level < 1 || level > 6) continue;
    const text = String(item?.text ?? "").replace(/\s+/g, " ").trim();
    if (!text) emptyCount += 1;
    counts[`h${level}`] += 1;
    outline.push({
      index: outline.length,
      level,
      text,
      id: item?.id ? String(item.id) : "",
      skippedFrom: null
    });
  }

  for (let i = 1; i < outline.length; i += 1) {
    const prev = outline[i - 1];
    const curr = outline[i];
    if (curr.level > prev.level + 1) {
      const missingLevels = [];
      for (let lvl = prev.level + 1; lvl < curr.level; lvl += 1) {
        missingLevels.push(`H${lvl}`);
      }
      curr.skippedFrom = prev.level;
      skips.push({
        index: i,
        fromLevel: prev.level,
        toLevel: curr.level,
        missingLevels,
        fromText: prev.text,
        toText: curr.text
      });
    }
  }

  return {
    total: outline.length,
    h1Count: counts.h1,
    counts,
    emptyCount,
    skips,
    outline
  };
}

function evaluateImages(rawImages) {
  const list = Array.isArray(rawImages) ? rawImages : [];
  let missingAltCount = 0;
  let emptyAltCount = 0;
  let withAltCount = 0;
  const missingSamples = [];

  for (const img of list) {
    const src = String(img?.src ?? "").trim();
    const hasAltAttr = img?.hasAlt !== false && img?.alt !== null && img?.alt !== undefined;
    if (!hasAltAttr) {
      missingAltCount += 1;
      if (missingSamples.length < 10) missingSamples.push(src || "(inline image)");
    } else if (String(img.alt).trim() === "") {
      emptyAltCount += 1;
    } else {
      withAltCount += 1;
    }
  }

  const totalImages = list.length;
  const emptyAltRatio = totalImages > 0 ? Number((emptyAltCount / totalImages).toFixed(4)) : 0;
  const missingAltRatio = totalImages > 0 ? Number((missingAltCount / totalImages).toFixed(4)) : 0;

  return {
    totalImages,
    withAltCount,
    emptyAltCount,
    missingAltCount,
    emptyAltRatio,
    missingAltRatio,
    missingSamples
  };
}

function evaluateSocialTags(rawTags, prefix, requiredKeys) {
  const tags = normalizeTagMap(rawTags, prefix);
  const present = requiredKeys.filter((key) => Boolean(tags[key]));
  const missing = requiredKeys.filter((key) => !tags[key]);
  const completeness = requiredKeys.length > 0
    ? Math.round((present.length / requiredKeys.length) * 100)
    : 100;

  return {
    tags,
    present,
    missing,
    completeness
  };
}

function evaluateSchemaBlocks(rawBlocks) {
  const list = Array.isArray(rawBlocks) ? rawBlocks : [];
  const blocks = [];
  const nodes = [];
  let validBlockCount = 0;
  let invalidBlockCount = 0;

  list.forEach((rawBlock, blockIndex) => {
    if (rawBlock && typeof rawBlock === "object") {
      validBlockCount += 1;
      const blockNodes = extractAndValidateNodes(rawBlock, blockIndex);
      nodes.push(...blockNodes);
      blocks.push({
        index: blockIndex,
        valid: true,
        error: null,
        hasContext: Boolean(rawBlock["@context"]),
        parsed: rawBlock,
        nodeCount: blockNodes.length
      });
      return;
    }

    const rawText = String(rawBlock ?? "").trim();
    if (!rawText) {
      invalidBlockCount += 1;
      blocks.push({
        index: blockIndex,
        valid: false,
        error: "Empty JSON-LD script block",
        hasContext: false,
        parsed: null,
        nodeCount: 0
      });
      return;
    }

    try {
      const parsed = JSON.parse(rawText);
      validBlockCount += 1;
      const hasContext = Array.isArray(parsed)
        ? parsed.some((entry) => entry && typeof entry === "object" && Boolean(entry["@context"]))
        : Boolean(parsed && typeof parsed === "object" && parsed["@context"]);
      const blockNodes = extractAndValidateNodes(parsed, blockIndex);
      nodes.push(...blockNodes);
      blocks.push({
        index: blockIndex,
        valid: true,
        error: null,
        hasContext,
        parsed,
        nodeCount: blockNodes.length
      });
    } catch (err) {
      invalidBlockCount += 1;
      blocks.push({
        index: blockIndex,
        valid: false,
        error: err instanceof Error ? err.message : String(err),
        hasContext: false,
        parsed: null,
        rawSnippet: rawText.slice(0, 180),
        nodeCount: 0
      });
    }
  });

  const typesDetected = [...new Set(nodes.flatMap((n) => n.types))];
  const invalidNodes = nodes.filter((n) => !n.valid);
  const nodesWithMissingRecommended = nodes.filter((n) => n.missingRecommended.length > 0);

  return {
    totalBlocks: list.length,
    validBlockCount,
    invalidBlockCount,
    typesDetected,
    nodes,
    invalidNodes,
    nodesWithMissingRecommended,
    blocks
  };
}

function evaluateLinksSummary(rawLinks, pageUrl) {
  const list = Array.isArray(rawLinks) ? rawLinks : [];
  const pageObj = pageUrl ? safeParseUrl(pageUrl) : null;
  const checkableSet = new Set();
  let internalCount = 0;
  let externalCount = 0;
  let nofollowCount = 0;
  let nonHttpCount = 0;

  const items = [];

  for (const entry of list) {
    const hrefRaw = typeof entry === "string" ? entry : String(entry?.href ?? "").trim();
    if (!hrefRaw) continue;
    const text = typeof entry === "string" ? "" : String(entry?.text ?? "").trim();
    const rel = typeof entry === "string" ? "" : String(entry?.rel ?? "").toLowerCase();

    const parsed = safeParseUrl(hrefRaw, pageObj ? pageObj.href : undefined);
    if (!parsed || !/^https?:$/i.test(parsed.protocol)) {
      nonHttpCount += 1;
      continue;
    }

    const cleanHref = stripHash(parsed);
    const isExternal = pageObj ? parsed.origin !== pageObj.origin : Boolean(entry?.isExternal);
    if (isExternal) externalCount += 1;
    else internalCount += 1;

    if (rel.split(/\s+/).includes("nofollow")) nofollowCount += 1;

    checkableSet.add(cleanHref);
    items.push({
      href: cleanHref,
      text,
      rel,
      isExternal
    });
  }

  return {
    totalRawLinks: list.length,
    httpLinksCount: items.length,
    uniqueCheckableCount: checkableSet.size,
    internalCount,
    externalCount,
    nofollowCount,
    nonHttpCount,
    checkableUrls: [...checkableSet],
    items
  };
}

function evaluateHreflang(rawHreflang) {
  const list = Array.isArray(rawHreflang) ? rawHreflang : [];
  const entries = [];
  let hasXDefault = false;
  let invalidCount = 0;

  for (const item of list) {
    const lang = String(item?.lang ?? "").trim();
    const href = String(item?.href ?? "").trim();
    if (!lang || !href) {
      invalidCount += 1;
      continue;
    }
    if (lang.toLowerCase() === "x-default") hasXDefault = true;
    entries.push({ lang, href });
  }

  return {
    count: entries.length,
    hasXDefault,
    invalidCount,
    entries
  };
}

function getScoreGrade(score) {
  if (score >= 90) return "Excellent";
  if (score >= 75) return "Good";
  if (score >= 50) return "Needs Work";
  return "Critical";
}

/**
 * Audit a structured DOM snapshot for Technical SEO & Schema.org compliance.
 * @param {object} snapshot
 */
export function auditDocumentSnapshot(snapshot = {}) {
  const pageUrl = String(snapshot.url ?? "").trim();
  const title = String(snapshot.title ?? "").replace(/\s+/g, " ").trim();
  const metaDescription = String(snapshot.metaDescription ?? "").replace(/\s+/g, " ").trim();
  const robotsRaw = String(snapshot.robots ?? "").trim();
  const lang = String(snapshot.lang ?? "").trim();
  const viewport = String(snapshot.viewport ?? "").trim();

  const issues = [];
  let score = 100;

  const pushIssue = (id, category, severity, titleText, message, recommendation, deduction = 0) => {
    score -= deduction;
    issues.push({
      id,
      category,
      severity,
      title: titleText,
      message,
      recommendation
    });
  };

  // 1. Title check (30..60 optimal)
  if (!title) {
    pushIssue(
      "title-missing",
      "Meta",
      "critical",
      "Missing <title> tag",
      "No document title was found on the page.",
      "Add a unique, descriptive <title> between 30 and 60 characters.",
      15
    );
  } else if (title.length < 30) {
    pushIssue(
      "title-short",
      "Meta",
      "warning",
      "Title tag is short",
      `Title is ${title.length} characters (recommended 30–60).`,
      "Expand the title with primary topic keywords without exceeding 60 characters.",
      5
    );
  } else if (title.length > 60) {
    pushIssue(
      "title-long",
      "Meta",
      "warning",
      "Title tag exceeds 60 characters",
      `Title is ${title.length} characters and may truncate in search results.`,
      "Trim the title to 30–60 characters with core keywords near the start.",
      5
    );
  } else {
    pushIssue(
      "title-optimal",
      "Meta",
      "pass",
      "Title length is optimal",
      `Title is ${title.length} characters (30–60 optimal range).`,
      "Keep title unique per indexable URL."
    );
  }

  // 2. Meta description check (120..160 optimal)
  if (!metaDescription) {
    pushIssue(
      "description-missing",
      "Meta",
      "critical",
      "Missing meta description",
      "No <meta name=\"description\"> content found.",
      "Add a compelling summary between 120 and 160 characters.",
      12
    );
  } else if (metaDescription.length < 120) {
    pushIssue(
      "description-short",
      "Meta",
      "warning",
      "Meta description is short",
      `Meta description is ${metaDescription.length} characters (recommended 120–160).`,
      "Expand the description to 120–160 characters to maximize SERP snippet space.",
      4
    );
  } else if (metaDescription.length > 160) {
    pushIssue(
      "description-long",
      "Meta",
      "warning",
      "Meta description exceeds 160 characters",
      `Meta description is ${metaDescription.length} characters and may truncate.`,
      "Condense the meta description into 120–160 characters.",
      4
    );
  } else {
    pushIssue(
      "description-optimal",
      "Meta",
      "pass",
      "Meta description length is optimal",
      `Meta description is ${metaDescription.length} characters (120–160 optimal range).`,
      "Keep meta descriptions aligned with search intent."
    );
  }

  // 3. Canonical check
  const canonical = evaluateCanonical(snapshot.canonical, snapshot.canonicalCount, pageUrl);
  if (canonical.status === "missing") {
    pushIssue(
      "canonical-missing",
      "Indexability",
      "warning",
      "Missing canonical URL",
      "No <link rel=\"canonical\"> tag was found.",
      "Add a self-referencing canonical URL to consolidate duplicate URL variants.",
      6
    );
  } else if (canonical.status === "invalid") {
    pushIssue(
      "canonical-invalid",
      "Indexability",
      "critical",
      "Invalid canonical URL",
      `Canonical value "${canonical.raw}" is not a valid HTTP(S) URL.`,
      "Set a valid absolute canonical URL.",
      8
    );
  } else if (canonical.status === "mismatch") {
    pushIssue(
      "canonical-mismatch",
      "Indexability",
      "warning",
      "Canonical points to another URL",
      `Canonical resolves to ${canonical.resolved} instead of ${pageUrl}.`,
      "Verify whether this page should consolidate signals elsewhere or self-canonicalize.",
      4
    );
  } else {
    pushIssue(
      "canonical-match",
      "Indexability",
      "pass",
      "Canonical URL is valid and matching",
      canonical.resolved
        ? `Canonical points cleanly to ${canonical.resolved}.`
        : "Canonical tag is configured.",
      "No action needed."
    );
  }

  if (canonical.count > 1) {
    pushIssue(
      "canonical-duplicate",
      "Indexability",
      "warning",
      "Multiple canonical tags detected",
      `Found ${canonical.count} <link rel="canonical"> elements on the page.`,
      "Output a single canonical link tag in <head> to prevent conflicting signals.",
      5
    );
  }

  // 4. Robots meta check
  const robotDirectives = robotsRaw
    ? robotsRaw.toLowerCase().split(/[\s,]+/).filter(Boolean)
    : [];
  const hasNoindex = robotDirectives.includes("noindex") || robotDirectives.includes("none");
  const hasNofollow = robotDirectives.includes("nofollow") || robotDirectives.includes("none");

  if (hasNoindex) {
    pushIssue(
      "robots-noindex",
      "Indexability",
      "warning",
      "Page blocks search indexing (noindex)",
      `Robots directive "${robotsRaw}" prevents search engines from indexing this URL.`,
      "Remove noindex if this page should rank in organic search.",
      10
    );
  } else {
    pushIssue(
      "robots-indexable",
      "Indexability",
      "pass",
      "Page is indexable",
      robotsRaw ? `Robots directives: "${robotsRaw}".` : "No restrictive meta robots noindex directive found.",
      "Keep indexable status consistent with XML sitemaps."
    );
  }

  // 5. HTML lang attribute
  if (!lang) {
    pushIssue(
      "html-lang-missing",
      "Localization",
      "warning",
      "Missing <html lang> attribute",
      "The root <html> element does not declare a language code.",
      "Set a valid BCP-47 language tag (for example lang=\"en\") on <html>.",
      3
    );
  } else {
    pushIssue(
      "html-lang-present",
      "Localization",
      "pass",
      "HTML language declared",
      `Document language is set to "${lang}".`,
      "Ensure lang matches the primary page copy."
    );
  }

  // 6. Heading hierarchy
  const headingsSummary = evaluateHeadings(snapshot.headings);
  if (headingsSummary.h1Count === 0) {
    pushIssue(
      "h1-missing",
      "Headings",
      "critical",
      "Missing <h1> heading",
      "No <h1> element was found on the page.",
      "Include one clear <h1> heading summarizing the main page topic.",
      12
    );
  } else if (headingsSummary.h1Count > 1) {
    pushIssue(
      "h1-multiple",
      "Headings",
      "warning",
      "Multiple <h1> headings detected",
      `Found ${headingsSummary.h1Count} <h1> elements; single primary <h1> is recommended.`,
      "Reserve <h1> for the primary headline and use <h2>–<h6> for subsections.",
      5
    );
  } else {
    pushIssue(
      "h1-single",
      "Headings",
      "pass",
      "Single <h1> heading present",
      `Primary H1: "${headingsSummary.outline.find((h) => h.level === 1)?.text || ""}".`,
      "Keep H1 aligned with the page title."
    );
  }

  if (headingsSummary.skips.length > 0) {
    const skipList = headingsSummary.skips
      .map((s) => `H${s.fromLevel} -> H${s.toLevel}`)
      .join(", ");
    pushIssue(
      "headings-skipped",
      "Headings",
      "warning",
      "Skipped heading hierarchy levels",
      `Detected ${headingsSummary.skips.length} heading level jump(s): ${skipList}.`,
      "Step headings sequentially without skipping levels (H1 -> H2 -> H3).",
      5
    );
  } else if (headingsSummary.total > 0) {
    pushIssue(
      "headings-sequential",
      "Headings",
      "pass",
      "Heading hierarchy is sequential",
      `Evaluated ${headingsSummary.total} heading(s) with zero skipped levels.`,
      "Maintain clean nested outline structure."
    );
  }

  if (headingsSummary.emptyCount > 0) {
    pushIssue(
      "headings-empty",
      "Headings",
      "warning",
      "Empty heading element(s) detected",
      `${headingsSummary.emptyCount} heading tag(s) have no visible text.`,
      "Remove empty heading tags or add descriptive text.",
      2
    );
  }

  // 7. Image accessibility
  const imagesSummary = evaluateImages(snapshot.images);
  if (imagesSummary.totalImages === 0) {
    pushIssue(
      "images-none",
      "Accessibility",
      "pass",
      "No images requiring alt checks",
      "0 <img> tags found in snapshot.",
      "Add descriptive alt text whenever images are added."
    );
  } else {
    if (imagesSummary.missingAltCount > 0) {
      const penalty = Math.min(8, 3 + imagesSummary.missingAltCount);
      pushIssue(
        "images-missing-alt",
        "Accessibility",
        "warning",
        "Images missing alt attribute",
        `${imagesSummary.missingAltCount} of ${imagesSummary.totalImages} image(s) lack an alt attribute.`,
        "Add meaningful alt attributes to content images, or alt=\"\" for purely decorative graphics.",
        penalty
      );
    }
    if (imagesSummary.emptyAltCount > 0 && imagesSummary.emptyAltRatio >= 0.5) {
      pushIssue(
        "images-high-empty-alt",
        "Accessibility",
        "warning",
        "High ratio of empty alt=\"\" attributes",
        `${Math.round(imagesSummary.emptyAltRatio * 100)}% (${imagesSummary.emptyAltCount}/${imagesSummary.totalImages}) of images have empty alt text.`,
        "Ensure informative images use descriptive alt text rather than empty strings.",
        3
      );
    }
    if (imagesSummary.missingAltCount === 0 && imagesSummary.emptyAltRatio < 0.5) {
      pushIssue(
        "images-alt-ok",
        "Accessibility",
        "pass",
        "Image alt attributes present",
        `All ${imagesSummary.totalImages} image(s) declare alt attributes (${imagesSummary.withAltCount} descriptive).`,
        "Continue providing concise alt descriptions."
      );
    }
  }

  // 8. OpenGraph & Twitter cards
  const openGraph = evaluateSocialTags(snapshot.ogTags, "og:", CORE_OG_TAGS);
  if (openGraph.missing.length === 0) {
    pushIssue(
      "og-complete",
      "Social",
      "pass",
      "OpenGraph tags complete",
      `All ${CORE_OG_TAGS.length} core OpenGraph tags are present.`,
      "Preview social cards periodically after content updates."
    );
  } else {
    const allMissing = openGraph.present.length === 0;
    pushIssue(
      "og-incomplete",
      "Social",
      "warning",
      allMissing ? "Missing OpenGraph metadata" : "Incomplete OpenGraph metadata",
      `Missing OpenGraph tags: ${openGraph.missing.join(", ")}.`,
      "Define og:title, og:description, og:image, og:url, and og:type for social sharing.",
      allMissing ? 6 : 4
    );
  }

  const twitter = evaluateSocialTags(snapshot.twitterTags, "twitter:", CORE_TWITTER_TAGS);
  const twitterCardVal = (twitter.tags["twitter:card"] || "").toLowerCase();
  if (twitter.missing.length === 0 && VALID_TWITTER_CARDS.has(twitterCardVal)) {
    pushIssue(
      "twitter-complete",
      "Social",
      "pass",
      "Twitter Card tags complete",
      `Twitter Card (${twitterCardVal}) and metadata tags are populated.`,
      "No action needed."
    );
  } else {
    const allMissing = twitter.present.length === 0;
    const extraCardMsg = twitterCardVal && !VALID_TWITTER_CARDS.has(twitterCardVal)
      ? ` Invalid twitter:card "${twitterCardVal}".`
      : "";
    pushIssue(
      "twitter-incomplete",
      "Social",
      "warning",
      allMissing ? "Missing Twitter Card metadata" : "Incomplete Twitter Card metadata",
      `Missing Twitter tags: ${twitter.missing.join(", ") || "none"}.${extraCardMsg}`.trim(),
      "Provide twitter:card (summary_large_image), twitter:title, twitter:description, and twitter:image.",
      allMissing ? 4 : 2
    );
  }

  // 9. JSON-LD Schema.org validation
  const schema = evaluateSchemaBlocks(snapshot.jsonLdBlocks);
  if (schema.totalBlocks === 0) {
    pushIssue(
      "schema-missing",
      "Schema.org",
      "warning",
      "No JSON-LD structured data found",
      "No <script type=\"application/ld+json\"> blocks detected on this page.",
      "Add relevant Schema.org JSON-LD (WebPage, Organization, Article, Product, or FAQPage).",
      5
    );
  } else {
    if (schema.invalidBlockCount > 0) {
      const invalidDetail = schema.blocks
        .filter((b) => !b.valid)
        .map((b) => `#${b.index + 1} (${b.error})`)
        .join("; ");
      pushIssue(
        "schema-invalid-json",
        "Schema.org",
        "critical",
        "Invalid JSON-LD syntax detected",
        `${schema.invalidBlockCount} JSON-LD block(s) failed parsing: ${invalidDetail}.`,
        "Fix JSON syntax errors so search crawlers can parse your structured data.",
        Math.min(20, schema.invalidBlockCount * 10)
      );
    }

    const blocksMissingContext = schema.blocks.filter((b) => b.valid && !b.hasContext);
    if (blocksMissingContext.length > 0) {
      pushIssue(
        "schema-missing-context",
        "Schema.org",
        "warning",
        "JSON-LD block missing @context",
        `${blocksMissingContext.length} valid JSON-LD block(s) omit "@context": "https://schema.org".`,
        "Include \"@context\": \"https://schema.org\" at the root of every JSON-LD block.",
        3
      );
    }

    if (schema.invalidNodes.length > 0) {
      const summaryText = schema.invalidNodes
        .map((n) => `${n.types.join("/")} missing [${n.missingRequired.join(", ")}]`)
        .join("; ");
      pushIssue(
        "schema-missing-required",
        "Schema.org",
        "critical",
        "Schema.org nodes missing required properties",
        summaryText,
        "Populate all required Schema.org properties to qualify for rich results.",
        Math.min(12, schema.invalidNodes.length * 6)
      );
    } else if (schema.validBlockCount > 0 && schema.nodes.length > 0) {
      pushIssue(
        "schema-required-ok",
        "Schema.org",
        "pass",
        "Schema.org required properties satisfied",
        `Validated ${schema.nodes.length} entity node(s): ${schema.typesDetected.join(", ")}.`,
        "Review recommended properties below to maximize rich snippet eligibility."
      );
    }

    const nodesWithWarningsOrRec = schema.nodes.filter(
      (n) => n.missingRecommended.length > 0 || n.warnings.length > 0
    );
    if (nodesWithWarningsOrRec.length > 0) {
      const detail = nodesWithWarningsOrRec
        .map((n) => {
          const parts = [];
          if (n.missingRecommended.length > 0) {
            parts.push(`recommended: ${n.missingRecommended.join(", ")}`);
          }
          if (n.warnings.length > 0) {
            parts.push(`nested: ${n.warnings.join(", ")}`);
          }
          return `${n.types.join("/")} (${parts.join("; ")})`;
        })
        .join(" | ");
      pushIssue(
        "schema-recommended-props",
        "Schema.org",
        "warning",
        "Schema.org recommended or nested properties incomplete",
        detail,
        "Populate recommended Schema.org fields for richer search enhancements.",
        2
      );
    }
  }

  // 10. Hreflang & Links inventory
  const hreflang = evaluateHreflang(snapshot.hreflang);
  if (hreflang.count > 0 && !hreflang.hasXDefault) {
    pushIssue(
      "hreflang-no-xdefault",
      "Localization",
      "warning",
      "Hreflang missing x-default fallback",
      `Found ${hreflang.count} hreflang annotation(s) without an x-default fallback.`,
      "Add rel=\"alternate\" hreflang=\"x-default\" for unmatched locales.",
      2
    );
  }

  const linksSummary = evaluateLinksSummary(snapshot.links, pageUrl);

  const finalScore = clamp(Math.round(score), 0, 100);
  const grade = getScoreGrade(finalScore);

  issues.sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9));

  const summary = {
    critical: issues.filter((i) => i.severity === "critical").length,
    warning: issues.filter((i) => i.severity === "warning").length,
    pass: issues.filter((i) => i.severity === "pass").length,
    totalChecks: issues.length
  };

  return {
    url: pageUrl,
    auditedAt: new Date().toISOString(),
    score: finalScore,
    grade,
    summary,
    meta: {
      title,
      titleLength: title.length,
      metaDescription,
      metaDescriptionLength: metaDescription.length,
      canonical,
      robots: {
        raw: robotsRaw,
        directives: robotDirectives,
        noindex: hasNoindex,
        nofollow: hasNofollow
      },
      lang,
      viewport
    },
    headingsSummary,
    imagesSummary,
    openGraph,
    twitter,
    schema,
    hreflang,
    linksSummary,
    issues
  };
}

function classifyHttpResponse(response, methodUsed) {
  const status = typeof response?.status === "number" ? response.status : 0;
  const finalUrl = response?.url || response?.headers?.get?.("location") || null;

  if (response?.type === "opaqueredirect") {
    return {
      status: status || 302,
      ok: false,
      category: "redirect",
      redirected: true,
      finalUrl,
      methodUsed,
      error: null
    };
  }

  if (status >= 300 && status < 400) {
    return {
      status,
      ok: false,
      category: "redirect",
      redirected: true,
      finalUrl,
      methodUsed,
      error: null
    };
  }

  if (status >= 200 && status < 300) {
    if (response?.redirected) {
      return {
        status,
        ok: true,
        category: "redirect",
        redirected: true,
        finalUrl,
        methodUsed,
        error: null
      };
    }
    return {
      status,
      ok: true,
      category: "ok",
      redirected: false,
      finalUrl,
      methodUsed,
      error: null
    };
  }

  return {
    status,
    ok: false,
    category: "broken",
    redirected: Boolean(response?.redirected),
    finalUrl,
    methodUsed,
    error: status === 0 ? "Empty or opaque error response" : `HTTP ${status}`
  };
}

function shouldFallbackToGet(status) {
  return status === 400 || status === 403 || status === 405 || status === 501;
}

async function fetchWithTimeout(fetchImpl, url, method, timeoutMs) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timerId = null;
  let timedOut = false;

  try {
    const fetchPromise = Promise.resolve(
      fetchImpl(url, {
        method,
        redirect: "manual",
        signal: controller ? controller.signal : undefined
      })
    );
    if (!controller || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return await fetchPromise;
    }
    const timeoutPromise = new Promise((_, reject) => {
      timerId = setTimeout(() => {
        timedOut = true;
        fetchPromise.catch(() => {});
        controller.abort();
        reject(new Error(`Request timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });
    return await Promise.race([fetchPromise, timeoutPromise]);
  } catch (err) {
    if (timedOut) {
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

async function checkSingleUrl(url, fetchImpl, timeoutMs) {
  const startedAt = Date.now();
  let headFailure = null;

  try {
    const headResponse = await fetchWithTimeout(fetchImpl, url, "HEAD", timeoutMs);
    const headStatus = typeof headResponse?.status === "number" ? headResponse.status : 0;
    if (!shouldFallbackToGet(headStatus) || headResponse?.type === "opaqueredirect") {
      return {
        url,
        ...classifyHttpResponse(headResponse, "HEAD"),
        durationMs: Date.now() - startedAt
      };
    }
  } catch (err) {
    headFailure = err instanceof Error ? err.message : String(err);
    if (/timed out/i.test(headFailure)) {
      return {
        url,
        status: 0,
        ok: false,
        category: "broken",
        redirected: false,
        finalUrl: null,
        methodUsed: "HEAD",
        durationMs: Date.now() - startedAt,
        error: headFailure
      };
    }
  }

  try {
    const getResponse = await fetchWithTimeout(fetchImpl, url, "GET", timeoutMs);
    return {
      url,
      ...classifyHttpResponse(getResponse, "GET"),
      durationMs: Date.now() - startedAt
    };
  } catch (err) {
    return {
      url,
      status: 0,
      ok: false,
      category: "broken",
      redirected: false,
      finalUrl: null,
      methodUsed: "GET",
      durationMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err || headFailure || "Network error")
    };
  }
}

/**
 * Concurrently verify HTTP status of links using HEAD with automatic GET fallback.
 * @param {Array<string|{href:string}>} urls
 * @param {typeof fetch} fetchImpl
 * @param {number} concurrency
 * @param {{timeoutMs?: number, onProgress?: (progress: {completed: number, total: number, latest: object}) => void}} options
 */
export async function checkLinksStatus(urls, fetchImpl = fetch, concurrency = 5, options = {}) {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("fetchImpl must be a function");
  }

  const normalizedUrls = [];
  const seen = new Set();
  for (const entry of Array.isArray(urls) ? urls : []) {
    const raw = typeof entry === "string" ? entry : String(entry?.href ?? "");
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const parsed = safeParseUrl(trimmed);
    if (!parsed || !/^https?:$/i.test(parsed.protocol)) continue;
    const clean = stripHash(parsed);
    if (!seen.has(clean)) {
      seen.add(clean);
      normalizedUrls.push(clean);
    }
  }

  const total = normalizedUrls.length;
  if (total === 0) {
    return {
      total: 0,
      summary: { total: 0, ok: 0, redirect: 0, broken: 0 },
      results: []
    };
  }

  const workerCount = clamp(Math.floor(Number(concurrency) || 5), 1, Math.min(20, total));
  const timeoutMs = Number.isFinite(options?.timeoutMs) ? options.timeoutMs : 8000;
  const onProgress = typeof options?.onProgress === "function" ? options.onProgress : null;

  const results = new Array(total);
  let nextIndex = 0;
  let completed = 0;

  async function worker() {
    while (true) {
      const current = nextIndex;
      nextIndex += 1;
      if (current >= total) return;
      const result = await checkSingleUrl(normalizedUrls[current], fetchImpl, timeoutMs);
      results[current] = result;
      completed += 1;
      if (onProgress) {
        onProgress({ completed, total, latest: result });
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const summary = {
    total,
    ok: results.filter((r) => r.category === "ok").length,
    redirect: results.filter((r) => r.category === "redirect").length,
    broken: results.filter((r) => r.category === "broken").length
  };

  return {
    total,
    summary,
    results
  };
}

function escapeCsvField(value) {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, "\"\"")}"`;
  }
  return str;
}

function csvRow(cells) {
  return cells.map(escapeCsvField).join(",");
}

/**
 * Serialize an audit result (and optional link check results) as JSON or CSV.
 * @param {object} audit
 * @param {"json"|"csv"} format
 * @returns {string}
 */
export function exportAuditReport(audit, format = "json") {
  if (!audit || typeof audit !== "object") {
    throw new TypeError("audit must be a valid audit report object");
  }

  const fmt = String(format || "json").trim().toLowerCase();
  if (fmt !== "json" && fmt !== "csv") {
    throw new Error(`Unsupported export format: "${format}". Expected "json" or "csv".`);
  }

  if (fmt === "json") {
    const payload = {
      url: audit.url || "",
      auditedAt: audit.auditedAt || new Date().toISOString(),
      score: audit.score,
      grade: audit.grade,
      summary: audit.summary,
      meta: audit.meta,
      headingsSummary: audit.headingsSummary,
      imagesSummary: audit.imagesSummary,
      openGraph: audit.openGraph,
      twitter: audit.twitter,
      schema: {
        totalBlocks: audit.schema?.totalBlocks ?? 0,
        validBlockCount: audit.schema?.validBlockCount ?? 0,
        invalidBlockCount: audit.schema?.invalidBlockCount ?? 0,
        typesDetected: audit.schema?.typesDetected ?? [],
        nodes: audit.schema?.nodes ?? []
      },
      hreflang: audit.hreflang,
      linksSummary: audit.linksSummary,
      issues: audit.issues ?? [],
      ...(audit.linkChecks ? { linkChecks: audit.linkChecks } : {})
    };
    return JSON.stringify(payload, null, 2);
  }

  const lines = [
    csvRow(["section", "severity", "category", "title", "details", "recommendation", "url", "score"])
  ];

  lines.push(
    csvRow([
      "summary",
      "info",
      "Score",
      "Overall SEO Health Score",
      `${audit.score}/100 (${audit.grade})`,
      `Critical: ${audit.summary?.critical ?? 0}, Warnings: ${audit.summary?.warning ?? 0}, Passed: ${audit.summary?.pass ?? 0}`,
      audit.url || "",
      audit.score ?? ""
    ])
  );

  for (const issue of audit.issues || []) {
    lines.push(
      csvRow([
        "issue",
        issue.severity,
        issue.category,
        issue.title,
        issue.message,
        issue.recommendation,
        audit.url || "",
        audit.score ?? ""
      ])
    );
  }

  for (const node of audit.schema?.nodes || []) {
    const detailsParts = [
      `types=${node.types.join("|")}`,
      `missingRequired=${node.missingRequired.join("|") || "none"}`,
      `missingRecommended=${node.missingRecommended.join("|") || "none"}`
    ];
    if (node.warnings?.length) {
      detailsParts.push(`warnings=${node.warnings.join("|")}`);
    }
    lines.push(
      csvRow([
        "schema",
        node.valid ? (node.missingRecommended.length > 0 ? "warning" : "pass") : "critical",
        "Schema.org",
        node.label || node.types.join(", "),
        detailsParts.join("; "),
        node.missingRequired.length > 0
          ? `Add required fields: ${node.missingRequired.join(", ")}`
          : node.missingRecommended.length > 0
            ? `Consider adding: ${node.missingRecommended.join(", ")}`
            : "All checked fields present",
        audit.url || "",
        audit.score ?? ""
      ])
    );
  }

  for (const link of audit.linkChecks?.results || []) {
    lines.push(
      csvRow([
        "link",
        link.category,
        "Links",
        `${link.status || "ERR"} ${link.methodUsed}`,
        link.url,
        link.error || link.finalUrl || "Reachable",
        audit.url || "",
        audit.score ?? ""
      ])
    );
  }

  return lines.join("\r\n");
}

/**
 * Generate a safe filename for downloading an audit report.
 * @param {string} pageUrl
 * @param {"json"|"csv"} format
 */
export function getExportFilename(pageUrl, format = "json") {
  const ext = String(format).toLowerCase() === "csv" ? "csv" : "json";
  let hostSlug = "page";
  try {
    hostSlug = new URL(pageUrl).hostname.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-|-$/g, "") || "page";
  } catch {
    hostSlug = "page";
  }
  const dateStamp = new Date().toISOString().slice(0, 10);
  return `tech-seo-audit-${hostSlug}-${dateStamp}.${ext}`;
}
