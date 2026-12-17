import test from "node:test";
import assert from "node:assert/strict";

import {
  buildCitationKey,
  escapeLatex,
  exportLibraryToBib,
  exportLibraryToCsv,
  extractIdentifiersFromPage,
  fetchArxivPaper,
  fetchCrossrefWork,
  formatApa7,
  formatBibtex,
  formatIeee,
  normalizeArxivId,
  paperFromCitationMeta,
  parseManualLookupInput,
  resolvePaperFromExtraction,
  sanitizeDoi,
} from "../src/citation.mjs";

test("sanitizeDoi strips trailing punctuation and preserves balanced internal parentheses", () => {
  assert.equal(sanitizeDoi("10.1038/s41586-021-03819-2."), "10.1038/s41586-021-03819-2");
  assert.equal(sanitizeDoi("(doi: 10.1145/3290605.3300233);"), "10.1145/3290605.3300233");
  assert.equal(
    sanitizeDoi("https://doi.org/10.1016/S0140-6736(20)30183-5?via=ihub"),
    "10.1016/S0140-6736(20)30183-5"
  );
  assert.equal(
    sanitizeDoi("https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0241891&type=printable"),
    "10.1371/journal.pone.0241891"
  );
  assert.equal(
    sanitizeDoi("https://www.biorxiv.org/content/10.1101/2021.05.11.443699v1.full.pdf"),
    "10.1101/2021.05.11.443699"
  );
  assert.equal(sanitizeDoi("not-a-doi"), null);
});

test("normalizeArxivId and parseManualLookupInput handle URLs, prefixes, and DataCite arXiv DOIs", () => {
  assert.equal(normalizeArxivId("https://arxiv.org/abs/1706.03762"), "1706.03762");
  assert.equal(normalizeArxivId("https://arxiv.org/pdf/1706.03762v7.pdf"), "1706.03762v7");
  assert.equal(normalizeArxivId("arXiv:2303.08774"), "2303.08774");
  assert.equal(normalizeArxivId("10.48550/arXiv.1706.03762"), "1706.03762");
  assert.equal(normalizeArxivId("https://arxiv.org/abs/hep-th/9901001"), "hep-th/9901001");

  assert.deepEqual(parseManualLookupInput("https://doi.org/10.1038/s41586-021-03819-2"), {
    type: "doi",
    id: "10.1038/s41586-021-03819-2",
  });
  assert.deepEqual(parseManualLookupInput("10.48550/arXiv.1706.03762"), {
    type: "arxiv",
    id: "1706.03762",
  });
  assert.deepEqual(parseManualLookupInput("1706.03762"), {
    type: "arxiv",
    id: "1706.03762",
  });
});

