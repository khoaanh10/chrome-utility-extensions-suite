/**
 * Schema.org type specifications and JSON-LD structural validators.
 */

export const SCHEMA_SPECS = {
  Article: {
    aliases: ["Article", "NewsArticle", "BlogPosting", "TechArticle", "ScholarlyArticle", "Report"],
    required: ["headline", "author", "datePublished"],
    recommended: ["image", "dateModified", "publisher", "description", "mainEntityOfPage"]
  },
  Product: {
    aliases: ["Product", "IndividualProduct", "ProductGroup"],
    required: ["name", "image", "offers"],
    recommended: ["description", "sku", "brand", "aggregateRating", "review"]
  },
  FAQPage: {
    aliases: ["FAQPage"],
    required: ["mainEntity"],
    recommended: ["name", "description", "url"]
  },
  Organization: {
    aliases: ["Organization", "Corporation", "LocalBusiness", "OnlineStore", "EducationalOrganization", "NGO"],
    required: ["name", "url"],
    recommended: ["logo", "sameAs", "contactPoint", "description"]
  },
  SoftwareApplication: {
    aliases: ["SoftwareApplication", "WebApplication", "MobileApplication", "VideoGame"],
    required: ["name", "applicationCategory", "offers"],
    recommended: ["operatingSystem", "aggregateRating", "softwareVersion", "description", "url"]
  },
  WebPage: {
    aliases: ["WebPage", "AboutPage", "ContactPage", "CollectionPage", "ItemPage", "ProfilePage", "SearchResultsPage"],
    required: ["name", "url"],
    recommended: ["description", "inLanguage", "isPartOf", "breadcrumb", "dateModified"]
  },
  BreadcrumbList: {
    aliases: ["BreadcrumbList"],
    required: ["itemListElement"],
    recommended: ["name"]
  }
};

const ALIAS_TO_RULE = new Map();
for (const [ruleName, spec] of Object.entries(SCHEMA_SPECS)) {
  for (const alias of spec.aliases) {
    ALIAS_TO_RULE.set(alias.toLowerCase(), ruleName);
  }
}

/**
 * Strip schema.org URI/CURIE prefixes from a @type string.
 * @param {string} typeValue
 * @returns {string}
 */
