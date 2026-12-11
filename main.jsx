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
    if (!newBookTitle.trim() || !newBookRawText.trim()) return;

    let pages = [];
    if (newBookRawText.includes('---PAGE_BREAK---')) {
      pages = newBookRawText
        .split('---PAGE_BREAK---')
        .map((p) => p.trim())
        .filter(Boolean);
    } else {
      const chunkSize = 1400;
      for (let i = 0; i < newBookRawText.length; i += chunkSize) {
        pages.push(newBookRawText.slice(i, i + chunkSize).trim());
      }
    }

    if (pages.length === 0) pages = [newBookRawText.trim()];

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
          l.startsWith('المادة') ||
          l.startsWith('الطعن') ||
          l.startsWith('مبدأ') ||
          (l.length > 5 && l.length < 65)
      );
      if (heading) {
        chapters.push({
          id: `ch_${Date.now()}_${idx}`,
          title: `${heading} (ص ${idx + 1})`,
          pageIndex: idx
        });
      }
    });

    if (chapters.length === 0) {
      chapters.push({ id: `ch_${Date.now()}_0`, title: 'بداية الكتاب / المرجع', pageIndex: 0 });
    }

    const newBook = {
      id: `book_${Date.now()}`,
      categoryId: newBookCategory,
      title: newBookTitle.trim(),
      author: newBookAuthor.trim() || 'غير محدد',
      publisher: 'إدخال محلي',
      year: new Date().getFullYear().toString(),
      chapters,
      pages
    };

    setData((prev) => ({
      ...prev,
      books: [newBook, ...prev.books]
    }));

    setShowAddBookModal(false);
    setNewBookTitle('');
    setNewBookAuthor('');
    setNewBookRawText('');
    openBookInTab(newBook.id, 0);
    notify(`تم إدراج "${newBook.title}" في المكتبة (${pages.length} صفحة).`);
  }

  function handleAddCategory(e) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const cat = { id: `cat_${Date.now()}`, name: newCatName.trim() };
    setData((prev) => ({ ...prev, categories: [...prev.categories, cat] }));
    setNewCatName('');
    notify(`تمت إضافة القسم: ${cat.name}`);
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

  const activeTab = openTabs.find((t) => t.tabId === activeTabId) || openTabs[0];
  const activeBook =
    activeTab?.type === 'book' ? data.books.find((b) => b.id === activeTab.bookId) : null;

  const filteredBooks = data.books.filter((b) => {
    const matchCat = selectedCategoryId === 'ALL' || b.categoryId === selectedCategoryId;
    const matchText =
      !bookFilterQuery.trim() ||
      b.title.includes(bookFilterQuery.trim()) ||
      b.author.includes(bookFilterQuery.trim());
    return matchCat && matchText;
  });

  const readerColors = {
    paper: { bg: '#fbf6e9', text: '#2b2113', border: '#e2d5b5' },
    white: { bg: '#ffffff', text: '#0f172a', border: '#cbd5e1' },
    dark: { bg: '#1e293b', text: '#f1f5f9', border: '#334155' }
  }[themeMode];

  return (
    <div
      dir="rtl"
      style={{
        fontFamily: 'Tahoma, "Segoe UI", Arial, sans-serif',
        backgroundColor: '#e2e8f0',
        color: '#0f172a',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      <header
        style={{
          backgroundColor: '#1e293b',
          color: '#ffffff',
          padding: '0.45rem 0.85rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          borderBottom: '2px solid #0f172a'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <img
            src="./logo.png"
            alt="الشعار"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '6px',
              backgroundColor: '#fff',
              padding: '2px'
            }}
          />
          <div>
            <strong style={{ fontSize: '1.05rem', display: 'block' }}>
              المكتبة القانونية الشاملة
            </strong>
            <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
              إصدار البحث والفهرسة المتكامل
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
          <button onClick={() => setShowGlobalSearch(true)} style={toolbarBtnStyle('#2563eb')}>
            🔍 بحث شامل في الكتب
          </button>
          <button onClick={() => setShowAddBookModal(true)} style={toolbarBtnStyle('#059669')}>
            📥 استيراد كتاب (Word / PDF / نص)
          </button>
          {activeBook && (
            <button onClick={() => setShowCardModal(true)} style={toolbarBtnStyle('#475569')}>
              🪪 بطاقة الكتاب
            </button>
          )}
          <button onClick={exportBackup} style={toolbarBtnStyle('#334155')}>
            💾 تصدير قاعدة البيانات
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
            style={toolbarBtnStyle('#334155')}
          >
            📂 استيراد نسخة
          </button>
        </div>
      </header>

      {toastMsg && (
        <div
          style={{
            backgroundColor: '#fef3c7',
            color: '#92400e',
            padding: '0.4rem 1rem',
            fontSize: '0.88rem',
            borderBottom: '1px solid #f59e0b',
            textAlign: 'center',
            fontWeight: 'bold'
          }}
        >
          {toastMsg}
        </div>
      )}

      <div
        style={{
          backgroundColor: '#cbd5e1',
          display: 'flex',
          alignItems: 'center',
          padding: '0.3rem 0.5rem 0',
          gap: '0.25rem',
          overflowX: 'auto',
          borderBottom: '1px solid #94a3b8'
        }}
      >
        {openTabs.map((tab) => {
          const isCurrent = tab.tabId === activeTabId;
          const tabBook =
            tab.type === 'book' ? data.books.find((b) => b.id === tab.bookId) : null;
          const label =
            tab.type === 'home' ? '📚 شاشة الكتب والأقسام' : `📖 ${tabBook?.title || 'كتاب'}`;

          return (
            <div
              key={tab.tabId}
              onClick={() => setActiveTabId(tab.tabId)}
              style={{
                padding: '0.4rem 0.85rem',
                backgroundColor: isCurrent ? '#ffffff' : '#e2e8f0',
                color: isCurrent ? '#0f172a' : '#475569',
                borderTopLeftRadius: '6px',
                borderTopRightRadius: '6px',
                border: '1px solid #94a3b8',
                borderBottom: isCurrent ? '2px solid #ffffff' : '1px solid #94a3b8',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                fontSize: '0.85rem',
                fontWeight: isCurrent ? 'bold' : 'normal',
                whiteSpace: 'nowrap'
              }}
            >
              <span>{label}</span>
              {tab.type !== 'home' && (
                <span
                  onClick={(e) => closeTab(e, tab.tabId)}
                  style={{
                    color: '#ef4444',
                    fontWeight: 'bold',
                    padding: '0 4px',
                    borderRadius: '4px'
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
          gridTemplateColumns: '310px 1fr',
          overflow: 'hidden'
        }}
      >
        <aside
          style={{
            backgroundColor: '#f8fafc',
            borderLeft: '1px solid #94a3b8',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {activeTab.type === 'home' ? (
            <>
              <div
                style={{
                  padding: '0.75rem',
                  borderBottom: '1px solid #cbd5e1',
                  backgroundColor: '#f1f5f9'
                }}
              >
                <strong style={{ fontSize: '0.95rem' }}>🗂️ شجرة الأقسام والتصنيفات</strong>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem' }}>
                <div
                  onClick={() => setSelectedCategoryId('ALL')}
                  style={treeItemStyle(selectedCategoryId === 'ALL')}
                >
                  📁 كافة الكتب والمراجع ({data.books.length})
                </div>
                {data.categories.map((cat) => {
                  const count = data.books.filter((b) => b.categoryId === cat.id).length;
                  return (
                    <div
                      key={cat.id}
                      onClick={() => setSelectedCategoryId(cat.id)}
                      style={treeItemStyle(selectedCategoryId === cat.id)}
                    >
                      📂 {cat.name} ({count})
                    </div>
                  );
                })}

                {data.bookmarks.length > 0 && (
                  <div
                    style={{
                      marginTop: '1rem',
                      borderTop: '1px solid #cbd5e1',
                      paddingTop: '0.6rem'
                    }}
                  >
                    <strong
                      style={{
                        fontSize: '0.85rem',
                        color: '#b45309',
                        display: 'block',
                        marginBottom: '0.4rem'
                      }}
                    >
                      🔖 العلامات المرجعية المحفوظة:
                    </strong>
                    {data.bookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        onClick={() => openBookInTab(bm.bookId, bm.pageIndex)}
                        style={{
                          fontSize: '0.8rem',
                          padding: '0.35rem 0.5rem',
                          backgroundColor: '#fffbeb',
                          border: '1px solid #fde68a',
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
                  borderTop: '1px solid #cbd5e1',
                  display: 'flex',
                  gap: '0.3rem'
                }}
              >
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="اسم قسم قانوني جديد..."
                  style={{
                    flex: 1,
                    padding: '0.35rem 0.5rem',
                    borderRadius: '4px',
                    border: '1px solid #94a3b8',
                    fontSize: '0.82rem'
                  }}
                />
                <button
                  type="submit"
                  style={{
                    padding: '0.35rem 0.6rem',
                    backgroundColor: '#1e293b',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '4px',
                    cursor: 'pointer',
                    fontSize: '0.82rem'
                  }}
                >
                  + قسم
                </button>
              </form>
            </>
          ) : (
            <>
              <div
                style={{
                  padding: '0.75rem',
                  borderBottom: '1px solid #cbd5e1',
                  backgroundColor: '#f1f5f9'
                }}
              >
                <strong style={{ fontSize: '0.92rem', display: 'block' }}>
                  📑 فهرس موضوعات الكتاب
                </strong>
                <span style={{ fontSize: '0.78rem', color: '#475569' }}>{activeBook?.title}</span>
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem' }}>
                {activeBook?.chapters.map((ch) => (
                  <div
                    key={ch.id}
                    onClick={() =>
                      updateTabPage(activeTab.tabId, ch.pageIndex, activeBook.pages.length)
                    }
                    style={treeItemStyle(activeTab.currentPage === ch.pageIndex)}
                  >
                    📄 {ch.title}
                  </div>
                ))}
              </div>
            </>
          )}
        </aside>

        <main
          style={{
            backgroundColor: '#ffffff',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {activeTab.type === 'home' ? (
            <div style={{ padding: '1rem', overflowY: 'auto', flex: 1 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '1rem',
                  gap: '0.75rem'
                }}
              >
                <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
                  قائمة الكتب والأحكام ({filteredBooks.length})
                </h2>
                <input
                  type="search"
                  value={bookFilterQuery}
                  onChange={(e) => setBookFilterQuery(e.target.value)}
                  placeholder="تصفية الكتب بالعنوان أو المؤلف..."
                  style={{
                    width: '280px',
                    padding: '0.45rem 0.75rem',
                    borderRadius: '6px',
                    border: '1px solid #94a3b8'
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
                  const catName =
                    data.categories.find((c) => c.id === book.categoryId)?.name || 'عام';
                  return (
                    <div
                      key={book.id}
                      onClick={() => openBookInTab(book.id, 0)}
                      style={{
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        padding: '0.9rem',
                        backgroundColor: '#f8fafc',
                        cursor: 'pointer'
                      }}
                    >
                      <div
                        style={{
                          fontSize: '0.75rem',
                          color: '#2563eb',
                          fontWeight: 'bold',
                          marginBottom: '0.25rem'
                        }}
                      >
                        {catName}
                      </div>
                      <div
                        style={{
                          fontWeight: 'bold',
                          fontSize: '1rem',
                          marginBottom: '0.35rem',
                          color: '#0f172a'
                        }}
                      >
                        📕 {book.title}
                      </div>
                      <div style={{ fontSize: '0.82rem', color: '#475569' }}>
                        المؤلف/الجهة: {book.author} • عدد الصفحات: {book.pages.length}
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
                  backgroundColor: '#f1f5f9',
                  padding: '0.45rem 0.85rem',
                  borderBottom: '1px solid #cbd5e1',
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
                    title="الصفحة الأولى"
                  >
                    ⏮️ الأولى
                  </button>
                  <button
                    onClick={() =>
                      updateTabPage(activeTab.tabId, activeTab.currentPage - 1, activeBook.pages.length)
                    }
                    disabled={activeTab.currentPage === 0}
                    style={navBtnStyle}
                  >
                    ◀️ السابقة
                  </button>

                  <span style={{ padding: '0 0.6rem', fontSize: '0.88rem', fontWeight: 'bold' }}>
                    صفحة {activeTab.currentPage + 1} من {activeBook.pages.length}
                  </span>

                  <button
                    onClick={() =>
                      updateTabPage(activeTab.tabId, activeTab.currentPage + 1, activeBook.pages.length)
                    }
                    disabled={activeTab.currentPage >= activeBook.pages.length - 1}
                    style={navBtnStyle}
                  >
                    التالية ▶️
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
                    title="الصفحة الأخيرة"
                  >
                    الأخيرة ⏭️
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <button
                    onClick={() =>
                      toggleBookmark(activeBook.id, activeBook.title, activeTab.currentPage)
                    }
                    style={{ ...navBtnStyle, backgroundColor: '#fef3c7', borderColor: '#f59e0b' }}
                  >
                    🔖 علامة مرجعية
                  </button>
                  <button
                    onClick={() => setFontSize((f) => Math.max(14, f - 2))}
                    style={navBtnStyle}
                  >
                    A-
                  </button>
                  <button
                    onClick={() => setFontSize((f) => Math.min(30, f + 2))}
                    style={navBtnStyle}
                  >
                    A+
                  </button>
                  <select
                    value={themeMode}
                    onChange={(e) => setThemeMode(e.target.value)}
                    style={{
                      padding: '0.3rem',
                      borderRadius: '4px',
                      border: '1px solid #94a3b8',
                      fontSize: '0.82rem'
                    }}
                  >
                    <option value="paper">خلفية ورقية (الشاملة)</option>
                    <option value="white">خلفية بيضاء</option>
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
                borderBottom: '1px solid #cbd5e1',
                paddingBottom: '0.6rem',
                marginBottom: '0.8rem'
              }}
            >
              <h3 style={{ margin: 0 }}>🔍 محرك البحث الشامل في نصوص الكتب والأحكام</h3>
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
                placeholder="اكتب الكلمة أو العبارة القانونية للبحث في كافة الصفحات..."
                autoFocus
                style={{
                  flex: 1,
                  padding: '0.55rem 0.75rem',
                  borderRadius: '6px',
                  border: '1px solid #64748b',
                  fontSize: '0.95rem'
                }}
              />
              <select
                value={searchScope}
                onChange={(e) => setSearchScope(e.target.value)}
                style={{ padding: '0.55rem', borderRadius: '6px', border: '1px solid #64748b' }}
              >
                <option value="ALL">بحث في جميع الكتب ({data.books.length})</option>
                {data.books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                style={{
                  padding: '0.55rem 1.2rem',
                  backgroundColor: '#2563eb',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '6px',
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
                border: '1px solid #cbd5e1',
                borderRadius: '6px'
              }}
            >
              {searchResults.length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
                  أدخل عبارة البحث واضغط "بحث" لعرض النتائج مرتبة بالكتاب ورقم الصفحة.
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
                  <thead>
                    <tr
                      style={{
                        backgroundColor: '#f1f5f9',
                        borderBottom: '1px solid #cbd5e1',
                        textAlign: 'right'
                      }}
                    >
                      <th style={{ padding: '0.5rem' }}>النتيجة والمقتطف</th>
                      <th style={{ padding: '0.5rem', width: '210px' }}>الكتاب / المرجع</th>
                      <th style={{ padding: '0.5rem', width: '70px' }}>الصفحة</th>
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
                        style={{ borderBottom: '1px solid #e2e8f0', cursor: 'pointer' }}
                      >
                        <td style={{ padding: '0.55rem', color: '#1e293b' }}>{res.snippet}</td>
                        <td style={{ padding: '0.55rem', fontWeight: 'bold', color: '#2563eb' }}>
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

      {showAddBookModal && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalBoxStyle, width: '650px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid #cbd5e1',
                paddingBottom: '0.6rem',
                marginBottom: '0.8rem'
              }}
            >
              <h3 style={{ margin: 0 }}>📥 استيراد كتاب أو حكم (Word / PDF / نص)</h3>
              <button onClick={() => setShowAddBookModal(false)} style={closeBtnStyle}>
                إغلاق ×
              </button>
            </div>

            <div
              style={{
                marginBottom: '0.8rem',
                padding: '0.7rem',
                backgroundColor: '#f0fdf4',
                border: '1px dashed #16a34a',
                borderRadius: '6px'
              }}
            >
              <input
                ref={docFileInputRef}
                type="file"
                accept=".docx,.pdf,.txt"
                onChange={handleDocumentImport}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                onClick={() => docFileInputRef.current?.click()}
                disabled={isImportingFile}
                style={{
                  padding: '0.45rem 0.9rem',
                  backgroundColor: '#16a34a',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
              >
                {isImportingFile
                  ? importProgressText || 'جاري استخراج النص...'
                  : '📄 اختر ملف Word (.docx) أو PDF (نصي أو مصور) أو TXT'}
              </button>
              <span style={{ fontSize: '0.8rem', color: '#166534', marginRight: '0.6rem' }}>
                يستخرج النصوص مباشرة أو يشغّل OCR العربي للصفحات المصورة تلقائياً
              </span>
            </div>

            <form onSubmit={handleCreateBook} style={{ display: 'grid', gap: '0.6rem' }}>
              <input
                type="text"
                required
                value={newBookTitle}
                onChange={(e) => setNewBookTitle(e.target.value)}
                placeholder="عنوان الكتاب أو مجموعة الأحكام"
                style={{ padding: '0.5rem', borderRadius: '6px', border: '1px solid #94a3b8' }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <input
                  type="text"
                  value={newBookAuthor}
                  onChange={(e) => setNewBookAuthor(e.target.value)}
                  placeholder="اسم المؤلف أو المحكمة"
                  style={{ padding: '0.5rem', borderRadius: '6px', border: '1px solid #94a3b8' }}
                />
                <select
                  value={newBookCategory}
                  onChange={(e) => setNewBookCategory(e.target.value)}
                  style={{ padding: '0.5rem', borderRadius: '6px', border: '1px solid #94a3b8' }}
                >
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={8}
                required
                value={newBookRawText}
                onChange={(e) => setNewBookRawText(e.target.value)}
                placeholder="محتوى الكتاب أو الحكم (يُملأ تلقائياً عند اختيار ملف Word أو PDF، أو يمكنك اللصق هنا مباشرة)..."
                style={{
                  padding: '0.5rem',
                  borderRadius: '6px',
                  border: '1px solid #94a3b8',
                  resize: 'vertical'
                }}
              />
              <button
                type="submit"
                style={{
                  padding: '0.6rem',
                  backgroundColor: '#1e293b',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontWeight: 'bold'
                }}
              >
                حفظ وفهرسة الكتاب في المكتبة
              </button>
            </form>
          </div>
        </div>
      )}

      {showCardModal && activeBook && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalBoxStyle, width: '480px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid #cbd5e1',
                paddingBottom: '0.5rem',
                marginBottom: '0.8rem'
              }}
            >
              <h3 style={{ margin: 0 }}>🪪 بطاقة الكتاب</h3>
              <button onClick={() => setShowCardModal(false)} style={closeBtnStyle}>
                إغلاق ×
              </button>
            </div>
            <div style={{ lineHeight: 2, fontSize: '0.95rem' }}>
              <div>
                <strong>عنوان الكتاب:</strong> {activeBook.title}
              </div>
              <div>
                <strong>المؤلف / الجهة:</strong> {activeBook.author}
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
              <div>
                <strong>عدد عناوين الفهرس:</strong> {activeBook.chapters.length} عنوان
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
    padding: '0.4rem 0.7rem',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '0.82rem',
    fontWeight: 'bold'
  };
}

function treeItemStyle(active) {
  return {
    padding: '0.45rem 0.6rem',
    borderRadius: '5px',
    marginBottom: '0.25rem',
    cursor: 'pointer',
    fontSize: '0.85rem',
    backgroundColor: active ? '#1e293b' : 'transparent',
    color: active ? '#ffffff' : '#0f172a',
    fontWeight: active ? 'bold' : 'normal'
  };
}

const navBtnStyle = {
  padding: '0.3rem 0.6rem',
  backgroundColor: '#ffffff',
  border: '1px solid #94a3b8',
  borderRadius: '4px',
  cursor: 'pointer',
  fontSize: '0.82rem'
};

const modalOverlayStyle = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(15, 23, 42, 0.65)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  padding: '1rem'
};

const modalBoxStyle = {
  backgroundColor: '#ffffff',
  borderRadius: '10px',
  padding: '1.1rem',
  boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)'
};

const closeBtnStyle = {
  backgroundColor: '#fee2e2',
  color: '#b91c1c',
  border: '1px solid #fca5a5',
  borderRadius: '5px',
  padding: '0.25rem 0.6rem',
  cursor: 'pointer',
  fontWeight: 'bold'
};

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ShamelaLegalApp />
  </React.StrictMode>
);
