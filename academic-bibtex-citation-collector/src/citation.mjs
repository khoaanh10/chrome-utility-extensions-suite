/**
 * Academic BibTeX & DOI Collector — Core Metadata Resolver & Citation Engine
 * Pure ES module with zero external dependencies; runs identically in Browser MV3 & Node.js.
 */

const CROSSREF_API_BASE = "https://api.crossref.org/works/";
const ARXIV_API_BASE = "https://export.arxiv.org/api/query?id_list=";

const DOI_PATTERN = /10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi;
const ARXIV_URL_PATTERN = /arxiv\.org\/(?:abs|pdf|html|src)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)(?:\.pdf)?/gi;
const ARXIV_TEXT_PATTERN = /\barXiv:\s*((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)\b/gi;
const ARXIV_DOI_PATTERN = /^10\.48550\/arXiv\.(.+)$/i;
const PMID_URL_PATTERN = /(?:pubmed\.ncbi\.nlm\.nih\.gov\/|ncbi\.nlm\.nih\.gov\/pubmed\/)(\d{5,10})/gi;
const PMID_TEXT_PATTERN = /\bPMID:\s*(\d{5,10})\b/gi;

const SURNAME_PARTICLES = new Set([
  "da", "das", "de", "del", "della", "der", "di", "do", "dos",
  "du", "la", "le", "st", "st.", "van", "von",
]);

const TITLE_STOPWORDS = new Set([
  "a", "an", "and", "as", "at", "based", "by", "for", "from", "in",
  "into", "is", "of", "on", "or", "over", "the", "to", "toward",
  "towards", "under", "using", "via", "with",
]);

const LATEX_ESCAPE_MAP = {
  "\\": "\\textbackslash{}",
  "&": "\\&",
  "%": "\\%",
  "_": "\\_",
  "$": "\\$",
  "#": "\\#",
  "{": "\\{",
  "}": "\\}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

/**
 * Escapes LaTeX special characters in prose BibTeX fields using a single pass.
 * @param {string} value
 * @returns {string}
 */
export function escapeLatex(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[\\&%_$#{}~^]/g, (ch) => LATEX_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Strips inline HTML/JATS markup and decodes standard XML/HTML character entities.
 * @param {string} raw
 * @returns {string}
 */
function cleanMarkupText(raw) {
  if (!raw) return "";
  const withoutTags = String(raw).replace(/<\/?[a-zA-Z][^>]*>/g, " ");
  const decoded = withoutTags
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)));
  return decoded.replace(/\s+/g, " ").trim();
}

/**
 * Counts occurrences of a single character in a string.
 * @param {string} text
 * @param {string} char
 * @returns {number}
 */
function countChar(text, char) {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === char) count += 1;
  }
  return count;
}

/**
 * Cleans a candidate DOI string of URL prefixes, queries, and trailing punctuation.
 * Preserves balanced internal parentheses (e.g. `10.1016/S0140-6736(20)30183-5`).
 * @param {string} raw
 * @returns {string|null}
 */
