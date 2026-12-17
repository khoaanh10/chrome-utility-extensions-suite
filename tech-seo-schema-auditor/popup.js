import {
  auditDocumentSnapshot,
  checkLinksStatus,
  exportAuditReport,
  getExportFilename
} from "./src/auditor.mjs";

const STORAGE_KEY = "techSeoRecentAudits";
const MAX_STORED_URLS = 8;

const state = {
  activeTab: "overview",
  issueFilter: "all",
  linkFilter: "all",
  tabId: null,
  pageUrl: "",
  audit: null,
  linkChecks: null,
  scanningLinks: false,
  linkProgress: { completed: 0, total: 0 }
};

const dom = {
  activeUrl: document.getElementById("active-url"),
  statusBanner: document.getElementById("status-banner"),
  btnRescan: document.getElementById("btn-rescan"),
  btnExportJson: document.getElementById("btn-export-json"),
  btnExportCsv: document.getElementById("btn-export-csv"),
  badgeOverview: document.getElementById("badge-overview"),
  badgeHeadings: document.getElementById("badge-headings"),
  badgeSchema: document.getElementById("badge-schema"),
  badgeLinks: document.getElementById("badge-links"),
  overviewContent: document.getElementById("overview-content"),
  headingsContent: document.getElementById("headings-content"),
  schemaContent: document.getElementById("schema-content"),
  linksContent: document.getElementById("links-content"),
  tabButtons: Array.from(document.querySelectorAll(".tab-btn")),
  tabPanels: {
    overview: document.getElementById("panel-overview"),
    headings: document.getElementById("panel-headings"),
    schema: document.getElementById("panel-schema"),
    links: document.getElementById("panel-links")
  }
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "className") {
      node.className = value;
    } else if (key === "text") {
      node.textContent = String(value);
    } else if (key === "style" && typeof value === "object") {
      Object.assign(node.style, value);
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, String(value));
    }
  }
  const childArray = Array.isArray(children) ? children : [children];
  for (const child of childArray) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function showBanner(message, variant = "info") {
  if (!message) {
    dom.statusBanner.className = "status-banner hidden";
    dom.statusBanner.textContent = "";
    return;
  }
  const cls = variant === "error"
    ? "status-banner is-error"
    : variant === "success"
      ? "status-banner is-success"
      : "status-banner";
  dom.statusBanner.className = cls;
  dom.statusBanner.textContent = message;
}

function clearAndAppend(container, nodes) {
  container.replaceChildren(...nodes.filter(Boolean));
}

function switchTab(tabName) {
  state.activeTab = tabName;
  for (const btn of dom.tabButtons) {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  }
  for (const [name, panel] of Object.entries(dom.tabPanels)) {
    const active = name === tabName;
    panel.classList.toggle("is-active", active);
    panel.hidden = !active;
  }
}

function createScoreRing(score) {
  const svgNs = "http://www.w3.org/2000/svg";
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;

  const strokeColor = score >= 90
    ? "#34d399"
    : score >= 75
      ? "#60a5fa"
      : score >= 50
        ? "#fbbf24"
        : "#f87171";

  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("class", "score-ring-svg");
  svg.setAttribute("width", "74");
  svg.setAttribute("height", "74");
  svg.setAttribute("viewBox", "0 0 74 74");

  const bgCircle = document.createElementNS(svgNs, "circle");
  bgCircle.setAttribute("class", "score-ring-bg");
  bgCircle.setAttribute("cx", "37");
  bgCircle.setAttribute("cy", "37");
  bgCircle.setAttribute("r", String(radius));

  const fgCircle = document.createElementNS(svgNs, "circle");
  fgCircle.setAttribute("class", "score-ring-fg");
  fgCircle.setAttribute("cx", "37");
  fgCircle.setAttribute("cy", "37");
  fgCircle.setAttribute("r", String(radius));
  fgCircle.setAttribute("stroke-dasharray", circumference.toFixed(2));
  fgCircle.setAttribute("stroke-dashoffset", offset.toFixed(2));
  fgCircle.style.stroke = strokeColor;

  svg.append(bgCircle, fgCircle);

  return el("div", { className: "score-ring-wrap" }, [
    svg,
    el("div", { className: "score-ring-value" }, [
      el("span", { text: String(score) }),
      el("span", { className: "score-ring-label", text: "SCORE" })
    ])
  ]);
}

