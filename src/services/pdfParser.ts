import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { BookPage } from '../types/library';
import { cleanArabicExtractedText, removeTashkeel } from '../utils/arabicUtils';

let cachedInlineWorkerUrl: string | null = null;

function resolveEmbeddedWorkerBlobUrl(): string | null {
  if (typeof document === 'undefined') return null;
  if (cachedInlineWorkerUrl) return cachedInlineWorkerUrl;
  const el = document.getElementById('shamela-pdf-worker');
  if (!el || !el.textContent) return null;
  try {
    const workerCode = JSON.parse(el.textContent);
    if (typeof workerCode === 'string' && workerCode.length > 0) {
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      cachedInlineWorkerUrl = URL.createObjectURL(blob);
      return cachedInlineWorkerUrl;
    }
  } catch {}
  return null;
}

// Configure worker for PDF.js (prefer embedded Blob worker or local bundled worker for 100% offline execution)
export function configurePdfWorker() {
  if (typeof window === 'undefined') return;
  const inlineUrl = resolveEmbeddedWorkerBlobUrl();
  if (inlineUrl) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = inlineUrl;
    return;
  }
  pdfjsLib.GlobalWorkerOptions.workerSrc = './pdfjs/pdf.worker.min.mjs';
}

configurePdfWorker();

/**
 * Safely opens a PDF document from an ArrayBuffer without detaching the caller's original buffer.
 */
export async function openPdfDocument(buffer: ArrayBuffer) {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('ملف PDF فارغ أو تعذرت قراءته.');
  }

  configurePdfWorker();
  const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : false;
  const hasInlineWorker = Boolean(resolveEmbeddedWorkerBlobUrl());

  const buildLoadingOptions = (buf: ArrayBuffer): any => {
    const opts: any = {
      data: new Uint8Array(buf.slice(0)),
      isEvalSupported: false,
    };

    if (!isFileProtocol && typeof window !== 'undefined') {
      const toAbsUrl = (rel: string) => new URL(rel, window.location.href).href;
      opts.cMapUrl = toAbsUrl('./pdfjs/cmaps/');
      opts.cMapPacked = true;
      opts.standardFontDataUrl = toAbsUrl('./pdfjs/standard_fonts/');
      opts.wasmUrl = toAbsUrl('./pdfjs/wasm/');
      opts.iccUrl = toAbsUrl('./pdfjs/iccs/');
    } else if (isFileProtocol && isOnline) {
      opts.cMapUrl = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/cmaps/`;
      opts.cMapPacked = true;
      opts.standardFontDataUrl = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/standard_fonts/`;
      opts.wasmUrl = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/wasm/`;
      opts.iccUrl = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/iccs/`;
      opts.useWorkerFetch = false;
    }
    return opts;
  };

  try {
    const loadingTask = pdfjsLib.getDocument(buildLoadingOptions(buffer));
    return await loadingTask.promise;
  } catch (err: any) {
    const name = err?.name || '';
    if (name === 'PasswordException' || name === 'InvalidPDFException') {
      throw err;
    }

    const fallbackWorkers: string[] = [];
    if (!hasInlineWorker) {
      fallbackWorkers.push('./pdfjs/pdf.worker.min.mjs', './pdf.worker.min.mjs');
      if (!isFileProtocol && isOnline) {
        fallbackWorkers.push(
          `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/legacy/build/pdf.worker.min.mjs`
        );
      }
    }

    let lastErr = err;
    for (const candidate of fallbackWorkers) {
      if (pdfjsLib.GlobalWorkerOptions.workerSrc === candidate) continue;
      try {
        pdfjsLib.GlobalWorkerOptions.workerSrc = candidate;
        const retryTask = pdfjsLib.getDocument(buildLoadingOptions(buffer));
        return await retryTask.promise;
      } catch (retryErr: any) {
        lastErr = retryErr;
        if (retryErr?.name === 'PasswordException' || retryErr?.name === 'InvalidPDFException') {
          throw retryErr;
        }
      }
    }
    throw lastErr;
  }
}