export function sanitizeDoi(raw) {
  if (!raw || typeof raw !== "string") return null;
  let candidate = raw.trim();
  candidate = candidate.replace(/^doi:\s*/i, "");
  candidate = candidate.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");

  if (/%[0-9A-Fa-f]{2}/.test(candidate)) {
    try {
      candidate = decodeURIComponent(candidate);
    } catch {
      // Keep original string if percent-encoding is malformed.
    }
  }

  const match = candidate.match(/10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i);
  if (!match) return null;

  let doi = match[0];

  // Strip bioRxiv/medRxiv web-route suffixes while leaving standard DOIs intact.
  if (doi.startsWith("10.1101/")) {
    doi = doi.replace(/(?:v\d+)?(?:\.full(?:\.pdf)?|\.abstract)$/i, "");
  }

  let changed = true;
  while (changed && doi.length > 0) {
    changed = false;
    const strippedPunct = doi.replace(/[.,;:'">!?/]+$/, "");
    if (strippedPunct !== doi) {
      doi = strippedPunct;
      changed = true;
    }
    if (doi.endsWith(")") && countChar(doi, ")") > countChar(doi, "(")) {
      doi = doi.slice(0, -1);
      changed = true;
    }
  }

  return /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : null;
}

/**
 * Normalizes an ArXiv identifier from URL, `arXiv:...` prefix, or `10.48550/arXiv.*` DOI.
 * @param {string} raw
 * @returns {string|null}
 */
export function normalizeArxivId(raw) {
  if (!raw || typeof raw !== "string") return null;
  let text = raw.trim();

  const doiMatch = text.match(ARXIV_DOI_PATTERN);
  if (doiMatch) {
    text = doiMatch[1];
  }

  const urlMatch = text.match(
    /arxiv\.org\/(?:abs|pdf|html|src)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)/i
  );
  if (urlMatch) {
    return urlMatch[1];
  }

  text = text.replace(/^arXiv:\s*/i, "").replace(/\.pdf$/i, "").trim();
  const bareMatch = text.match(
    /^((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)$/i
  );
  return bareMatch ? bareMatch[1] : null;
}

/**
 * Parses a user-entered lookup string (DOI, ArXiv ID, or URL) into a lookup target.
 * @param {string} rawInput
 * @returns {{ type: "doi" | "arxiv" | null, id: string | null }}
 */
export function parseManualLookupInput(rawInput) {
  if (!rawInput || typeof rawInput !== "string") {
    return { type: null, id: null };
  }
  const trimmed = rawInput.trim();
  if (!trimmed) return { type: null, id: null };

  // Check DataCite arXiv DOI before generic DOI so it routes to ArXiv cleanly.
  const doi = sanitizeDoi(trimmed);
  if (doi) {
    const arxivFromDoi = normalizeArxivId(doi);
    if (arxivFromDoi) {
      return { type: "arxiv", id: arxivFromDoi };
    }
    return { type: "doi", id: doi };
  }

  const arxiv = normalizeArxivId(trimmed);
  if (arxiv) {
    return { type: "arxiv", id: arxiv };
  }

  return { type: null, id: null };
}

/**
 * Normalizes meta tag collections (either array of `{ name, property, content }` or map)
 * into a lowercase-keyed dictionary of string arrays.
 * @param {Record<string, string|string[]>|Array<{name?: string, property?: string, content?: string}>} metaTags
 * @returns {Record<string, string[]>}
 */
function normalizeMetaTagMap(metaTags) {
  const map = {};
  const addEntry = (key, val) => {
    if (!key || val === null || val === undefined) return;
    const normKey = String(key).trim().toLowerCase();
    const normVal = String(val).trim();
    if (!normKey || !normVal) return;
    if (!map[normKey]) map[normKey] = [];
    if (!map[normKey].includes(normVal)) {
      map[normKey].push(normVal);
    }
  };

  if (Array.isArray(metaTags)) {
    for (const tag of metaTags) {
      if (!tag) continue;
      addEntry(tag.name || tag.property, tag.content);
    }
    return map;
  }

  if (metaTags && typeof metaTags === "object") {
    for (const [key, val] of Object.entries(metaTags)) {
      if (Array.isArray(val)) {
        for (const item of val) addEntry(key, item);
      } else {
        addEntry(key, val);
      }
    }
  }
  return map;
}

/**
 * Returns first non-empty string for the first matching key in normalized meta map.
 * @param {Record<string, string[]>} metaMap
 * @param {string[]} keys
 * @returns {string|null}
 */
function firstMeta(metaMap, keys) {
  for (const key of keys) {
    const vals = metaMap[key];
    if (vals && vals.length > 0) return vals[0];
  }
  return null;
}

/**
 * Appends unique items into target array preserving first-seen order (case-insensitive dedup).
 * @param {string[]} target
 * @param {string|null} value
 */
function pushUniqueCI(target, value) {
  if (!value) return;
  const lower = value.toLowerCase();
  if (!target.some((item) => item.toLowerCase() === lower)) {
    target.push(value);
  }
}

/**
 * Scans strings for pattern matches, runs transform, and stores unique values.
 * @param {string[]} target
 * @param {string[]} sources
 * @param {RegExp} pattern
 * @param {(match: RegExpExecArray) => string|null} transform
 */
function collectMatches(target, sources, pattern, transform) {
  for (const src of sources) {
    if (!src || typeof src !== "string") continue;
    const regex = new RegExp(pattern.source, pattern.flags);
    let match;
    while ((match = regex.exec(src)) !== null) {
      const value = transform(match);
      if (value) pushUniqueCI(target, value);
    }
  }
}

/**
 * Extracts DOIs, ArXiv IDs, PubMed IDs, and Highwire `citation_*` metadata from page inputs.
 * @param {{
 *   url?: string,
 *   title?: string,
 *   text?: string,
 *   metaTags?: Record<string, string|string[]>|Array<{name?: string, property?: string, content?: string}>,
 *   links?: string[]
 * }} page
 */
export function extractIdentifiersFromPage(page = {}) {
  const { url = "", title = "", text = "", metaTags = {}, links = [] } = page || {};
  const metaMap = normalizeMetaTagMap(metaTags);

  const pubDate = firstMeta(metaMap, [
    "citation_publication_date",
    "citation_date",
    "citation_online_date",
    "dc.date",
  ]);
  const yearMatch = pubDate ? pubDate.match(/\b(19|20)\d{2}\b/) : null;

  const firstPage = firstMeta(metaMap, ["citation_firstpage"]);
  const lastPage = firstMeta(metaMap, ["citation_lastpage"]);
  const pages = firstPage && lastPage ? `${firstPage}-${lastPage}` : firstPage || null;

  const metaDoiRaw = firstMeta(metaMap, ["citation_doi", "prism.doi", "dc.identifier"]);
  const metaDoi = metaDoiRaw ? sanitizeDoi(metaDoiRaw) : null;
  const metaArxivRaw = firstMeta(metaMap, ["citation_arxiv_id"]);
  const metaArxiv = metaArxivRaw ? normalizeArxivId(metaArxivRaw) : null;
  const metaPmidRaw = firstMeta(metaMap, ["citation_pmid"]);
  const metaPmidMatch = metaPmidRaw ? metaPmidRaw.match(/\d{5,10}/) : null;
  const metaPmid = metaPmidMatch ? metaPmidMatch[0] : null;

  const citationMeta = {
    title: cleanMarkupText(firstMeta(metaMap, ["citation_title", "dc.title"]) || "") || null,
    authors: (metaMap.citation_author || metaMap["dc.creator"] || []).map(cleanMarkupText).filter(Boolean),
    year: yearMatch ? Number.parseInt(yearMatch[0], 10) : null,
    publicationDate: pubDate,
    journal: cleanMarkupText(
      firstMeta(metaMap, ["citation_journal_title", "citation_journal_abbrev", "prism.publicationname"]) || ""
    ) || null,
    conference: cleanMarkupText(firstMeta(metaMap, ["citation_conference_title", "citation_booktitle"]) || "") || null,
    publisher: cleanMarkupText(firstMeta(metaMap, ["citation_publisher", "dc.publisher"]) || "") || null,
    volume: firstMeta(metaMap, ["citation_volume"]),
    issue: firstMeta(metaMap, ["citation_issue"]),
    firstPage,
    lastPage,
    pages,
    doi: metaDoi,
    arxivId: metaArxiv,
    pmid: metaPmid,
    issn: firstMeta(metaMap, ["citation_issn"]),
    isbn: firstMeta(metaMap, ["citation_isbn"]),
    pdfUrl: firstMeta(metaMap, ["citation_pdf_url"]),
    url: firstMeta(metaMap, ["citation_abstract_html_url", "citation_fulltext_html_url"]) || url || null,
  };

  const dois = [];
  if (metaDoi) pushUniqueCI(dois, metaDoi);
  const linkList = Array.isArray(links) ? links : [];
  collectMatches(dois, [url, ...linkList, text], DOI_PATTERN, (m) => sanitizeDoi(m[0]));

  const arxivIds = [];
  if (metaArxiv) pushUniqueCI(arxivIds, metaArxiv);
  for (const d of dois) {
    const fromDoi = normalizeArxivId(d);
    if (fromDoi) pushUniqueCI(arxivIds, fromDoi);
  }
  collectMatches(arxivIds, [url, ...linkList, text], ARXIV_URL_PATTERN, (m) => normalizeArxivId(m[1]));
  collectMatches(arxivIds, [text], ARXIV_TEXT_PATTERN, (m) => normalizeArxivId(m[1]));

  const pmids = [];
  if (metaPmid) pushUniqueCI(pmids, metaPmid);
  collectMatches(pmids, [url, ...linkList, text], PMID_URL_PATTERN, (m) => m[1]);
  collectMatches(pmids, [text], PMID_TEXT_PATTERN, (m) => m[1]);

  const nonArxivDois = dois.filter((d) => !ARXIV_DOI_PATTERN.test(d));
  const primaryDoi = nonArxivDois[0] || dois[0] || null;
  const primaryArxiv = arxivIds[0] || null;
  const primaryPmid = pmids[0] || null;

  const isArxivHost = /(?:^|\/\/|\.)arxiv\.org\//i.test(url);
  const hasNonArxivMetaDoi = Boolean(metaDoi && !ARXIV_DOI_PATTERN.test(metaDoi));

  let primaryType = null;
  let primaryId = null;
  if (isArxivHost && primaryArxiv && !hasNonArxivMetaDoi) {
    primaryType = "arxiv";
    primaryId = primaryArxiv;
  } else if (nonArxivDois.length > 0) {
    primaryType = "doi";
    primaryId = nonArxivDois[0];
  } else if (primaryArxiv) {
    primaryType = "arxiv";
    primaryId = primaryArxiv;
  } else if (primaryPmid) {
    primaryType = "pmid";
    primaryId = primaryPmid;
  } else if (citationMeta.title) {
    primaryType = "metadata";
    primaryId = citationMeta.title;
  }

  return {
    primaryType,
    primaryId,
    doi: primaryDoi,
    dois,
    arxivId: primaryArxiv,
    arxivIds,
    pmid: primaryPmid,
    pmids,
    citationMeta,
  };
}

/**
 * Splits an author string (`"First Last"` or `"Last, First"`) into `{ given, family }`.
 * @param {string} rawName
 * @returns {{ given: string, family: string, literal?: string }}
 */
export function parseAuthorName(rawName) {
  const cleaned = cleanMarkupText(rawName);
  if (!cleaned) return { given: "", family: "Unknown" };

  if (cleaned.includes(",")) {
    const idx = cleaned.indexOf(",");
    const family = cleaned.slice(0, idx).trim();
    const given = cleaned.slice(idx + 1).trim();
    return { given, family: family || "Unknown" };
  }

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return { given: "", family: parts[0] };
  }

  let familyStart = parts.length - 1;
  while (familyStart > 1 && SURNAME_PARTICLES.has(parts[familyStart - 1].toLowerCase())) {
    familyStart -= 1;
  }

  return {
    given: parts.slice(0, familyStart).join(" "),
    family: parts.slice(familyStart).join(" "),
  };
}

/**
 * Normalizes Crossref author records into `{ given, family, literal? }`.
 * @param {Array<{given?: string, family?: string, name?: string}>} authors
 */
function normalizeCrossrefAuthors(authors) {
  if (!Array.isArray(authors)) return [];
  return authors
    .map((author) => {
      if (!author) return null;
      if (author.family) {
        return {
          given: cleanMarkupText(author.given || ""),
          family: cleanMarkupText(author.family),
        };
      }
      if (author.name) {
        const literal = cleanMarkupText(author.name);
        return { given: "", family: "", literal };
      }
      return null;
    })
    .filter(Boolean);
}

/**
 * Extracts `[year, month]` from Crossref date-parts fields.
 * @param {Record<string, any>} message
 * @returns {{ year: number|null, month: number|null }}
 */
function extractCrossrefDate(message) {
  const candidates = [
    message["published-print"],
    message["published-online"],
    message.published,
    message.issued,
    message.created,
  ];
  for (const field of candidates) {
    const parts = field?.["date-parts"]?.[0];
    if (Array.isArray(parts) && parts.length > 0 && Number.isFinite(parts[0])) {
      return {
        year: parts[0],
        month: Number.isFinite(parts[1]) ? parts[1] : null,
      };
    }
  }
  return { year: null, month: null };
}

/**
 * Maps Crossref work type to BibTeX entry type.
 * @param {string} type
 * @returns {"article"|"inproceedings"|"misc"}
 */
function mapCrossrefType(type) {
  if (type === "journal-article") return "article";
  if (type === "proceedings-article") return "inproceedings";
  return "misc";
}

/**
 * Fetches and normalizes academic metadata from Crossref REST API for a DOI.
 * @param {string} doi
 * @param {typeof fetch} fetchImpl
 */
export async function fetchCrossrefWork(doi, fetchImpl = fetch) {
  const cleanDoi = sanitizeDoi(doi);
  if (!cleanDoi) {
    throw new Error(`Invalid DOI: "${doi}"`);
  }

  const endpoint = `${CROSSREF_API_BASE}${encodeURIComponent(cleanDoi)}`;
  const response = await fetchImpl(endpoint, {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error(`Crossref API returned HTTP ${response.status} for DOI ${cleanDoi}`);
  }

  const payload = await response.json();
  const msg = payload?.message;
  if (!msg || !msg.DOI) {
    throw new Error(`Crossref response missing work metadata for DOI ${cleanDoi}`);
  }

  const entryType = mapCrossrefType(msg.type);
  const { year, month } = extractCrossrefDate(msg);
  const containerTitle = cleanMarkupText(
    (Array.isArray(msg["container-title"]) && msg["container-title"][0]) ||
    (Array.isArray(msg["short-container-title"]) && msg["short-container-title"][0]) ||
    ""
  );
  const title = cleanMarkupText(
    (Array.isArray(msg.title) && msg.title[0]) || msg.subtitle?.[0] || "Untitled Work"
  );

  return {
    id: msg.DOI,
    source: "crossref",
    entryType,
    title,
    authors: normalizeCrossrefAuthors(msg.author),
    year,
    month,
    journal: entryType === "inproceedings" ? "" : containerTitle,
    booktitle: entryType === "inproceedings" ? containerTitle : "",
    publisher: cleanMarkupText(msg.publisher || ""),
    volume: msg.volume ? String(msg.volume).trim() : "",
    issue: msg.issue ? String(msg.issue).trim() : (msg["journal-issue"]?.issue ? String(msg["journal-issue"].issue).trim() : ""),
    pages: cleanMarkupText(msg.page || msg["article-number"] || ""),
    doi: msg.DOI,
    arxivId: normalizeArxivId(msg.DOI) || "",
    pmid: "",
    issn: Array.isArray(msg.ISSN) && msg.ISSN[0] ? String(msg.ISSN[0]).trim() : "",
    isbn: Array.isArray(msg.ISBN) && msg.ISBN[0] ? String(msg.ISBN[0]).trim() : "",
    url: msg.URL || `https://doi.org/${msg.DOI}`,
    abstract: cleanMarkupText(msg.abstract || ""),
    primaryClass: "",
  };
}

/**
 * Extracts inner text of the first matching XML tag within an XML block.
 * @param {string} xml
 * @param {string} tagName
 * @returns {string}
 */
function extractXmlTagText(xml, tagName) {
  const escapedTag = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = xml.match(new RegExp(`<${escapedTag}(?:\\s[^>]*)?>([\\s\\S]*?)</${escapedTag}>`, "i"));
  if (!match) return "";
  const body = match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return cleanMarkupText(body);
}

/**
 * Extracts all `<author><name>...</name></author>` entries inside an Atom `<entry>`.
 * @param {string} entryXml
 * @returns {Array<{given: string, family: string, literal?: string}>}
 */
function extractArxivAuthors(entryXml) {
  const authors = [];
  const authorBlockRe = /<author\b[^>]*>([\s\S]*?)<\/author>/gi;
  let block;
  while ((block = authorBlockRe.exec(entryXml)) !== null) {
    const name = extractXmlTagText(block[1], "name");
    if (name) {
      authors.push(parseAuthorName(name));
    }
  }
  return authors;
}

/**
 * Fetches and normalizes paper metadata from the ArXiv Atom API.
 * @param {string} arxivId
 * @param {typeof fetch} fetchImpl
 */
export async function fetchArxivPaper(arxivId, fetchImpl = fetch) {
  const cleanId = normalizeArxivId(arxivId);
  if (!cleanId) {
    throw new Error(`Invalid ArXiv ID: "${arxivId}"`);
  }

  const endpoint = `${ARXIV_API_BASE}${encodeURIComponent(cleanId)}`;
  const response = await fetchImpl(endpoint, {
    headers: { Accept: "application/atom+xml, application/xml, text/xml" },
  });

  if (!response.ok) {
    throw new Error(`ArXiv API returned HTTP ${response.status} for ${cleanId}`);
  }

  const xml = await response.text();
  const entryMatch = xml.match(/<entry\b[^>]*>([\s\S]*?)<\/entry>/i);
  if (!entryMatch) {
    throw new Error(`No ArXiv entry found for ${cleanId}`);
  }

  const entryXml = entryMatch[1];
  const entryIdUrl = extractXmlTagText(entryXml, "id");
  const title = extractXmlTagText(entryXml, "title");
  if (!title || /^Error$/i.test(title) || /api\/errors/i.test(entryIdUrl)) {
    const summary = extractXmlTagText(entryXml, "summary");
    throw new Error(summary || `ArXiv API returned an error for ${cleanId}`);
  }

  const published = extractXmlTagText(entryXml, "published");
  const dateMatch = published.match(/^(\d{4})-(\d{2})/);
  const year = dateMatch ? Number.parseInt(dateMatch[1], 10) : null;
  const month = dateMatch ? Number.parseInt(dateMatch[2], 10) : null;

  const primaryCatMatch = entryXml.match(/<arxiv:primary_category\b[^>]*\bterm=["']([^"']+)["']/i);
  const fallbackCatMatch = entryXml.match(/<category\b[^>]*\bterm=["']([^"']+)["']/i);
  const primaryClass = (primaryCatMatch?.[1] || fallbackCatMatch?.[1] || "").trim();

  const doi = sanitizeDoi(extractXmlTagText(entryXml, "arxiv:doi")) || "";
  const journalRef = extractXmlTagText(entryXml, "arxiv:journal_ref");
  const summary = extractXmlTagText(entryXml, "summary");

  // Preserve requested version if specified, otherwise keep canonical unversioned ArXiv ID.
  const hasExplicitVersion = /v\d+$/i.test(cleanId);
  const parsedEntryId = normalizeArxivId(entryIdUrl);
  const canonicalArxivId = hasExplicitVersion
    ? cleanId
    : (parsedEntryId ? parsedEntryId.replace(/v\d+$/i, "") : cleanId);

  return {
    id: `arXiv:${canonicalArxivId}`,
    source: "arxiv",
    entryType: "misc",
    title,
    authors: extractArxivAuthors(entryXml),
    year,
    month,
    journal: journalRef || "",
    booktitle: "",
    publisher: "arXiv",
    volume: "",
    issue: "",
    pages: "",
    doi,
    arxivId: canonicalArxivId,
    pmid: "",
    issn: "",
    isbn: "",
    url: `https://arxiv.org/abs/${canonicalArxivId}`,
    abstract: summary,
    primaryClass,
  };
}

/**
 * Builds a canonical Paper object directly from extracted Highwire `citation_*` meta tags.
 * Useful on PubMed pages or publisher pages when offline or DOI lookup is unavailable.
 * @param {ReturnType<typeof extractIdentifiersFromPage>["citationMeta"]} citationMeta
 * @param {string} [fallbackUrl]
 */
export function paperFromCitationMeta(citationMeta, fallbackUrl = "") {
  if (!citationMeta || !citationMeta.title) {
    throw new Error("No citation metadata title available on this page.");
  }

  const entryType = citationMeta.conference
    ? "inproceedings"
    : citationMeta.journal
      ? "article"
      : "misc";

  const id =
    citationMeta.doi ||
    (citationMeta.arxivId ? `arXiv:${citationMeta.arxivId}` : null) ||
    (citationMeta.pmid ? `PMID:${citationMeta.pmid}` : null) ||
    citationMeta.title.slice(0, 64);

  return {
    id,
    source: "highwire",
    entryType,
    title: citationMeta.title,
    authors: (citationMeta.authors || []).map(parseAuthorName),
    year: citationMeta.year || null,
    month: null,
    journal: citationMeta.journal || "",
    booktitle: citationMeta.conference || "",
    publisher: citationMeta.publisher || "",
    volume: citationMeta.volume || "",
    issue: citationMeta.issue || "",
    pages: citationMeta.pages || "",
    doi: citationMeta.doi || "",
    arxivId: citationMeta.arxivId || "",
    pmid: citationMeta.pmid || "",
    issn: citationMeta.issn || "",
    isbn: citationMeta.isbn || "",
    url:
      citationMeta.url ||
      (citationMeta.doi ? `https://doi.org/${citationMeta.doi}` : fallbackUrl) ||
      "",
    abstract: "",
    primaryClass: "",
  };
}

/**
 * Resolves a full Paper object from page extraction results, preferring live Crossref/ArXiv APIs
 * and enriching or falling back cleanly with Highwire `citation_*` metadata.
 * @param {ReturnType<typeof extractIdentifiersFromPage>} extracted
 * @param {typeof fetch} fetchImpl
 */
export async function resolvePaperFromExtraction(extracted, fetchImpl = fetch) {
  if (!extracted || !extracted.primaryType) {
    throw new Error("No DOI, ArXiv ID, PubMed ID, or citation metadata found on this page.");
  }

  if (extracted.primaryType === "arxiv" && extracted.primaryId) {
    const paper = await fetchArxivPaper(extracted.primaryId, fetchImpl);
    if (!paper.pmid && extracted.pmid) paper.pmid = extracted.pmid;
    return paper;
  }

  if (extracted.primaryType === "doi" && extracted.primaryId) {
    try {
      const paper = await fetchCrossrefWork(extracted.primaryId, fetchImpl);
      if (!paper.arxivId && extracted.arxivId) paper.arxivId = extracted.arxivId;
      if (!paper.pmid && extracted.pmid) paper.pmid = extracted.pmid;
      return paper;
    } catch (err) {
      if (extracted.citationMeta?.title) {
        return paperFromCitationMeta(extracted.citationMeta, extracted.citationMeta.url);
      }
      throw err;
    }
  }

  if (extracted.citationMeta?.title) {
    return paperFromCitationMeta(extracted.citationMeta, extracted.citationMeta.url);
  }

  if (extracted.pmid) {
    throw new Error(`PubMed ID ${extracted.pmid} detected, but page lacks citation metadata or DOI.`);
  }

  throw new Error("Unable to resolve citation metadata for this page.");
}

/**
 * Normalizes text to ASCII alphanumeric token for deterministic BibTeX citation keys.
 * @param {string} raw
 * @returns {string}
 */
function toAsciiToken(raw) {
  if (!raw) return "";
  return String(raw)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]/g, "");
}