function getPillClass(severity) {
  if (severity === "critical" || severity === "broken") return "pill pill-critical";
  if (severity === "warning") return "pill pill-warning";
  if (severity === "redirect") return "pill pill-redirect";
  if (severity === "pass" || severity === "ok") return "pill pill-pass";
  return "pill pill-neutral";
}

function renderOverview() {
  const audit = state.audit;
  if (!audit) return;

  const gradePillClass = audit.score >= 75
    ? "pill pill-pass"
    : audit.score >= 50
      ? "pill pill-warning"
      : "pill pill-critical";

  const heroCard = el("div", { className: "card" }, [
    el("div", { className: "score-hero" }, [
      createScoreRing(audit.score),
      el("div", { className: "score-meta" }, [
        el("div", { className: "score-grade-row" }, [
          el("span", { className: "score-grade", text: audit.grade }),
          el("span", { className: gradePillClass, text: `${audit.score}/100` })
        ]),
        el("div", { className: "summary-counts" }, [
          el("span", { className: "pill pill-critical", text: `${audit.summary.critical} Critical` }),
          el("span", { className: "pill pill-warning", text: `${audit.summary.warning} Warnings` }),
          el("span", { className: "pill pill-pass", text: `${audit.summary.pass} Passed` })
        ])
      ])
    ])
  ]);

  const titleStatus = audit.meta.titleLength >= 30 && audit.meta.titleLength <= 60
    ? "pass"
    : audit.meta.titleLength === 0
      ? "critical"
      : "warning";

  const descStatus = audit.meta.metaDescriptionLength >= 120 && audit.meta.metaDescriptionLength <= 160
    ? "pass"
    : audit.meta.metaDescriptionLength === 0
      ? "critical"
      : "warning";

  const canonicalStatus = audit.meta.canonical.status === "match" || audit.meta.canonical.status === "present"
    ? "pass"
    : audit.meta.canonical.status === "invalid"
      ? "critical"
      : "warning";

  const robotsStatus = audit.meta.robots.noindex ? "warning" : "pass";

  const metaCard = el("div", { className: "card" }, [
    el("div", { className: "card-header" }, [
      el("h2", { className: "card-title", text: "Technical Snapshot" }),
      el("span", { className: "pill pill-violet", text: audit.meta.lang ? `lang="${audit.meta.lang}"` : "No lang" })
    ]),
    el("div", { className: "meta-grid" }, [
      el("div", { className: "meta-tile" }, [
        el("div", { className: "meta-tile-label" }, [
          el("span", { text: "Title" }),
          el("span", { className: getPillClass(titleStatus), text: `${audit.meta.titleLength}ch` })
        ]),
        el("div", { className: "meta-tile-sub", title: audit.meta.title, text: audit.meta.title || "(missing)" })
      ]),
      el("div", { className: "meta-tile" }, [
        el("div", { className: "meta-tile-label" }, [
          el("span", { text: "Meta Desc" }),
          el("span", { className: getPillClass(descStatus), text: `${audit.meta.metaDescriptionLength}ch` })
        ]),
        el("div", {
          className: "meta-tile-sub",
          title: audit.meta.metaDescription,
          text: audit.meta.metaDescription || "(missing)"
        })
      ]),
      el("div", { className: "meta-tile" }, [
        el("div", { className: "meta-tile-label" }, [
          el("span", { text: "Canonical" }),
          el("span", { className: getPillClass(canonicalStatus), text: audit.meta.canonical.status })
        ]),
        el("div", {
          className: "meta-tile-sub",
          title: audit.meta.canonical.resolved || audit.meta.canonical.raw,
          text: audit.meta.canonical.resolved || audit.meta.canonical.raw || "(missing)"
        })
      ]),
      el("div", { className: "meta-tile" }, [
        el("div", { className: "meta-tile-label" }, [
          el("span", { text: "Robots" }),
          el("span", { className: getPillClass(robotsStatus), text: audit.meta.robots.noindex ? "noindex" : "indexable" })
        ]),
        el("div", { className: "meta-tile-sub", text: audit.meta.robots.raw || "default (index, follow)" })
      ]),
      el("div", { className: "meta-tile" }, [
        el("div", { className: "meta-tile-label" }, [
          el("span", { text: "Social Tags" }),
          el("span", {
            className: audit.openGraph.completeness === 100 ? "pill pill-pass" : "pill pill-warning",
            text: `OG ${audit.openGraph.completeness}%`
          })
        ]),
        el("div", { className: "meta-tile-sub", text: `Twitter ${audit.twitter.completeness}% · Hreflang ${audit.hreflang.count}` })
      ]),
      el("div", { className: "meta-tile" }, [
        el("div", { className: "meta-tile-label" }, [
          el("span", { text: "Images Alt" }),
          el("span", {
            className: audit.imagesSummary.missingAltCount > 0 ? "pill pill-warning" : "pill pill-pass",
            text: `${audit.imagesSummary.totalImages} imgs`
          })
        ]),
        el("div", {
          className: "meta-tile-sub",
          text: `${audit.imagesSummary.missingAltCount} missing · ${Math.round(audit.imagesSummary.emptyAltRatio * 100)}% empty`
        })
      ])
    ])
  ]);

  const filterLabels = [
    { key: "all", label: `All (${audit.issues.length})` },
    { key: "critical", label: `Critical (${audit.summary.critical})` },
    { key: "warning", label: `Warnings (${audit.summary.warning})` },
    { key: "pass", label: `Passed (${audit.summary.pass})` }
  ];

  const filteredIssues = state.issueFilter === "all"
    ? audit.issues
    : audit.issues.filter((item) => item.severity === state.issueFilter);

  const issuesCard = el("div", { className: "card" }, [
    el("div", { className: "card-header" }, [
      el("h2", { className: "card-title", text: "Prioritized Checks" })
    ]),
    el("div", { className: "filter-bar", style: { marginBottom: "9px" } },
      filterLabels.map((item) =>
        el("button", {
          type: "button",
          className: `filter-chip ${state.issueFilter === item.key ? "is-active" : ""}`,
          text: item.label,
          onClick: () => {
            state.issueFilter = item.key;
            renderOverview();
          }
        })
      )
    ),
    filteredIssues.length === 0
      ? el("div", { className: "empty-state", text: "No checks match this filter." })
      : el("div", { className: "issue-list" },
          filteredIssues.map((issue) =>
            el("div", { className: `issue-item severity-${issue.severity}` }, [
              el("div", { className: "issue-head" }, [
                el("span", { className: "issue-title", text: issue.title }),
                el("span", { className: getPillClass(issue.severity), text: issue.category })
              ]),
              el("div", { className: "issue-msg", text: issue.message }),
              issue.severity !== "pass"
                ? el("div", { className: "issue-rec", text: `Fix: ${issue.recommendation}` })
                : null
            ])
          )
        )
  ]);

  clearAndAppend(dom.overviewContent, [heroCard, metaCard, issuesCard]);
}