export interface ExtractedBookInfo {
  title: string;
  author: string;
  publisher: string;
  year: string;
  edition: string;
  pages: BookPage[];
  isScanned: boolean;
  pdfBuffer?: ArrayBuffer;
}

/**
 * Validates extracted Arabic text quality to detect garbled font encodings,
 * replacement characters (), Private Use Area glyphs, or chopped single-letter words.
 */
export function isArabicTextValid(raw: string): boolean {
  if (!raw || raw.trim().length < 20) return false;
  const text = raw.normalize('NFKC');
  const nonSpace = text.replace(/\s+/g, '');
  if (!nonSpace.length) return false;

  // Replacement characters, Private Use Area glyphs, or box symbols
  const badChars = (text.match(/[\uFFFD\uE000-\uF8FF\u25A0-\u25FF]/g) || []).length;
  if (badChars / nonSpace.length > 0.03) return false;

  // Check if text contains reasonable Arabic or Latin word structure
  const words = text.trim().split(/\s+/);
  const avgWordLen = nonSpace.length / (words.length || 1);
  if (words.length > 15 && avgWordLen < 2.1) return false;

  return true;
}

/**
 * Intelligently reconstructs page text from PDF.js items:
 * - Groups text fragments by horizontal line (Y coordinate)
 * - Detects RTL Arabic lines and sorts fragments right-to-left (descending X coordinate)
 * - Preserves word continuity and avoids arbitrary spaces between syllables
 * - Normalizes Unicode Presentation Forms (NFKC)
 */
export function reconstructPageItems(items: any[]): string {
  if (!items || items.length === 0) return '';

  // 1. Group items into lines by Y coordinate (within 3 points)
  const lineMap = new Map<number, any[]>();
  for (const item of items) {
    if (!item.str || !item.str.trim()) continue;
    const yCoord = item.transform ? item.transform[5] : (item.y || 0);
    const lineKey = Math.round(yCoord / 3) * 3;
    if (!lineMap.has(lineKey)) {
      lineMap.set(lineKey, []);
    }
    lineMap.get(lineKey)!.push({
      str: item.str,
      x: item.transform ? item.transform[4] : (item.x || 0),
      y: yCoord,
      width: item.width || 0,
      dir: item.dir
    });
  }

  // 2. Sort lines vertically from top to bottom (descending Y in PDF coordinates)
  const sortedYKeys = Array.from(lineMap.keys()).sort((a, b) => b - a);
  const reconstructedLines: string[] = [];

  for (const yKey of sortedYKeys) {
    const lineItems = lineMap.get(yKey)!;
    const rawLine = lineItems.map(i => i.str).join('');
    const hasArabic = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFC]/.test(rawLine);

    if (hasArabic) {
      // For Arabic lines stored in visual LTR order: sort items from right to left (descending X)
      lineItems.sort((a, b) => b.x - a.x);
    } else {
      // For Western / Latin lines: sort left to right (ascending X)
      lineItems.sort((a, b) => a.x - b.x);
    }

    // Join line items intelligently
    let lineStr = '';
    for (let k = 0; k < lineItems.length; k++) {
      const it = lineItems[k];
      if (k === 0) {
        lineStr += it.str;
      } else {
        const prev = lineItems[k - 1];
        const gap = hasArabic
          ? (prev.x - (it.x + it.width))
          : (it.x - (prev.x + prev.width));

        // Insert space if there is a real word gap (> 2.5pt) or for Western text
        if (gap > 2.5 || !hasArabic) {
          lineStr += ' ' + it.str;
        } else {
          lineStr += it.str;
        }
      }
    }

    // Apply Arabic presentation forms normalization and artifact cleaning
    const cleanedLine = cleanArabicExtractedText(lineStr);
    if (cleanedLine) {
      reconstructedLines.push(cleanedLine);
    }
  }

  return reconstructedLines.join('\n');
}