/**
 * Generates a clean deterministic `AuthorLastNameYearKeyword` BibTeX citation key.
 * @param {object} paper
 * @returns {string}
 */
export function buildCitationKey(paper) {
  const firstAuthor = paper?.authors?.[0];
  const rawLast =
    firstAuthor?.family ||
    (firstAuthor?.literal ? firstAuthor.literal.split(/\s+/).pop() : "") ||
    "Anonymous";

  const cleanAuthor = toAsciiToken(rawLast) || "Anonymous";
  const authorPart = cleanAuthor.charAt(0).toUpperCase() + cleanAuthor.slice(1);

  const yearPart = paper?.year ? String(paper.year) : "nd";

  const titleWords = String(paper?.title || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);

  const meaningful =
    titleWords.find(
      (w) => !TITLE_STOPWORDS.has(w.toLowerCase()) && /^[A-Za-z][A-Za-z0-9]*$/.test(w) && w.length >= 2
    ) ||
    titleWords.find((w) => !TITLE_STOPWORDS.has(w.toLowerCase()) && /^[A-Za-z]/.test(w)) ||
    titleWords.find((w) => /^[A-Za-z]/.test(w)) ||
    titleWords[0] ||
    "Work";

  const keywordPart = meaningful.charAt(0).toUpperCase() + meaningful.slice(1);
  return `${authorPart}${yearPart}${keywordPart}`;
}