test("extractIdentifiersFromPage parses Highwire meta tags, DOIs, ArXiv IDs, and PMIDs", () => {
  const pubmedPage = extractIdentifiersFromPage({
    url: "https://pubmed.ncbi.nlm.nih.gov/34265844/",
    title: "Highly accurate protein structure prediction with AlphaFold - PubMed",
    text: "PMID: 34265844 PMCID: PMC8371605 DOI: 10.1038/s41586-021-03819-2.",
    metaTags: [
      { name: "citation_title", content: "Highly accurate protein structure prediction with AlphaFold" },
      { name: "citation_author", content: "Jumper, John" },
      { name: "citation_author", content: "Evans, Richard" },
      { name: "citation_journal_title", content: "Nature" },
      { name: "citation_publication_date", content: "2021/08/26" },
      { name: "citation_volume", content: "596" },
      { name: "citation_issue", content: "7873" },
      { name: "citation_firstpage", content: "583" },
      { name: "citation_lastpage", content: "589" },
      { name: "citation_doi", content: "10.1038/s41586-021-03819-2" },
      { name: "citation_pmid", content: "34265844" },
    ],
  });

  assert.equal(pubmedPage.primaryType, "doi");
  assert.equal(pubmedPage.primaryId, "10.1038/s41586-021-03819-2");
  assert.equal(pubmedPage.pmid, "34265844");
  assert.equal(pubmedPage.citationMeta.year, 2021);
  assert.equal(pubmedPage.citationMeta.pages, "583-589");
  assert.deepEqual(pubmedPage.citationMeta.authors, ["Jumper, John", "Evans, Richard"]);

  // ArXiv page mentioning another paper's DOI in body text should still resolve primaryType as arxiv.
  const arxivPage = extractIdentifiersFromPage({
    url: "https://arxiv.org/abs/1706.03762",
    title: "[1706.03762] Attention Is All You Need",
    text: "Related work doi:10.1162/neco.1997.9.8.1735. Cite as arXiv:1706.03762 [cs.CL].",
    metaTags: {
      citation_arxiv_id: ["1706.03762"],
      citation_doi: ["10.48550/arXiv.1706.03762"],
      citation_title: ["Attention Is All You Need"],
    },
  });

  assert.equal(arxivPage.primaryType, "arxiv");
  assert.equal(arxivPage.primaryId, "1706.03762");

  // Non-academic page should not produce a false metadata hit.
  const nonAcademic = extractIdentifiersFromPage({
    url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript",
    title: "JavaScript | MDN",
    text: "Documentation for JavaScript developers.",
    metaTags: {},
  });
  assert.equal(nonAcademic.primaryType, null);
  assert.equal(nonAcademic.primaryId, null);

  // Google Scholar / ACM / IEEE links array detection without meta tags.
  const scholarPage = extractIdentifiersFromPage({
    url: "https://scholar.google.com/scholar?q=attention+is+all+you+need",
    title: "attention is all you need - Google Scholar",
    links: [
      "https://arxiv.org/abs/1706.03762",
      "https://dl.acm.org/doi/10.5555/3295222.3295349",
    ],
    text: "Attention is all you need - A Vaswani, N Shazeer",
  });
  assert.equal(scholarPage.primaryType, "doi");
  assert.equal(scholarPage.primaryId, "10.5555/3295222.3295349");
  assert.equal(scholarPage.arxivId, "1706.03762");
});