function normalizeArabicDigits(str: string): string {
  return str
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const GENERIC_META_BLACKLIST =
  /^(microsoft|untitled|document|user|admin|administrator|owner|pc|desktop|laptop|hp|dell|lenovo|asus|acer|macbook|adobe|acrobat|scanner|camscanner|foxit|unknown|author|default|pdf|scan|windows|\d+)$/i;

function isMeaningfulMetaValue(val?: string): boolean {
  if (!val) return false;
  const trimmed = cleanArabicExtractedText(val).trim();
  if (trimmed.length < 3) return false;
  if (GENERIC_META_BLACKLIST.test(trimmed)) return false;
  if (/^(desktop-|win-|laptop-|pc-)/i.test(trimmed)) return false;
  if (trimmed.includes('@') || /^https?:\/\//i.test(trimmed)) return false;
  return isArabicTextValid(trimmed) || /[a-zA-Z\u0621-\u064A]{3,}/.test(trimmed);
}

function cleanAuthorCandidate(raw: string): string {
  let s = normalizeArabicDigits(cleanArabicExtractedText(raw))
    .replace(/^[\s:：/\-–—•*]+/, '')
    .replace(/^(?:من\s+)?(?:تأليف|المؤلف|للمؤلف|إعداد|بقلم|تصنيف|جمع\s+وترتيب|جمع|أعده|كتبه|وضعها|author|by)\s*[:：/\-–]?\s*/i, '')
    .replace(/^(?:لـ\s*)?للدكتور\b/i, 'الدكتور')
    .replace(/^(?:لـ\s*)?للأستاذ\b/i, 'الأستاذ')
    .replace(/^(?:لـ\s*)?للمستشار\b/i, 'المستشار')
    .replace(/^(?:لـ\s*)?للقاضي\b/i, 'القاضي')
    .replace(/^(?:لـ\s*)?للمحامي\b/i, 'المحامي')
    .replace(/^(?:لـ\s*)?للشيخ\b/i, 'الشيخ')
    .trim();

  // Strip trailing edition, publisher, or year annotations appended on the same line
  s = s
    .split(/\s*(?:\||—|–|،\s*(?:الطبعة|طبعة|دار|مكتبة|منشورات|جامعة|سنة|ط\s*\d)|-\s*(?:الطبعة|طبعة|دار|مكتبة|منشورات|ط\s*\d))\s*/i)[0]
    .replace(/[\s،,.\-–/|]+$/, '')
    .trim();

  return s;
}

function formatEditionResult(raw: string): string {
  let s = normalizeArabicDigits(cleanArabicExtractedText(raw))
    .replace(/^[\s:：/\-–()[\]]+/, '')
    .replace(/[\s،,.\-–()[\]]+$/, '')
    .trim();
  if (!s) return '';

  // Trim trailing publisher/year if captured together
  s = s
    .split(/\s+(?:دار|مكتبة|منشورات|مطبعة|جامعة|توزيع|نشر|ISBN)\b/i)[0]
    .replace(/\s*[-–|]\s*(?:19\d{2}|20\d{2}).*$/, '')
    .trim();

  if (!s) return '';
  if (/^\d+$/.test(s)) return `الطبعة ${s}`;
  if (/^(الطبعة|طبعة)/i.test(s)) {
    return s.replace(/^طبعة\b/i, 'الطبعة');
  }
  return `الطبعة ${s}`;
}

export function extractEditionFromText(text: string): string {
  const plain = normalizeArabicDigits(removeTashkeel(cleanArabicExtractedText(text)));
  const lines = plain.split('\n').map((l) => l.trim()).filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // 1. Multi-line "الطبعة:" (or "الطبعة\n:\nالخامسة") followed by edition value on next non-punctuation line
    if (/^(?:الطبعة|طبعة)\s*[:：/\-–]?\s*$/.test(line) && i + 1 < lines.length) {
      let nextIdx = i + 1;
      if (/^[:：/\-–•]+$/.test(lines[nextIdx]) && nextIdx + 1 < lines.length) {
        nextIdx += 1;
      }
      const nextVal = lines[nextIdx];
      if (nextVal.length <= 45) {
        const formatted = formatEditionResult(nextVal);
        if (formatted) return formatted;
      }
    }

    // 2. Full Arabic edition phrase ("الطبعة: الأولى", "الطبعة الثانية مزيدة ومنقحة", "طبعة 3", "الطبعة (2)")
    const fullEdMatch = line.match(
      /(?:الطبعة|طبعة)\s*[:：/\-–]?\s*(?:رقم\s*)?[\(\[]?\s*((?:الأولى|الاولى|أولى|اولى|الثانية|ثانية|الثالثة|ثالثة|الرابعة|رابعة|الخامسة|خامسة|السادسة|سادسة|السابعة|سابعة|الثامنة|ثامنة|التاسعة|تاسعة|العاشرة|عاشرة|الحادية\s+عشرة|الثانية\s+عشرة|الأخيرة|الجديدة|المعدلة|المنقحة|المزيدة|الشرعية|القانونية|الخاصة|\d+)(?:\s+(?:المزيدة|مزيدة|ومزيدة|والمزيدة|المنقحة|منقحة|ومنقحة|والمنقحة|و\s*المنقحة|معدلة|ومعدلة|والمعدلة|جديدة|خاصة|مصورة|ومصورة|\d{4}|هـ|م))*)\s*[\)\]]?/i
    );
    if (fullEdMatch && fullEdMatch[1]) {
      const formatted = formatEditionResult(fullEdMatch[1]);
      if (formatted) return formatted;
    }

    // 3. Generic "الطبعة: <words>" up to 4 words
    const colonEdMatch = line.match(/(?:^|[\s،,\-|])(?:الطبعة|طبعة)\s*[:：/\-–]+\s*([^\n،,.()[\]]{2,38})/i);
    if (colonEdMatch && colonEdMatch[1]) {
      const formatted = formatEditionResult(colonEdMatch[1]);
      if (formatted) return formatted;
    }

    // 4. Shorthand "ط2", "ط 3", "ط. الثانية", "(ط 4)"
    const shortEdMatch = line.match(
      /(?:^|[\s(\[/\-–،|])ط\s*[./:：\-]?\s*(\d{1,2}|الأولى|الاولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|السابعة|الثامنة|التاسعة|العاشرة)(?=$|[\s)\]\-–،,|/])/i
    );
    if (shortEdMatch && shortEdMatch[1]) {
      const formatted = formatEditionResult(shortEdMatch[1]);
      if (formatted) return formatted;
    }

    // 5. English edition syntax
    const enEdMatch = line.match(/\b(\d+(?:st|nd|rd|th)\s+edition|edition\s+\d+|ed\.\s*\d+)\b/i);
    if (enEdMatch && enEdMatch[1]) {
      return enEdMatch[1].trim();
    }
  }

  return '';
}

function parseFilenameMetadata(cleanName: string): {
  title: string;
  author: string;
  edition: string;
  publisher: string;
  year: string;
} {
  const normalized = normalizeArabicDigits(removeTashkeel(cleanName));
  let author = '';
  let edition = '';
  let publisher = '';
  let year = '';

  const yearMatch = normalized.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearMatch) year = yearMatch[1];

  edition = extractEditionFromText(normalized);

  // Split by common separators (-, –, —, |, or parenthetical blocks)
  const rawParts = normalized
    .split(/\s*[-–—|]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  const titleParts: string[] = [];
  const authorHintRegex =
    /^(?:تأليف|المؤلف|إعداد|بقلم|لـ|للدكتور|للأستاذ|للمستشار|أ\s*\.\s*د\.?|د\s*[./]|د\s+[\u0621-\u064A]|الأستاذ\s+الدكتور|الدكتور|المستشار|القاضي|المحامي|الأستاذ|الشيخ|Dr\.?|Prof\.?)\s*/i;
  const pubHintRegex = /^(?:دار|مكتبة|منشورات|مطبعة|جامعة)\s+/i;

  for (const part of rawParts) {
    // Strip parenthetical edition or year from segment for clean inspection
    const strippedPart = part
      .replace(/\(\s*(?:ط\s*\d+|الطبعة[^)]*|19\d{2}|20\d{2})\s*\)/gi, '')
      .trim();

    if (!strippedPart) continue;

    // Pure edition or year segment
    if (
      /^(?:ط\s*[./:\-]?\s*\d+|الطبعة\s+.*|طبعة\s+.*|\d{4})$/i.test(strippedPart)
    ) {
      continue;
    }

    if (!author && authorHintRegex.test(strippedPart)) {
      const cleaned = cleanAuthorCandidate(
        strippedPart.replace(/^د\s+(?=[\u0621-\u064A])/, 'د. ')
      );
      if (cleaned.length >= 4) {
        author = cleaned;
        continue;
      }
    }

    if (!publisher && pubHintRegex.test(strippedPart)) {
      publisher = strippedPart;
      continue;
    }

    titleParts.push(strippedPart);
  }

  // Also inspect parentheticals like "اسم الكتاب (تأليف د. فلان)" or "(ط2)"
  if (!author) {
    const parenAuthorMatch = normalized.match(
      /[\(\[]\s*((?:تأليف|المؤلف|إعداد|بقلم|للدكتور|د\s*[./]|الأستاذ\s+الدكتور|الدكتور|المستشار|القاضي)\s*[^)\]]{4,60})\s*[\)\]]/i
    );
    if (parenAuthorMatch && parenAuthorMatch[1]) {
      const cleaned = cleanAuthorCandidate(parenAuthorMatch[1]);
      if (cleaned.length >= 4) author = cleaned;
    }
  }

  let cleanTitle = titleParts.join(' - ').trim();
  if (!cleanTitle) {
    cleanTitle = normalized
      .replace(/(?:^|[\s(\[/\-])ط\s*[./:\-]?\s*\d{1,2}\b/gi, '')
      .replace(/[\(\[]\s*(?:الطبعة[^)\]]*|19\d{2}|20\d{2})\s*[\)\]]/gi, '')
      .trim();
  }

  return {
    title: cleanTitle,
    author,
    edition,
    publisher,
    year,
  };
}

