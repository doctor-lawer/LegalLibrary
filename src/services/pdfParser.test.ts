import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isArabicTextValid,
  reconstructPageItems,
  parseBookFile,
  extractArabicBookMetadata,
  extractEditionFromText,
} from './pdfParser';

function buildMinimalPdfBuffer(pageContents: string[]): ArrayBuffer {
  // Objects: 1=Catalog, 2=Pages, 3=Font, then pairs (pageObj, contentObj)
  const objects: string[] = [];
  const pageRefs: string[] = [];

  for (let i = 0; i < pageContents.length; i++) {
    const pageObjNum = 4 + i * 2;
    const contentObjNum = 5 + i * 2;
    pageRefs.push(`${pageObjNum} 0 R`);

    const stream = pageContents[i];
    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`,
      `${contentObjNum} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  }

  const header = '%PDF-1.4\n';
  const catalog = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  const pages = `2 0 obj\n<< /Type /Pages /Count ${pageContents.length} /Kids [ ${pageRefs.join(' ')} ] >>\nendobj\n`;
  const font = '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';

  const allObjs = [catalog, pages, font, ...objects];
  const parts: string[] = [header];
  const offsets: number[] = [];
  let currentOffset = Buffer.byteLength(header, 'latin1');

  for (const obj of allObjs) {
    offsets.push(currentOffset);
    parts.push(obj);
    currentOffset += Buffer.byteLength(obj, 'latin1');
  }

  const xrefOffset = currentOffset;
  let xref = `xref\n0 ${allObjs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${allObjs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(xref, trailer);

  const bytes = Uint8Array.from(Buffer.from(parts.join(''), 'latin1'));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

test('isArabicTextValid validates readable text and rejects garbled text', () => {
  assert.equal(isArabicTextValid('المادة الأولى من القانون المدني تنص على حقوق المتعاقدين'), true);
  assert.equal(isArabicTextValid('short'), false);
  assert.equal(isArabicTextValid('     '), false);
});

test('reconstructPageItems sorts RTL lines cleanly from right to left', () => {
  const reconstructed = reconstructPageItems([
    { str: 'القانون', transform: [1, 0, 0, 1, 100, 700], width: 40 },
    { str: 'أحكام', transform: [1, 0, 0, 1, 160, 700], width: 40 },
    { str: 'الفصل', transform: [1, 0, 0, 1, 160, 730], width: 40 },
    { str: 'الأول', transform: [1, 0, 0, 1, 100, 730], width: 40 },
  ]);
  const lines = reconstructed.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /الفصل الأول/);
  assert.match(lines[1], /أحكام القانون/);
});

test('parseBookFile parses multi-page text PDF with all pages intact', async () => {
  const pdfBytes = buildMinimalPdfBuffer([
    'BT /F1 12 Tf 72 720 Td (Page One Legal Contract Principle and Civil Law Commentary Text) Tj ET',
    'BT /F1 12 Tf 72 720 Td (Page Two Judicial Precedent Court of Cassation Judgment Ruling) Tj ET',
    'BT /F1 12 Tf 72 720 Td (Page Three Procedural Articles Execution Law and Remedies) Tj ET',
  ]);
  const file = new File([pdfBytes], 'civil_law_multi.pdf', { type: 'application/pdf' });
  const parsed = await parseBookFile(file);

  assert.equal(parsed.pages.length, 3);
  assert.equal(parsed.isScanned, false);
  assert.match(parsed.pages[0].text, /Page One/);
  assert.match(parsed.pages[1].text, /Page Two/);
  assert.match(parsed.pages[2].text, /Page Three/);
  assert.ok(parsed.pdfBuffer && parsed.pdfBuffer.byteLength > 0);
});

test('parseBookFile detects pure scanned PDF and preserves PDF buffer', async () => {
  const scannedPdfBytes = buildMinimalPdfBuffer(['', '', '']);
  const file = new File([scannedPdfBytes], 'scanned_book.pdf', { type: 'application/pdf' });
  const parsed = await parseBookFile(file);

  assert.equal(parsed.pages.length, 3);
  assert.equal(parsed.isScanned, true);
  assert.ok(parsed.pdfBuffer && parsed.pdfBuffer.byteLength > 0);
});

test('parseBookFile classifies mixed typed-cover + scanned-pages PDF as scanned', async () => {
  const mixedPdfBytes = buildMinimalPdfBuffer([
    'BT /F1 12 Tf 72 720 Td (Cover Page Book Title Author Edition Publisher Legal Commentary Text) Tj ET',
    '',
    '',
  ]);
  const file = new File([mixedPdfBytes], 'mixed_cover_scanned.pdf', { type: 'application/pdf' });
  const parsed = await parseBookFile(file);

  assert.equal(parsed.pages.length, 3);
  assert.equal(parsed.isScanned, true);
});

test('parseBookFile rejects corrupt or empty PDF files without phantom creation', async () => {
  const corruptFile = new File([Uint8Array.from([0x00, 0x01, 0x02, 0x03])], 'corrupt.pdf', {
    type: 'application/pdf',
  });
  await assert.rejects(() => parseBookFile(corruptFile));

  const emptyFile = new File([], 'empty.pdf', { type: 'application/pdf' });
  await assert.rejects(() => parseBookFile(emptyFile));
});

test('extractEditionFromText recognizes vocalized, colon, and shorthand Arabic editions', () => {
  assert.equal(extractEditionFromText('اَلطَّبْعَةُ: اَلثَّانِيَةُ مَزِيدَةٌ وَمُنَقَّحَةٌ'), 'الطبعة الثانية مزيدة ومنقحة');
  assert.equal(extractEditionFromText('شرح القانون التجاري - ط٣ - 2021'), 'الطبعة 3');
  assert.equal(extractEditionFromText('الطبعة: الرابعة\nدار الفكر'), 'الطبعة الرابعة');
  assert.equal(extractEditionFromText('الطبعة\n:\nالخامسة'), 'الطبعة الخامسة');
});

test('extractArabicBookMetadata detects author and edition accurately from vocalized cover and ignores junk pdfInfo', () => {
  const coverText = [
    'الوجيز في أحكام الالتزام',
    'تَأْلِيفُ:',
    'الأستاذ الدكتور محمد حسنين عبد العال',
    'اَلطَّبْعَةُ اَلثَّالِثَةُ',
    'دار النهضة العربية',
    '٢٠٢٠',
  ].join('\n');

  const meta = extractArabicBookMetadata(coverText, 'book123.pdf', {
    Title: 'Untitled',
    Author: 'Admin',
  });

  assert.equal(meta.title, 'الوجيز في أحكام الالتزام');
  assert.equal(meta.author, 'الأستاذ الدكتور محمد حسنين عبد العال');
  assert.equal(meta.edition, 'الطبعة الثالثة');
  assert.equal(meta.year, '2020');
  assert.match(meta.publisher, /دار النهضة العربية/);
});

test('extractArabicBookMetadata extracts author and edition from scanned PDF filename fallback', () => {
  const meta = extractArabicBookMetadata(
    '',
    'الوسيط في شرح القانون المدني - د. عبد الرزاق السنهوري - ط2 - 2010.pdf',
    { Author: 'Scanner' }
  );

  assert.equal(meta.title, 'الوسيط في شرح القانون المدني');
  assert.equal(meta.author, 'د. عبد الرزاق السنهوري');
  assert.equal(meta.edition, 'الطبعة 2');
  assert.equal(meta.year, '2010');
});
