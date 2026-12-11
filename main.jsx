import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import * as mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import Tesseract from 'tesseract.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;

const STORAGE_KEY = 'talaat_shamela_legal_v2';

const INITIAL_LIBRARY = {
  categories: [
    { id: 'cat_civil', name: 'القانون المدني ومبادئه' },
    { id: 'cat_criminal', name: 'القانون الجنائي والإجراءات' },
    { id: 'cat_cassation_civil', name: 'أحكام النقض - الدائرة المدنية' },
    { id: 'cat_cassation_crim', name: 'أحكام النقض - الدائرة الجنائية' },
    { id: 'cat_admin', name: 'القضاء الإداري ومجلس الدولة' }
  ],
  books: [
    {
      id: 'book_1',
      categoryId: 'cat_civil',
      title: 'الوسيط في شرح القانون المدني (مختارات)',
      author: 'د. عبد الرزاق السنهوري',
      publisher: 'دار النهضة العربية',
      year: '1981',
      chapters: [
        { id: 'ch_1_1', title: 'الباب الأول: مصادر الالتزام - العقد', pageIndex: 0 },
        { id: 'ch_1_2', title: 'الفصل الثاني: أركان العقد والتراضي', pageIndex: 1 },
        { id: 'ch_1_3', title: 'الباب الثاني: المسؤولية التقصيرية', pageIndex: 2 }
      ],
      pages: [
        'الجزء الأول - مصادر الالتزام:\nالعقد هو توافق إرادتين على إحداث أثر قانوني، سواء كان هذا الأثر هو إنشاء التزام أو نقله أو تعديله أو إنهائه.\n\nالأصل في العقود الرضائية، فلا يشترط لانعقاد العقد شكل خاص إلا إذا نص القانون على ذلك صراحة كما في الهبة والرهن الرسمي.',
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
      year: '2023',
      chapters: [
        { id: 'ch_2_1', title: 'الطعن 142 لسنة 85 ق - بطلان التصرفات', pageIndex: 0 },
        { id: 'ch_2_2', title: 'الطعن 3091 لسنة 88 ق - حجية الأمر المقضي', pageIndex: 1 }
      ],
      pages: [
        'الطعن رقم 142 لسنة 85 قضائية - جلسة 14 / 3 / 2018:\nالمبدأ: البطلان المطلق يتعلق بالنظام العام، وللمحكمة أن تقضي به من تلقاء نفسها، ولكل ذي مصلحة أن يتمسك به في أية حالة كانت عليها الدعوى ولو لأول مرة أمام محكمة النقض متى كانت عناصره مطروحة على محكمة الموضوع.',
        'الطعن رقم 3091 لسنة 88 قضائية - جلسة 22 / 11 / 2020:\nالمبدأ: الأحكام الحائزة لقوة الأمر المقضي تكون حجة فيما فصلت فيه من الحقوق، ولا يجوز قبول دليل ينقض هذه الحجية متى اتحد الخصوم والمحل والسبب في الدعويين.'
      ]
    }
  ],
  bookmarks: []
};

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
  const [bookFilterQuery, setBookFilterQuery] = useState('');
  const [fontSize, setFontSize] = useState(18);
  const [themeMode, setThemeMode] = useState('paper');
  const [showCardModal, setShowCardModal] = useState(false);

  const [showGlobalSearch, setShowGlobalSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchScope, setSearchScope] = useState('ALL');
  const [searchResults, setSearchResults] = useState([]);

  const [showAddBookModal, setShowAddBookModal] = useState(false);
  const [newBookTitle, setNewBookTitle] = useState('');
  const [newBookAuthor, setNewBookAuthor] = useState('');
  const [newBookCategory, setNewBookCategory] = useState('cat_civil');
  const [newBookRawText, setNewBookRawText] = useState('');
  const [isImportingFile, setIsImportingFile] = useState(false);
  const [importProgressText, setImportProgressText] = useState('');

  const [newCatName, setNewCatName] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const backupInputRef = useRef(null);
  const docFileInputRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      notify('تنبيه: مساحة التخزين المحلية ممتلئة، يُنصح بتصدير نسخة احتياطية.');
    }
  }, [data]);

  function notify(msg) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 4000);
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

  async function handleDocumentImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsImportingFile(true);
    setImportProgressText('جاري قراءة الملف...');

    try {
      let extractedText = '';
      const fileName = file.name.toLowerCase();

      if (fileName.endsWith('.docx')) {
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        extractedText = result.value;
      } else if (fileName.endsWith('.pdf')) {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const pagesText = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          setImportProgressText(`فحص صفحة ${i} من ${pdf.numPages}...`);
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
        extractedText = pagesText.join('\n---PAGE_BREAK---\n');
      } else {
        extractedText = await file.text();
      }

      if (!newBookTitle) {
        setNewBookTitle(file.name.replace(/\.[^/.]+$/, ''));
      }
      setNewBookRawText(extractedText);
      notify('تم استخراج النص من الملف بنجاح! راجعه ثم اضغط حفظ الكتاب.');
    } catch {
      notify('حدث خطأ أثناء قراءة الملف. تأكد أنه ملف Word (.docx) أو PDF أو TXT.');
    } finally {
      setIsImportingFile(false);
      setImportProgressText('');
      e.target.value = '';
    }
  }

  function handleCreateBook(e) {
    e.preventDefault();
