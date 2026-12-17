import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

import {
  parseNumericCell,
  normalizeTableMatrix,
  toCsv,
  toTsv,
  buildXlsxBytes,
  parsePastedInput,
  colToExcelRef
} from '../src/core.mjs';

/**
 * Helper to parse an uncompressed Store ZIP buffer in pure Node.js
 * and verify CRC-32 checksums with node:zlib.
 */
function inspectZipArchive(bytes) {
  const buf = Buffer.from(bytes);
  assert.equal(buf.subarray(0, 2).toString('ascii'), 'PK', 'ZIP must start with PK');
  assert.equal(buf.readUInt32LE(0), 0x04034b50, 'Local file header signature expected');

  const files = new Map();
  let offset = 0;

  while (offset + 4 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const compression = buf.readUInt16LE(offset + 8);
    const crcExpected = buf.readUInt32LE(offset + 14);
    const compSize = buf.readUInt32LE(offset + 18);
    const uncompSize = buf.readUInt32LE(offset + 22);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);

    assert.equal(compression, 0, 'Store ZIP compression method must be 0');
    assert.equal(compSize, uncompSize, 'Store ZIP sizes must match');

    const nameStart = offset + 30;
    const name = buf.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const dataStart = nameStart + nameLen + extraLen;
    const data = buf.subarray(dataStart, dataStart + compSize);

    const crcActual = zlib.crc32(data) >>> 0;
    assert.equal(crcActual, crcExpected, `CRC-32 mismatch for ${name}`);

    files.set(name, data.toString('utf8'));
    offset = dataStart + compSize;
  }

  assert.ok(offset < buf.length, 'Central directory must follow local entries');
  assert.equal(buf.readUInt32LE(offset), 0x02014b50, 'Central directory header signature expected');

  // Verify EOCD at end of buffer
  const eocdOffset = buf.length - 22;
  assert.equal(buf.readUInt32LE(eocdOffset), 0x06054b50, 'EOCD signature expected');
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  assert.equal(totalEntries, files.size, 'EOCD entry count must match parsed files');

  return files;
}

test('parseNumericCell converts US/EU currencies, accounting negatives, and percentages cleanly', () => {
  const usd = parseNumericCell('$1,240.50');
  assert.equal(usd.isNumeric, true);
  assert.equal(usd.value, 1240.5);
  assert.equal(usd.kind, 'currency');
  assert.equal(usd.currency, 'USD');
  assert.equal(usd.isNegative, false);

  const eur = parseNumericCell('EUR 1.234,56');
  assert.equal(eur.isNumeric, true);
  assert.equal(eur.value, 1234.56);
  assert.equal(eur.kind, 'currency');
  assert.equal(eur.currency, 'EUR');

  const eurSpaced = parseNumericCell('2 450,75 €');
  assert.equal(eurSpaced.isNumeric, true);
  assert.equal(eurSpaced.value, 2450.75);
  assert.equal(eurSpaced.currency, 'EUR');

  const acctNeg = parseNumericCell('(450.00)');
  assert.equal(acctNeg.isNumeric, true);
  assert.equal(acctNeg.value, -450);
  assert.equal(acctNeg.isNegative, true);
  assert.equal(acctNeg.kind, 'number');

  const acctCurrencyNeg = parseNumericCell('($1,025.40)');
  assert.equal(acctCurrencyNeg.isNumeric, true);
  assert.equal(acctCurrencyNeg.value, -1025.4);
  assert.equal(acctCurrencyNeg.currency, 'USD');
  assert.equal(acctCurrencyNeg.isNegative, true);

  const pct = parseNumericCell('12.5%');
  assert.equal(pct.isNumeric, true);
  assert.equal(pct.value, 0.125);
  assert.equal(pct.kind, 'percent');
  assert.equal(pct.decimals, 1);

  const negPct = parseNumericCell('(2.25%)');
  assert.equal(negPct.isNumeric, true);
  assert.equal(negPct.value, -0.0225);
  assert.equal(negPct.kind, 'percent');
  assert.equal(negPct.isNegative, true);
});

test('parseNumericCell preserves non-numeric dates, IDs, leading-zero codes, and IPs as text', () => {
  const nonNumericSamples = [
    '',
    '  --  ',
    '2026-12-17',
    '12/17/2026',
    '17.12.2026',
    'INV-2026-004',
    '02138',
    '192.168.100.200',
    'USD'
  ];

  for (const sample of nonNumericSamples) {
    const res = parseNumericCell(sample);
    assert.equal(res.isNumeric, false, `Expected "${sample}" to stay text`);
    assert.equal(res.value, null);
    assert.equal(res.kind, 'text');
  }

  // Zero itself must still be numeric
  const zeroRes = parseNumericCell('0.00');
  assert.equal(zeroRes.isNumeric, true);
  assert.equal(zeroRes.value, 0);
});

