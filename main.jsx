import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import * as mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import Tesseract from 'tesseract.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;

const STORAGE_KEY = 'talaat_shamela_legal_v3';

const INITIAL_LIBRARY = {
  categories: [
    { id: 'cat_civil', name: 'القانون المدني', parentId: null },
    { id: 'cat_family', name: 'قانون الأسرة', parentId: 'cat_civil' },
    { id: 'cat_commercial', name: 'القانون التجاري', parentId: 'cat_civil' },
    { id: 'cat_criminal', name: 'القانون الجنائي والإجراءات', parentId: null },
    { id: 'cat_cassation', name: 'أحكام النقض', parentId: null },
    { id: 'cat_cassation_civil', name: 'النقض المدني والتجاري', parentId: 'cat_cassation' },
    { id: 'cat_cassation_crim', name: 'النقض الجنائي', parentId: 'cat_cassation' },
    { id: 'cat_admin', name: 'القضاء الإداري ومجلس الدولة', parentId: null }
  ],
  books: [
    {
      id: 'book_1',
      categoryId: 'cat_civil',
      title: 'الوسيط في شرح القانون المدني (مختارات)',
      author: 'د. عبد الرزاق السنهوري',
      publisher: 'دار النهضة العربية',
      edition: 'الطبعة الثالثة',
      year: '1981',
      chapters: [
        { id: 'ch_1_1', title: 'الباب الأول: مصادر الالتزام - العقد', pageIndex: 0 },
        { id: 'ch_1_2', title: 'الفصل الثاني: أركان العقد والتراضي', pageIndex: 1 },
        { id: 'ch_1_3', title: 'الباب الثاني: المسؤولية التقصيرية', pageIndex: 2 }
      ],
      pages: [
        'الوسيط في شرح القانون المدني\nالمؤلف: د. عبد الرزاق السنهوري\nالناشر: دار النهضة العربية - الطبعة الثالثة\n\nالجزء الأول - مصادر الالتزام:\nالعقد هو توافق إرادتين على إحداث أثر قانوني، سواء كان هذا الأثر هو إنشاء التزام أو نقله أو تعديله أو إنهائه.',
        'الفصل الثاني - أركان العقد:\nيقوم العقد على ثلاثة أركان أساسية: التراضي، والمحل، والسبب.\n1- التراضي: وهو تطابق الإيجاب والقبول، ويشترط لصحته خلو الإرادة من عيوب الرضا (الغلط، التدليس، الإكراه، الاستغلال).\n2- المحل: يجب أن يكون ممكناً ومعيناً أو قابلاً للتعيين ومشروعاً غير مخالف للنظام العام.',
        'الباب الثاني - العمل غير المشروع (المسؤولية التقصيرية):\nكل خطأ سبب ضرراً للغير يلزم من ارتكبه بالتعويض (المادة 163 مدني).\nوتقوم المسؤولية التقصيرية على ثلاثة أركان: الخطأ، والضرر، وعلاقة السببية بينهما.'
      ]
    },
    {
      id: 'book_2',
      categoryId: 'cat_cassation_civil',
      title: 'مجموعة المبادئ القانونية لمحكمة النقض (مدني)',
      author: 'المكتب الفني لمحكمة النقض',
      publisher: 'الهيئة العامة لشؤون المطابع الأميرية',
      edition: 'الطبعة الرسمية',
      year: '2023',
      chapters: [
        { id: 'ch_2_1', title: 'الطعن 142 لسنة 85 ق - بطلان التصرفات', pageIndex: 0 },
        { id: 'ch_2_2', title: 'الطعن 3091 لسنة 88 ق - حجية الأمر المقضي', pageIndex: 1 }
      ],
      pages: [
        'مجموعة المبادئ القانونية لمحكمة النقض\nالجهة: المكتب الفني لمحكمة النقض - الطبعة الرسمية\n\nالطعن رقم 142 لسنة 85 قضائية - جلسة 14 / 3 / 2018:\nالمبدأ: البطلان المطلق يتعلق بالنظام العام، وللمحكمة أن تقضي به من تلقاء نفسها، ولكل ذي مصلحة أن يتمسك به في أية حالة كانت عليها الدعوى ولو لأول مرة أمام محكمة النقض.',
        'الطعن رقم 3091 لسنة 88 قضائية - جلسة 22 / 11 / 2020:\nالمبدأ: الأحكام الحائزة لقوة الأمر المقضي تكون حجة فيما فصلت فيه من الحقوق، ولا يجوز قبول دليل ينقض هذه الحجية متى اتحد الخصوم والمحل والسبب في الدعويين.'
      ]
    }
  ],
  bookmarks: []
};

