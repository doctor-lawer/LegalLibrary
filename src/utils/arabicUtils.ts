/**
 * Arabic Text Normalization, PDF Reconstruction and High-Precision Legal Search Engine
 */

// Mapping of common broken PDF glyphs, isolated presentation forms, and ligatures
const ARABIC_PRESENTATION_MAP: Record<string, string> = {
  // Common broken ligatures in North African & Arab academic journals
  'اﺌر': 'الجزائر',
  'اﻝﺠز': 'الجز',
  'اﻝﺠزاﺌر': 'الجزائر',
  'اﻝﻤﺸر': 'المشر',
  'اﻝﻤﺸرع': 'المشرع',
  'اﻝﻌﻘﺎر': 'العقار',
  'اﻝﻌﻘﺎرﻴﺔ': 'العقارية',
  'اﻝﻤﻠﻜﻴﺔ': 'الملكية',
  'اﻝﺸﻬر': 'الشهر',
  'اﻝﺸرﻴف': 'الشريف',
  'اﻝﺘﺴﻠﻴم': 'التسليم',
  'اﻝﻘﺒول': 'القبول',
  'اﻝﻤر': 'المر',
};

/**
 * Normalizes all Arabic Presentation Forms (A & B), fixes broken PDF word fragments,
 * removes zero-width artifacts, and repairs reversed RTL text chunks.
 */
export function cleanArabicExtractedText(text: string): string {
  if (!text) return '';

  // Step 1: Unicode NFKC normalization decomposes all Arabic Presentation Forms A & B
  // into standard Unicode Arabic characters (e.g. ﺴﻠﻴﻤﺎن -> سليمان, ﺠﺎﻤﻌﺔ -> جامعة)
  let s = text.normalize('NFKC');

  // Step 2: Remove zero-width characters, LTR/RTL invisible override marks
  s = s.replace(/[\u200B-\u200F\uFEFF\u202A-\u202E\u00A0]/g, ' ');

  // Step 3: Replace known PDF OCR and print artifact fragments
  for (const [broken, fixed] of Object.entries(ARABIC_PRESENTATION_MAP)) {
    s = s.split(broken).join(fixed);
  }

  // Step 4: Fix typical broken syllables where spaces were blindly inserted between connected letters
  s = s.replace(/المشر\s+ع/g, 'المشرع');
  s = s.replace(/الجز\s+ائر/g, 'الجزائر');
  s = s.replace(/الجز\s+اير/g, 'الجزائر');
  s = s.replace(/ا[جح]عة\s+المر/g, 'المراجعة');
  s = s.replace(/ع\s+الجز\s+المشر(?:ع)?/g, 'المشرع الجزائري');
  s = s.replace(/ائر\s+المشرع\s+الجزائري/g, 'المشرع الجزائري');
  s = s.replace(/ي\s+من\s+ور(?:\s*اء)?/g, 'من وراء');
  s = s.replace(/ي\s+الشهر\s+العقار(?:ي)?/g, 'في الشهر العقاري');
  s = s.replace(/العقار\s+تنظيم\s+الملكية/g, 'العقاري تنظيم الملكية');
  s = s.replace(/اهيم\s+يامة\s+د\.\s*إبر/g, 'د. إبراهيم يامة');
  s = s.replace(/جامعة\s+أدر(?:ار)?(?:[،,])?\s*الجز(?:ائر)?/g, 'جامعة أدرار، الجزائر');
  s = s.replace(/جامعة\s+عنابة(?:[،,])?\s*الجز(?:ائر)?/g, 'جامعة عنابة، الجزائر');
  s = s.replace(/^rotection\b/i, 'Protection');
  s = s.replace(/\s+rotection\b/gi, ' Protection');

  // Step 5: Fix broken reversed dates e.g. ") 02 / 03 / 2019 ،(" -> "(02/03/2019)،"
  s = s.replace(/[\)\(]\s*(\d{2}\s*\/\s*\d{2}\s*\/\s*\d{4})\s*[\(\)]/g, '($1)');

  // Step 6: Fix single-letter spacing within Arabic words (e.g. "س ل ي م ا ن" -> "سليمان")
  s = s.replace(/([\u0621-\u064A])\s+(?=[\u0621-\u064A]\s+[\u0621-\u064A])/g, '$1');

  // Step 7: Collapse multiple spaces
  s = s.replace(/\s{2,}/g, ' ').trim();

  return s;
}

// Strips all Arabic Tashkeel (harakat), tanween, shaddah, sukoon
export function removeTashkeel(text: string): string {
  if (!text) return '';
  return text
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670]/g, '');
}