export function normalizeSchemaTypeName(typeValue) {
  return String(typeValue || "")
    .trim()
    .replace(/^https?:\/\/schema\.org\//i, "")
    .replace(/^schema:/i, "");
}

/**
 * Normalize @type into an array of clean type names.
 * @param {unknown} rawType
 * @returns {string[]}
 */
export function normalizeSchemaTypes(rawType) {
  const list = Array.isArray(rawType) ? rawType : [rawType];
  const result = [];
  for (const entry of list) {
    if (typeof entry === "string") {
      const cleaned = normalizeSchemaTypeName(entry);
      if (cleaned) result.push(cleaned);
    }
  }
  return result;
}

/**
 * Check whether a Schema.org property value is meaningfully populated.
 * @param {unknown} value
 * @returns {boolean}
 */
export function hasSchemaValue(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number" || typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.length > 0 && value.some(hasSchemaValue);
  if (typeof value === "object") return Object.keys(value).length > 0;
  return false;
}

function isReferenceStub(node) {
  if (!node || typeof node !== "object" || Array.isArray(node)) return false;
  const keys = Object.keys(node).filter((k) => k !== "@context");
  return keys.length <= 2 && keys.includes("@id") && keys.includes("@type");
}

function findMatchingRule(types) {
  for (const typeName of types) {
    const matched = ALIAS_TO_RULE.get(typeName.toLowerCase());
    if (matched) return matched;
  }
  return null;
}

function validateNodeDetails(ruleName, node) {
  const warnings = [];
  if (ruleName === "Product" && hasSchemaValue(node.offers)) {
    const offersList = Array.isArray(node.offers) ? node.offers : [node.offers];
    offersList.forEach((offer, idx) => {
      if (!offer || typeof offer !== "object") {
        warnings.push(`offers[${idx}] should be an Offer object`);
        return;
      }
      const hasPrice = hasSchemaValue(offer.price) || hasSchemaValue(offer.lowPrice);
      if (!hasPrice) warnings.push(`offers[${idx}] missing price or lowPrice`);
      if (!hasSchemaValue(offer.priceCurrency)) warnings.push(`offers[${idx}] missing priceCurrency`);
    });
  }

  if (ruleName === "FAQPage" && hasSchemaValue(node.mainEntity)) {
    const questions = Array.isArray(node.mainEntity) ? node.mainEntity : [node.mainEntity];
    if (questions.length === 0) {
      warnings.push("mainEntity contains 0 Question items");
    } else {
      questions.forEach((q, idx) => {
        if (!q || typeof q !== "object") {
          warnings.push(`mainEntity[${idx}] must be a Question object`);
          return;
        }
        if (!hasSchemaValue(q.name)) warnings.push(`mainEntity[${idx}] Question missing name`);
        const ans = q.acceptedAnswer;
        if (!ans || typeof ans !== "object" || !hasSchemaValue(ans.text)) {
          warnings.push(`mainEntity[${idx}] missing acceptedAnswer.text`);
        }
      });
    }
  }

  if (ruleName === "BreadcrumbList" && hasSchemaValue(node.itemListElement)) {
    const items = Array.isArray(node.itemListElement) ? node.itemListElement : [node.itemListElement];
    items.forEach((item, idx) => {
      if (!item || typeof item !== "object") {
        warnings.push(`itemListElement[${idx}] must be a ListItem object`);
        return;
      }
      if (!hasSchemaValue(item.position)) warnings.push(`itemListElement[${idx}] missing position`);
      const hasName = hasSchemaValue(item.name) || hasSchemaValue(item.item?.name);
      if (!hasName) warnings.push(`itemListElement[${idx}] missing name`);
    });
  }

  return warnings;
}

/**
 * Validate a single typed Schema.org entity against SCHEMA_SPECS.
 * @param {object} node
 * @param {number} blockIndex
 * @param {string} path
 */
export function validateSchemaNode(node, blockIndex, path = "root") {
  const types = normalizeSchemaTypes(node["@type"]);
  const matchedRule = findMatchingRule(types);
  const spec = matchedRule ? SCHEMA_SPECS[matchedRule] : null;
  const presentProperties = Object.keys(node).filter((k) => !k.startsWith("@") && hasSchemaValue(node[k]));

  if (!spec) {
    return {
      blockIndex,
      path,
      types,
      matchedRule: null,
      supported: false,
      label: node.name || node.headline || node["@id"] || types.join(", "),
      valid: true,
      presentProperties,
      missingRequired: [],
      missingRecommended: [],
      warnings: []
    };
  }

  const missingRequired = spec.required.filter((prop) => !hasSchemaValue(node[prop]));
  const missingRecommended = spec.recommended.filter((prop) => !hasSchemaValue(node[prop]));
  const warnings = validateNodeDetails(matchedRule, node);

  return {
    blockIndex,
    path,
    types,
    matchedRule,
    supported: true,
    label: node.name || node.headline || node["@id"] || matchedRule,
    valid: missingRequired.length === 0,
    presentProperties,
    missingRequired,
    missingRecommended,
    warnings
  };
}

/**
 * Extract typed Schema.org nodes from a parsed JSON-LD value (@graph, arrays, mainEntity).
 * @param {unknown} parsed
 * @param {number} blockIndex
 * @returns {Array<ReturnType<typeof validateSchemaNode>>}
 */
export function extractAndValidateNodes(parsed, blockIndex) {
  const results = [];
  const visited = new WeakSet();

  function walk(value, path, isNestedMainEntity = false) {
    if (!value || typeof value !== "object") return;
    if (visited.has(value)) return;
    visited.add(value);

    if (Array.isArray(value)) {
      value.forEach((item, idx) => walk(item, `${path}[${idx}]`, isNestedMainEntity));
      return;
    }

    if (Array.isArray(value["@graph"])) {
      value["@graph"].forEach((item, idx) => walk(item, `${path}.@graph[${idx}]`, false));
    }

    if (value["@type"] !== undefined) {
      const types = normalizeSchemaTypes(value["@type"]);
      if (types.length > 0 && !(isNestedMainEntity && isReferenceStub(value))) {
        results.push(validateSchemaNode(value, blockIndex, path));
      }
    }

    if (value.mainEntity && typeof value.mainEntity === "object") {
      // Avoid duplicating Question items when parent is FAQPage
      const parentTypes = normalizeSchemaTypes(value["@type"]);
      if (!parentTypes.some((t) => t.toLowerCase() === "faqpage")) {
        walk(value.mainEntity, `${path}.mainEntity`, true);
      }
    }
  }

  walk(parsed, "root", false);
  return results;
}