/**
 * Formats an author list for BibTeX (`Last, First and Last2, First2`).
 * @param {Array<{given?: string, family?: string, literal?: string}>} authors
 * @returns {string}
 */
function formatBibtexAuthors(authors) {
  if (!Array.isArray(authors) || authors.length === 0) return "";
  return authors
    .map((a) => {
      if (a.literal) return `{${escapeLatex(a.literal)}}`;
      if (a.family && a.given) return `${escapeLatex(a.family)}, ${escapeLatex(a.given)}`;
      return escapeLatex(a.family || a.given || "Unknown");
    })
    .join(" and ");
}

/**
 * Normalizes page ranges (`583-589` -> `583--589`) while preserving single hyphens inside article numbers if non-numeric.
 * @param {string} pages
 * @returns {string}
 */
function formatBibtexPages(pages) {
  if (!pages) return "";
  const trimmed = String(pages).trim();
  if (/^\d+\s*[-–—]\s*\d+$/.test(trimmed)) {
    return trimmed.replace(/\s*[-–—]\s*/, "--");
  }
  return trimmed;
}

/**
 * Formats a Paper into a deterministic BibTeX entry (`@article`, `@inproceedings`, or `@misc`)
 * with LaTeX special-character escaping.
 * @param {object} paper
 * @param {string} [citationKeyOverride]
 * @returns {string}
 */