/**
 * Normalizes Arabic letters for robust legal search:
 * - Unicode NFKC normalization
 * - Removes diacritics and tatweel
 * - Normalizes Alefs: [أإآٱ] -> ا
 * - Normalizes Alif Maqsura: ى -> ي
 * - Normalizes Taa Marbuta: ة -> ه
 * - Unifies Medial & Floating Hamzas: [ؤئء] -> ء (Crucial for matching مسؤولية vs مسئولية)
 * - Normalizes whitespaces
 */
export function normalizeArabic(text: string, unifyHamza: boolean = true): string {
  if (!text) return '';
  let s = text
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670]/g, '') // remove diacritics
    .replace(/\u0640/g, '') // remove tatweel / kashida
    .replace(/[أإآٱ]/g, 'ا') // normalize alefs
    .replace(/[ى]/g, 'ي') // normalize alif maqsoora
    .replace(/[ة]/g, 'ه'); // normalize taa marbuta to haa

  if (unifyHamza) {
    // Unifying ؤ and ئ to ء ensures that "مسؤولية" matches "مسئولية"
    s = s.replace(/[ؤئ]/g, 'ء');
  }

  return s
    .replace(/[\u200B-\u200F\uFEFF]/g, '') // remove invisible markers
    .replace(/\s+/g, ' ') // collapse whitespaces
    .trim()
    .toLowerCase();
}

/**
 * Strips common Arabic prefixes (ال, و, ف, ب, ل, ك, وال, بال, فال, كال, لل, ولل)
 * to reveal the base word stem for broad legal matching.
 */
export function stripArabicPrefix(word: string): string {
  if (!word || word.length <= 3) return word;

  // Multi-letter compound prefixes
  if (word.startsWith('وال') || word.startsWith('فال') || word.startsWith('بال') || word.startsWith('كال')) {
    if (word.length > 5) return word.slice(3);
  }
  if (word.startsWith('ولل') || word.startsWith('فلل')) {
    if (word.length > 5) return word.slice(3);
  }
  if (word.startsWith('ال') || word.startsWith('لل')) {
    if (word.length > 4) return word.slice(2);
  }

  // Single-letter conjunctions / prepositions (و, ف, ب, ك)
  if (word.length > 3 && (word.startsWith('و') || word.startsWith('ف') || word.startsWith('ب') || word.startsWith('ك'))) {
    const withoutSingle = word.slice(1);
    if (withoutSingle.startsWith('ال') && withoutSingle.length > 4) {
      return withoutSingle.slice(2);
    }
    return withoutSingle;
  }

  return word;
}

/**
 * Strips common Arabic suffixes (pronouns, dual/plural, feminine endings)
 */
export function stripArabicSuffix(word: string): string {
  if (!word || word.length <= 4) return word;

  const suffixes = ['هما', 'كما', 'هم', 'هن', 'ها', 'نا', 'كم', 'ين', 'ون', 'ات', 'ان', 'يه', 'ه', 'ي'];
  for (const suf of suffixes) {
    if (word.endsWith(suf) && (word.length - suf.length) >= 3) {
      return word.slice(0, -suf.length);
    }
  }
  return word;
}

const LEGAL_SYNONYM_STEMS: Record<string, string[]> = {
  'عقد': ['عقود'],
  'عقود': ['عقد'],
  'حق': ['حقوق'],
  'حقوق': ['حق'],
  'حكم': ['احكام'],
  'احكام': ['حكم'],
  'شرط': ['شروط'],
  'شروط': ['شرط'],
  'اصل': ['اصول'],
  'اصول': ['اصل'],
  'دعوي': ['دعاوي'],
  'دعاوي': ['دعوي'],
  'التزام': ['التزامات'],
  'التزامات': ['التزام'],
  'طرف': ['اطراف'],
  'اطراف': ['طرف'],
  'مبدا': ['مبادي'],
  'مبادي': ['مبدا'],
  'شركه': ['شركات'],
  'شركات': ['شركه'],
  'عقار': ['عقارات'],
  'عقارات': ['عقار'],
  'قانون': ['قوانين'],
  'قوانين': ['قانون'],
  'نص': ['نصوص'],
  'نصوص': ['نص'],
  'عقوبه': ['عقوبات'],
  'عقوبات': ['عقوبه'],
  'جريمه': ['جرائم', 'جرايم'],
  'محكمه': ['محاكم'],
  'محاكم': ['محكمه'],
  'مسءوليه': ['مسءوليات'],
  'مسءوليات': ['مسءوليه'],
  'تعويض': ['تعويضات'],
  'تعويضات': ['تعويض'],
};