test('normalizeTableMatrix expands rowspan/colspan, trims whitespace, and deduplicates headers', () => {
  const rawRows = [
    [
      { text: '  Category  ', rowspan: 2 },
      { text: 'Amount', colspan: 2 },
      { text: 'Amount', rowspan: 2 }
    ],
    [
      { text: 'Q1' },
      { text: 'Q2' }
    ],
    [
      { text: 'Cloud Infra', rowspan: 2 },
      { text: '$1,240.50' },
      { text: 'EUR 1.234,56' },
      { text: '12.5%' }
    ],
    [
      { text: '(450.00)' },
      { text: '$800.00' },
      { text: '5%' }
    ]
  ];

  const normalized = normalizeTableMatrix(rawRows);
  assert.equal(normalized.rowCount, 4);
  assert.equal(normalized.colCount, 4);
  assert.deepEqual(normalized.headers, ['Category', 'Amount', 'Amount (2)', 'Amount (3)']);

  // Row 2 (index 2) and Row 3 (index 3) verify rowspan alignment
  assert.deepEqual(normalized.matrix[2], ['Cloud Infra', 1240.5, 1234.56, 0.125]);
  assert.deepEqual(normalized.matrix[3], ['Cloud Infra', -450, 800, 0.05]);

  // Verify repeatMerged: false leaves cloned span cells blank while keeping alignment
  const unrepeated = normalizeTableMatrix(rawRows, { repeatMerged: false });
  assert.deepEqual(unrepeated.matrix[3], ['', -450, 800, 0.05]);
});

test('normalizeTableMatrix extracts invoice KPIs from footer rows and surrounding context', () => {
  const invoiceRows = [
    ['Description', 'Qty', 'Unit Price', 'Line Total'],
    ['Dedicated Compute Cluster', '2', '$1,200.00', '$2,400.00'],
    ['Managed PostgreSQL', '1', '$600.00', '$600.00'],
    [{ text: 'Subtotal', colspan: 3 }, '$3,000.00'],
    [{ text: 'Tax (8.5%)', colspan: 3 }, '$255.00'],
    [{ text: 'Total Due', colspan: 3 }, '$3,255.00']
  ];

  const normalized = normalizeTableMatrix(invoiceRows, {
    contextText: 'Northwind Logistics LLC — Invoice #: INV-2026-4819 Issue Date: 2026-12-15'
  });

  assert.equal(normalized.summary.invoiceNumber, 'INV-2026-4819');
  assert.equal(normalized.summary.invoiceDate, '2026-12-15');
  assert.equal(normalized.summary.subtotal, 3000);
  assert.equal(normalized.summary.tax, 255);
  assert.equal(normalized.summary.total, 3255);
  assert.equal(normalized.summary.currency, 'USD');
  assert.equal(normalized.summary.rowCount, 6);
  assert.equal(normalized.summary.colCount, 4);

  // Even when autoCleanNumbers is false, KPI summary should still detect financial totals
  const rawMode = normalizeTableMatrix(invoiceRows, {
    autoCleanNumbers: false,
    contextText: 'Invoice #: INV-2026-4819'
  });
  assert.equal(rawMode.matrix[1][3], '$2,400.00');
  assert.equal(rawMode.summary.total, 3255);
});

test('toCsv emits UTF-8 BOM + RFC 4180 quoting and toTsv emits tab-delimited clipboard format', () => {
  const matrix = [
    ['Item, Spec', 'Notes', 'Amount'],
    ['Widget "Pro"', 'Line 1\nLine 2', 1240.5]
  ];

  const csv = toCsv(matrix);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV must start with UTF-8 BOM');
  assert.equal(
    csv,
    '\uFEFF"Item, Spec",Notes,Amount\r\n"Widget ""Pro""","Line 1\nLine 2",1240.5'
  );

  const tsv = toTsv(matrix);
  assert.equal(tsv.startsWith('\uFEFF'), false, 'TSV must not contain BOM');
  assert.equal(tsv, 'Item, Spec\tNotes\tAmount\n"Widget ""Pro"""\t"Line 1\nLine 2"\t1240.5');
});

test('parsePastedInput handles HTML tables with spans and delimited text cleanly', () => {
  const html = `
    <div>Invoice Number: INV-9910</div>
    <table>
      <caption>Hardware &amp; Licenses</caption>
      <tr><th>Item</th><th colspan="2">Totals</th></tr>
      <tr><td>Router &nbsp; X1</td><td>$450.00</td><td>$495.00</td></tr>
    </table>
  `;
  const parsed = parsePastedInput(html);
  assert.equal(parsed.tables.length, 1);
  assert.equal(parsed.tables[0].label, 'Hardware & Licenses');
  const norm = normalizeTableMatrix(parsed.tables[0].rows, {
    contextText: parsed.tables[0].contextText
  });
  assert.deepEqual(norm.headers, ['Item', 'Totals', 'Totals (2)']);
  assert.deepEqual(norm.matrix[1], ['Router X1', 450, 495]);
  assert.equal(norm.summary.invoiceNumber, 'INV-9910');
});