function renderHeadings() {
  const audit = state.audit;
  if (!audit) return;

  const hs = audit.headingsSummary;
  const countBadges = ["h1", "h2", "h3", "h4", "h5", "h6"].map((key) =>
    el("span", {
      className: key === "h1" && hs.h1Count !== 1 ? "pill pill-warning" : "pill pill-neutral",
      text: `${key.toUpperCase()}: ${hs.counts[key]}`
    })
  );

  const summaryCard = el("div", { className: "card" }, [
    el("div", { className: "card-header" }, [
      el("h2", { className: "card-title", text: "Heading Hierarchy Summary" }),
      el("span", {
        className: hs.skips.length > 0 || hs.h1Count !== 1 ? "pill pill-warning" : "pill pill-pass",
        text: hs.skips.length > 0 ? `${hs.skips.length} Skip(s)` : "Clean Outline"
      })
    ]),
    el("div", { className: "heading-counts-row" }, countBadges),
    hs.skips.length > 0
      ? el("div", { className: "issue-msg", style: { marginTop: "8px", color: "#fbbf24" } }, [
          `Skipped levels: ${hs.skips.map((s) => `H${s.fromLevel} → H${s.toLevel} (missing ${s.missingLevels.join(", ")})`).join(" | ")}`
        ])
      : null
  ]);

  const outlineCard = el("div", { className: "card" }, [
    el("div", { className: "card-header" }, [
      el("h2", { className: "card-title", text: `Document Outline (${hs.total})` })
    ]),
    hs.outline.length === 0
      ? el("div", { className: "empty-state", text: "No <h1>–<h6> headings found on this page." })
      : el("div", { className: "heading-tree" },
          hs.outline.map((heading) => {
            const indentPx = (heading.level - 1) * 12;
            const hasSkip = heading.skippedFrom !== null;
            return el("div", {
              className: `heading-node ${hasSkip ? "has-skip" : ""}`,
              style: { marginLeft: `${indentPx}px` }
            }, [
              el("span", {
                className: `heading-tag lvl-${heading.level}`,
                text: `H${heading.level}`
              }),
              el("span", {
                className: "heading-text",
                text: heading.text || "(empty heading)"
              }),
              hasSkip
                ? el("span", {
                    className: "pill pill-warning",
                    text: `from H${heading.skippedFrom}`
                  })
                : null
            ]);
          })
        )
  ]);

  clearAndAppend(dom.headingsContent, [summaryCard, outlineCard]);
}