/**
 * Generates an array of search variants for an Arabic word:
 * - Original normalized word
 * - Prefix-stripped stem (e.g. "العقد" -> "عقد")
 * - Article-attached variant (e.g. "عقد" -> "العقد")
 * - Suffix-stripped base
 * - Legal singular/plural variations (عقد <-> عقود, حق <-> حقوق)
 * - Common prepositions (بالعقد, والعقد, للعقد)
 */
export function getArabicWordVariants(rawWord: string): string[] {
  const norm = normalizeArabic(rawWord, true);
  if (!norm) return [];

  const variants = new Set<string>();
  variants.add(norm);

  // If starts with ال or similar prefix
  const strippedPrefix = stripArabicPrefix(norm);
  if (strippedPrefix && strippedPrefix !== norm && strippedPrefix.length >= 2) {
    variants.add(strippedPrefix);
  }

  const bases = new Set<string>();
  bases.add(norm);
  if (strippedPrefix) bases.add(strippedPrefix);

  // Legal plural/singular stems
  for (const b of Array.from(bases)) {
    const syns = LEGAL_SYNONYM_STEMS[b];
    if (syns) {
      for (const s of syns) bases.add(s);
    }
  }

  for (const base of bases) {
    variants.add(base);
    if (!base.startsWith('ال') && base.length >= 2) {
      variants.add('ال' + base);
      variants.add('و' + base);
      variants.add('وال' + base);
      variants.add('ب' + base);
      variants.add('بال' + base);
      variants.add('ل' + base);
      variants.add('لل' + base);
      variants.add('ف' + base);
      variants.add('فال' + base);
      variants.add('ك' + base);
      variants.add('كال' + base);
    }

    // Suffix variations
    const strippedSuffix = stripArabicSuffix(base);
    if (strippedSuffix && strippedSuffix.length >= 3) {
      variants.add(strippedSuffix);
      variants.add('ال' + strippedSuffix);
      variants.add('وال' + strippedSuffix);
      variants.add('بال' + strippedSuffix);
    }
  }

  return Array.from(variants);
}

export type SearchMode = 'phrase' | 'all' | 'any';

export interface SearchMatch {
  matched: boolean;
  score: number;
  snippet: string;
  matchedTerms: string[];
  matchCount?: number;
}

/**
 * Safely escapes string for use in regular expressions
 */
export function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds all occurrences of term or its variants inside text
 */
function findTermOccurrences(normalizedContent: string, termVariants: string[]): number[] {
  const indices: number[] = [];
  const seenIndices = new Set<number>();

  for (const variant of termVariants) {
    if (!variant || variant.length < 2) continue;
    let pos = normalizedContent.indexOf(variant);
    while (pos !== -1) {
      if (!seenIndices.has(pos)) {
        seenIndices.add(pos);
        indices.push(pos);
      }
      pos = normalizedContent.indexOf(variant, pos + 1);
    }
  }

  return indices.sort((a, b) => a - b);
}

/**
 * Searches a query inside Arabic content and extracts an accurate contextual snippet
 * Supports smart stemming, prefix/suffix handling, and multi-field matching.
 */
