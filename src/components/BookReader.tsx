import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  LegalBook,
  LegalBranch,
  LegalBookmark,
  LegalNote,
  ReaderPaperTheme,
} from '../types/library';
import { StorageService } from '../services/storage';
import { openPdfDocument } from '../services/pdfParser';
import {
  formatLegalCitation,
  cleanArabicExtractedText,
  escapeRegExp,
  removeTashkeel,
} from '../utils/arabicUtils';
import {
  extractBookToc,
  splitBookPageFootnotes,
  findInBookHits,
  exportBookAsText,
  exportBookAsHtmlDoc,
  buildHighlightTerms,
} from '../utils/shamelaUtils';
import {
  PdfZoomSetting,
  isPlaceholderPageText,
  computeComfortablePdfScale,
  copyTextReliable,
  copyPngBlobToClipboard,
} from '../utils/pdfViewUtils';
import {
  ChevronRight,
  ChevronLeft,
  ChevronsRight,
  ChevronsLeft,
  Search,
  Bookmark,
  BookmarkCheck,
  FileText,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  BookOpen,
  Printer,
  Info,
  FileDown,
  Columns,
  ListTree,
  Sparkles,
  Sun,
  Moon,
  ScrollText,
  Loader2,
  AlertCircle,
  Image as ImageIcon,
  Maximize2,
} from 'lucide-react';

interface BookReaderProps {
  book: LegalBook;
  branch?: LegalBranch;
  initialPage?: number;
  highlightTerm?: string;
  onBackToSearch?: () => void;
  hasSearchResults?: boolean;
  onToggleDualView?: () => void;
  bookmarks: LegalBookmark[];
  onToggleBookmark: (bookId: string, pageNumber: number, snippet: string) => void;
  notes: LegalNote[];
  onSaveNote: (bookId: string, pageNumber: number, noteContent: string) => void;
  onOpenBookInfo: () => void;
  onPageChange?: (bookId: string, pageNumber: number) => void;
  hideTashkeel?: boolean;
  onToggleTashkeel?: () => void;
  paperTheme?: ReaderPaperTheme;
  onPaperThemeChange?: (theme: ReaderPaperTheme) => void;
  compactMode?: boolean;
}

interface PdfPageCanvasProps {
  pdfDoc: any;
  pageNumber: number;
  zoomSetting: PdfZoomSetting;
  scrollRootRef?: React.RefObject<HTMLDivElement | null>;
  lazy?: boolean;
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  zoomSetting,
  scrollRootRef,
  lazy = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState<boolean>(!lazy);
  const [rendering, setRendering] = useState<boolean>(true);
  const [pageError, setPageError] = useState<string>('');
  const [boxSize, setBoxSize] = useState<{ width: number; height: number } | null>(null);
  const [containerDims, setContainerDims] = useState<{ width: number; height: number }>({
    width: 720,
    height: 700,
  });

  useEffect(() => {
    const updateDims = () => {
      const root = scrollRootRef?.current || containerRef.current?.parentElement;
      const w = root?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth - 40 : 720);
      const h = root?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight - 180 : 700);
      setContainerDims((prev) =>
        Math.abs(prev.width - w) > 20 || Math.abs(prev.height - h) > 20 ? { width: w, height: h } : prev
      );
    };
    updateDims();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', updateDims);
      return () => window.removeEventListener('resize', updateDims);
    }
  }, [scrollRootRef]);

  useEffect(() => {
    if (!lazy) {
      setInView(true);
      return;
    }
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
          }
        }
      },
      {
        root: scrollRootRef?.current || null,
        rootMargin: '700px 0px',
        threshold: 0.01,
      }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [lazy, scrollRootRef, pageNumber]);

  useEffect(() => {
    if (!pdfDoc || !inView) return;
    let cancelled = false;
    let renderTask: any = null;

    async function render() {
      setRendering(true);
      setPageError('');
      try {
        const safeNum = Math.max(1, Math.min(pdfDoc.numPages || 1, pageNumber));
        const page = await pdfDoc.getPage(safeNum);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        const metrics = computeComfortablePdfScale({
          pageWidth: baseViewport.width,
          pageHeight: baseViewport.height,
          containerWidth: containerDims.width,
          containerHeight: containerDims.height,
          zoomSetting,
          devicePixelRatio: dpr,
        });

        setBoxSize({
          width: metrics.cssWidth,
          height: metrics.cssHeight,
        });

        const canvas = canvasRef.current;
        if (!canvas) {
          setRendering(false);
          return;
        }

        const outputViewport = page.getViewport({ scale: metrics.renderScale });

        canvas.width = Math.floor(outputViewport.width);
        canvas.height = Math.floor(outputViewport.height);
        canvas.style.width = `${metrics.cssWidth}px`;
        canvas.style.maxWidth = zoomSetting === 'fit' || (typeof zoomSetting === 'number' && zoomSetting <= 1) ? '100%' : 'none';
        canvas.style.height = 'auto';

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setRendering(false);
          return;
        }

        renderTask = page.render({ canvasContext: ctx, viewport: outputViewport });
        await renderTask.promise;
        if (!cancelled) setRendering(false);
      } catch (err: any) {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setPageError(err?.message || `تعذر عرض الصفحة ${pageNumber}`);
          setRendering(false);
        }
      }
    }

    render();

    return () => {
      cancelled = true;
      if (renderTask && typeof renderTask.cancel === 'function') {
        try {
          renderTask.cancel();
        } catch {}
      }
    };
  }, [pdfDoc, pageNumber, zoomSetting, containerDims.width, containerDims.height, inView]);

  return (
    <div
      ref={containerRef}
      className="relative bg-white rounded-lg shadow-2xl border border-[#2d2f3e] p-1.5 max-w-full overflow-x-auto flex items-center justify-center"
      style={
        !boxSize
          ? { minHeight: '380px', minWidth: 'min(100%, 480px)' }
          : undefined
      }
    >
      {rendering && !pageError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#12131a]/65 text-[#ffd700] text-xs gap-2 z-10 rounded-lg pointer-events-none">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>جاري تحميل الصفحة {pageNumber}...</span>
        </div>
      )}
      {pageError ? (
        <div className="p-4 text-xs text-red-700 bg-red-50 rounded flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{pageError}</span>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          data-testid="pdf-page-canvas"
          data-page-number={pageNumber}
          className="block mx-auto"
        />
      )}
    </div>
  );
};