function buildJsonTreeNode(keyName, value, depth = 0) {
  if (value === null || typeof value !== "object") {
    const valueClass = value === null
      ? "json-null"
      : typeof value === "string"
        ? "json-string"
        : typeof value === "number"
          ? "json-number"
          : "json-boolean";
    const formattedVal = typeof value === "string" ? `"${value}"` : String(value);

    return el("div", { className: "json-line" }, [
      keyName !== null ? el("span", { className: "json-key", text: `"${keyName}": ` }) : null,
      el("span", { className: valueClass, text: formattedVal })
    ]);
  }

  const isArr = Array.isArray(value);
  const entries = isArr ? value.map((v, i) => [String(i), v]) : Object.entries(value);
  const label = isArr ? `[${entries.length}]` : `{${entries.length}}`;
  const typePreview = !isArr && value["@type"]
    ? ` (${Array.isArray(value["@type"]) ? value["@type"].join(", ") : value["@type"]})`
    : "";

  const details = el("details", {
    className: "json-details",
    open: depth < 2
  }, [
    el("summary", {}, [
      keyName !== null ? el("span", { className: "json-key", text: `"${keyName}": ` }) : null,
      el("span", { text: `${label}${typePreview}` })
    ]),
    ...entries.map(([k, v]) => buildJsonTreeNode(isArr ? null : k, v, depth + 1))
  ]);

  return details;
}