/**
 * Intelligent heuristics to detect author, publisher, edition, year, and title
 * from Arabic legal front matter, PDF metadata, and filename conventions.
 */
export function extractArabicBookMetadata(
  frontText: string,
  fallbackFileName: string,
  pdfInfo?: { Title?: string; Author?: string; Subject?: string; Keywords?: string }
): {
  title: string;
  author: string;
  publisher: string;
  year: string;
  edition: string;
} {
  // Clean, normalize presentation forms, digits, and strip Tashkeel for reliable matching
  const cleanedText = normalizeArabicDigits(cleanArabicExtractedText(frontText));
  const plainText = removeTashkeel(cleanedText);
  const lines = cleanedText.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  const plainLines = plainText.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);

  let title = '';
  let author = '';
  let publisher = '';
  let year = '';
  let edition = '';

  // Clean filename fallback (strip .pdf / .txt extension and underscores)
  const cleanName = fallbackFileName.replace(/\.(pdf|txt)$/i, '').replace(/[_]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const fileMeta = parseFilenameMetadata(cleanName);

  // 1. Check embedded PDF metadata first if genuinely meaningful (reject OS/scanner defaults)
  if (pdfInfo) {
    if (isMeaningfulMetaValue(pdfInfo.Title)) {
      title = cleanArabicExtractedText(pdfInfo.Title!.trim());
    }
    if (isMeaningfulMetaValue(pdfInfo.Author)) {
      author = cleanAuthorCandidate(pdfInfo.Author!);
    }
    const metaExtra = [pdfInfo.Title, pdfInfo.Subject, pdfInfo.Keywords].filter(Boolean).join('\n');
    if (metaExtra) {
      edition = extractEditionFromText(metaExtra);
      const metaYear = normalizeArabicDigits(metaExtra).match(/\b(19\d{2}|20\d{2})\b/);
      if (metaYear) year = metaYear[1];
    }
  }

  // 2. Year & Edition from cover/front text
  if (!year) {
    const yearMatch = plainText.match(/\b(19\d{2}|20\d{2})\b/);
    if (yearMatch) year = yearMatch[1];
  }
  if (!edition) {
    edition = extractEditionFromText(plainText);
  }

  // 3. Explicit Author label lines (handle single-line and label-then-next-line cover layouts)
  const explicitAuthorLabelRegex =
    /^(?:من\s+)?(?:تأليف|المؤلف|للمؤلف|إعداد|بقلم|تصنيف|جمع\s+وترتيب|تحقيق|دراسة\s+وتحقيق|شرح|مراجعة|أعده|كتبه|وضعها|author|by)\s*[:：/\-–]?\s*(.*)$/i;
  const possessiveTitleRegex =
    /^(?:لـ\s*)?(?:للدكتور|للأستاذ(?:\s+الدكتور)?|للمستشار|للقاضي|للمحامي|للشيخ|للفقيه|للعلامة)\s*[:：/\-–]?\s*(.+)$/i;

  const frontScanLimit = Math.min(plainLines.length, 45);
  if (!author) {
    for (let i = 0; i < frontScanLimit; i++) {
      const pLine = plainLines[i];
      const oLine = lines[i] || pLine;

      const labelMatch = pLine.match(explicitAuthorLabelRegex);
      if (labelMatch) {
        const rest = (labelMatch[1] || '').trim();
        if (rest.length >= 3) {
          const cand = cleanAuthorCandidate(oLine);
          if (cand.length >= 3) {
            author = cand;
            break;
          }
        } else if (i + 1 < plainLines.length) {
          let nextIdx = i + 1;
          if (/^[:：/\-–•]+$/.test(plainLines[nextIdx]) && nextIdx + 1 < plainLines.length) {
            nextIdx += 1;
          }
          const nextCand = cleanAuthorCandidate(lines[nextIdx] || plainLines[nextIdx]);
          if (nextCand.length >= 3 && !/^(?:الطبعة|دار|مكتبة|جامعة|19\d{2}|20\d{2})/i.test(nextCand)) {
            author = nextCand;
            break;
          }
        }
      }

      const possMatch = pLine.match(possessiveTitleRegex);
      if (possMatch && possMatch[1]) {
        const cand = cleanAuthorCandidate(oLine);
        if (cand.length >= 4 && cand.length <= 95) {
          author = cand;
          break;
        }
      }
    }
  }

  // 4. Standalone honorific author credit lines in the cover block (first 28 lines)
  const coverHonorificRegex =
    /^(?:فضيلة\s+الشيخ|الأستاذ\s+الدكتور|أ\s*\.\s*د\s*[./]?|أد\/|الدكتور|الدكتورة|د\s*[./]|المستشار|القاضي|المحامي|الأستاذ|الباحث|الشيخ|دكتور|دكتورة|Dr\.?|Prof\.?)\s+([^\n*@]{3,})/i;
  const sentenceStarterRegex = /^(?:إن|أن|حيث|تنص|المادة|الفصل|الباب|المبحث|المطلب|يعتبر|تعتبر|قد|وقد|ذهب|يرى|كما|بينما|إذ|لما|عندما)\b/;

  if (!author) {
    const coverLimit = Math.min(plainLines.length, 28);
    for (let i = 0; i < coverLimit; i++) {
      const pLine = plainLines[i];
      const oLine = lines[i] || pLine;
      if (pLine.length > 95 || pLine.includes('@')) continue;
      if (sentenceStarterRegex.test(pLine)) continue;
      if (coverHonorificRegex.test(pLine)) {
        const cand = cleanAuthorCandidate(oLine);
        if (cand.length >= 4 && cand.split(/\s+/).length <= 10) {
          author = cand;
          break;
        }
      }
    }
  }

  // 5. Inline academic authors fallback only on first 20 lines (never random page-3 footnotes)
  if (!author) {
    const academicAuthors: string[] = [];
    for (let i = 0; i < Math.min(plainLines.length, 20); i++) {
      const pLine = plainLines[i];
      if (pLine.length > 110 || sentenceStarterRegex.test(pLine)) continue;
      const docMatch = pLine.match(/(?:أ\.?\s*د\.?|د\.|الدكتور|المستشار|القاضي|الأستاذ)\s+([^\n,،*@()\-–]{3,45})/g);
      if (docMatch) {
        for (const m of docMatch) {
          const cleanAuth = cleanAuthorCandidate(m);
          if (cleanAuth.length > 4 && !academicAuthors.includes(cleanAuth)) {
            academicAuthors.push(cleanAuth);
          }
        }
      }
    }
    if (academicAuthors.length > 0) {
      author = academicAuthors.slice(0, 3).join('، ');
    }
  }

  // 6. Publisher / University detection
  const pubRegex = /(?:دار|مؤسسة|مطبعة|منشورات|مكتبة|مركز|مجلة|جامعة|كلية\s+الحقوق)\s+([^\n,.،]{2,45})/i;
  const universities: string[] = [];
  for (let i = 0; i < Math.min(plainLines.length, 30); i++) {
    const line = plainLines[i];
    const uniMatch = line.match(/(جامعة\s+[^\n,،@\-–]{2,40})/g);
    if (uniMatch) {
      for (const u of uniMatch) {
        const cleanUni = u.trim().replace(/[*،,]/g, '').trim();
        if (cleanUni.length > 5 && !universities.includes(cleanUni)) {
          universities.push(cleanUni);
        }
      }
    }
  }
  if (universities.length > 0) {
    publisher = universities.slice(0, 2).join(' / ');
  }

  for (let i = 0; i < Math.min(plainLines.length, 25); i++) {
    const line = plainLines[i];
    if (!publisher) {
      const pMatch = line.match(pubRegex);
      if (pMatch && !pMatch[0].includes('المكتبة الشاملة') && !pMatch[0].includes('المكتبة القانونية')) {
        publisher = pMatch[0].trim();
      }
    }

    if (
      !title &&
      line.length > 5 &&
      line.length < 130 &&
      !line.includes('بسم الله') &&
      !line.includes('حقوق الطبع') &&
      !line.includes('@') &&
      !line.includes('تاريخ') &&
      !explicitAuthorLabelRegex.test(line) &&
      !possessiveTitleRegex.test(line) &&
      !coverHonorificRegex.test(line) &&
      !/^(?:الطبعة|طبعة|ط\s*\d)/i.test(line)
    ) {
      title = lines[i] || line;
    }
  }

  // 7. Merge filename fallbacks (crucial for scanned PDFs where cover text is empty)
  if (!author && fileMeta.author) author = fileMeta.author;
  if (!edition && fileMeta.edition) edition = fileMeta.edition;
  if (!publisher && fileMeta.publisher) publisher = fileMeta.publisher;
  if (!year && fileMeta.year) year = fileMeta.year;

  return {
    title: title || fileMeta.title || cleanName || 'بحث / كتاب قانوني',
    author: author || 'باحث قانوني',
    publisher: publisher || 'دار نشر / جامعة قانونية',
    year: year || new Date().getFullYear().toString(),
    edition: edition || 'الطبعة الأولى'
  };
}