function extractCoverMetadata(rawText, fallbackTitle) {
  const cleanFallback = (fallbackTitle || 'مرجع قانوني').replace(/\.[^/.]+$/, '').trim();
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 35);

  let title = cleanFallback;
  const titleCandidate = lines.find(
    (l) =>
      l.length >= 6 &&
      l.length <= 110 &&
      !l.startsWith('تأليف') &&
      !l.startsWith('بقلم') &&
      !l.startsWith('المؤلف') &&
      !l.startsWith('الطبعة') &&
      !l.startsWith('الناشر') &&
      !l.startsWith('دار ')
  );
  if (titleCandidate) {
    title = titleCandidate;
  }

  let author = 'غير محدد بالغلاف';
  for (const line of lines) {
    const match = line.match(
      /(?:المؤلف|تأليف|بقلم|إعداد|الدكتور|د\.|الأستاذ|أ\.)\s*[:：]?\s*(.+)/
    );
    if (match && match[1]) {
      author = match[1].trim().slice(0, 90);
      break;
    }
    if (/^(د\.|أ\.|المستشار)\s+[\u0600-\u06FF\s]{4,45}$/.test(line)) {
      author = line;
      break;
    }
  }

  let edition = 'طبعة غير مذكورة بالغلاف';
  const editionLine = lines.find((l) => /(الطبعة|ط\.|طبعة)\s*[\u0600-\u06FF0-9\s\-–]+/.test(l));
  if (editionLine) {
    const edMatch = editionLine.match(/((?:الطبعة|ط\.|طبعة)\s*[^\n،؛.]+)/);
    edition = (edMatch ? edMatch[1] : editionLine).trim().slice(0, 70);
  }

  let publisher = 'بيانات النشر بالغلاف';
  const pubLine = lines.find((l) =>
    /(دار\s+[\u0600-\u06FF\s]+|مطبعة\s+[\u0600-\u06FF\s]+|الناشر)/.test(l)
  );
  if (pubLine) {
    publisher = pubLine.trim().slice(0, 80);
  }

  const yearMatch = (rawText || '').slice(0, 1200).match(/\b(19\d{2}|20\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : new Date().getFullYear().toString();

  return { title, author, edition, publisher, year };
}

function buildPagesAndChapters(rawText) {
  let pages = [];
  if (rawText.includes('---PAGE_BREAK---')) {
    pages = rawText
      .split('---PAGE_BREAK---')
      .map((p) => p.trim())
      .filter(Boolean);
  } else {
    const chunkSize = 1400;
    for (let i = 0; i < rawText.length; i += chunkSize) {
      pages.push(rawText.slice(i, i + chunkSize).trim());
    }
  }
  if (pages.length === 0) pages = [rawText.trim() || 'نص فارغ'];

  const chapters = [];
  pages.forEach((pageContent, idx) => {
    const lines = pageContent
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const heading = lines.find(
      (l) =>
        l.startsWith('الباب') ||
        l.startsWith('الفصل') ||
        l.startsWith('الفرع') ||
        l.startsWith('المادة') ||
        l.startsWith('الطعن') ||
        l.startsWith('مبدأ') ||
        (l.length > 5 && l.length < 65)
    );
    if (heading) {
      chapters.push({
        id: `ch_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        title: `${heading} (ص ${idx + 1})`,
        pageIndex: idx
      });
    }
  });

  if (chapters.length === 0) {
    chapters.push({ id: `ch_${Date.now()}_0`, title: 'بداية الكتاب / المرجع', pageIndex: 0 });
  }

  return { pages, chapters };
}

export function ShamelaLegalApp() {
  const [data, setData] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : INITIAL_LIBRARY;
    } catch {
      return INITIAL_LIBRARY;
    }
  });

  const [openTabs, setOpenTabs] = useState([
    { tabId: 'tab_welcome', type: 'home', title: 'شاشة البداية والفهرس' },
    { tabId: 'tab_book_1', type: 'book', bookId: 'book_1', currentPage: 0 }
  ]);
  const [activeTabId, setActiveTabId] = useState('tab_book_1');

  const [selectedCategoryId, setSelectedCategoryId] = useState('ALL');
  const [expandedCats, setExpandedCats] = useState({
    cat_civil: true,
    cat_cassation: true
  });
  const [newCatName, setNewCatName] = useState('');
  const [newCatParentId, setNewCatParentId] = useState('');

  const [bookFilterQuery, setBookFilterQuery] = useState('');
  const [fontSize, setFontSize] = useState(18);
  const [themeMode, setThemeMode] = useState('paper');
  const [showCardModal, setShowCardModal] = useState(false);

  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchScope, setSearchScope] = useState('ALL');
  const [searchResults, setSearchResults] = useState([]);

  const [showAddBookModal, setShowAddBookModal] = useState(false);
  const [importBranchId, setImportBranchId] = useState('cat_civil');
  const [importMode, setImportMode] = useState('single');
  const [singleTitle, setSingleTitle] = useState('');
  const [singleRawText, setSingleRawText] = useState('');
  const [detectedMeta, setDetectedMeta] = useState(null);
  const [batchQueue, setBatchQueue] = useState([]);
  const [isImportingFile, setIsImportingFile] = useState(false);
  const [importProgressText, setImportProgressText] = useState('');

  const [toastMsg, setToastMsg] = useState('');

  const backupInputRef = useRef(null);
  const singleFileInputRef = useRef(null);
  const multiFilesInputRef = useRef(null);
  const folderInputRef = useRef(null);

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, [showAddBookModal]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      notify('تنبيه: مساحة التخزين المحلية ممتلئة، يُنصح بتصدير نسخة احتياطية.');
    }
  }, [data]);

  function notify(msg) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 4500);
  }

  function toggleExpandCat(catId, e) {
    if (e) e.stopPropagation();
    setExpandedCats((prev) => ({ ...prev, [catId]: !prev[catId] }));
  }

  function openBookInTab(bookId, targetPage = 0) {
    const book = data.books.find((b) => b.id === bookId);
    if (!book) return;

    const existingTab = openTabs.find((t) => t.type === 'book' && t.bookId === bookId);
    if (existingTab) {
      setOpenTabs((prev) =>
        prev.map((t) => (t.tabId === existingTab.tabId ? { ...t, currentPage: targetPage } : t))
      );
      setActiveTabId(existingTab.tabId);
    } else {
      const newTabId = `tab_${bookId}_${Date.now()}`;
      setOpenTabs((prev) => [
        ...prev,
        { tabId: newTabId, type: 'book', bookId, currentPage: targetPage }
      ]);
      setActiveTabId(newTabId);
    }
  }

  function closeTab(e, tabId) {
    e.stopPropagation();
    if (tabId === 'tab_welcome') return;
    const filtered = openTabs.filter((t) => t.tabId !== tabId);
    setOpenTabs(filtered);
    if (activeTabId === tabId) {
      setActiveTabId(filtered[filtered.length - 1]?.tabId || 'tab_welcome');
    }
  }

  function updateTabPage(tabId, newPageIndex, totalPages) {
    const safePage = Math.max(0, Math.min(newPageIndex, totalPages - 1));
    setOpenTabs((prev) =>
      prev.map((t) => (t.tabId === tabId ? { ...t, currentPage: safePage } : t))
    );
  }

  function runGlobalSearch(e) {
    if (e) e.preventDefault();
    const q = searchTerm.trim();
    if (!q) return;

    const results = [];
    const targetBooks =
      searchScope === 'ALL' ? data.books : data.books.filter((b) => b.id === searchScope);

    targetBooks.forEach((book) => {
      book.pages.forEach((pageText, pageIdx) => {
        if (pageText.includes(q)) {
          const matchPos = pageText.indexOf(q);
          const start = Math.max(0, matchPos - 45);
          const end = Math.min(pageText.length, matchPos + q.length + 65);
          const snippet =
            (start > 0 ? '...' : '') +
            pageText.slice(start, end) +
            (end < pageText.length ? '...' : '');

          results.push({
            id: `${book.id}_${pageIdx}_${results.length}`,
            bookId: book.id,
            bookTitle: book.title,
            pageIndex: pageIdx,
            pageNumber: pageIdx + 1,
            snippet
          });
        }
      });
    });

    setSearchResults(results);
  }

  async function extractScannedPageText(page, pageNum, totalPages) {
    setImportProgressText(`قراءة صفحة مصورة (OCR عربي) ${pageNum} من ${totalPages}...`);
    const viewport = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: context, viewport }).promise;

    const {
      data: { text }
    } = await Tesseract.recognize(canvas, 'ara');
    return (text || '').trim();
  }

  async function parseSingleFileToText(file, labelPrefix = '') {
    const fileName = file.name.toLowerCase();
    if (fileName.endsWith('.docx')) {
      const arrayBuffer = await file.arrayBuffer();
      const result = await mammoth.extractRawText({ arrayBuffer });
      return result.value || '';
    }
    if (fileName.endsWith('.pdf')) {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const pagesText = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        setImportProgressText(`${labelPrefix}صفحة ${i} من ${pdf.numPages}...`);
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const pageStr = textContent.items.map((item) => item.str).join(' ').trim();

        if (pageStr.length >= 20) {
          pagesText.push(pageStr);
        } else {
          const ocrText = await extractScannedPageText(page, i, pdf.numPages);
          pagesText.push(ocrText || `[صفحة مصورة ${i} - لم يُستخرج نص واضح]`);
        }
      }
      return pagesText.join('\n---PAGE_BREAK---\n');
    }
    return await file.text();
  }

  async function handleSingleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsImportingFile(true);
    setImportProgressText('جاري قراءة الملف واستخراج الغلاف...');

    try {
      const text = await parseSingleFileToText(file, `فحص ${file.name}: `);
      const meta = extractCoverMetadata(text, file.name);
      setDetectedMeta(meta);
      setSingleTitle(meta.title);
      setSingleRawText(text);
      notify(`تم استخراج بيانات الغلاف تلقائياً: "${meta.title}"`);
    } catch {
      notify('تعذر قراءة الملف. تأكد من صيغة Word (.docx) أو PDF أو TXT.');
    } finally {
      setIsImportingFile(false);
      setImportProgressText('');
      e.target.value = '';
    }
  }

  async function handleBatchFilesSelect(e) {
    const files = Array.from(e.target.files || []).filter((f) =>
      /\.(docx|pdf|txt|json)$/i.test(f.name)
    );
    if (files.length === 0) return;

    setIsImportingFile(true);
    setImportMode('batch');
    const prepared = [];

    try {
      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        setImportProgressText(`معالجة (${idx + 1} من ${files.length}): ${file.name}`);

        if (file.name.toLowerCase().endsWith('.json')) {
          try {
            const rawJson = JSON.parse(await file.text());
            if (Array.isArray(rawJson.books)) {
              rawJson.books.forEach((b) => {
                prepared.push({
                  id: `batch_${Date.now()}_${prepared.length}`,
                  title: b.title || file.name,
                  author: b.author || 'غير محدد بالغلاف',
                  edition: b.edition || 'طبعة غير مذكورة بالغلاف',
                  publisher: b.publisher || 'بيانات النشر بالغلاف',
                  year: b.year || new Date().getFullYear().toString(),
                  rawText: Array.isArray(b.pages) ? b.pages.join('\n---PAGE_BREAK---\n') : ''
                });
              });
              continue;
            }
          } catch {
            // يعامل كنص عادي إذا لم يكن بنية كتب JSON
          }
        }

        const text = await parseSingleFileToText(file, `[${idx + 1}/${files.length}] `);
        const meta = extractCoverMetadata(text, file.name);
        prepared.push({
          id: `batch_${Date.now()}_${idx}`,
          title: meta.title,
          author: meta.author,
          edition: meta.edition,
          publisher: meta.publisher,
          year: meta.year,
          rawText: text
        });
      }

      setBatchQueue(prepared);
      notify(`تم تجهيز ${prepared.length} كتاباً واستخراج بيانات أغلفةها تلقائياً.`);
    } catch {
      notify('حدث خطأ أثناء معالجة بعض الملفات في المجلد.');
    } finally {
      setIsImportingFile(false);
      setImportProgressText('');
      e.target.value = '';
    }
  }

  function handleSaveSingleBook(e) {
    e.preventDefault();
    if (!singleRawText.trim()) return;

    const meta = extractCoverMetadata(singleRawText, singleTitle);
    const finalTitle = (singleTitle || meta.title).trim();
    const { pages, chapters } = buildPagesAndChapters(singleRawText);

    const newBook = {
      id: `book_${Date.now()}`,
      categoryId: importBranchId,
      title: finalTitle,
      author: detectedMeta?.author || meta.author,
      edition: detectedMeta?.edition || meta.edition,
      publisher: detectedMeta?.publisher || meta.publisher,
      year: detectedMeta?.year || meta.year,
      chapters,
      pages
    };

    setData((prev) => ({ ...prev, books: [newBook, ...prev.books] }));
    setShowAddBookModal(false);
    setSingleTitle('');
    setSingleRawText('');
    setDetectedMeta(null);
    openBookInTab(newBook.id, 0);
    notify(
      `تمت إضافة "${newBook.title}" (${newBook.author} - ${newBook.edition}) إلى الفرع المختار.`
    );
  }

  function handleSaveBatchBooks() {
    if (batchQueue.length === 0) return;

    const createdBooks = batchQueue
      .filter((item) => item.rawText.trim().length > 0)
      .map((item, i) => {
        const { pages, chapters } = buildPagesAndChapters(item.rawText);
        return {
          id: `book_${Date.now()}_${i}`,
          categoryId: importBranchId,
          title: item.title,
          author: item.author,
          edition: item.edition,
          publisher: item.publisher,
          year: item.year,
          chapters,
          pages
        };
      });

    setData((prev) => ({
      ...prev,
      books: [...createdBooks, ...prev.books]
    }));

    const count = createdBooks.length;
    setBatchQueue([]);
    setShowAddBookModal(false);
    if (createdBooks[0]) {
      openBookInTab(createdBooks[0].id, 0);
    }
    notify(`تم إدراج ${count} كتاباً دفعة واحدة في الفرع القانوني المحدد.`);
  }

  function handleAddCategory(e) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const parent = newCatParentId || null;
    const cat = {
      id: `cat_${Date.now()}`,
      name: newCatName.trim(),
      parentId: parent
    };

    setData((prev) => ({ ...prev, categories: [...prev.categories, cat] }));
    if (parent) {
      setExpandedCats((prev) => ({ ...prev, [parent]: true }));
    }
    setNewCatName('');
    notify(
      parent
        ? `تمت إضافة الفرع "${cat.name}" تحت القسم الرئيسي.`
        : `تمت إضافة القسم الرئيسي "${cat.name}".`
    );
  }

  function toggleBookmark(bookId, bookTitle, pageIndex) {
    const exists = data.bookmarks.some((b) => b.bookId === bookId && b.pageIndex === pageIndex);
    if (exists) {
      setData((prev) => ({
        ...prev,
        bookmarks: prev.bookmarks.filter(
          (b) => !(b.bookId === bookId && b.pageIndex === pageIndex)
        )
      }));
      notify('تمت إزالة العلامة المرجعية.');
    } else {
      setData((prev) => ({
        ...prev,
        bookmarks: [
          {
            id: `bm_${Date.now()}`,
            bookId,
            bookTitle,
            pageIndex,
            date: new Date().toLocaleDateString('ar-EG')
          },
          ...prev.bookmarks
        ]
      }));
      notify(`تم حفظ علامة مرجعية في: ${bookTitle} - صفحة ${pageIndex + 1}`);
    }
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shamela-legal-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('تم تصدير قاعدة بيانات المكتبة بالكامل (JSON).');
  }

  function importBackup(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (parsed.categories && parsed.books) {
          setData(parsed);
          notify('تم استيراد قاعدة البيانات بنجاح!');
        }
      } catch {
        notify('ملف النسخة الاحتياطية غير صالح.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function getCategoryAndDescendants(catId) {
    if (catId === 'ALL') return null;
    const ids = new Set([catId]);
    let added = true;
    while (added) {
      added = false;
      data.categories.forEach((c) => {
        if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
          ids.add(c.id);
          added = true;
        }
      });
    }
    return ids;
  }

  const activeTab = openTabs.find((t) => t.tabId === activeTabId) || openTabs[0];
  const activeBook =
    activeTab?.type === 'book' ? data.books.find((b) => b.id === activeTab.bookId) : null;

  const allowedCategoryIds = getCategoryAndDescendants(selectedCategoryId);
  const filteredBooks = data.books.filter((b) => {
    const matchCat = !allowedCategoryIds || allowedCategoryIds.has(b.categoryId);
    const matchText =
      !bookFilterQuery.trim() ||
      b.title.includes(bookFilterQuery.trim()) ||
      b.author.includes(bookFilterQuery.trim());
    return matchCat && matchText;
  });

  const rootCategories = data.categories.filter((c) => !c.parentId);

  const readerColors = {
    paper: { bg: '#f8f3e6', text: '#231f1a', border: '#dfd5be' },
    white: { bg: '#ffffff', text: '#111827', border: '#d1d5db' },
    dark: { bg: '#161d29', text: '#e5e7eb', border: '#2b3648' }
  }[themeMode];

  return (
    <div
      dir="rtl"
      style={{
        fontFamily: '"Traditional Arabic", Tahoma, "Segoe UI", Arial, sans-serif',
        backgroundColor: '#e5e7eb',
        color: '#111827',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      <header
        style={{
          backgroundColor: '#17253b',
          color: '#f9fafb',
          padding: '0.5rem 0.9rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          borderBottom: '3px solid #8b6f3d'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <img
            src="./logo.png"
            alt="الشعار"
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '6px',
              backgroundColor: '#f8f3e6',
              padding: '2px',
              border: '1px solid #c5a872'
            }}
          />
          <div>
            <strong style={{ fontSize: '1.1rem', display: 'block', letterSpacing: '0.2px' }}>
              المكتبة القانونية الشاملة
            </strong>
            <span style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>
              منظومة الفهرسة والأبحاث والأحكام القضائية
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          <button onClick={() => setShowGlobalSearch(true)} style={toolbarBtnStyle('#1e40af')}>
            بحث شامل في الكتب
          </button>
          <button
            onClick={() => {
              setImportMode('single');
              setShowAddBookModal(true);
            }}
            style={toolbarBtnStyle('#1f513f')}
          >
            إضافة كتاب / مجلد كتب
          </button>
          {activeBook && (
            <button onClick={() => setShowCardModal(true)} style={toolbarBtnStyle('#374151')}>
              بطاقة الكتاب
            </button>
          )}
          <button onClick={exportBackup} style={toolbarBtnStyle('#2d3748')}>
            تصدير قاعدة البيانات
          </button>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json"
            onChange={importBackup}
            style={{ display: 'none' }}
          />
          <button
            onClick={() => backupInputRef.current?.click()}
            style={toolbarBtnStyle('#2d3748')}
          >
            استيراد نسخة
          </button>
        </div>
      </header>

      {toastMsg && (
        <div
          style={{
            backgroundColor: '#f5efe2',
            color: '#4a3719',
            padding: '0.42rem 1rem',
            fontSize: '0.9rem',
            borderBottom: '1px solid #c9b48a',
            textAlign: 'center',
            fontWeight: 'bold'
          }}
        >
          {toastMsg}
        </div>
      )}

      <div
        style={{
          backgroundColor: '#d1d5db',
          display: 'flex',
          alignItems: 'center',
          padding: '0.3rem 0.5rem 0',
          gap: '0.25rem',
          overflowX: 'auto',
          borderBottom: '1px solid #9ca3af'
        }}
      >
        {openTabs.map((tab) => {
          const isCurrent = tab.tabId === activeTabId;
          const tabBook =
            tab.type === 'book' ? data.books.find((b) => b.id === tab.bookId) : null;
          const label =
            tab.type === 'home' ? 'فهرس الأقسام والكتب' : tabBook?.title || 'كتاب';

          return (
            <div
              key={tab.tabId}
              onClick={() => setActiveTabId(tab.tabId)}
              style={{
                padding: '0.42rem 0.85rem',
                backgroundColor: isCurrent ? '#f8f3e6' : '#e5e7eb',
                color: isCurrent ? '#17253b' : '#4b5563',
                borderTopLeftRadius: '5px',
                borderTopRightRadius: '5px',
                border: '1px solid #9ca3af',
                borderBottom: isCurrent ? '2px solid #f8f3e6' : '1px solid #9ca3af',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.55rem',
                fontSize: '0.88rem',
                fontWeight: isCurrent ? 'bold' : 'normal',
                whiteSpace: 'nowrap'
              }}
            >
              <span>{label}</span>
              {tab.type !== 'home' && (
                <span
                  onClick={(e) => closeTab(e, tab.tabId)}
                  style={{
                    color: '#991b1b',
                    fontWeight: 'bold',
                    padding: '0 4px'
                  }}
                  title="إغلاق التبويب"
                >
                  ×
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div
        style={{
          flex: 1,
          display: 'grid',
          gridTemplateColumns: '330px 1fr',
          overflow: 'hidden'
        }}
      >
        <aside
          style={{
            backgroundColor: '#f3f4f6',
            borderLeft: '1px solid #9ca3af',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {activeTab.type === 'home' ? (
            <>
              <div
                style={{
                  padding: '0.7rem 0.8rem',
                  borderBottom: '1px solid #d1d5db',
                  backgroundColor: '#e5e7eb'
                }}
              >
                <strong style={{ fontSize: '0.96rem', color: '#17253b' }}>
                  الأقسام والفروع القانونية
                </strong>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem' }}>
                <div
                  onClick={() => setSelectedCategoryId('ALL')}
                  style={treeItemStyle(selectedCategoryId === 'ALL', 0)}
                >
                  <span>كافة الكتب والمراجع</span>
                  <span style={countBadgeStyle(selectedCategoryId === 'ALL')}>
                    {data.books.length}
                  </span>
                </div>

                {rootCategories.map((rootCat) => {
                  const children = data.categories.filter((c) => c.parentId === rootCat.id);
                  const hasChildren = children.length > 0;
                  const isExpanded = !!expandedCats[rootCat.id];
                  const branchIds = getCategoryAndDescendants(rootCat.id);
                  const totalInBranch = data.books.filter((b) =>
                    branchIds.has(b.categoryId)
                  ).length;

                  return (
                    <div key={rootCat.id}>
                      <div
                        onClick={() => {
                          setSelectedCategoryId(rootCat.id);
                          if (hasChildren && !isExpanded) {
                            setExpandedCats((prev) => ({ ...prev, [rootCat.id]: true }));
                          }
                        }}
                        style={treeItemStyle(selectedCategoryId === rootCat.id, 0)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          {hasChildren ? (
                            <span
                              onClick={(e) => toggleExpandCat(rootCat.id, e)}
                              style={{
                                fontSize: '0.75rem',
                                padding: '0 3px',
                                fontWeight: 'bold'
                              }}
                              title="طي أو فتح الفروع"
                            >
                              {isExpanded ? '▼' : '◀'}
                            </span>
                          ) : (
                            <span style={{ fontSize: '0.75rem', opacity: 0.5 }}>•</span>
                          )}
                          <span>{rootCat.name}</span>
                        </div>
                        <span style={countBadgeStyle(selectedCategoryId === rootCat.id)}>
                          {totalInBranch}
                        </span>
                      </div>

                      {hasChildren &&
                        isExpanded &&
                        children.map((subCat) => {
                          const subCount = data.books.filter(
                            (b) => b.categoryId === subCat.id
                          ).length;
                          return (
                            <div
                              key={subCat.id}
                              onClick={() => setSelectedCategoryId(subCat.id)}
                              style={treeItemStyle(selectedCategoryId === subCat.id, 1)}
                            >
                              <span>↳ {subCat.name}</span>
                              <span style={countBadgeStyle(selectedCategoryId === subCat.id)}>
                                {subCount}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  );
                })}

                {data.bookmarks.length > 0 && (
                  <div
                    style={{
                      marginTop: '1rem',
                      borderTop: '1px solid #d1d5db',
                      paddingTop: '0.6rem'
                    }}
                  >
                    <strong
                      style={{
                        fontSize: '0.86rem',
                        color: '#6b4f1d',
                        display: 'block',
                        marginBottom: '0.4rem'
                      }}
                    >
                      العلامات المرجعية:
                    </strong>
                    {data.bookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        onClick={() => openBookInTab(bm.bookId, bm.pageIndex)}
                        style={{
                          fontSize: '0.82rem',
                          padding: '0.35rem 0.55rem',
                          backgroundColor: '#f8f3e6',
                          border: '1px solid #d6c59d',
                          borderRadius: '4px',
                          marginBottom: '0.3rem',
                          cursor: 'pointer'
                        }}
                      >
                        {bm.bookTitle} — <strong>ص {bm.pageIndex + 1}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleAddCategory}
                style={{
                  padding: '0.6rem',
                  borderTop: '1px solid #d1d5db',
                  backgroundColor: '#e5e7eb',
                  display: 'grid',
                  gap: '0.35rem'
                }}
              >
                <select
                  value={newCatParentId}
                  onChange={(e) => setNewCatParentId(e.target.value)}
                  style={{
                    padding: '0.32rem 0.45rem',
                    borderRadius: '4px',
                    border: '1px solid #9ca3af',
                    fontSize: '0.82rem',
                    backgroundColor: '#ffffff'
                  }}
                >
                  <option value="">قسم رئيسي جديد (بدون قسم أب)</option>
                  {rootCategories.map((rc) => (
                    <option key={rc.id} value={rc.id}>
                      فرع تحت: {rc.name}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', gap: '0.35rem' }}>
                  <input
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="اسم القسم أو الفرع القانوني..."
                    style={{
                      flex: 1,
                      padding: '0.36rem 0.5rem',
                      borderRadius: '4px',
                      border: '1px solid #9ca3af',
                      fontSize: '0.84rem',
                      backgroundColor: '#ffffff'
                    }}
                  />
                  <button
                    type="submit"
                    style={{
                      padding: '0.36rem 0.65rem',
                      backgroundColor: '#17253b',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      fontSize: '0.84rem',
                      fontWeight: 'bold'
                    }}
                  >
                    إضافة
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              <div
                style={{
                  padding: '0.7rem 0.8rem',
                  borderBottom: '1px solid #d1d5db',
                  backgroundColor: '#e5e7eb'
                }}
              >
                <strong style={{ fontSize: '0.94rem', display: 'block', color: '#17253b' }}>
                  فهرس موضوعات الكتاب
                </strong>
                <span style={{ fontSize: '0.78rem', color: '#4b5563' }}>{activeBook?.title}</span>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem' }}>
                {activeBook?.chapters.map((ch) => (
                  <div
                    key={ch.id}
                    onClick={() =>
                      updateTabPage(activeTab.tabId, ch.pageIndex, activeBook.pages.length)
                    }
                    style={treeItemStyle(activeTab.currentPage === ch.pageIndex, 0)}
                  >
                    <span>{ch.title}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </aside>

        <main
          style={{
            backgroundColor: '#f8f3e6',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {activeTab.type === 'home' ? (
            <div style={{ padding: '1rem 1.2rem', overflowY: 'auto', flex: 1 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '1rem',
                  gap: '0.75rem',
                  borderBottom: '1px solid #d6c59d',
                  paddingBottom: '0.6rem'
                }}
              >
                <h2 style={{ margin: 0, fontSize: '1.18rem', color: '#17253b' }}>
                  الكتب والأحكام ({filteredBooks.length})
                </h2>
                <input
                  type="search"
                  value={bookFilterQuery}
                  onChange={(e) => setBookFilterQuery(e.target.value)}
                  placeholder="تصفية بالعنوان أو المؤلف..."
                  style={{
                    width: '270px',
                    padding: '0.45rem 0.75rem',
                    borderRadius: '5px',
                    border: '1px solid #9ca3af',
                    backgroundColor: '#ffffff'
                  }}
                />
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                  gap: '0.85rem'
                }}
              >
                {filteredBooks.map((book) => {
                  const catObj = data.categories.find((c) => c.id === book.categoryId);
                  const parentObj = catObj?.parentId
                    ? data.categories.find((p) => p.id === catObj.parentId)
                    : null;
                  const catLabel = parentObj
                    ? `${parentObj.name} ← ${catObj.name}`
                    : catObj?.name || 'عام';

                  return (
                    <div
                      key={book.id}
                      onClick={() => openBookInTab(book.id, 0)}
                      style={{
                        border: '1px solid #d1c3a3',
                        borderRadius: '6px',
                        padding: '0.9rem',
                        backgroundColor: '#fffdf7',
                        cursor: 'pointer'
                      }}
                    >
                      <div
                        style={{
                          fontSize: '0.78rem',
                          color: '#6b4f1d',
                          fontWeight: 'bold',
                          marginBottom: '0.3rem'
                        }}
                      >
                        {catLabel}
                      </div>
                      <div
                        style={{
                          fontWeight: 'bold',
                          fontSize: '1.03rem',
                          marginBottom: '0.35rem',
                          color: '#17253b'
                        }}
                      >
                        {book.title}
                      </div>
                      <div style={{ fontSize: '0.84rem', color: '#374151' }}>
                        المؤلف: {book.author} • {book.edition || ''} • {book.pages.length} ص
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : activeBook ? (
            <>
              <div
                style={{
                  backgroundColor: '#e5e7eb',
                  padding: '0.45rem 0.85rem',
                  borderBottom: '1px solid #9ca3af',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <button
                    onClick={() => updateTabPage(activeTab.tabId, 0, activeBook.pages.length)}
                    disabled={activeTab.currentPage === 0}
                    style={navBtnStyle}
                  >
                    الأولى
                  </button>
                  <button
                    onClick={() =>
                      updateTabPage(
                        activeTab.tabId,
                        activeTab.currentPage - 1,
                        activeBook.pages.length
                      )
                    }
                    disabled={activeTab.currentPage === 0}
                    style={navBtnStyle}
                  >
                    السابقة
                  </button>

                  <span style={{ padding: '0 0.6rem', fontSize: '0.9rem', fontWeight: 'bold' }}>
                    صفحة {activeTab.currentPage + 1} من {activeBook.pages.length}
                  </span>

                  <button
                    onClick={() =>
                      updateTabPage(
                        activeTab.tabId,
                        activeTab.currentPage + 1,
                        activeBook.pages.length
                      )
                    }
                    disabled={activeTab.currentPage >= activeBook.pages.length - 1}
                    style={navBtnStyle}
                  >
                    التالية
                  </button>
                  <button
                    onClick={() =>
                      updateTabPage(
                        activeTab.tabId,
                        activeBook.pages.length - 1,
                        activeBook.pages.length
                      )
                    }
                    disabled={activeTab.currentPage >= activeBook.pages.length - 1}
                    style={navBtnStyle}
                  >
                    الأخيرة
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <button
                    onClick={() =>
                      toggleBookmark(activeBook.id, activeBook.title, activeTab.currentPage)
                    }
                    style={{ ...navBtnStyle, backgroundColor: '#f5efe2', borderColor: '#8b6f3d' }}
                  >
                    علامة مرجعية
                  </button>
                  <button
                    onClick={() => setFontSize((f) => Math.max(14, f - 2))}
                    style={navBtnStyle}
                  >
                    A-
                  </button>
                  <button
                    onClick={() => setFontSize((f) => Math.min(32, f + 2))}
                    style={navBtnStyle}
                  >
                    A+
                  </button>
                  <select
                    value={themeMode}
                    onChange={(e) => setThemeMode(e.target.value)}
                    style={{
                      padding: '0.32rem',
                      borderRadius: '4px',
                      border: '1px solid #9ca3af',
                      fontSize: '0.84rem',
                      backgroundColor: '#ffffff'
                    }}
                  >
                    <option value="paper">ورق المكتبة الهادئ</option>
                    <option value="white">أبيض ناصع</option>
                    <option value="dark">وضع ليلي</option>
                  </select>
                </div>
              </div>

              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: '2rem 2.5rem',
                  backgroundColor: readerColors.bg,
                  color: readerColors.text,
                  fontSize: `${fontSize}px`,
                  lineHeight: 1.95,
                  whiteSpace: 'pre-wrap'
                }}
              >
                <div style={{ maxWidth: '880px', margin: '0 auto' }}>
                  {activeBook.pages[activeTab.currentPage]}
                </div>
              </div>
            </>
          ) : null}
        </main>
      </div>

      {showAddBookModal && (
        <div style={modalOverlayStyle}>
          <div
            style={{
              ...modalBoxStyle,
              width: '720px',
              maxHeight: '88vh',
              overflowY: 'auto'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid #d1d5db',
                paddingBottom: '0.6rem',
                marginBottom: '0.85rem'
              }}
            >
              <h3 style={{ margin: 0, color: '#17253b' }}>
                إضافة كتب إلى الفرع القانوني (استخراج تلقائي للغلاف)
              </h3>
              <button onClick={() => setShowAddBookModal(false)} style={closeBtnStyle}>
                إغلاق ×
              </button>
            </div>

            <div
              style={{
                backgroundColor: '#f3f4f6',
                padding: '0.75rem',
                borderRadius: '6px',
                border: '1px solid #d1d5db',
                marginBottom: '0.85rem'
              }}
            >
              <label
                style={{
                  display: 'block',
                  fontWeight: 'bold',
                  fontSize: '0.9rem',
                  marginBottom: '0.35rem',
                  color: '#17253b'
                }}
              >
                الفرع القانوني المستهدف:
              </label>
              <select
                value={importBranchId}
                onChange={(e) => setImportBranchId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.5rem',
                  borderRadius: '5px',
                  border: '1px solid #9ca3af',
                  fontSize: '0.92rem',
                  backgroundColor: '#ffffff'
                }}
              >
                {data.categories.map((cat) => {
                  const parent = cat.parentId
                    ? data.categories.find((p) => p.id === cat.parentId)
                    : null;
                  return (
                    <option key={cat.id} value={cat.id}>
                      {parent ? `${parent.name} — ${cat.name}` : cat.name}
                    </option>
                  );
                })}
              </select>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '0.5rem',
                marginBottom: '0.85rem'
              }}
            >
              <input
                ref={singleFileInputRef}
                type="file"
                accept=".docx,.pdf,.txt"
                onChange={(e) => {
                  setImportMode('single');
                  handleSingleFileSelect(e);
                }}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                disabled={isImportingFile}
                onClick={() => singleFileInputRef.current?.click()}
                style={actionBtnStyle('#17253b')}
              >
                اختيار كتاب واحد (Word / PDF / TXT)
              </button>

              <input
                ref={multiFilesInputRef}
                type="file"
                multiple
                accept=".docx,.pdf,.txt,.json"
                onChange={handleBatchFilesSelect}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                disabled={isImportingFile}
                onClick={() => multiFilesInputRef.current?.click()}
                style={actionBtnStyle('#1f513f')}
              >
                إضافة عدة كتب دفعة واحدة
              </button>

              <input
                ref={folderInputRef}
                type="file"
                multiple
                onChange={handleBatchFilesSelect}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                disabled={isImportingFile}
                onClick={() => folderInputRef.current?.click()}
                style={actionBtnStyle('#6b4f1d')}
              >
                إضافة مجلد كتب كامل (Folder)
              </button>
            </div>

            {isImportingFile && (
              <div
                style={{
                  padding: '0.6rem',
                  backgroundColor: '#f5efe2',
                  border: '1px solid #c9b48a',
                  borderRadius: '5px',
                  marginBottom: '0.85rem',
                  fontSize: '0.88rem',
                  fontWeight: 'bold',
                  color: '#4a3719'
                }}
              >
                {importProgressText || 'جاري قراءة الملفات واستخراج بيانات الغلاف...'}
              </div>
            )}

            {importMode === 'batch' && batchQueue.length > 0 ? (
              <div>
                <div style={{ fontSize: '0.9rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>
                  الكتب المستخرجة من الغلاف ({batchQueue.length}):
                </div>
                <div
                  style={{
                    maxHeight: '240px',
                    overflowY: 'auto',
                    border: '1px solid #d1d5db',
                    borderRadius: '5px',
                    marginBottom: '0.85rem',
                    backgroundColor: '#ffffff'
                  }}
                >
                  {batchQueue.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        padding: '0.5rem 0.7rem',
                        borderBottom: '1px solid #e5e7eb',
                        fontSize: '0.86rem'
                      }}
                    >
                      <strong>{item.title}</strong> — المؤلف: {item.author} — الطبعة:{' '}
                      {item.edition}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleSaveBatchBooks}
                  style={{
                    width: '100%',
                    padding: '0.65rem',
                    backgroundColor: '#17253b',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '5px',
                    fontWeight: 'bold',
                    cursor: 'pointer'
                  }}
                >
                  اعتماد وإدراج جميع الكتب ({batchQueue.length}) في الفرع المختار
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveSingleBook} style={{ display: 'grid', gap: '0.6rem' }}>
                {detectedMeta && (
                  <div
                    style={{
                      backgroundColor: '#f8f3e6',
                      border: '1px solid #d6c59d',
                      borderRadius: '5px',
                      padding: '0.55rem 0.75rem',
                      fontSize: '0.85rem',
                      color: '#231f1a'
                    }}
                  >
                    <strong>البيانات المستخرجة من الغلاف:</strong> المؤلف: {detectedMeta.author} |
                    الطبعة: {detectedMeta.edition} | الناشر: {detectedMeta.publisher} (
                    {detectedMeta.year})
                  </div>
                )}

                <input
                  type="text"
                  required
                  value={singleTitle}
                  onChange={(e) => setSingleTitle(e.target.value)}
                  placeholder="عنوان الكتاب (يُستخرج تلقائياً من الغلاف أو اسم الملف)"
                  style={{
                    padding: '0.5rem',
                    borderRadius: '5px',
                    border: '1px solid #9ca3af',
                    backgroundColor: '#ffffff'
                  }}
                />

                <textarea
                  rows={7}
                  required
                  value={singleRawText}
                  onChange={(e) => setSingleRawText(e.target.value)}
                  placeholder="نص الكتاب (يُملأ تلقائياً عند اختيار الملف، أو الصق النص هنا ليتعرف على العنوان والمؤلف والطبعة من الغلاف)..."
                  style={{
                    padding: '0.5rem',
                    borderRadius: '5px',
                    border: '1px solid #9ca3af',
                    backgroundColor: '#ffffff',
                    resize: 'vertical'
                  }}
                />

                <button
                  type="submit"
                  style={{
                    padding: '0.62rem',
                    backgroundColor: '#17253b',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '5px',
                    fontWeight: 'bold',
                    cursor: 'pointer'
                  }}
                >
                  حفظ الكتاب في الفرع المختار
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {showGlobalSearch && (
        <div style={modalOverlayStyle}>
          <div
            style={{
              ...modalBoxStyle,
              width: '820px',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid #d1d5db',
                paddingBottom: '0.6rem',
                marginBottom: '0.8rem'
              }}
            >
              <h3 style={{ margin: 0, color: '#17253b' }}>البحث الشامل في الكتب والأحكام</h3>
              <button onClick={() => setShowGlobalSearch(false)} style={closeBtnStyle}>
                إغلاق ×
              </button>
            </div>

            <form
              onSubmit={runGlobalSearch}
              style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.85rem' }}
            >
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="أدخل كلمة أو عبارة للبحث في كافة الصفحات..."
                autoFocus
                style={{
                  flex: 1,
                  padding: '0.52rem 0.75rem',
                  borderRadius: '5px',
                  border: '1px solid #9ca3af',
                  fontSize: '0.94rem',
                  backgroundColor: '#ffffff'
                }}
              />
              <select
                value={searchScope}
                onChange={(e) => setSearchScope(e.target.value)}
                style={{
                  padding: '0.52rem',
                  borderRadius: '5px',
                  border: '1px solid #9ca3af',
                  backgroundColor: '#ffffff'
                }}
              >
                <option value="ALL">جميع الكتب ({data.books.length})</option>
                {data.books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                style={{
                  padding: '0.52rem 1.2rem',
                  backgroundColor: '#17253b',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '5px',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
              >
                بحث
              </button>
            </form>

            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                border: '1px solid #d1d5db',
                borderRadius: '5px',
                backgroundColor: '#ffffff'
              }}
            >
              {searchResults.length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#4b5563' }}>
                  أدخل عبارة البحث واضغط "بحث" لعرض النتائج مرتبة بالكتاب ورقم الصفحة.
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
                  <thead>
                    <tr
                      style={{
                        backgroundColor: '#e5e7eb',
                        borderBottom: '1px solid #9ca3af',
                        textAlign: 'right'
                      }}
                    >
                      <th style={{ padding: '0.5rem' }}>المقتطف</th>
                      <th style={{ padding: '0.5rem', width: '220px' }}>الكتاب</th>
                      <th style={{ padding: '0.5rem', width: '75px' }}>الصفحة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {searchResults.map((res) => (
                      <tr
                        key={res.id}
                        onClick={() => {
                          openBookInTab(res.bookId, res.pageIndex);
                          setShowGlobalSearch(false);
                        }}
                        style={{ borderBottom: '1px solid #e5e7eb', cursor: 'pointer' }}
                      >
                        <td style={{ padding: '0.55rem' }}>{res.snippet}</td>
                        <td style={{ padding: '0.55rem', fontWeight: 'bold', color: '#17253b' }}>
                          {res.bookTitle}
                        </td>
                        <td style={{ padding: '0.55rem', textAlign: 'center' }}>{res.pageNumber}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {showCardModal && activeBook && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalBoxStyle, width: '490px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid #d1d5db',
                paddingBottom: '0.5rem',
                marginBottom: '0.8rem'
              }}
            >
              <h3 style={{ margin: 0, color: '#17253b' }}>بطاقة الكتاب</h3>
              <button onClick={() => setShowCardModal(false)} style={closeBtnStyle}>
                إغلاق ×
              </button>
            </div>
            <div style={{ lineHeight: 2, fontSize: '0.96rem' }}>
              <div>
                <strong>عنوان الكتاب:</strong> {activeBook.title}
              </div>
              <div>
                <strong>المؤلف:</strong> {activeBook.author}
              </div>
              <div>
                <strong>الطبعة:</strong> {activeBook.edition || 'غير مذكورة'}
              </div>
              <div>
                <strong>الناشر:</strong> {activeBook.publisher}
              </div>
              <div>
                <strong>سنة الإصدار:</strong> {activeBook.year}
              </div>
              <div>
                <strong>عدد الصفحات:</strong> {activeBook.pages.length} صفحة
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function toolbarBtnStyle(bg) {
  return {
    backgroundColor: bg,
    color: '#ffffff',
    border: '1px solid rgba(255,255,255,0.2)',
    padding: '0.4rem 0.72rem',
    borderRadius: '5px',
    cursor: 'pointer',
    fontSize: '0.84rem',
    fontWeight: 'bold'
  };
}

function actionBtnStyle(bg) {
  return {
    backgroundColor: bg,
    color: '#ffffff',
    border: 'none',
    padding: '0.45rem 0.8rem',
    borderRadius: '5px',
    cursor: 'pointer',
    fontSize: '0.85rem',
    fontWeight: 'bold'
  };
}

function treeItemStyle(active, depth) {
  return {
    padding: '0.45rem 0.6rem',
    paddingRight: depth > 0 ? '1.45rem' : '0.6rem',
    borderRadius: '5px',
    marginBottom: '0.25rem',
    cursor: 'pointer',
    fontSize: depth > 0 ? '0.84rem' : '0.88rem',
    backgroundColor: active ? '#17253b' : depth > 0 ? '#ffffff' : 'transparent',
    color: active ? '#ffffff' : '#111827',
    fontWeight: active ? 'bold' : depth === 0 ? 'bold' : 'normal',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    border: depth > 0 && !active ? '1px solid #e5e7eb' : 'none'
  };
}

function countBadgeStyle(active) {
  return {
    fontSize: '0.75rem',
    padding: '0.08rem 0.42rem',
    borderRadius: '999px',
    backgroundColor: active ? '#8b6f3d' : '#e5e7eb',
    color: active ? '#ffffff' : '#374151',
    fontWeight: 'bold'
  };
}

const navBtnStyle = {
  padding: '0.32rem 0.65rem',
  backgroundColor: '#ffffff',
  border: '1px solid #9ca3af',
  borderRadius: '4px',
  cursor: 'pointer',
  fontSize: '0.84rem',
  fontWeight: 'bold',
  color: '#17253b'
};

const modalOverlayStyle = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(17, 24, 39, 0.6)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  padding: '1rem'
};

const modalBoxStyle = {
  backgroundColor: '#f8f3e6',
  borderRadius: '8px',
  padding: '1.1rem',
  border: '1px solid #c5a872',
  boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)'
};

const closeBtnStyle = {
  backgroundColor: '#fee2e2',
  color: '#991b1b',
  border: '1px solid #fca5a5',
  borderRadius: '4px',
  padding: '0.25rem 0.6rem',
  cursor: 'pointer',
  fontWeight: 'bold'
};

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ShamelaLegalApp />
  </React.StrictMode>
);