function renderSchema() {
  const audit = state.audit;
  if (!audit) return;

  const schema = audit.schema;
  const headerCard = el("div", { className: "card" }, [
    el("div", { className: "card-header" }, [
      el("h2", { className: "card-title", text: "JSON-LD & Schema.org Summary" }),
      el("span", {
        className: schema.invalidBlockCount > 0 ? "pill pill-critical" : schema.totalBlocks > 0 ? "pill pill-pass" : "pill pill-warning",
        text: `${schema.validBlockCount}/${schema.totalBlocks} Valid Blocks`
      })
    ]),
    el("div", { className: "summary-counts" },
      schema.typesDetected.length > 0
        ? schema.typesDetected.map((t) => el("span", { className: "pill pill-violet", text: t }))
        : [el("span", { className: "pill pill-neutral", text: "No @type entities detected" })]
    )
  ]);

  const nodesCard = schema.nodes.length > 0
    ? el("div", { className: "card" }, [
        el("div", { className: "card-header" }, [
          el("h2", { className: "card-title", text: `Validated Entities (${schema.nodes.length})` })
        ]),
        el("div", { className: "panel-stack" },
          schema.nodes.map((node) => {
            const statusClass = !node.valid
              ? "pill pill-critical"
              : node.missingRecommended.length > 0 || node.warnings.length > 0
                ? "pill pill-warning"
                : "pill pill-pass";
            const statusLabel = !node.valid
              ? "Missing Required"
              : node.missingRecommended.length > 0 || node.warnings.length > 0
                ? "Recommended Missing"
                : "Complete";

            return el("div", { className: "schema-node-card" }, [
              el("div", { className: "issue-head" }, [
                el("span", { className: "issue-title", text: `${node.types.join(", ")} — ${node.label || ""}` }),
                el("span", { className: statusClass, text: node.supported ? statusLabel : "Custom Type" })
              ]),
              node.missingRequired.length > 0
                ? [
                    el("div", { className: "prop-label", text: "Missing Required:" }),
                    el("div", { className: "prop-pill-group" },
                      node.missingRequired.map((p) => el("span", { className: "pill pill-critical", text: p }))
                    )
                  ]
                : null,
              node.missingRecommended.length > 0
                ? [
                    el("div", { className: "prop-label", text: "Missing Recommended:" }),
                    el("div", { className: "prop-pill-group" },
                      node.missingRecommended.map((p) => el("span", { className: "pill pill-warning", text: p }))
                    )
                  ]
                : null,
              node.warnings.length > 0
                ? [
                    el("div", { className: "prop-label", text: "Nested Property Checks:" }),
                    ...node.warnings.map((w) => el("div", { className: "issue-msg", text: `• ${w}` }))
                  ]
                : null
            ].flat());
          })
        )
      ])
    : null;

  const blocksCard = el("div", { className: "card" }, [
    el("div", { className: "card-header" }, [
      el("h2", { className: "card-title", text: `JSON-LD Inspector (${schema.totalBlocks})` })
    ]),
    schema.blocks.length === 0
      ? el("div", { className: "empty-state", text: "No <script type=\"application/ld+json\"> blocks found on this page." })
      : el("div", { className: "panel-stack" },
          schema.blocks.map((block) =>
            el("div", { className: "panel-stack" }, [
              el("div", { className: "issue-head" }, [
                el("span", { className: "issue-title", text: `Block #${block.index + 1}` }),
                el("div", { className: "header-actions" }, [
                  el("span", {
                    className: block.valid ? "pill pill-pass" : "pill pill-critical",
                    text: block.valid ? "Valid JSON" : "Syntax Error"
                  }),
                  block.valid
                    ? el("button", {
                        type: "button",
                        className: "btn btn-ghost btn-xs",
                        text: "Copy",
                        onClick: async () => {
                          try {
                            await navigator.clipboard.writeText(JSON.stringify(block.parsed, null, 2));
                            showBanner(`Copied JSON-LD Block #${block.index + 1} to clipboard.`, "success");
                          } catch (err) {
                            showBanner(`Clipboard write failed: ${err instanceof Error ? err.message : String(err)}`, "error");
                          }
                        }
                      })
                    : null
                ])
              ]),
              block.valid
                ? el("div", { className: "json-tree-box" }, [buildJsonTreeNode(null, block.parsed, 0)])
                : el("div", { className: "issue-item severity-critical" }, [
                    el("div", { className: "issue-title", text: block.error || "Invalid JSON" }),
                    el("div", { className: "issue-msg", text: block.rawSnippet || "" })
                  ])
            ])
          )
        )
  ]);

  clearAndAppend(dom.schemaContent, [headerCard, nodesCard, blocksCard]);
}

