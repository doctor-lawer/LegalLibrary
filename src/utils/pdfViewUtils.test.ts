import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPlaceholderPageText,
  computeComfortablePdfScale,
} from './pdfViewUtils';
import { formatLegalCitation } from './arabicUtils';

test('isPlaceholderPageText detects empty or scanned placeholder strings only', () => {
  assert.equal(isPlaceholderPageText(''), true);
  assert.equal(isPlaceholderPageText('[صفحة 1: مستند مصور أو يحتوي على أشكال ورسومات]'), true);
  assert.equal(isPlaceholderPageText('[صفحة 12: تعذر استخراج النص]'), true);
  assert.equal(isPlaceholderPageText('المادة الأولى من القانون المدني'), false);
});

test('computeComfortablePdfScale scales down large scanned pages to comfortable eye-friendly reading box', () => {
  // High-DPI scanned page (e.g., 2480x3508) inside desktop reader pane (780x700)
  const hugeScan = computeComfortablePdfScale({
    pageWidth: 2480,
    pageHeight: 3508,
    containerWidth: 780,
    containerHeight: 700,
    zoomSetting: 'fit',
    devicePixelRatio: 1,
  });

  assert.ok(hugeScan.cssWidth <= 600, `Expected cssWidth <= 600, got ${hugeScan.cssWidth}`);
  assert.ok(hugeScan.cssHeight <= 645, `Expected cssHeight <= 645, got ${hugeScan.cssHeight}`);
  assert.ok(hugeScan.renderScale >= hugeScan.displayScale);

  // Standard A4 page (595x842)
  const a4 = computeComfortablePdfScale({
    pageWidth: 595,
    pageHeight: 842,
    containerWidth: 780,
    containerHeight: 700,
    zoomSetting: 'fit',
    devicePixelRatio: 2,
  });

  assert.ok(a4.cssWidth <= 600);
  assert.ok(a4.cssHeight <= 645);
  assert.ok(a4.renderScale >= 1.25);

  // Zoomed in 130% grows relative to fit mode
  const zoomed = computeComfortablePdfScale({
    pageWidth: 595,
    pageHeight: 842,
    containerWidth: 780,
    containerHeight: 700,
    zoomSetting: 1.3,
    devicePixelRatio: 1,
  });
  assert.ok(zoomed.cssWidth > a4.cssWidth);
});

test('formatLegalCitation omits scanned placeholder text and includes edition', () => {
  const scannedCitation = formatLegalCitation(
    'الوسيط في شرح القانون المدني',
    'د. عبد الرزاق السنهوري',
    3,
    'دار النهضة العربية',
    '2018',
    '[صفحة 3: مستند مصور أو يحتوي على أشكال ورسومات]',
    'الطبعة الثالثة'
  );
  assert.equal(scannedCitation.includes('مستند مصور'), false);
  assert.match(scannedCitation, /الطبعة الثالثة/);
  assert.match(scannedCitation, /المؤلف: د\. عبد الرزاق السنهوري/);
  assert.match(scannedCitation, /الصفحة: \[3\]/);
});
