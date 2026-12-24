import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import ExcelJS from 'exceljs';

import { DocumentTooLong, TooManyPages, UnreadableDocument } from '../../application/ports/document-reader.ts';
import { PopplerMammothReader } from './document-reader.ts';

const page = (contents: number) =>
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents ${contents} 0 R /Resources << /Font << /F1 7 0 R >> >> >>`;

function text(words: string): string {
  const stream = `BT /F1 18 Tf 20 100 Td (${words}) Tj ET`;
  return `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
}

/** A real two-page PDF, written by hand: Poppler rebuilds the missing cross-reference table. */
function twoPagePdf(): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    page(5),
    page(6),
    text('Total: 42 EUR'),
    text('Signed in Nantes'),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const body = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj`).join('\n');
  return new TextEncoder().encode(`%PDF-1.4\n${body}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`);
}

/** `count` tiny pages, each saying its number: rendering them is fast. */
function manyPagePdf(count: number): Uint8Array {
  const numbers = Array.from({ length: count }, (_, index) => index + 1);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${numbers.map((number) => `${number + 3} 0 R`).join(' ')}] /Count ${count} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...numbers.map(
      (number) =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 40 20] /Contents ${number + 3 + count} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
    ),
    ...numbers.map((number) => {
      const stream = `BT /F1 8 Tf 2 6 Td (${number}) Tj ET`;
      return `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    }),
  ];
  const body = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj`).join('\n');
  return new TextEncoder().encode(`%PDF-1.4\n${body}\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`);
}

describe('PopplerMammothReader.readPdf', () => {
  test('gives every page in order, with its text and its picture', async () => {
    const pages = await new PopplerMammothReader().readPdf(twoPagePdf());
    expect(pages.map(({ text: pageText }) => pageText)).toEqual(['Total: 42 EUR', 'Signed in Nantes']);
    for (const { image } of pages) expect([image?.[0], image?.[1]]).toEqual([0xff, 0xd8]);
  });

  test('reads the text of every page of a long PDF, with pictures of the first 100 only', async () => {
    const pages = await new PopplerMammothReader().readPdf(manyPagePdf(120));
    expect(pages.map(({ text: pageText }) => pageText)).toEqual(
      Array.from({ length: 120 }, (_, index) => `${index + 1}`),
    );
    expect(pages.filter(({ image }) => image).length).toBe(100);
    expect(pages[99]!.image).not.toBeNull();
    expect(pages[100]!.image).toBeNull();
  });

  test('without pictures, reads every text and makes no picture, marking the pages that would have one', async () => {
    const pages = await new PopplerMammothReader().readPdf(manyPagePdf(120), { pictures: false });
    expect(pages.map(({ text: pageText }) => pageText)).toEqual(
      Array.from({ length: 120 }, (_, index) => `${index + 1}`),
    );
    expect(pages.map(({ image }) => image)).toEqual(
      Array.from({ length: 120 }, (_, index) => (index < 100 ? 'skipped' : null)),
    );
  });

  test('refuses a PDF over 1,000 pages, naming its page count', async () => {
    const reading = new PopplerMammothReader().readPdf(manyPagePdf(1001));
    await expect(reading).rejects.toBeInstanceOf(TooManyPages);
    await expect(reading).rejects.toThrow('This PDF has 1,001 pages, more than the 1,000 that can be read.');
  });

  test('refuses what is not a PDF', async () => {
    const reading = new PopplerMammothReader().readPdf(new TextEncoder().encode('not a pdf'));
    await expect(reading).rejects.toBeInstanceOf(UnreadableDocument);
  });
});

describe('PopplerMammothReader.convertAudio', () => {
  test.skipIf(!Bun.which('ffmpeg'))("converts Chrome's recorder webm to m4a, and refuses a broken one", async () => {
    const webm = new Uint8Array(
      await Bun.$`ffmpeg -v error -f lavfi -i sine=d=0.5 -c:a libopus -f webm -`.arrayBuffer(),
    );
    const converted = await new PopplerMammothReader().convertAudio(webm);
    expect(new TextDecoder().decode(converted.slice(4, 8))).toBe('ftyp');
    const broken = new PopplerMammothReader().convertAudio(new TextEncoder().encode('not a recording'));
    await expect(broken).rejects.toBeInstanceOf(UnreadableDocument);
  });
});

const WORD_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const paragraph = (words: string) => `<w:p><w:r><w:t>${words}</w:t></w:r></w:p>`;

/** A real `.docx`, zipped by hand: a body with a table, a header and a footer. */
function wordFile(): Uint8Array {
  const folder = mkdtempSync(join(tmpdir(), 'open-agent-docx-test-'));
  const files: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0"?><w:document ${WORD_NS}><w:body>${paragraph('Fuite place n°37')}<w:tbl><w:tr><w:tc>${paragraph('Voisin')}</w:tc><w:tc>${paragraph('M. Garnier')}</w:tc></w:tr></w:tbl></w:body></w:document>`,
    'word/header1.xml': `<?xml version="1.0"?><w:hdr ${WORD_NS}>${paragraph('Dossier 4471 &amp; suite')}</w:hdr>`,
    'word/footer1.xml': `<?xml version="1.0"?><w:ftr ${WORD_NS}>${paragraph('Confidentiel')}</w:ftr>`,
  };
  try {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(join(folder, name, '..'), { recursive: true });
      writeFileSync(join(folder, name), content);
    }
    Bun.spawnSync(['zip', '-q', '-r', 'file.docx', ...Object.keys(files)], { cwd: folder });
    return new Uint8Array(readFileSync(join(folder, 'file.docx')));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The zip with its first entry claiming to expand to `size` bytes, as a zip bomb's directory does. */