export const BookReader: React.FC<BookReaderProps> = ({
  book,
  branch,
  initialPage = 1,
  highlightTerm = '',
  onBackToSearch,
  hasSearchResults = false,
  onToggleDualView,
  bookmarks,
  onToggleBookmark,
  notes,
  onSaveNote,
  onOpenBookInfo,
  onPageChange,
  hideTashkeel: externalHideTashkeel,
  onToggleTashkeel,
  paperTheme: externalPaperTheme,
  onPaperThemeChange,
  compactMode = false,
}) => {
  const [currentPageNum, setCurrentPageNum] = useState<number>(initialPage);
  const [fontSize, setFontSize] = useState<number>(19);
  const [fontFamily, setFontFamily] = useState<'amiri' | 'cairo' | 'scheherazade'>('amiri');
  const [internalHideTashkeel, setInternalHideTashkeel] = useState<boolean>(false);
  const [internalPaperTheme, setInternalPaperTheme] = useState<ReaderPaperTheme>('dark_gold');
  const [showToc, setShowToc] = useState<boolean>(() => !compactMode && typeof window !== 'undefined' && window.innerWidth >= 1024);
  const [tocFilter, setTocFilter] = useState<string>('');
  const [copyFeedback, setCopyFeedback] = useState<string>('');
  const [showNoteEditor, setShowNoteEditor] = useState(false);
  const [pageNoteText, setPageNoteText] = useState('');
  const [inBookSearch, setInBookSearch] = useState('');
  const [activeHitIdx, setActiveHitIdx] = useState(0);
  const [showPdfView, setShowPdfView] = useState<boolean>(Boolean(book.hasPdfBinary && book.isScanned));
  const [viewLayout, setViewLayout] = useState<'continuous' | 'single'>('continuous');
  const [pdfZoomSetting, setPdfZoomSetting] = useState<PdfZoomSetting>('fit');
  const [loadedPdfDoc, setLoadedPdfDoc] = useState<any>(null);
  const [pdfRenderLoading, setPdfRenderLoading] = useState<boolean>(false);
  const [pdfRenderError, setPdfRenderError] = useState<string>('');
  const [pageWindowStart, setPageWindowStart] = useState<number>(1);
  const [pageWindowEnd, setPageWindowEnd] = useState<number>(Math.max(1, book.totalPages || book.pages.length || 1));

  const pdfDocCacheRef = useRef<{ bookId: string; pdfDoc: any } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefsMap = useRef<Map<number, HTMLDivElement>>(new Map());
  const programmaticScrollRef = useRef<boolean>(false);
  const scrollSyncTimerRef = useRef<number | null>(null);

  const hideTashkeel = externalHideTashkeel !== undefined ? externalHideTashkeel : internalHideTashkeel;
  const paperTheme = externalPaperTheme !== undefined ? externalPaperTheme : internalPaperTheme;

  const toggleTashkeel = () => {
    if (onToggleTashkeel) onToggleTashkeel();
    else setInternalHideTashkeel((prev) => !prev);
  };

  const setPaperTheme = (t: ReaderPaperTheme) => {
    if (onPaperThemeChange) onPaperThemeChange(t);
    else setInternalPaperTheme(t);
  };

  const totalPages = Math.max(1, book.totalPages || book.pages.length || 1);

  // Keep a bounded window for continuous rendering so very large books scroll cleanly
  const WINDOW_SPAN = 35;
  const resetWindowAroundPage = useCallback(
    (anchor: number) => {
      const safeAnchor = Math.max(1, Math.min(totalPages, anchor));
      const start = Math.max(1, safeAnchor - 5);
      const end = Math.min(totalPages, start + WINDOW_SPAN - 1);
      setPageWindowStart(start);
      setPageWindowEnd(end);
    },
    [totalPages]
  );

  // Sync with external initialPage & book changes
  useEffect(() => {
    const safePage = Math.max(1, Math.min(totalPages, initialPage || 1));
    setCurrentPageNum(safePage);
    resetWindowAroundPage(safePage);
  }, [initialPage, book.id, totalPages, resetWindowAroundPage]);

  useEffect(() => {
    setShowPdfView(Boolean(book.hasPdfBinary && book.isScanned));
    setViewLayout('continuous');
    setPdfZoomSetting('fit');
    setPdfRenderError('');
    if (pdfDocCacheRef.current && pdfDocCacheRef.current.bookId !== book.id) {
      try {
        pdfDocCacheRef.current.pdfDoc?.destroy?.();
      } catch {}
      pdfDocCacheRef.current = null;
      setLoadedPdfDoc(null);
    }
  }, [book.id, book.hasPdfBinary, book.isScanned]);

  const hasAnyImagePlaceholderPage = useMemo(() => {
    if (!book.hasPdfBinary) return false;
    return book.pages.some((p) => isPlaceholderPageText(p.text));
  }, [book.hasPdfBinary, book.pages]);

  const needsPdfDoc = Boolean(book.hasPdfBinary && (showPdfView || hasAnyImagePlaceholderPage));

  // Load PDF document proxy from IndexedDB or desktop disk endpoint when needed
  useEffect(() => {
    if (!needsPdfDoc) return;

    let cancelled = false;
    async function ensurePdfLoaded() {
      if (pdfDocCacheRef.current?.bookId === book.id) {
        setLoadedPdfDoc(pdfDocCacheRef.current.pdfDoc);
        return;
      }

      setPdfRenderLoading(true);
      setPdfRenderError('');
      try {
        const buffer = await StorageService.getBookPdf(book.id);
        if (cancelled) return;
        if (!buffer) {
          setPdfRenderError('لم يتم العثور على ملف PDF الأصلي لهذا الكتاب في التخزين المحلي.');
          setPdfRenderLoading(false);
          return;
        }
        const pdfDoc = await openPdfDocument(buffer);
        if (cancelled) {
          try {
            (pdfDoc as any)?.destroy?.();
          } catch {}
          return;
        }
        pdfDocCacheRef.current = { bookId: book.id, pdfDoc };
        setLoadedPdfDoc(pdfDoc);
        setPdfRenderLoading(false);
      } catch (err: any) {
        if (!cancelled) {
          setPdfRenderError(err?.message || 'تعذر فتح ملف PDF لعرض الصفحات.');
          setPdfRenderLoading(false);
        }
      }
    }

    ensurePdfLoaded();
    return () => {
      cancelled = true;
    };
  }, [needsPdfDoc, book.id]);

  // Notify parent when page changes (persists reading position & tab page)
  const updatePage = useCallback(
    (nextPage: number, shouldScroll = true) => {
      const bounded = Math.max(1, Math.min(totalPages, nextPage));
      setCurrentPageNum(bounded);
      if (onPageChange) onPageChange(book.id, bounded);

      if (viewLayout === 'continuous' && shouldScroll) {
        if (bounded < pageWindowStart || bounded > pageWindowEnd) {
          const start = Math.max(1, bounded - 5);
          const end = Math.min(totalPages, start + WINDOW_SPAN - 1);
          setPageWindowStart(start);
          setPageWindowEnd(end);
        }
        programmaticScrollRef.current = true;
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            const targetEl = pageRefsMap.current.get(bounded);
            if (targetEl) {
              targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            window.setTimeout(() => {
              programmaticScrollRef.current = false;
            }, 450);
          });
        });
      } else if (viewLayout === 'single' && shouldScroll && scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [totalPages, onPageChange, book.id, viewLayout, pageWindowStart, pageWindowEnd]
  );

  // Sync current page indicator while scrolling in continuous mode
  const handleContinuousScroll = () => {
    if (viewLayout !== 'continuous' || programmaticScrollRef.current) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    // Expand window automatically near top or bottom of current window
    const { scrollTop, scrollHeight, clientHeight } = container;
    if (pageWindowEnd < totalPages && scrollTop + clientHeight >= scrollHeight - 350) {
      setPageWindowEnd((prev) => Math.min(totalPages, prev + 20));
    }

    if (scrollSyncTimerRef.current) {
      window.clearTimeout(scrollSyncTimerRef.current);
    }
    scrollSyncTimerRef.current = window.setTimeout(() => {
      const cRect = container.getBoundingClientRect();
      const targetY = cRect.top + Math.min(180, cRect.height * 0.25);
      let bestPage = currentPageNum;
      let bestDist = Infinity;

      for (const [pNum, el] of pageRefsMap.current.entries()) {
        const rect = el.getBoundingClientRect();
        const dist =
          rect.top <= targetY && rect.bottom >= targetY
            ? 0
            : Math.min(Math.abs(rect.top - targetY), Math.abs(rect.bottom - targetY));
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = pNum;
        }
      }

      if (bestPage !== currentPageNum) {
        setCurrentPageNum(bestPage);
        if (onPageChange) onPageChange(book.id, bestPage);
      }
    }, 90);
  };

  // Load existing note for current page
  useEffect(() => {
    const existingNote = notes.find(
      (n) => n.bookId === book.id && n.pageNumber === currentPageNum
    );
    setPageNoteText(existingNote ? existingNote.content : '');
  }, [book.id, currentPageNum, notes]);

  // Extract internal Table of Contents (شجرة موضوعات الكتاب)
  const tocEntries = useMemo(() => extractBookToc(book), [book]);

  const filteredToc = useMemo(() => {
    const q = tocFilter.trim();
    if (!q) return tocEntries;
    return tocEntries.filter((e) => e.title.includes(q));
  }, [tocEntries, tocFilter]);

  // Current active TOC heading
  const activeTocId = useMemo(() => {
    let bestId = '';
    for (const entry of tocEntries) {
      if (entry.pageNumber <= currentPageNum) {
        bestId = entry.id;
      } else {
        break;
      }
    }
    return bestId;
  }, [tocEntries, currentPageNum]);

  // In-book hits
  const inBookHits = useMemo(
    () => findInBookHits(book, inBookSearch),
    [book, inBookSearch]
  );

  useEffect(() => {
    if (inBookHits.length > 0) {
      setActiveHitIdx(0);
    }
  }, [inBookSearch, book.id]);

  const jumpToNextHit = () => {
    if (inBookHits.length === 0) return;
    const nextIdx = (activeHitIdx + 1) % inBookHits.length;
    setActiveHitIdx(nextIdx);
    updatePage(inBookHits[nextIdx]);
  };

  const jumpToPrevHit = () => {
    if (inBookHits.length === 0) return;
    const prevIdx = (activeHitIdx - 1 + inBookHits.length) % inBookHits.length;
    setActiveHitIdx(prevIdx);
    updatePage(inBookHits[prevIdx]);
  };

  // Next / Prev Chapter navigation
  const currentTocIndex = tocEntries.findIndex((e) => e.id === activeTocId);
  const goToPrevChapter = () => {
    if (currentTocIndex > 0) {
      updatePage(tocEntries[currentTocIndex - 1].pageNumber);
    } else if (tocEntries.length > 0 && currentPageNum > tocEntries[0].pageNumber) {
      updatePage(tocEntries[0].pageNumber);
    }
  };
  const goToNextChapter = () => {
    if (currentTocIndex !== -1 && currentTocIndex < tocEntries.length - 1) {
      updatePage(tocEntries[currentTocIndex + 1].pageNumber);
    } else if (currentTocIndex === -1 && tocEntries.length > 0) {
      updatePage(tocEntries[0].pageNumber);
    }
  };

  const currentPage = book.pages.find((p) => p.pageNumber === currentPageNum) || {
    pageNumber: currentPageNum,
    text: 'لا يوجد محتوى مفهرس في هذه الصفحة.',
    chapterTitle: '',
  };

  const { mainText, footnotes } = useMemo(
    () => splitBookPageFootnotes(currentPage.text),
    [currentPage.text]
  );

  const isBookmarked = bookmarks.some(
    (b) => b.bookId === book.id && b.pageNumber === currentPageNum
  );

  const goToNextPage = () => {
    if (currentPageNum < totalPages) updatePage(currentPageNum + 1);
  };

  const goToPrevPage = () => {
    if (currentPageNum > 1) updatePage(currentPageNum - 1);
  };

  const showTemporaryCopyStatus = (label: string) => {
    setCopyFeedback(label);
    window.setTimeout(() => setCopyFeedback(''), 2500);
  };

  const renderPagePngBlob = async (pageNum: number): Promise<Blob | null> => {
    const existingCanvas = document.querySelector(
      `canvas[data-testid="pdf-page-canvas"][data-page-number="${pageNum}"]`
    ) as HTMLCanvasElement | null;

    if (existingCanvas && existingCanvas.width > 0 && existingCanvas.height > 0) {
      const fromExisting = await new Promise<Blob | null>((resolve) =>
        existingCanvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (fromExisting) return fromExisting;
    }

    let pdfDoc = loadedPdfDoc;
    if (!pdfDoc && book.hasPdfBinary) {
      const buffer = await StorageService.getBookPdf(book.id);
      if (buffer) {
        pdfDoc = await openPdfDocument(buffer);
      }
    }
    if (!pdfDoc) return null;

    const safeNum = Math.max(1, Math.min(pdfDoc.numPages || 1, pageNum));
    const page = await pdfDoc.getPage(safeNum);
    const viewport = page.getViewport({ scale: 1.8 });
    const offscreen = document.createElement('canvas');
    offscreen.width = Math.floor(viewport.width);
    offscreen.height = Math.floor(viewport.height);
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;

    await page.render({ canvasContext: ctx, viewport }).promise;
    return await new Promise<Blob | null>((resolve) =>
      offscreen.toBlob((b) => resolve(b), 'image/png')
    );
  };

  const downloadPagePng = (blob: Blob, pageNum: number) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${book.title.replace(/[\\/:*?"<>|]/g, '_')}_ص_${pageNum}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyCitationOnly = async (targetPageNum = currentPageNum) => {
    const citation = formatLegalCitation(
      book.title,
      book.author,
      targetPageNum,
      book.publisher,
      book.year,
      undefined,
      book.edition
    );
    const ok = await copyTextReliable(citation);
    if (ok) showTemporaryCopyStatus('نُسخ التوثيق');
  };

  const handleSavePageImage = async (targetPageNum = currentPageNum) => {
    const blob = await renderPagePngBlob(targetPageNum);
    if (blob) {
      downloadPagePng(blob, targetPageNum);
      showTemporaryCopyStatus('حُفظت الصورة');
    }
  };

  const handleCopyPageCitation = async (targetPageNum = currentPageNum) => {
    const targetPage = book.pages.find((p) => p.pageNumber === targetPageNum) || currentPage;
    const isScannedPage = isPlaceholderPageText(targetPage.text);

    if (!isScannedPage) {
      const citation = formatLegalCitation(
        book.title,
        book.author,
        targetPageNum,
        book.publisher,
        book.year,
        targetPage.text,
        book.edition
      );
      const copied = await copyTextReliable(citation);
      if (copied) showTemporaryCopyStatus('نُسخ النص');
      return;
    }

    // Scanned/image page: copy rendered page PNG image directly to clipboard
    const blob = await renderPagePngBlob(targetPageNum);
    if (blob) {
      const copiedImg = await copyPngBlobToClipboard(blob);
      if (copiedImg) {
        showTemporaryCopyStatus('نُسخت صورة الصفحة');
        return;
      }
      // If browser blocks image clipboard, save PNG + copy clean scholarly citation (never placeholder)
      downloadPagePng(blob, targetPageNum);
    }

    const cleanCitation = formatLegalCitation(
      book.title,
      book.author,
      targetPageNum,
      book.publisher,
      book.year,
      undefined,
      book.edition
    );
    await copyTextReliable(cleanCitation);
    showTemporaryCopyStatus(blob ? 'حُفظت الصورة ونُسخ التوثيق' : 'نُسخ التوثيق');
  };

  const handleSavePageNote = () => {
    onSaveNote(book.id, currentPageNum, pageNoteText);
    setShowNoteEditor(false);
  };

  const handleDownloadBook = (format: 'txt' | 'doc') => {
    const branchName = branch?.name || 'القانون';
    const content =
      format === 'txt'
        ? exportBookAsText(book, branchName)
        : exportBookAsHtmlDoc(book, branchName);
    const mime = format === 'txt' ? 'text/plain;charset=utf-8' : 'application/msword;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${book.title.replace(/[\\/:*?"<>|]/g, '_')}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Keyboard navigation (RTL arrows)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') goToNextPage();
      else if (e.key === 'ArrowRight') goToPrevPage();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPageNum, totalPages, book.id]);

  // Highlight search term in page content safely + apply Tashkeel preference
  const renderHighlightedContent = (text: string) => {
    let cleaned = cleanArabicExtractedText(text);
    if (hideTashkeel) {
      cleaned = removeTashkeel(cleaned);
    }

    const termToUse = inBookSearch.trim() || highlightTerm.trim();
    if (!termToUse) return cleaned;

    const terms = buildHighlightTerms(termToUse);
    if (!terms.length) return cleaned;

    try {
      const escapedTerms = terms.slice(0, 28).map((t) => escapeRegExp(t));
      const regex = new RegExp(`(${escapedTerms.join('|')})`, 'gi');
      const parts = cleaned.split(regex);

      return parts.map((part, i) => {
        const isMatch = terms.some((t) => t.toLowerCase() === part.toLowerCase());
        if (isMatch) {
          return (
            <mark
              key={i}
              className={
                paperTheme === 'dark_gold'
                  ? 'search-highlight bg-[#d4af37]/40 text-[#ffd700] px-1 rounded font-bold'
                  : 'bg-[#fef08a] text-[#78350f] px-1 rounded font-bold border-b-2 border-[#b45309]'
              }
            >
              {part}
            </mark>
          );
        }
        return part;
      });
    } catch {
      return cleaned;
    }
  };

  // Reading paper styles (maintaining strong contrast across all 3 modes)
  const paperStyles =
    paperTheme === 'shamela_cream'
      ? {
          outerBg: 'bg-[#e6dec8]',
          card: 'bg-[#f8f2e0] border-[#d3c49d] text-[#1f1a10]',
          headerTitle: 'text-[#6e4e08]',
          headerSub: 'text-[#5b503c]',
          divider: 'border-[#d8caa4]',
          article: 'text-[#1c170e]',
          footnote: 'text-[#4c4230]',
          footerText: 'text-[#5c513d]',
          footerBtn: 'text-[#7c5607]',
        }
      : paperTheme === 'paper_white'
      ? {
          outerBg: 'bg-[#e5e7eb]',
          card: 'bg-white border-[#cbd5e1] text-[#111827]',
          headerTitle: 'text-[#1e3a8a]',
          headerSub: 'text-[#4b5563]',
          divider: 'border-[#e2e8f0]',
          article: 'text-[#0f172a]',
          footnote: 'text-[#374151]',
          footerText: 'text-[#4b5563]',
          footerBtn: 'text-[#1d4ed8]',
        }
      : {
          outerBg: 'bg-[#090a0e]',
          card: 'bg-[#111218] border-[#252733] text-gray-100',
          headerTitle: 'text-[#ffd700]',
          headerSub: 'text-gray-300',
          divider: 'border-[#242634]',
          article: 'text-gray-100',
          footnote: 'text-gray-400',
          footerText: 'text-gray-400',
          footerBtn: 'text-[#d4af37]',
        };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#0d0e13] text-gray-200 overflow-hidden select-text">
      {/* Reader Top Info & Navigation Bar */}
      <div className="bg-[#15161e] border-b border-[#2b2d3b] px-3 sm:px-4 py-2 space-y-2 no-print">
        {/* Row 1: Book Title, TOC Toggle, In-Book Search, Export & Dual View */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto sm:flex-1">
            {hasSearchResults && onBackToSearch && (
              <button
                type="button"
                onClick={onBackToSearch}
                className="px-2.5 py-1 bg-[#232532] hover:bg-[#2e3142] text-[#ffd700] border border-[#d4af37]/40 rounded flex items-center gap-1 font-semibold transition shrink-0 whitespace-nowrap"
                title="الرجوع إلى شاشة البحث الشامل"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>العودة للنتائج</span>
              </button>
            )}

            {/* Toggle Internal Book TOC */}
            {!compactMode && (
              <button
                type="button"
                onClick={() => setShowToc((prev) => !prev)}
                className={`px-2.5 py-1 rounded border flex items-center gap-1.5 font-semibold transition shrink-0 whitespace-nowrap ${
                  showToc
                    ? 'bg-[#2a2414] text-[#ffd700] border-[#d4af37]/60'
                    : 'bg-[#1c1d27] text-gray-300 hover:text-white border-[#303344]'
                }`}
                title="إظهار / إخفاء فهرس موضوعات هذا الكتاب"
              >
                <ListTree className="w-3.5 h-3.5" />
                <span>فهرس الكتاب ({tocEntries.length})</span>
              </button>
            )}

            <div className="flex items-center gap-2 min-w-0 flex-1">
              <BookOpen className="w-4 h-4 text-[#ffd700] shrink-0 hidden sm:block" />
              <div className="min-w-0 truncate">
                <h2 className="font-bold text-[#f5ecd0] text-xs sm:text-sm truncate">
                  {book.title}
                </h2>
                <span className="text-[11px] text-gray-400 truncate block">
                  {book.author} {book.publisher ? `· ${book.publisher}` : ''}
                </span>
              </div>
            </div>
          </div>

          {/* Right Controls: In-book Search + Dual Screen + Export + Info */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Quick Search Inside Active Book */}
            <div className="flex items-center bg-[#0b0c10] border border-[#2d3040] focus-within:border-[#d4af37] rounded px-2 py-0.5 gap-1">
              <Search className="w-3.5 h-3.5 text-[#d4af37] shrink-0" />
              <input
                type="text"
                value={inBookSearch}
                onChange={(e) => setInBookSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && inBookHits.length > 0) {
                    jumpToNextHit();
                  }
                }}
                placeholder="بحث داخل الكتاب..."
                className="bg-transparent text-[11px] text-gray-100 placeholder-gray-500 outline-none w-28 sm:w-36"
              />
              {inBookSearch.trim() && (
                <div className="flex items-center gap-0.5 text-[10px] font-mono tabular-nums text-[#ffd700]">
                  <span>
                    {inBookHits.length > 0
                      ? `${activeHitIdx + 1}/${inBookHits.length}`
                      : '0'}
                  </span>
                  <button
                    type="button"
                    onClick={jumpToPrevHit}
                    disabled={inBookHits.length === 0}
                    className="p-0.5 hover:bg-[#232534] rounded disabled:opacity-30"
                    title="الموضع السابق داخل الكتاب"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={jumpToNextHit}
                    disabled={inBookHits.length === 0}
                    className="p-0.5 hover:bg-[#232534] rounded disabled:opacity-30"
                    title="الموضع التالي داخل الكتاب"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            {(book.hasPdfBinary || book.pdfDataUrl) && (
              <button
                type="button"
                onClick={() => setShowPdfView((prev) => !prev)}
                className={`shamela-toolbar-btn text-xs py-1 px-2 whitespace-nowrap ${
                  showPdfView ? 'active' : ''
                }`}
                title="التبديل بين النص المفهرس ومعاينة صفحات PDF الأصلية"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{showPdfView ? 'عرض النص' : 'ملف PDF'}</span>
              </button>
            )}

            {onToggleDualView && (
              <button
                type="button"
                onClick={onToggleDualView}
                className="shamela-toolbar-btn text-xs py-1 px-2 text-[#ffd700] whitespace-nowrap"
                title="فتح شاشتين متطابقتين للمقارنة"
              >
                <Columns className="w-3.5 h-3.5" />
                <span className="hidden md:inline">شاشتان</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleDownloadBook('txt')}
              className="shamela-toolbar-btn text-xs py-1 px-2 whitespace-nowrap"
              title="تصدير الكتاب كاملاً كملف نصي TXT"
            >
              <FileDown className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden xl:inline">تصدير</span>
            </button>

            <button
              type="button"
              onClick={onOpenBookInfo}
              className="shamela-toolbar-btn text-xs py-1 px-2 whitespace-nowrap"
              title="بطاقة وتعديل بيانات الكتاب"
            >
              <Info className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden md:inline">بطاقة الكتاب</span>
            </button>
          </div>
        </div>

        {/* Row 2: Authentic Shamela Page Navigation + Typography + Reading Paper Theme */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#20222d] text-xs">
          {/* Classic Shamela Navigation Cluster: First | Prev | Page Num | Next | Last + Chapter Jump */}
          <div className="flex items-center gap-1 flex-wrap">
            <div className="flex items-center gap-0.5 bg-[#0b0c10] p-0.5 rounded-md border border-[#262836]">
              <button
                type="button"
                onClick={() => updatePage(1)}
                disabled={currentPageNum <= 1}
                className="p-1.5 rounded text-gray-300 hover:bg-[#1e202c] hover:text-white disabled:text-gray-600 disabled:cursor-not-allowed"
                title="أول صفحة في الكتاب"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={goToPrevPage}
                disabled={currentPageNum <= 1}
                className="px-2 py-1 rounded transition flex items-center gap-1 font-medium text-gray-200 hover:bg-[#1e202c] hover:text-white disabled:text-gray-600 disabled:cursor-not-allowed whitespace-nowrap"
                title="الصفحة السابقة (السهم الأيمن)"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span>السابقة</span>
              </button>

              <div className="flex items-center gap-1 px-1.5">
                <span className="text-gray-400 text-[11px]">ص</span>
                <input
                  type="number"
                  min={1}
                  max={totalPages}
                  value={currentPageNum}
                  aria-label="رقم الصفحة الحالية"
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!Number.isNaN(val) && val >= 1 && val <= totalPages) {
                      updatePage(val);
                    }
                  }}
                  className="w-12 bg-[#171822] border border-[#3b3d4f] text-[#ffd700] font-mono tabular-nums text-center py-0.5 rounded outline-none focus:border-[#d4af37]"
                />
                <span className="text-gray-400 font-mono tabular-nums text-[11px] whitespace-nowrap">
                  / {totalPages}
                </span>
              </div>

              <button
                type="button"
                onClick={goToNextPage}
                disabled={currentPageNum >= totalPages}
                className="px-2 py-1 rounded transition flex items-center gap-1 font-medium text-gray-200 hover:bg-[#1e202c] hover:text-white disabled:text-gray-600 disabled:cursor-not-allowed whitespace-nowrap"
                title="الصفحة التالية (السهم الأيسر)"
              >
                <span>التالية</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updatePage(totalPages)}
                disabled={currentPageNum >= totalPages}
                className="p-1.5 rounded text-gray-300 hover:bg-[#1e202c] hover:text-white disabled:text-gray-600 disabled:cursor-not-allowed"
                title="آخر صفحة في الكتاب"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Toggle Continuous Scroll vs Single-Page Mode */}
            {totalPages > 1 && (
              <button
                type="button"
                onClick={() =>
                  setViewLayout((prev) => (prev === 'continuous' ? 'single' : 'continuous'))
                }
                data-testid="toggle-view-layout"
                className={`px-2 py-1 rounded border text-[11px] font-medium flex items-center gap-1 transition whitespace-nowrap ${
                  viewLayout === 'continuous'
                    ? 'bg-[#2b2716] text-[#ffd700] border-[#d4af37]/60'
                    : 'bg-[#181922] text-gray-300 hover:text-white border-[#2b2d3d]'
                }`}
                title="التبديل بين التصفح المتواصل لجميع الصفحات أو عرض صفحة بصفحة"
              >
                <ScrollText className="w-3 h-3" />
                <span>{viewLayout === 'continuous' ? 'تصفح متواصل' : 'صفحة بصفحة'}</span>
              </button>
            )}

            {tocEntries.length > 1 && (
              <div className="hidden xl:flex items-center gap-1 bg-[#0b0c10] p-0.5 rounded-md border border-[#262836]">
                <button
                  type="button"
                  onClick={goToPrevChapter}
                  disabled={currentTocIndex <= 0 && currentPageNum <= tocEntries[0].pageNumber}
                  className="px-2 py-1 text-[11px] text-gray-300 hover:text-[#ffd700] disabled:text-gray-600 rounded hover:bg-[#1e202c] whitespace-nowrap"
                  title="الانتقال إلى العنوان السابق في الفهرس"
                >
                  الباب السابق
                </button>
                <button
                  type="button"
                  onClick={goToNextChapter}
                  disabled={currentTocIndex >= tocEntries.length - 1}
                  className="px-2 py-1 text-[11px] text-gray-300 hover:text-[#ffd700] disabled:text-gray-600 rounded hover:bg-[#1e202c] whitespace-nowrap"
                  title="الانتقال إلى العنوان التالي في الفهرس"
                >
                  الباب التالي
                </button>
              </div>
            )}
          </div>

          {/* Page Slider */}
          {!compactMode && (
            <div className="hidden 2xl:flex items-center gap-2 flex-1 max-w-xs px-2">
              <span className="text-[10px] text-gray-500 font-mono">1</span>
              <input
                type="range"
                min={1}
                max={totalPages}
                value={currentPageNum}
                aria-label="شريط التنقل السريع بين الصفحات"
                onChange={(e) => updatePage(parseInt(e.target.value, 10))}
                className="w-full accent-[#d4af37] cursor-pointer"
              />
              <span className="text-[10px] text-gray-500 font-mono">{totalPages}</span>
            </div>
          )}

          {/* Reading Appearance, Tashkeel, Bookmark, Note, Copy */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Paper Theme Selector (Shamela Cream / Dark Gold / Crisp White) */}
            <div className="flex items-center gap-0.5 bg-[#0b0c10] p-0.5 rounded border border-[#262836]">
              <button
                type="button"
                onClick={() => setPaperTheme('dark_gold')}
                className={`px-2 py-0.5 rounded text-[11px] flex items-center gap-1 whitespace-nowrap ${
                  paperTheme === 'dark_gold'
                    ? 'bg-[#2b2716] text-[#ffd700] font-bold border border-[#d4af37]/40'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
                title="النمط الليلي الذهبي"
              >
                <Moon className="w-3 h-3" />
                <span>ليلي</span>
              </button>
              <button
                type="button"
                onClick={() => setPaperTheme('shamela_cream')}
                className={`px-2 py-0.5 rounded text-[11px] flex items-center gap-1 whitespace-nowrap ${
                  paperTheme === 'shamela_cream'
                    ? 'bg-[#f3e6c3] text-[#3a2804] font-bold border border-[#d4af37]'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
                title="نمط ورق المكتبة الشاملة الدافئ"
              >
                <ScrollText className="w-3 h-3" />
                <span>ورق الشاملة</span>
              </button>
              <button
                type="button"
                onClick={() => setPaperTheme('paper_white')}
                className={`px-2 py-0.5 rounded text-[11px] flex items-center gap-1 whitespace-nowrap ${
                  paperTheme === 'paper_white'
                    ? 'bg-white text-slate-900 font-bold border border-slate-300'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
                title="نمط الورق الأبيض الكلاسيكي"
              >
                <Sun className="w-3 h-3" />
                <span>أبيض</span>
              </button>
            </div>

            {/* Tashkeel Toggle */}
            <button
              type="button"
              onClick={toggleTashkeel}
              className={`px-2 py-1 rounded border text-[11px] font-medium flex items-center gap-1 transition whitespace-nowrap ${
                hideTashkeel
                  ? 'bg-[#2b2716] text-[#ffd700] border-[#d4af37]/60'
                  : 'bg-[#181922] text-gray-300 hover:text-white border-[#2b2d3d]'
              }`}
              title={hideTashkeel ? 'إظهار التشكيل والحركات' : 'تجريد النص من التشكيل والحركات'}
            >
              <Sparkles className="w-3 h-3" />
              <span>{hideTashkeel ? 'بلا تشكيل' : 'بالتشكيل'}</span>
            </button>

            {/* Font Family */}
            <div className="hidden sm:flex items-center gap-0.5 bg-[#0b0c10] p-0.5 rounded border border-[#262836]">
              <button
                type="button"
                onClick={() => setFontFamily('amiri')}
                className={`px-2 py-0.5 rounded text-[11px] font-amiri ${
                  fontFamily === 'amiri'
                    ? 'bg-[#2b2716] text-[#ffd700] font-bold border border-[#d4af37]/40'
                    : 'text-gray-400'
                }`}
              >
                أميري
              </button>
              <button
                type="button"
                onClick={() => setFontFamily('scheherazade')}
                className={`px-2 py-0.5 rounded text-[11px] font-scheherazade ${
                  fontFamily === 'scheherazade'
                    ? 'bg-[#2b2716] text-[#ffd700] font-bold border border-[#d4af37]/40'
                    : 'text-gray-400'
                }`}
              >
                شهرزاد
              </button>
              <button
                type="button"
                onClick={() => setFontFamily('cairo')}
                className={`px-2 py-0.5 rounded text-[11px] font-cairo ${
                  fontFamily === 'cairo'
                    ? 'bg-[#2b2716] text-[#ffd700] font-bold border border-[#d4af37]/40'
                    : 'text-gray-400'
                }`}
              >
                القاهرة
              </button>
            </div>

            {/* Font Size OR PDF Comfortable Zoom */}
            {showPdfView && book.hasPdfBinary ? (
              <div className="flex items-center gap-0.5 bg-[#0b0c10] p-0.5 rounded border border-[#262836]">
                <button
                  type="button"
                  onClick={() =>
                    setPdfZoomSetting((prev) => {
                      const cur = prev === 'fit' ? 1 : prev;
                      return Math.max(0.55, Number((cur - 0.15).toFixed(2)));
                    })
                  }
                  className="p-1 hover:bg-[#1a1b24] text-gray-300 rounded"
                  title="تصغير صفحة الكتاب المصور"
                  aria-label="تصغير صفحة الكتاب المصور"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPdfZoomSetting('fit')}
                  className={`px-1.5 py-0.5 rounded text-[11px] flex items-center gap-1 whitespace-nowrap ${
                    pdfZoomSetting === 'fit'
                      ? 'bg-[#2b2716] text-[#ffd700] font-bold border border-[#d4af37]/40'
                      : 'text-gray-300 hover:text-white'
                  }`}
                  title="ضبط حجم الصفحة تلقائياً لملاءمة الشاشة والقراءة المريحة"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>
                    {pdfZoomSetting === 'fit'
                      ? 'ملاءمة'
                      : `${Math.round(pdfZoomSetting * 100)}%`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPdfZoomSetting((prev) => {
                      const cur = prev === 'fit' ? 1 : prev;
                      return Math.min(2.2, Number((cur + 0.15).toFixed(2)));
                    })
                  }
                  className="p-1 hover:bg-[#1a1b24] text-gray-300 rounded"
                  title="تكبير صفحة الكتاب المصور"
                  aria-label="تكبير صفحة الكتاب المصور"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-0.5 bg-[#0b0c10] p-0.5 rounded border border-[#262836]">
                <button
                  type="button"
                  onClick={() => setFontSize((prev) => Math.max(13, prev - 1))}
                  className="p-1 hover:bg-[#1a1b24] text-gray-300 rounded"
                  title="تصغير الخط"
                  aria-label="تصغير الخط"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono tabular-nums px-1 text-gray-300">
                  {fontSize}
                </span>
                <button
                  type="button"
                  onClick={() => setFontSize((prev) => Math.min(34, prev + 1))}
                  className="p-1 hover:bg-[#1a1b24] text-gray-300 rounded"
                  title="تكبير الخط"
                  aria-label="تكبير الخط"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Bookmark */}
            <button
              type="button"
              onClick={() =>
                onToggleBookmark(
                  book.id,
                  currentPageNum,
                  isPlaceholderPageText(currentPage.text)
                    ? `${book.title} - صفحة ${currentPageNum}`
                    : currentPage.text.slice(0, 80)
                )
              }
              className={`p-1.5 rounded border transition flex items-center gap-1 whitespace-nowrap ${
                isBookmarked
                  ? 'bg-amber-500/20 text-[#ffd700] border-amber-500/60 font-semibold'
                  : 'bg-[#181922] text-gray-300 hover:text-white border-[#2b2d3d]'
              }`}
              title={isBookmarked ? 'إزالة من المفضلة' : 'إضافة الصفحة للمفضلة'}
            >
              {isBookmarked ? (
                <BookmarkCheck className="w-3.5 h-3.5" />
              ) : (
                <Bookmark className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">{isBookmarked ? 'محفوظة' : 'مفضلة'}</span>
            </button>

            {/* Note / Hashiyah */}
            <button
              type="button"
              onClick={() => setShowNoteEditor((prev) => !prev)}
              className={`p-1.5 rounded border transition flex items-center gap-1 whitespace-nowrap ${
                pageNoteText.trim()
                  ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/60'
                  : 'bg-[#181922] text-gray-300 hover:text-white border-[#2b2d3d]'
              }`}
              title="تدوين تعليق أو حاشية على هذه الصفحة"
            >
              <FileText className="w-3.5 h-3.5" />
              <span className="hidden md:inline">
                {pageNoteText.trim() ? 'حاشية ✓' : 'حاشية'}
              </span>
            </button>

            {/* Smart Copy: Copies extracted text + citation OR rendered page image for scanned books */}
            <button
              type="button"
              onClick={() => handleCopyPageCitation(currentPageNum)}
              data-testid="copy-page-btn"
              className="p-1.5 rounded bg-[#1e202c] hover:bg-[#282a3a] text-gray-200 hover:text-[#ffd700] border border-[#303344] transition flex items-center gap-1 whitespace-nowrap"
              title={
                isPlaceholderPageText(currentPage.text)
                  ? 'نسخ صورة الصفحة المصورة إلى الحافظة'
                  : 'نسخ الصفحة مع التوثيق والعزو'
              }
            >
              {copyFeedback ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">{copyFeedback}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#d4af37]" />
                  <span>{isPlaceholderPageText(currentPage.text) ? 'نسخ الصورة' : 'نسخ'}</span>
                </>
              )}
            </button>

            {showPdfView && book.hasPdfBinary && (
              <>
                <button
                  type="button"
                  onClick={() => handleCopyCitationOnly(currentPageNum)}
                  data-testid="copy-citation-only-btn"
                  className="p-1.5 rounded bg-[#181922] hover:bg-[#242634] text-gray-300 hover:text-[#ffd700] border border-[#2b2d3d] transition hidden sm:inline-flex items-center gap-1 whitespace-nowrap"
                  title="نسخ التوثيق الببليوجرافي للصفحة الحالية"
                >
                  <FileText className="w-3.5 h-3.5 text-[#d4af37]" />
                  <span>التوثيق</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSavePageImage(currentPageNum)}
                  className="p-1.5 rounded bg-[#181922] hover:bg-[#242634] text-gray-300 hover:text-white border border-[#2b2d3d] transition hidden md:inline-flex items-center gap-1 whitespace-nowrap"
                  title="حفظ الصفحة الحالية كصورة PNG"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                  <span>حفظ صورة</span>
                </button>
              </>
            )}

            {/* Print Page */}
            <button
              type="button"
              onClick={() => window.print()}
              className="p-1.5 rounded bg-[#181922] hover:bg-[#242634] text-gray-300 hover:text-white border border-[#2b2d3d] transition hidden sm:inline-flex"
              title="طباعة الصفحة الحالية"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Researcher Note Editor */}
      {showNoteEditor && (
        <div className="bg-[#14151f] border-b border-[#2d2f40] p-3 text-xs space-y-2 no-print">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#e6c875] flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#ffd700]" />
              تعليق وحاشية الباحث على صفحة {currentPageNum}:
            </span>
            <button
              type="button"
              onClick={() => setShowNoteEditor(false)}
              className="text-gray-400 hover:text-white"
            >
              ✕
            </button>
          </div>
          <textarea
            value={pageNoteText}
            onChange={(e) => setPageNoteText(e.target.value)}
            placeholder="دوّن هنا المبدأ القضائي أو الإحالة القانونية أو تعليقك الشخصي..."
            className="w-full bg-[#0a0b0f] border border-[#2b2d3d] focus:border-[#d4af37] rounded p-2 text-gray-100 outline-none text-xs h-20"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPageNoteText('');
                onSaveNote(book.id, currentPageNum, '');
                setShowNoteEditor(false);
              }}
              className="px-2 py-1 text-gray-400 hover:text-red-400"
            >
              حذف الحاشية
            </button>
            <button
              type="button"
              onClick={handleSavePageNote}
              className="px-4 py-1 bg-[#d4af37] text-black font-bold rounded hover:bg-[#ffd700] transition"
            >
              حفظ الحاشية
            </button>
          </div>
        </div>
      )}

      {/* Authentic Split Book Window: Right = Book TOC Tree | Left = Book Page Canvas */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Internal Book Table of Contents Tree (شجرة موضوعات الكتاب) */}
        {showToc && !compactMode && (
          <div className="w-64 lg:w-72 shrink-0 bg-[#12131a] border-l border-[#272936] flex flex-col overflow-hidden no-print max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-20 max-md:shadow-2xl">
            <div className="p-2.5 border-b border-[#252734] bg-[#161720] space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#ffd700]">
                <span className="flex items-center gap-1.5">
                  <ListTree className="w-4 h-4" />
                  فهرس موضوعات الكتاب
                </span>
                <span className="text-[11px] font-mono tabular-nums text-gray-400">
                  {tocEntries.length}
                </span>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                  type="text"
                  value={tocFilter}
                  onChange={(e) => setTocFilter(e.target.value)}
                  placeholder="بحث في العناوين..."
                  className="w-full bg-[#0b0c10] border border-[#2b2d3b] focus:border-[#d4af37] text-[11px] text-gray-200 pr-7 pl-2 py-1 rounded outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 text-xs">
              {filteredToc.length === 0 ? (
                <div className="p-4 text-center text-[11px] text-gray-500 space-y-2">
                  <p>لم يتم رصد عناوين فصول فرعية في هذا الكتاب.</p>
                  <p className="text-[10px]">يمكنك التصفح عبر أرقام الصفحات.</p>
                </div>
              ) : (
                filteredToc.map((entry) => {
                  const isCurrent = entry.id === activeTocId;
                  const indentClass =
                    entry.level === 1
                      ? 'pr-2 font-bold'
                      : entry.level === 2
                      ? 'pr-4 font-semibold'
                      : 'pr-6 font-normal';

                  return (
                    <button
                      type="button"
                      key={entry.id}
                      onClick={() => updatePage(entry.pageNumber)}
                      className={`w-full text-right py-1.5 pl-2 rounded flex items-center justify-between gap-2 transition ${indentClass} ${
                        isCurrent
                          ? 'bg-[#2c2512] text-[#ffd700] border border-[#d4af37]/50'
                          : 'text-gray-300 hover:bg-[#1a1b24] hover:text-white'
                      }`}
                    >
                      <span className="truncate">{entry.title}</span>
                      <span className="text-[10px] font-mono tabular-nums text-gray-500 shrink-0">
                        {entry.pageNumber}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Main Book Reading Canvas OR PDF Viewer */}
        {showPdfView && book.hasPdfBinary ? (
          <div
            ref={scrollContainerRef}
            onScroll={handleContinuousScroll}
            className={`flex-1 overflow-auto p-4 sm:p-6 pb-20 flex flex-col items-center gap-4 ${paperStyles.outerBg}`}
          >
            {pdfRenderLoading && !loadedPdfDoc && (
              <div className="flex items-center gap-2 text-xs text-[#ffd700] bg-[#161720] px-4 py-2 rounded-lg border border-[#d4af37]/40">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري تحميل صفحات ملف PDF الأصلي...</span>
              </div>
            )}
            {pdfRenderError ? (
              <div className="max-w-lg w-full bg-red-950/40 border border-red-500/50 text-red-200 rounded-xl p-4 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{pdfRenderError}</span>
              </div>
            ) : loadedPdfDoc && viewLayout === 'continuous' ? (
              <div className="flex flex-col items-center gap-5 w-full">
                {pageWindowStart > 1 && (
                  <button
                    type="button"
                    onClick={() => setPageWindowStart((prev) => Math.max(1, prev - 20))}
                    className="px-4 py-1.5 rounded-lg bg-[#1b1c26] hover:bg-[#252736] text-[#ffd700] border border-[#d4af37]/40 text-xs font-semibold"
                  >
                    عرض الصفحات السابقة (من صفحة {Math.max(1, pageWindowStart - 20)})
                  </button>
                )}
                {Array.from(
                  { length: pageWindowEnd - pageWindowStart + 1 },
                  (_, idx) => pageWindowStart + idx
                ).map((pNum) => (
                  <div
                    key={pNum}
                    ref={(el) => {
                      if (el) pageRefsMap.current.set(pNum, el);
                      else pageRefsMap.current.delete(pNum);
                    }}
                    className="flex flex-col items-center gap-1.5 max-w-full"
                    data-page-container={pNum}
                  >
                    <PdfPageCanvas
                      pdfDoc={loadedPdfDoc}
                      pageNumber={pNum}
                      zoomSetting={pdfZoomSetting}
                      scrollRootRef={scrollContainerRef}
                      lazy={true}
                    />
                    <div className="flex items-center gap-2 text-[11px] font-mono text-gray-400 bg-[#14151c]/90 px-3 py-1 rounded border border-[#2a2c3a]">
                      <span>
                        صفحة {pNum} من {loadedPdfDoc.numPages || totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyPageCitation(pNum)}
                        className="text-[#ffd700] hover:underline flex items-center gap-1 mr-1 font-sans"
                        title={`نسخ صورة الصفحة ${pNum}`}
                      >
                        <Copy className="w-3 h-3" />
                        <span>نسخ الصفحة</span>
                      </button>
                    </div>
                  </div>
                ))}
                {pageWindowEnd < (loadedPdfDoc.numPages || totalPages) && (
                  <button
                    type="button"
                    onClick={() =>
                      setPageWindowEnd((prev) =>
                        Math.min(loadedPdfDoc.numPages || totalPages, prev + 20)
                      )
                    }
                    className="px-4 py-2 rounded-lg bg-[#232532] hover:bg-[#2f3244] text-[#ffd700] border border-[#d4af37]/50 text-xs font-bold"
                  >
                    تحميل الصفحات التالية (ص {pageWindowEnd + 1} وما بعدها)
                  </button>
                )}
              </div>
            ) : loadedPdfDoc ? (
              <div className="flex flex-col items-center gap-4 w-full">
                <PdfPageCanvas
                  pdfDoc={loadedPdfDoc}
                  pageNumber={currentPageNum}
                  zoomSetting={pdfZoomSetting}
                  lazy={false}
                />
                {totalPages > 1 && (
                  <div className="flex items-center gap-3 bg-[#15161e] border border-[#2b2d3b] px-4 py-2 rounded-lg text-xs no-print">
                    <button
                      type="button"
                      onClick={goToPrevPage}
                      disabled={currentPageNum <= 1}
                      className="px-3 py-1.5 rounded bg-[#1f212d] hover:bg-[#2b2e3f] text-gray-200 disabled:opacity-35 flex items-center gap-1"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span>الصفحة السابقة</span>
                    </button>
                    <span className="font-mono text-[#ffd700]">
                      ص {currentPageNum} / {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={goToNextPage}
                      disabled={currentPageNum >= totalPages}
                      className="px-3 py-1.5 rounded bg-[#d4af37] hover:bg-[#ffd700] text-black font-bold disabled:opacity-35 flex items-center gap-1"
                    >
                      <span>الصفحة التالية</span>
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : showPdfView && book.pdfDataUrl ? (
          <div className="flex-1 bg-[#181920] flex flex-col">
            <iframe
              src={book.pdfDataUrl}
              title={book.title}
              className="w-full h-full border-0"
            />
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            onScroll={handleContinuousScroll}
            className={`flex-1 overflow-y-auto p-4 sm:p-8 pb-20 flex flex-col items-center gap-6 transition-colors ${paperStyles.outerBg}`}
          >
            {viewLayout === 'continuous' && pageWindowStart > 1 && (
              <button
                type="button"
                onClick={() => setPageWindowStart((prev) => Math.max(1, prev - 20))}
                className="px-4 py-1.5 rounded-lg bg-[#1b1c26] hover:bg-[#252736] text-[#ffd700] border border-[#d4af37]/40 text-xs font-semibold no-print"
              >
                عرض الصفحات السابقة (من صفحة {Math.max(1, pageWindowStart - 20)})
              </button>
            )}

            {(viewLayout === 'continuous'
              ? Array.from(
                  { length: pageWindowEnd - pageWindowStart + 1 },
                  (_, idx) => pageWindowStart + idx
                ).map(
                  (pNum) =>
                    book.pages.find((p) => p.pageNumber === pNum) || {
                      pageNumber: pNum,
                      text: 'لا يوجد محتوى مفهرس في هذه الصفحة.',
                      chapterTitle: `صفحة ${pNum}`,
                    }
                )
              : [currentPage]
            ).map((pageItem) => {
              const split = splitBookPageFootnotes(pageItem.text);
              const pageNoteObj = notes.find(
                (n) => n.bookId === book.id && n.pageNumber === pageItem.pageNumber
              );
              const noteForCard =
                pageItem.pageNumber === currentPageNum
                  ? pageNoteText
                  : pageNoteObj?.content || '';
              const showCanvasForImagePage =
                Boolean(book.hasPdfBinary && loadedPdfDoc && isPlaceholderPageText(pageItem.text));

              return (
                <div
                  key={pageItem.pageNumber}
                  ref={(el) => {
                    if (el) pageRefsMap.current.set(pageItem.pageNumber, el);
                    else pageRefsMap.current.delete(pageItem.pageNumber);
                  }}
                  data-page-container={pageItem.pageNumber}
                  className={`w-full max-w-4xl border rounded-lg p-6 sm:p-10 shadow-xl space-y-5 shrink-0 ${paperStyles.card}`}
                >
                  {/* Scholarly Shamela Page Header */}
                  <div
                    className={`border-b pb-3.5 flex flex-wrap items-center justify-between text-xs gap-2 ${paperStyles.divider}`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className={`font-bold text-sm ${paperStyles.headerTitle}`}>
                        {book.title}
                      </div>
                      {pageItem.chapterTitle && (
                        <div className={`font-medium ${paperStyles.headerSub}`}>
                          {pageItem.chapterTitle}
                        </div>
                      )}
                    </div>
                    <div className="text-left font-mono tabular-nums shrink-0">
                      <span className={paperStyles.headerSub}>الجزء ١ · </span>
                      <strong className={`text-sm ${paperStyles.headerTitle}`}>
                        ص: {pageItem.pageNumber}
                      </strong>
                    </div>
                  </div>

                  {/* Book Body (المتن) OR auto-rendered PDF canvas for scanned/image-only pages */}
                  {showCanvasForImagePage ? (
                    <div className="flex flex-col items-center gap-3 py-2">
                      <PdfPageCanvas
                        pdfDoc={loadedPdfDoc}
                        pageNumber={pageItem.pageNumber}
                        zoomSetting={pdfZoomSetting}
                        scrollRootRef={scrollContainerRef}
                        lazy={viewLayout === 'continuous'}
                      />
                    </div>
                  ) : (
                    <article
                      className={`leading-[2.1] whitespace-pre-wrap transition-all text-justify ${
                        paperStyles.article
                      } ${
                        fontFamily === 'amiri'
                          ? 'font-amiri'
                          : fontFamily === 'scheherazade'
                          ? 'font-scheherazade'
                          : 'font-cairo'
                      }`}
                      style={{ fontSize: `${fontSize}px` }}
                      dir="rtl"
                    >
                      {renderHighlightedContent(split.mainText)}
                    </article>
                  )}

                  {/* Shamela Footnotes / Researcher Margin Section (الهامش والحاشية) */}
                  {(split.footnotes.length > 0 || noteForCard.trim()) && (
                    <div className={`pt-4 mt-6 border-t ${paperStyles.divider} space-y-2`}>
                      <div className={`text-xs font-mono ${paperStyles.footnote}`}>
                        ـــــــــــــــــــــــــــــ
                      </div>
                      {split.footnotes.map((fn, idx) => (
                        <p
                          key={idx}
                          className={`text-xs sm:text-sm font-amiri leading-relaxed ${paperStyles.footnote}`}
                        >
                          {hideTashkeel ? removeTashkeel(fn) : fn}
                        </p>
                      ))}
                      {noteForCard.trim() && (
                        <div className={`text-xs leading-relaxed pt-1 ${paperStyles.footnote}`}>
                          <strong>[حاشية الباحث]: </strong>
                          {noteForCard}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Scholarly Page Footer + Bottom Single-Page Navigation */}
                  <div
                    className={`border-t pt-3.5 mt-6 flex flex-wrap items-center justify-between text-[11px] gap-2 ${paperStyles.divider} ${paperStyles.footerText}`}
                  >
                    <div>
                      المؤلف: {book.author} · {book.publisher || 'طبعة معتمدة'} ({book.year || '—'})
                    </div>
                    <div className="flex items-center gap-3 no-print">
                      {viewLayout === 'single' && totalPages > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={goToPrevPage}
                            disabled={currentPageNum <= 1}
                            className={`${paperStyles.footerBtn} disabled:opacity-35 flex items-center gap-0.5 font-semibold`}
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                            السابقة
                          </button>
                          <button
                            type="button"
                            onClick={goToNextPage}
                            disabled={currentPageNum >= totalPages}
                            className={`${paperStyles.footerBtn} disabled:opacity-35 flex items-center gap-0.5 font-bold`}
                          >
                            التالية
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownloadBook('doc')}
                        className={`${paperStyles.footerBtn} hover:underline flex items-center gap-1 font-medium`}
                      >
                        <FileDown className="w-3 h-3" />
                        تصدير Word
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyPageCitation(pageItem.pageNumber)}
                        className={`${paperStyles.footerBtn} hover:underline flex items-center gap-1 font-medium`}
                      >
                        <Copy className="w-3 h-3" />
                        {isPlaceholderPageText(pageItem.text) ? 'نسخ صورة الصفحة' : 'نسخ مع التوثيق'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {viewLayout === 'continuous' && pageWindowEnd < totalPages && (
              <button
                type="button"
                onClick={() => setPageWindowEnd((prev) => Math.min(totalPages, prev + 20))}
                className="px-5 py-2 rounded-lg bg-[#232532] hover:bg-[#2f3244] text-[#ffd700] border border-[#d4af37]/50 text-xs font-bold no-print"
              >
                تحميل الصفحات التالية (ص {pageWindowEnd + 1} وما بعدها)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