export function searchInArabic(query: string, content: string, mode: SearchMode = 'all'): SearchMatch {
  if (!query || !content) {
    return { matched: false, score: 0, snippet: '', matchedTerms: [] };
  }

  // Pre-clean content from OCR presentation forms
  const cleanedContent = cleanArabicExtractedText(content);
  const cleanQuery = normalizeArabic(query, true);
  const cleanContent = normalizeArabic(cleanedContent, true);

  if (!cleanQuery) {
    return { matched: false, score: 0, snippet: '', matchedTerms: [] };
  }

  // 1. Phrase Search
  if (mode === 'phrase') {
    // Check exact phrase
    let phraseIdx = cleanContent.indexOf(cleanQuery);

    // If not found, check phrase with flexible whitespace or prefix
    if (phraseIdx === -1) {
      const phraseTokens = cleanQuery.split(' ').filter(Boolean);
      if (phraseTokens.length > 1) {
        const tokenVariants = phraseTokens.map(t => getArabicWordVariants(t));
        // Try combinations or regex
        const regexStr = tokenVariants.map(v => `(?:${v.map(escapeRegExp).join('|')})`).join('\\s+');
        try {
          const rx = new RegExp(regexStr, 'i');
          const m = rx.exec(cleanContent);
          if (m) phraseIdx = m.index;
        } catch {}
      }
    }

    if (phraseIdx !== -1) {
      const snippet = extractSnippet(cleanedContent, cleanContent, phraseIdx, cleanQuery.length);
      return {
        matched: true,
        score: 100,
        snippet,
        matchedTerms: [query.trim()],
        matchCount: 1
      };
    }
    return { matched: false, score: 0, snippet: '', matchedTerms: [] };
  }

  // 2. Multi-term Search ('all' / AND vs 'any' / OR)
  const queryTokens = cleanQuery.split(' ').filter(t => t.length > 0);
  if (queryTokens.length === 0) {
    return { matched: false, score: 0, snippet: '', matchedTerms: [] };
  }

  const rawQueryTokens = query.trim().split(/\s+/).filter(Boolean);
  const tokenMatches: Array<{ token: string; rawToken: string; indices: number[]; matchedVariant: string }> = [];

  for (let i = 0; i < queryTokens.length; i++) {
    const token = queryTokens[i];
    const rawToken = rawQueryTokens[i] || token;
    const variants = getArabicWordVariants(token);
    const indices = findTermOccurrences(cleanContent, variants);

    if (indices.length > 0) {
      tokenMatches.push({
        token,
        rawToken,
        indices,
        matchedVariant: variants[0]
      });
    }
  }

  const matchedCount = tokenMatches.length;
  const isMatched = mode === 'all' ? matchedCount === queryTokens.length : matchedCount > 0;

  if (!isMatched || tokenMatches.length === 0) {
    return { matched: false, score: 0, snippet: '', matchedTerms: [] };
  }

  // Find optimal cluster snippet where the most query terms appear closest together
  let bestIdx = tokenMatches[0].indices[0];
  let minSpan = Infinity;

  if (tokenMatches.length > 1) {
    // Check spans between first occurrences of each term
    for (const firstMatch of tokenMatches[0].indices) {
      let maxDist = 0;
      for (let k = 1; k < tokenMatches.length; k++) {
        // find closest index in k
        const kIndices = tokenMatches[k].indices;
        let closest = kIndices[0];
        let minDist = Math.abs(closest - firstMatch);
        for (const idx of kIndices) {
          const d = Math.abs(idx - firstMatch);
          if (d < minDist) {
            minDist = d;
            closest = idx;
          }
        }
        if (minDist > maxDist) maxDist = minDist;
      }
      if (maxDist < minSpan) {
        minSpan = maxDist;
        bestIdx = firstMatch;
      }
    }
  }

  const snippet = extractSnippet(cleanedContent, cleanContent, bestIdx, queryTokens[0].length);
  const matchedTerms = tokenMatches.map(m => m.rawToken);
  const totalOccurrences = tokenMatches.reduce((acc, m) => acc + m.indices.length, 0);

  // Score calculation: higher for 'all' matches, density, and occurrences
  let score = Math.round((matchedCount / queryTokens.length) * 75);
  if (matchedCount === queryTokens.length) score += 20;
  if (totalOccurrences > 2) score += 5;
  score = Math.min(100, Math.max(10, score));

  return {
    matched: true,
    score,
    snippet,
    matchedTerms,
    matchCount: totalOccurrences
  };
}

/**
 * Extracts a readable contextual snippet of roughly 140-200 characters around the match
 */
function extractSnippet(original: string, normalized: string, matchIdx: number, matchLen: number): string {
  const start = Math.max(0, matchIdx - 80);
  const end = Math.min(original.length, matchIdx + matchLen + 80);

  let snippet = original.substring(start, end).trim();
  if (start > 0) snippet = '… ' + snippet;
  if (end < original.length) snippet = snippet + ' …';

  return snippet;
}

/**
 * Formats standard academic legal citation for copying
 */
export function formatLegalCitation(
  bookTitle: string,
  author: string,
  pageNumber: number,
  publisher?: string,
  year?: string,
  quotedText?: string,
  edition?: string
): string {
  const parts: string[] = [];
  const trimmedQuote = (quotedText || '').trim();
  const isPlaceholder = !trimmedQuote || /^\[صفحة \d+[:\]]/.test(trimmedQuote);
  if (!isPlaceholder) {
    parts.push(`«${trimmedQuote}»`);
    parts.push('');
  }

  let sourceLine = `— المصدر: كتاب "${bookTitle}"، المؤلف: ${author}`;
  if (edition && edition.trim()) {
    sourceLine += `، ${edition.trim()}`;
  }
  if (publisher && publisher.trim()) {
    sourceLine += `، دار النشر/الجامعة: ${publisher.trim()}`;
  }
  if (year && year.trim()) {
    sourceLine += ` (${year.trim()}م)`;
  }
  sourceLine += `، الصفحة: [${pageNumber}].`;

  parts.push(sourceLine);
  parts.push(`(المكتبة القانونية الشاملة - بحث وتوثيق معتمد)`);

  return parts.join('\n');
}