test("escapeLatex and formatBibtex produce valid @article, @inproceedings, and @misc with escaped characters", () => {
  assert.equal(
    escapeLatex("R&D Efficiency: 99.5% Accuracy_Score #1 at $5"),
    "R\\&D Efficiency: 99.5\\% Accuracy\\_Score \\#1 at \\$5"
  );

  const procPaper = {
    entryType: "inproceedings",
    title: "On the R&D of 100% Sparse_Attention #1 at $0 Cost",
    authors: [
      { given: "Kaiming", family: "He" },
      { given: "Xiangyu", family: "Zhang" },
      { given: "Hans", family: "Müller" },
    ],
    year: 2016,
    booktitle: "Proceedings of IEEE CVPR & Workshops",
    pages: "770-778",
    publisher: "IEEE_Press",
    doi: "10.1109/CVPR.2016.90",
    url: "https://doi.org/10.1109/CVPR.2016.90",
  };

  assert.equal(buildCitationKey(procPaper), "He2016Sparse");

  const bib = formatBibtex(procPaper);
  assert.match(bib, /^@inproceedings\{He2016Sparse,/);
  assert.match(bib, /author = \{He, Kaiming and Zhang, Xiangyu and Müller, Hans\}/);
  assert.match(bib, /title = \{On the R\\&D of 100\\% Sparse\\_Attention \\#1 at \\\$0 Cost\}/);
  assert.match(bib, /booktitle = \{Proceedings of IEEE CVPR \\& Workshops\}/);
  assert.match(bib, /publisher = \{IEEE\\_Press\}/);
  assert.match(bib, /pages = \{770--778\}/);
  assert.match(bib, /doi = \{10\.1109\/CVPR\.2016\.90\}/);

  const stopwordPaper = {
    entryType: "article",
    title: "On the Electrodynamics of Moving Bodies",
    authors: [{ given: "Albert", family: "Einstein" }],
    year: 1905,
    journal: "Annalen der Physik",
  };
  assert.equal(buildCitationKey(stopwordPaper), "Einstein1905Electrodynamics");

  const consortiumPaper = {
    entryType: "misc",
    title: "3D Gaussian Splatting for Real-Time Radiance Field Rendering",
    authors: [{ given: "", family: "", literal: "Inria GraphDeco Group" }],
    year: 2023,
    arxivId: "2308.04079",
    primaryClass: "cs.GR",
  };
  assert.equal(buildCitationKey(consortiumPaper), "Group2023Gaussian");
  assert.match(formatBibtex(consortiumPaper), /author = \{\{Inria GraphDeco Group\}\}/);
  assert.ok(formatApa7(consortiumPaper).startsWith("Inria GraphDeco Group (2023)."));
  assert.ok(formatIeee(consortiumPaper).startsWith("Inria GraphDeco Group,"));
});

test("formatApa7 and formatIeee follow 21+ author ellipsis and >6 author et al. rules", () => {
  const manyAuthors = Array.from({ length: 22 }, (_, i) => ({
    given: `Researcher`,
    family: `Scientist${i + 1}`,
  }));

  const paper = {
    entryType: "article",
    title: "Large-Scale Genomic Assembly Benchmark",
    authors: manyAuthors,
    year: 2024,
    journal: "Science",
    volume: "383",
    issue: "6682",
    pages: "112-119",
    doi: "10.1126/science.abc1234",
  };

  const apa = formatApa7(paper);
  assert.ok(apa.includes("Scientist19, R., ... Scientist22, R."));
  assert.ok(!apa.includes("Scientist20"));
  assert.ok(apa.endsWith("https://doi.org/10.1126/science.abc1234"));

  const ieee = formatIeee(paper);
  assert.ok(ieee.startsWith("R. Scientist1 et al.,"));
  assert.ok(ieee.includes('"Large-Scale Genomic Assembly Benchmark,"'));
  assert.ok(ieee.includes("Science, vol. 383, no. 6682, pp. 112-119, 2024."));
  assert.ok(ieee.endsWith("doi: 10.1126/science.abc1234."));
});

test("exportLibraryToBib deduplicates citation keys and exportLibraryToCsv escapes RFC 4180 cells", () => {
  const papers = [
    {
      entryType: "article",
      title: 'Transformers, "Attention", and Scale',
      authors: [{ given: "Ashish", family: "Vaswani" }],
      year: 2017,
      journal: "NeurIPS",
      doi: "10.5555/3295222.3295349",
      url: "https://proceedings.neurips.cc/paper/2017/hash/3f5ee243547dee91fbd053c1c4a845aa-Abstract.html",
    },
    {
      entryType: "misc",
      title: "Transformers for Long Sequences",
      authors: [{ given: "Ashish", family: "Vaswani" }],
      year: 2017,
      arxivId: "1706.03762",
      primaryClass: "cs.CL",
      url: "https://arxiv.org/abs/1706.03762",
    },
  ];

  const bib = exportLibraryToBib(papers);
  assert.match(bib, /@article\{Vaswani2017Transformers,/);
  assert.match(bib, /@misc\{Vaswani2017Transformersa,/);

  const csv = exportLibraryToCsv(papers);
  const lines = csv.split("\n");
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith("CitationKey,EntryType,Title,Authors,Year,Venue"));
  assert.ok(lines[1].includes('"Transformers, ""Attention"", and Scale"'));
  assert.ok(lines[2].startsWith("Vaswani2017Transformersa,misc,"));
});

test("Mocked Crossref, ArXiv, and Highwire fallback resolution work deterministically", async () => {
  const mockCrossrefFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      status: "ok",
      message: {
        DOI: "10.1145/3290605.3300233",
        type: "proceedings-article",
        title: ["Human-Centered <i>AI</i> Interfaces &amp; Workflows"],
        author: [{ given: "Saleema", family: "Amershi" }],
        "container-title": ["Proceedings of the 2019 CHI Conference"],
        publisher: "ACM",
        page: "1-13",
        published: { "date-parts": [[2019, 5]] },
      },
    }),
  });

  const work = await fetchCrossrefWork("10.1145/3290605.3300233", mockCrossrefFetch);
  assert.equal(work.entryType, "inproceedings");
  assert.equal(work.title, "Human-Centered AI Interfaces & Workflows");
  assert.equal(work.booktitle, "Proceedings of the 2019 CHI Conference");
  assert.equal(work.year, 2019);

  const failingFetch = async () => ({ ok: false, status: 503 });
  const extracted = extractIdentifiersFromPage({
    url: "https://pubmed.ncbi.nlm.nih.gov/34265844/",
    metaTags: {
      citation_title: "Offline Fallback Paper",
      citation_author: ["Turing, Alan"],
      citation_journal_title: "Mind",
      citation_publication_date: "1950",
      citation_volume: "59",
      citation_firstpage: "433",
      citation_lastpage: "460",
      citation_doi: "10.1093/mind/LIX.236.433",
    },
  });
  const fallbackPaper = await resolvePaperFromExtraction(extracted, failingFetch);
  assert.equal(fallbackPaper.source, "highwire");
  assert.equal(fallbackPaper.title, "Offline Fallback Paper");
  assert.equal(fallbackPaper.pages, "433-460");

  const directHighwire = paperFromCitationMeta(extracted.citationMeta);
  assert.equal(buildCitationKey(directHighwire), "Turing1950Offline");

  const missingArxivFetch = async () => ({
    ok: true,
    status: 200,
    text: async () => "<feed><title>arXiv Query</title></feed>",
  });
  await assert.rejects(() => fetchArxivPaper("9999.99999", missingArxivFetch), /No ArXiv entry found/);
});