/**
 * Decodes a TXT file safely (UTF-8 with Windows-1256 Arabic fallback) and splits into pages
 */
export async function parseTxtFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedBookInfo> {
  const buffer = await file.arrayBuffer();
  let rawText = new TextDecoder('utf-8', { fatal: false }).decode(buffer);

  // If UTF-8 produced replacement characters, retry with Arabic Windows-1256 encoding
  if ((rawText.match(/\uFFFD/g) || []).length > 3) {
    try {
      rawText = new TextDecoder('windows-1256').decode(buffer);
    } catch {}
  }

  const normalized = cleanArabicExtractedText(rawText.replace(/\r\n/g, '\n'));
  const pages: BookPage[] = [];
  const PAGE_SIZE = 1800;

  // Split cleanly on whitespace/newlines so words are never sliced mid-word
  let pos = 0;
  let pageNum = 1;
  while (pos < normalized.length) {
    let end = Math.min(pos + PAGE_SIZE, normalized.length);
    if (end < normalized.length) {
      const lastBreak = Math.max(
        normalized.lastIndexOf('\n', end),
        normalized.lastIndexOf(' ', end)
      );
      if (lastBreak > pos + 400) {
        end = lastBreak;
      }
    }
    const chunk = normalized.slice(pos, end).trim();
    if (chunk) {
      pages.push({
        pageNumber: pageNum,
        chapterTitle: `صفحة ${pageNum}`,
        text: chunk
      });
      pageNum++;
    }
    pos = end + 1;
  }

  if (pages.length === 0) {
    pages.push({
      pageNumber: 1,
      chapterTitle: 'صفحة 1',
      text: normalized || `محتوى الملف: ${file.name}`
    });
  }

  if (onProgress) onProgress(pages.length, pages.length);

  const frontSample = pages.slice(0, 3).map(p => p.text).join('\n');
  const meta = extractArabicBookMetadata(frontSample, file.name);

  return {
    title: meta.title,
    author: meta.author,
    publisher: meta.publisher,
    year: meta.year,
    edition: meta.edition,
    pages,
    isScanned: false
  };
}