test('buildXlsxBytes generates a valid multi-sheet Store ZIP OOXML workbook with escaped XML', () => {
  const normalized = normalizeTableMatrix([
    ['SKU & Name', 'Amount', 'Tax Rate', 'Adjustment'],
    ['<Widget & "Pro">\x00\x07', '$1,240.50', '12.5%', '(450.00)']
  ]);

  const bytes = buildXlsxBytes([
    {
      name: 'Q4: Sales/2026 [Draft]? Exceeds31CharsName',
      typedMatrix: normalized.typedMatrix,
      hasHeader: true
    },
    {
      name: 'Invoice Summary',
      rows: [
        ['KPI', 'Value'],
        ['Total', 790.5]
      ]
    }
  ]);

  assert.ok(bytes instanceof Uint8Array);
  assert.equal(bytes[0], 0x50); // 'P'
  assert.equal(bytes[1], 0x4b); // 'K'
  assert.equal(colToExcelRef(0), 'A');
  assert.equal(colToExcelRef(26), 'AA');

  const files = inspectZipArchive(bytes);
  const requiredParts = [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/worksheets/sheet1.xml',
    'xl/worksheets/sheet2.xml'
  ];
  for (const part of requiredParts) {
    assert.ok(files.has(part), `Missing OOXML ZIP entry: ${part}`);
  }

  const workbookXml = files.get('xl/workbook.xml');
  assert.ok(workbookXml.includes('<sheet name="Q4 Sales 2026 Draft Exceeds31Ch"'), 'Sanitized sheet name expected');
  assert.ok(workbookXml.includes('<sheet name="Invoice Summary"'), 'Second sheet expected');

  const sheet1Xml = files.get('xl/worksheets/sheet1.xml');
  assert.ok(sheet1Xml.includes('t="inlineStr"'), 'String cells must use inlineStr');
  assert.ok(sheet1Xml.includes('&lt;Widget &amp; &quot;Pro&quot;&gt;'), 'XML special characters must be escaped');
  assert.equal(sheet1Xml.includes('\x00'), false, 'Illegal XML control chars must be stripped');
  assert.equal(sheet1Xml.includes('\x07'), false, 'Illegal BEL control char must be stripped');
  assert.ok(sheet1Xml.includes('<c r="B2" s="3" t="n"><v>1240.5</v></c>'), 'Currency numeric cell expected');
  assert.ok(sheet1Xml.includes('<c r="C2" s="6" t="n"><v>0.125</v></c>'), 'Percent numeric cell expected');
  assert.ok(sheet1Xml.includes('<c r="D2" s="3" t="n"><v>-450</v></c>'), 'Accounting negative numeric cell expected');
});

test('parseNumericCell handles Swiss apostrophes, multi-dot EU thousands, and trailing currency codes', () => {
  const chf = parseNumericCell("CHF 1'234.50");
  assert.equal(chf.isNumeric, true);
  assert.equal(chf.value, 1234.5);
  assert.equal(chf.currency, 'CHF');

  const multiDotEu = parseNumericCell('1.234.567,89 €');
  assert.equal(multiDotEu.isNumeric, true);
  assert.equal(multiDotEu.value, 1234567.89);
  assert.equal(multiDotEu.currency, 'EUR');

  const trailingUsd = parseNumericCell('850.25 USD');
  assert.equal(trailingUsd.isNumeric, true);
  assert.equal(trailingUsd.value, 850.25);
  assert.equal(trailingUsd.currency, 'USD');
});

test('normalizeTableMatrix falls back to line-item column summation when footer summary rows are absent', () => {
  const rows = [
    ['Item', 'Qty', 'Tax', 'Amount'],
    ['API Gateway Tier', '1', '$12.00', '$120.00'],
    ['Edge Worker Compute', '2', '$8.50', '$85.00']
  ];
  const norm = normalizeTableMatrix(rows);
  assert.equal(norm.summary.tax, 20.5);
  assert.equal(norm.summary.total, 205);
  assert.equal(norm.summary.currency, 'USD');
});

test('parsePastedInput parses TSV, CSV, and markdown pipe tables cleanly', () => {
  const tsv = parsePastedInput('Product\tPrice\nMonitor\t$399.00');
  assert.equal(tsv.tables.length, 1);
  assert.deepEqual(tsv.tables[0].rows, [['Product', 'Price'], ['Monitor', '$399.00']]);

  const pipe = parsePastedInput('| Item | Total |\n| --- | --- |\n| Support | $250.00 |');
  assert.equal(pipe.tables.length, 1);
  assert.deepEqual(pipe.tables[0].rows, [['Item', 'Total'], ['Support', '$250.00']]);

  const empty = parsePastedInput('   \n  ');
  assert.equal(empty.tables.length, 0);
});

test('buildXlsxBytes handles empty matrices and preserves duplicate-safe sheet names', () => {
  const bytes = buildXlsxBytes([
    { name: 'Report', rows: [] },
    { name: 'Report', rows: [['Col'], [42]] }
  ]);
  const files = inspectZipArchive(bytes);
  const workbookXml = files.get('xl/workbook.xml');
  assert.ok(workbookXml.includes('name="Report"'));
  assert.ok(workbookXml.includes('name="Report (2)"'));
});