export function formatBibtex(paper, citationKeyOverride) {
  if (!paper) return "";
  const entryType =
    paper.entryType === "article" || paper.entryType === "inproceedings"
      ? paper.entryType
      : "misc";
  const key = citationKeyOverride || buildCitationKey(paper);

  const fields = [];
  const pushField = (name, value, raw = false) => {
    if (value === null || value === undefined || value === "") return;
    const formatted = raw ? String(value) : escapeLatex(String(value));
    fields.push(`  ${name} = {${formatted}}`);
  };

  const authorsStr = formatBibtexAuthors(paper.authors);
  if (authorsStr) {
    fields.push(`  author = {${authorsStr}}`);
  }

  pushField("title", paper.title || "Untitled Work");

  if (entryType === "article") {
    pushField("journal", paper.journal);
    pushField("year", paper.year, true);
    pushField("volume", paper.volume);
    pushField("number", paper.issue);
    pushField("pages", formatBibtexPages(paper.pages), true);
    pushField("publisher", paper.publisher);
  } else if (entryType === "inproceedings") {
    pushField("booktitle", paper.booktitle || paper.journal);
    pushField("year", paper.year, true);
    pushField("volume", paper.volume);
    pushField("pages", formatBibtexPages(paper.pages), true);
    pushField("publisher", paper.publisher);
  } else {
    pushField("year", paper.year, true);
    if (paper.arxivId) {
      pushField("eprint", paper.arxivId, true);
      pushField("archivePrefix", "arXiv", true);
      pushField("primaryClass", paper.primaryClass, true);
      if (paper.journal) {
        pushField("note", paper.journal);
      }
    } else {
      pushField("howpublished", paper.journal || paper.publisher);
    }
  }

  pushField("doi", paper.doi, true);
  if (paper.pmid) pushField("pmid", paper.pmid, true);
  pushField("url", paper.url, true);

  return `@${entryType}{${key},\n${fields.join(",\n")}\n}`;
}