/**
 * Parses a PDF file from an ArrayBuffer or File
 */
export async function parsePdfFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedBookInfo> {
  if (!file || file.size === 0) {
    throw new Error('ملف PDF فارغ (0 بايت).');
  }
  const arrayBuffer = await file.arrayBuffer();
  if (!arrayBuffer || arrayBuffer.byteLength === 0) {
    throw new Error('تعذرت قراءة محتوى ملف PDF.');
  }

  const pdf = await openPdfDocument(arrayBuffer);
  const numPages = pdf.numPages || 0;
  if (numPages <= 0) {
    throw new Error('لا يحتوي ملف PDF على أي صفحات صالحة.');
  }

  const pages: BookPage[] = [];

  let pdfMetaInfo: { Title?: string; Author?: string; Subject?: string; Keywords?: string } | undefined;
  try {
    const metaResult = await pdf.getMetadata();
    if (metaResult && metaResult.info) {
      pdfMetaInfo = metaResult.info as any;
    }
  } catch {}

  let fullFirstPagesText = '';
  let totalValidChars = 0;
  let garbledPagesCount = 0;
  let scannedPagesCount = 0;
  let failedPagesCount = 0;

  for (let i = 1; i <= numPages; i++) {
    try {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();

      // Reconstruct Arabic text using line grouping and RTL ordering
      const pageText = reconstructPageItems(textContent.items);
      const trimmed = pageText.trim();
      const isValid = isArabicTextValid(pageText);

      if (trimmed.length >= 20 && !isValid) {
        garbledPagesCount++;
      }

      const isPageLowOrEmptyText = trimmed.length < 25 || !isValid;
      if (isPageLowOrEmptyText) {
        scannedPagesCount++;
      }

      if (isValid) {
        totalValidChars += trimmed.length;
      }

      pages.push({
        pageNumber: i,
        text: trimmed || `[صفحة ${i}: مستند مصور أو يحتوي على أشكال ورسومات]`,
        chapterTitle: `صفحة ${i}`
      });

      if ((i <= 3 || (i <= 6 && fullFirstPagesText.trim().length < 500)) && trimmed) {
        fullFirstPagesText += '\n' + pageText;
      }

      if (onProgress) {
        onProgress(i, numPages);
      }
    } catch {
      failedPagesCount++;
      scannedPagesCount++;
      pages.push({
        pageNumber: i,
        text: `[صفحة ${i}: تعذر استخراج النص]`,
        chapterTitle: `صفحة ${i}`
      });
    }
  }

  if (failedPagesCount === numPages) {
    throw new Error('تعذر استخراج أي صفحة من ملف PDF؛ قد يكون الملف تالفاً أو غير مدعوم.');
  }

  // Scanned if meaningful share of pages have little/no valid text or majority have garbled glyph encoding
  const isScanned =
    numPages > 0 &&
    (scannedPagesCount >= Math.max(1, Math.ceil(numPages * 0.35)) ||
      totalValidChars / numPages < 40 ||
      garbledPagesCount > numPages / 2);

  // Extract metadata
  const meta = extractArabicBookMetadata(fullFirstPagesText, file.name, pdfMetaInfo);

  return {
    title: meta.title,
    author: meta.author,
    publisher: meta.publisher,
    year: meta.year,
    edition: meta.edition,
    pages,
    isScanned,
    pdfBuffer: arrayBuffer
  };
}

/**
 * Unified book file parser supporting both PDF and TXT files (ideal for folder imports)
 */
export async function parseBookFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ExtractedBookInfo> {
  if (file.name.toLowerCase().endsWith('.txt')) {
    return parseTxtFile(file, onProgress);
  }
  return parsePdfFile(file, onProgress);
}