function renderLinks() {
  const audit = state.audit;
  if (!audit) return;

  const ls = audit.linksSummary;
  const linkChecks = state.linkChecks;
  const checkableCount = ls.uniqueCheckableCount;

  const progressPct = state.linkProgress.total > 0
    ? Math.round((state.linkProgress.completed / state.linkProgress.total) * 100)
    : 0;

  const scannerCard = el("div", { className: "card" }, [
    el("div", { className: "card-header" }, [
      el("h2", { className: "card-title", text: "Link Inventory & Live Scanner" }),
      el("button", {
        type: "button",
        className: "btn btn-mint",
        text: state.scanningLinks
          ? `Scanning ${state.linkProgress.completed}/${state.linkProgress.total}…`
          : linkChecks
            ? "Re-Scan Links"
            : `Scan ${checkableCount} Live Links`,
        disabled: state.scanningLinks || checkableCount === 0,
        onClick: runLiveLinkScan
      })
    ]),
    el("div", { className: "summary-counts" }, [
      el("span", { className: "pill pill-neutral", text: `Unique HTTP(S): ${checkableCount}` }),
      el("span", { className: "pill pill-violet", text: `Internal: ${ls.internalCount}` }),
      el("span", { className: "pill pill-neutral", text: `External: ${ls.externalCount}` }),
      el("span", { className: "pill pill-neutral", text: `Nofollow: ${ls.nofollowCount}` })
    ]),
    state.scanningLinks
      ? el("div", { className: "progress-track" }, [
          el("div", { className: "progress-fill", style: { width: `${progressPct}%` } })
        ])
      : null
  ]);

  let resultsCard = null;
  if (linkChecks) {
    const filterOpts = [
      { key: "all", label: `All (${linkChecks.total})` },
      { key: "broken", label: `Broken (${linkChecks.summary.broken})` },
      { key: "redirect", label: `Redirect (${linkChecks.summary.redirect})` },
      { key: "ok", label: `OK (${linkChecks.summary.ok})` }
    ];

    const filtered = state.linkFilter === "all"
      ? linkChecks.results
      : linkChecks.results.filter((r) => r.category === state.linkFilter);

    resultsCard = el("div", { className: "card" }, [
      el("div", { className: "card-header" }, [
        el("h2", { className: "card-title", text: "Live HTTP Status Results" }),
        el("span", {
          className: linkChecks.summary.broken > 0 ? "pill pill-critical" : "pill pill-pass",
          text: `${linkChecks.summary.broken} Broken`
        })
      ]),
      el("div", { className: "filter-bar", style: { marginBottom: "9px" } },
        filterOpts.map((opt) =>
          el("button", {
            type: "button",
            className: `filter-chip ${state.linkFilter === opt.key ? "is-active" : ""}`,
            text: opt.label,
            onClick: () => {
              state.linkFilter = opt.key;
              renderLinks();
            }
          })
        )
      ),
      filtered.length === 0
        ? el("div", { className: "empty-state", text: "No links match this status filter." })
        : el("div", { className: "link-list" },
            filtered.map((item) =>
              el("div", { className: "link-row" }, [
                el("div", { className: "link-url-col" }, [
                  el("div", { className: "link-url", text: item.url }),
                  item.error || (item.redirected && item.finalUrl)
                    ? el("div", {
                        className: "link-sub",
                        text: item.error ? item.error : `→ ${item.finalUrl}`
                      })
                    : null
                ]),
                el("div", { className: "header-actions" }, [
                  el("span", { className: "pill pill-neutral", text: item.methodUsed }),
                  el("span", {
                    className: getPillClass(item.category),
                    text: item.status ? String(item.status) : "ERR"
                  })
                ])
              ])
            )
          )
    ]);
  } else {
    resultsCard = el("div", { className: "card" }, [
      el("div", { className: "card-header" }, [
        el("h2", { className: "card-title", text: `Discovered Links (${ls.uniqueCheckableCount})` })
      ]),
      ls.checkableUrls.length === 0
        ? el("div", { className: "empty-state", text: "No HTTP/HTTPS links detected on this page." })
        : el("div", { className: "link-list" },
            ls.checkableUrls.slice(0, 40).map((url) =>
              el("div", { className: "link-row" }, [
                el("div", { className: "link-url-col" }, [
                  el("div", { className: "link-url", text: url })
                ]),
                el("span", { className: "pill pill-neutral", text: "Pending" })
              ])
            )
          )
    ]);
  }

  clearAndAppend(dom.linksContent, [scannerCard, resultsCard]);
}

function renderAll() {
  const audit = state.audit;
  if (!audit) return;

  dom.btnExportJson.disabled = false;
  dom.btnExportCsv.disabled = false;

  dom.badgeOverview.textContent = String(audit.score);
  dom.badgeHeadings.textContent = String(audit.headingsSummary.total);
  dom.badgeSchema.textContent = String(audit.schema.nodes.length);
  dom.badgeLinks.textContent = String(audit.linksSummary.uniqueCheckableCount);

  renderOverview();
  renderHeadings();
  renderSchema();
  renderLinks();
}

async function loadCachedLinkChecks(url) {
  if (!chrome?.storage?.local) return null;
  try {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const map = data?.[STORAGE_KEY] || {};
    return map[url]?.linkChecks || null;
  } catch {
    return null;
  }
}