function claimingExpandedSize(zip: Uint8Array, size: number): Uint8Array {
  const patched = Buffer.from(zip);
  const centralEntry = patched.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  patched.writeUInt32LE(size, centralEntry + 24);
  return new Uint8Array(patched);
}

describe('PopplerMammothReader.readWord', () => {
  test('reads the body with its tables, and the header and footer that mammoth skips', async () => {
    const pieces = await new PopplerMammothReader().readWord(wordFile());
    const texts = pieces.flatMap((piece) => (piece.type === 'text' ? [piece.text] : []));
    expect(texts[0]).toBe('Header: Dossier 4471 & suite');
    expect(texts.join('\n')).toContain('<td><p>M. Garnier</p></td>');
    expect(texts.at(-1)).toBe('Footer: Confidentiel');
  });

  test('refuses a Word file that would expand past what the server holds in memory, without expanding it', async () => {
    const bomb = claimingExpandedSize(wordFile(), 0xff_ff_ff_00);
    await expect(new PopplerMammothReader().readWord(bomb)).rejects.toBeInstanceOf(DocumentTooLong);
  });
});

describe('PopplerMammothReader.readSpreadsheet', () => {
  test('gives each sheet as numbered rows, with formulas, their results when saved by Excel, and dates', async () => {
    const workbook = new ExcelJS.Workbook();
    const budget = workbook.addWorksheet('Budget');
    budget.addRow(['Poste', 'Montant', 'Payé le']);
    budget.addRow(['Loyer', 750, new Date('2026-11-05T00:00:00Z')]);
    budget.addRow([{ richText: [{ text: 'To' }, { text: 'tal' }] }, { formula: 'SUM(B2:B2)', result: 750 }]);
    workbook.addWorksheet('Notes').addRow(['À relire']);
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());

    expect(await new PopplerMammothReader().readSpreadsheet(bytes)).toBe(
      'Sheet "Budget":\n1 | Poste | Montant | Payé le\n2 | Loyer | 750 | 2026-11-05\n3 | Total | =SUM(B2:B2) → 750\n\nSheet "Notes":\n1 | À relire',
    );
  });

  test('refuses what is not a spreadsheet', async () => {
    const reading = new PopplerMammothReader().readSpreadsheet(new TextEncoder().encode('not a zip'));
    await expect(reading).rejects.toBeInstanceOf(UnreadableDocument);
  });
});