/**
 * Turns given names into APA/IEEE initials (`"Ashish N."` -> `"A. N."`, `"Jean-Luc"` -> `"J.-L."`).
 * @param {string} given
 * @returns {string}
 */
function toInitials(given) {
  if (!given) return "";
  return given
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => {
      if (part.includes("-")) {
        return part
          .split("-")
          .filter(Boolean)
          .map((sub) => `${sub[0].toUpperCase()}.`)
          .join("-");
      }
      return `${part[0].toUpperCase()}.`;
    })
    .join(" ");
}

/**
 * Ensures sentence ends with terminal punctuation.
 * @param {string} text
 * @returns {string}
 */
function ensurePeriod(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return "";
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * Formats a Paper according to APA 7th Edition rules (including 21+ author ellipsis rule).
 * @param {object} paper
 * @returns {string}
 */
export function formatApa7(paper) {
  if (!paper) return "";
  const formattedAuthors = (paper.authors || []).map((a) => {
    if (a.literal) return a.literal;
    const initials = toInitials(a.given);
    return initials ? `${a.family}, ${initials}` : a.family;
  });

  let authorBlock = "";
  if (formattedAuthors.length === 1) {
    authorBlock = formattedAuthors[0];
  } else if (formattedAuthors.length >= 2 && formattedAuthors.length <= 20) {
    authorBlock = `${formattedAuthors.slice(0, -1).join(", ")}, & ${formattedAuthors[formattedAuthors.length - 1]}`;
  } else if (formattedAuthors.length > 20) {
    authorBlock = `${formattedAuthors.slice(0, 19).join(", ")}, ... ${formattedAuthors[formattedAuthors.length - 1]}`;
  }

  const yearBlock = `(${paper.year || "n.d."}).`;
  const titleBlock = ensurePeriod(paper.title || "Untitled work");

  const parts = [];
  if (authorBlock) {
    parts.push(authorBlock, yearBlock, titleBlock);
  } else {
    parts.push(titleBlock, yearBlock);
  }

  if (paper.entryType === "inproceedings" && (paper.booktitle || paper.journal)) {
    const venue = paper.booktitle || paper.journal;
    const pagePart = paper.pages ? ` (pp. ${paper.pages})` : "";
    const pubPart = paper.publisher ? ` ${ensurePeriod(paper.publisher)}` : "";
    parts.push(`In ${venue}${pagePart}.${pubPart}`.trim());
  } else if (paper.journal) {
    let journalSegment = paper.journal;
    if (paper.volume) {
      journalSegment += `, ${paper.volume}`;
      if (paper.issue) journalSegment += `(${paper.issue})`;
    }
    if (paper.pages) {
      journalSegment += `, ${paper.pages}`;
    }
    parts.push(ensurePeriod(journalSegment));
  } else if (paper.arxivId) {
    parts.push(`arXiv preprint arXiv:${paper.arxivId}.`);
  }

  const locator = paper.doi ? `https://doi.org/${paper.doi}` : paper.url;
  if (locator) parts.push(locator);

  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Formats a Paper in IEEE citation style (using `et al.` when > 6 authors).
 * @param {object} paper
 * @returns {string}
 */
export function formatIeee(paper) {
  if (!paper) return "";
  const formattedAuthors = (paper.authors || []).map((a) => {
    if (a.literal) return a.literal;
    const initials = toInitials(a.given);
    return initials ? `${initials} ${a.family}` : a.family;
  });

  let authorBlock = "";
  if (formattedAuthors.length === 1) {
    authorBlock = formattedAuthors[0];
  } else if (formattedAuthors.length === 2) {
    authorBlock = `${formattedAuthors[0]} and ${formattedAuthors[1]}`;
  } else if (formattedAuthors.length >= 3 && formattedAuthors.length <= 6) {
    authorBlock = `${formattedAuthors.slice(0, -1).join(", ")}, and ${formattedAuthors[formattedAuthors.length - 1]}`;
  } else if (formattedAuthors.length > 6) {
    authorBlock = `${formattedAuthors[0]} et al.`;
  }

  const rawTitle = String(paper.title || "Untitled work").trim();
  const quotedTitle = /[.!?]$/.test(rawTitle) ? `"${rawTitle}"` : `"${rawTitle},"`;

  const segments = [];
  if (authorBlock) segments.push(`${authorBlock},`);
  segments.push(quotedTitle);

  if (paper.entryType === "inproceedings" && (paper.booktitle || paper.journal)) {
    const confParts = [`in ${paper.booktitle || paper.journal}`];
    if (paper.year) confParts.push(String(paper.year));
    if (paper.pages) confParts.push(`pp. ${paper.pages}`);
    segments.push(`${confParts.join(", ")}.`);
  } else if (paper.journal) {
    const journalParts = [paper.journal];
    if (paper.volume) journalParts.push(`vol. ${paper.volume}`);
    if (paper.issue) journalParts.push(`no. ${paper.issue}`);
    if (paper.pages) journalParts.push(`pp. ${paper.pages}`);
    if (paper.year) journalParts.push(String(paper.year));
    segments.push(`${journalParts.join(", ")}.`);
  } else if (paper.arxivId) {
    const yearSuffix = paper.year ? `, ${paper.year}` : "";
    segments.push(`arXiv preprint arXiv:${paper.arxivId}${yearSuffix}.`);
  } else if (paper.year) {
    segments.push(`${paper.year}.`);
  }

  if (paper.doi) {
    segments.push(`doi: ${paper.doi}.`);
  } else if (paper.url) {
    segments.push(`Available: ${paper.url}`);
  }

  return segments.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Generates unique citation keys (`AuthorYearWord`, then `AuthorYearWorda`, `AuthorYearWordb`, ...)
 * across an array of papers.
 * @param {object[]} papers
 * @returns {string[]}
 */
function buildUniqueCitationKeys(papers) {
  const seenCounts = new Map();
  return papers.map((paper) => {
    const base = buildCitationKey(paper);
    const count = seenCounts.get(base) || 0;
    seenCounts.set(base, count + 1);
    if (count === 0) return base;
    const suffix = count <= 26 ? String.fromCharCode(96 + count) : `_${count}`;
    return `${base}${suffix}`;
  });
}

/**
 * Exports a saved reading list of papers into a single `.bib` bibliography string
 * with guaranteed-unique citation keys.
 * @param {object[]} papers
 * @returns {string}
 */
export function exportLibraryToBib(papers) {
  if (!Array.isArray(papers) || papers.length === 0) return "";
  const keys = buildUniqueCitationKeys(papers);
  return papers.map((paper, idx) => formatBibtex(paper, keys[idx])).join("\n\n");
}

/**
 * Escapes a cell value per RFC 4180 CSV rules.
 * @param {string|number|null|undefined} value
 * @returns {string}
 */
function escapeCsvCell(value) {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports a saved reading list of papers into RFC 4180 CSV format.
 * @param {object[]} papers
 * @returns {string}
 */
export function exportLibraryToCsv(papers) {
  const headers = [
    "CitationKey",
    "EntryType",
    "Title",
    "Authors",
    "Year",
    "Venue",
    "Volume",
    "Issue",
    "Pages",
    "DOI",
    "ArXivID",
    "PMID",
    "URL",
  ];
  const rows = [headers.join(",")];
  if (!Array.isArray(papers) || papers.length === 0) {
    return rows.join("\n");
  }

  const keys = buildUniqueCitationKeys(papers);
  papers.forEach((paper, idx) => {
    const authorsText = (paper.authors || [])
      .map((a) => (a.literal ? a.literal : a.given ? `${a.family}, ${a.given}` : a.family))
      .join("; ");
    const venue = paper.journal || paper.booktitle || (paper.arxivId ? "arXiv" : "");
    const cells = [
      keys[idx],
      paper.entryType || "misc",
      paper.title || "",
      authorsText,
      paper.year ?? "",
      venue,
      paper.volume || "",
      paper.issue || "",
      paper.pages || "",
      paper.doi || "",
      paper.arxivId || "",
      paper.pmid || "",
      paper.url || "",
    ];
    rows.push(cells.map(escapeCsvCell).join(","));
  });

  return rows.join("\n");
}