async function persistAuditState(url, audit, linkChecks) {
  if (!chrome?.storage?.local || !url) return;
  try {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const map = { ...(data?.[STORAGE_KEY] || {}) };
    map[url] = {
      auditedAt: audit.auditedAt,
      score: audit.score,
      linkChecks: linkChecks || null
    };
    const entries = Object.entries(map)
      .sort((a, b) => String(b[1]?.auditedAt || "").localeCompare(String(a[1]?.auditedAt || "")))
      .slice(0, MAX_STORED_URLS);
    await chrome.storage.local.set({ [STORAGE_KEY]: Object.fromEntries(entries) });
  } catch {
    // Non-fatal if storage quota is unavailable
  }
}

async function runLiveLinkScan() {
  if (!state.audit || state.scanningLinks) return;
  const urls = state.audit.linksSummary.checkableUrls;
  if (!urls.length) return;

  state.scanningLinks = true;
  state.linkProgress = { completed: 0, total: urls.length };
  renderLinks();

  try {
    const result = await checkLinksStatus(urls, fetch.bind(globalThis), 5, {
      timeoutMs: 8000,
      onProgress: ({ completed, total }) => {
        state.linkProgress = { completed, total };
        renderLinks();
      }
    });
    state.linkChecks = result;
    await persistAuditState(state.pageUrl, state.audit, result);
    showBanner(
      `Link scan finished: ${result.summary.ok} OK, ${result.summary.redirect} redirects, ${result.summary.broken} broken.`,
      result.summary.broken > 0 ? "error" : "success"
    );
  } catch (err) {
    showBanner(`Link scan failed: ${err instanceof Error ? err.message : String(err)}`, "error");
  } finally {
    state.scanningLinks = false;
    renderLinks();
  }
}

async function getSnapshotFromTab(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: "TECH_SEO_GET_SNAPSHOT" });
    if (response?.ok && response.snapshot) {
      return response.snapshot;
    }
  } catch {
    // Content script may not be attached yet (tab opened prior to install)
  }

  const injected = await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"]
  });
  const snapshot = injected?.[0]?.result;
  if (!snapshot) {
    throw new Error("Could not extract DOM snapshot from the active tab.");
  }
  return snapshot;
}

function isInspectableUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url)) {
    return false;
  }
  return true;
}

async function scanActiveTab() {
  showBanner("");
  dom.btnRescan.disabled = true;
  dom.btnExportJson.disabled = true;
  dom.btnExportCsv.disabled = true;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) {
      throw new Error("No active browser tab found.");
    }

    state.tabId = tab.id;
    state.pageUrl = tab.url;
    dom.activeUrl.textContent = tab.url;
    dom.activeUrl.title = tab.url;

    if (!isInspectableUrl(tab.url)) {
      clearAndAppend(dom.overviewContent, [
        el("div", {
          className: "empty-state",
          text: "Browser-internal pages (chrome://, edge://, extension pages, or Web Store) restrict script injection. Navigate to any http:// or https:// webpage and click Re-Scan."
        })
      ]);
      showBanner("Restricted browser page — open any standard website to run an audit.", "error");
      return;
    }

    const snapshot = await getSnapshotFromTab(tab.id);
    const audit = auditDocumentSnapshot(snapshot);
    state.audit = audit;
    state.linkChecks = await loadCachedLinkChecks(tab.url);
    await persistAuditState(tab.url, audit, state.linkChecks);
    renderAll();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    clearAndAppend(dom.overviewContent, [
      el("div", { className: "empty-state", text: `Audit error: ${msg}` })
    ]);
    showBanner(`Scan failed: ${msg}`, "error");
  } finally {
    dom.btnRescan.disabled = false;
  }
}

function downloadReport(format) {
  if (!state.audit) return;
  const enrichedAudit = state.linkChecks
    ? { ...state.audit, linkChecks: state.linkChecks }
    : state.audit;
  const content = exportAuditReport(enrichedAudit, format);
  const filename = getExportFilename(state.pageUrl, format);
  const mimeType = format === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8";

  const blob = new Blob([content], { type: mimeType });
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);

  showBanner(`Exported ${filename}`, "success");
}

for (const btn of dom.tabButtons) {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
}

dom.btnRescan.addEventListener("click", scanActiveTab);
dom.btnExportJson.addEventListener("click", () => downloadReport("json"));
dom.btnExportCsv.addEventListener("click", () => downloadReport("csv"));

scanActiveTab();