test("LIVE: fetchCrossrefWork('10.1038/s41586-021-03819-2') resolves AlphaFold 2 Nature metadata", async () => {
  const paper = await fetchCrossrefWork("10.1038/s41586-021-03819-2");
  assert.equal(paper.source, "crossref");
  assert.equal(paper.entryType, "article");
  assert.equal(paper.doi, "10.1038/s41586-021-03819-2");
  assert.match(paper.title, /AlphaFold/i);
  assert.equal(paper.journal, "Nature");
  assert.equal(paper.year, 2021);
  assert.equal(paper.volume, "596");
  assert.equal(paper.issue, "7873");
  assert.equal(paper.pages, "583-589");
  assert.equal(paper.authors[0].family, "Jumper");
  assert.ok(paper.authors.length >= 25);

  const bib = formatBibtex(paper);
  assert.match(bib, /^@article\{Jumper2021Highly,/);
  assert.match(bib, /pages = \{583--589\}/);

  const apa = formatApa7(paper);
  assert.ok(apa.includes("..."));
  assert.ok(apa.includes("https://doi.org/10.1038/s41586-021-03819-2"));

  const ieee = formatIeee(paper);
  assert.ok(ieee.startsWith("J. Jumper et al.,"));
});

test("LIVE: fetchArxivPaper('1706.03762') resolves Attention Is All You Need metadata", async () => {
  const paper = await fetchArxivPaper("1706.03762");
  assert.equal(paper.source, "arxiv");
  assert.equal(paper.entryType, "misc");
  assert.equal(paper.arxivId, "1706.03762");
  assert.equal(paper.title, "Attention Is All You Need");
  assert.equal(paper.year, 2017);
  assert.equal(paper.primaryClass, "cs.CL");
  assert.equal(paper.authors[0].family, "Vaswani");
  assert.equal(paper.authors.length, 8);

  const bib = formatBibtex(paper);
  assert.match(bib, /^@misc\{Vaswani2017Attention,/);
  assert.match(bib, /eprint = \{1706\.03762\}/);
  assert.match(bib, /archivePrefix = \{arXiv\}/);
  assert.match(bib, /primaryClass = \{cs\.CL\}/);

  const apa = formatApa7(paper);
  assert.ok(apa.includes("Vaswani, A."));
  assert.ok(apa.includes("(2017)."));

  const ieee = formatIeee(paper);
  assert.ok(ieee.startsWith("A. Vaswani et al.,"));
  assert.ok(ieee.includes("arXiv:1706.03762"));
});
