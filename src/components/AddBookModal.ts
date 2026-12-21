import React, { useState, useRef, useEffect } from 'react';
import { LegalBranch, LegalBook, BookPage } from '../types/library';
import { parseBookFile } from '../services/pdfParser';
import { StorageService } from '../services/storage';
import {
  Upload,
  FileText,
  FolderOpen,
  CheckCircle,
  AlertCircle,
  X,
  Plus,
  BookOpen,
  Building,
  User,
  Calendar,
  Layers,
  Loader2,
  RotateCcw
} from 'lucide-react';

interface AddBookModalProps {
  branches: LegalBranch[];
  isOpen: boolean;
  onClose: () => void;
  onAddBook?: (book: LegalBook) => Promise<void> | void;
  onAddBooks?: (books: LegalBook[], newBranches?: LegalBranch[]) => Promise<void> | void;
  onOpenBranchManager: () => void;
}

interface ExtractedDraftBook {
  file: File;
  relativePath: string;
  subFolderBranch: string;
  title: string;
  author: string;
  publisher: string;
  year: string;
  edition: string;
  totalPages: number;
  pages: BookPage[];
  isScanned: boolean;
  pdfBuffer?: ArrayBuffer;
}

const SUPPORTED_BOOK_EXT = /\.(pdf|txt)$/i;
const IGNORED_SYSTEM_FILE = /^(\._|\.|~\$|desktop\.ini$|thumbs\.db$)/i;

// Recursively traverse dropped directory entries (Chrome/Edge/Firefox FileSystem API)
async function collectFilesFromEntry(entry: any, parentPath = ''): Promise<Array<{ file: File; relPath: string }>> {
  if (!entry) return [];

  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file(
        (file: File) => {
          const relPath = parentPath ? `${parentPath}/${file.name}` : file.name;
          resolve([{ file, relPath }]);
        },
        () => resolve([])
      );
    });
  }

  if (entry.isDirectory) {
    const dirReader = entry.createReader();
    const allEntries: any[] = [];

    // readEntries() may return batches (e.g. max 100 in Chromium); loop until empty
    const readBatch = (): Promise<any[]> =>
      new Promise((resolve) => {
        dirReader.readEntries(
          (entries: any[]) => resolve(entries || []),
          () => resolve([])
        );
      });

    while (true) {
      const batch = await readBatch();
      if (!batch || batch.length === 0) break;
      allEntries.push(...batch);
    }

    const nextParent = parentPath ? `${parentPath}/${entry.name}` : entry.name;
    const nestedResults: Array<{ file: File; relPath: string }> = [];
    for (const child of allEntries) {
      const childFiles = await collectFilesFromEntry(child, nextParent);
      nestedResults.push(...childFiles);
    }
    return nestedResults;
  }

  return [];
}

function extractSubFolderBranchName(relPath: string): string {
  const parts = relPath.split(/[\\/]/).filter(Boolean);
  // e.g. "مكتبة القانون/القانون المدني/كتاب.pdf" -> "القانون المدني"
  if (parts.length >= 3) {
    return parts[parts.length - 2].trim();
  }
  return '';
}

export const AddBookModal: React.FC<AddBookModalProps> = ({
  branches,
  isOpen,
  onClose,
  onAddBook,
  onAddBooks,
  onOpenBranchManager,
}) => {
  const [selectedBranchId, setSelectedBranchId] = useState<string>(branches[0]?.id || 'civil');
  const [autoBranchFromSubfolders, setAutoBranchFromSubfolders] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<{ type: 'info' | 'warning' | 'error'; text: string } | null>(null);
  const [extractedBooks, setExtractedBooks] = useState<ExtractedDraftBook[]>([]);
  const [activePreviewIndex, setActivePreviewIndex] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Attach non-standard webkitdirectory / directory attributes safely onto folder input
  const setFolderInputAttributes = (el: HTMLInputElement | null) => {
    folderInputRef.current = el;
    if (el) {
      el.webkitdirectory = true;
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
      el.setAttribute('mozdirectory', '');
    }
  };

  // Sync selectedBranchId if branches list updates
  useEffect(() => {
    if (branches.length > 0 && !branches.some(b => b.id === selectedBranchId)) {
      setSelectedBranchId(branches[0].id);
    }
  }, [branches, selectedBranchId]);

  const resetModalState = () => {
    setExtractedBooks([]);
    setActivePreviewIndex(0);
    setProgressText('');
    setProgressPercent(0);
    setStatusMessage(null);
    setIsProcessing(false);
    setIsDragging(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (folderInputRef.current) folderInputRef.current.value = '';
  };

  const handleClose = () => {
    if (isProcessing || isSaving) return;
    resetModalState();
    onClose();
  };

  if (!isOpen) return null;

  const processBookEntries = async (entries: Array<{ file: File; relPath: string }>) => {
    setStatusMessage(null);

    const validEntries = entries.filter(({ file }) => {
      if (!file || !file.name) return false;
      if (IGNORED_SYSTEM_FILE.test(file.name)) return false;
      return SUPPORTED_BOOK_EXT.test(file.name);
    });

    const ignoredCount = entries.length - validEntries.length;

    if (validEntries.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'لم يتم العثور على أي كتب بصيغة PDF أو TXT صالحة داخل المجلد أو الملفات المختارة. تأكد من أن المجلد يحتوي على ملفات PDF أو TXT.'
      });
      return;
    }

    // Sort files naturally by path/name so folder books import in order
    validEntries.sort((a, b) => a.relPath.localeCompare(b.relPath, 'ar', { numeric: true }));

    setIsProcessing(true);
    setProgressPercent(0);
    const parsedList: ExtractedDraftBook[] = [];
    const failedFiles: Array<{ name: string; reason: string }> = [];

    for (let f = 0; f < validEntries.length; f++) {
      const { file, relPath } = validEntries[f];
      const basePct = Math.round((f / validEntries.length) * 100);
      setProgressPercent(basePct);
      setProgressText(`جاري قراءة واستخراج الكتاب ${f + 1} من ${validEntries.length}: (${file.name})...`);

      try {
        const result = await parseBookFile(file, (curr, tot) => {
          const innerFrac = tot > 0 ? curr / tot : 1;
          const totalPct = Math.min(99, Math.round(((f + innerFrac) / validEntries.length) * 100));
          setProgressPercent(totalPct);
          setProgressText(`كتاب (${f + 1}/${validEntries.length}): "${file.name}" — صفحة ${curr} من ${tot}`);
        });

        parsedList.push({
          file,
          relativePath: relPath,
          subFolderBranch: extractSubFolderBranchName(relPath),
          title: result.title,
          author: result.author,
          publisher: result.publisher,
          year: result.year,
          edition: result.edition,
          totalPages: result.pages.length,
          pages: result.pages,
          isScanned: result.isScanned,
          pdfBuffer: result.pdfBuffer
        });
      } catch (err: any) {
        console.error(`Failed to parse book file "${file.name}":`, err);
        failedFiles.push({
          name: file.name,
          reason: err?.message || 'ملف تالف أو محمي بكلمة مرور أو تعذر فتحه'
        });
      }
    }

    setProgressPercent(100);
    setExtractedBooks(parsedList);
    setActivePreviewIndex(0);
    setIsProcessing(false);
    setProgressText('');

    if (parsedList.length === 0 && failedFiles.length > 0) {
      setStatusMessage({
        type: 'error',
        text: `تعذرت قراءة الملف (${failedFiles[0].name}): ${failedFiles[0].reason}. لم تتم إضافة أي كتاب وهمي؛ يرجى التحقق من سلامة الملف أو صيغته.`
      });
    } else if (ignoredCount > 0 || failedFiles.length > 0) {
      const notes: string[] = [];
      if (ignoredCount > 0) notes.push(`تم استبعاد ${ignoredCount} ملفاً غير مدعوم`);
      if (failedFiles.length > 0) {
        notes.push(`تعذر فتح ${failedFiles.length} ملف (${failedFiles.map(x => x.name).join('، ')})`);
      }
      setStatusMessage({ type: failedFiles.length > 0 ? 'warning' : 'info', text: notes.join(' • ') });
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    const entries = files.map(file => ({
      file,
      relPath: (file as any).webkitRelativePath || file.name
    }));
    await processBookEntries(entries);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isProcessing) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isProcessing) return;

    const dt = e.dataTransfer;
    if (!dt) return;

    // Use FileSystem Entry API if available to recursively expand dropped folders
    if (dt.items && dt.items.length > 0) {
      const collected: Array<{ file: File; relPath: string }> = [];
      const items = Array.from(dt.items);
      const topEntries: any[] = [];

      for (const item of items) {
        if (item.kind === 'file') {
          const entry = (item as any).webkitGetAsEntry ? (item as any).webkitGetAsEntry() : null;
          if (entry) {
            topEntries.push(entry);
          } else {
            const f = item.getAsFile();
            if (f) collected.push({ file: f, relPath: f.name });
          }
        }
      }

      if (topEntries.length > 0) {
        setStatusMessage({ type: 'info', text: 'جاري مسح المجلدات واكتشاف الكتب بداخلها...' });
        for (const entry of topEntries) {
          const filesFromEntry = await collectFilesFromEntry(entry);
          collected.push(...filesFromEntry);
        }
      }

      if (collected.length > 0) {
        await processBookEntries(collected);
        return;
      }
    }

    // Fallback to flat FileList
    if (dt.files && dt.files.length > 0) {
      const entries = Array.from(dt.files).map(file => ({
        file,
        relPath: (file as any).webkitRelativePath || file.name
      }));
      await processBookEntries(entries);
    }
  };

  const handleSaveAll = async () => {
    if (extractedBooks.length === 0 || isSaving) return;

    const createdBranches: LegalBranch[] = [];
    const branchByNameMap = new Map<string, string>();
    for (const br of branches) {
      branchByNameMap.set(br.name.trim().toLowerCase(), br.id);
    }

    const pdfEntries: Array<{ id: string; data: ArrayBuffer; fileName: string }> = [];

    const newBooks: LegalBook[] = extractedBooks.map((b, idx) => {
      let targetBranchId = selectedBranchId;

      if (autoBranchFromSubfolders && b.subFolderBranch) {
        const key = b.subFolderBranch.trim().toLowerCase();
        if (branchByNameMap.has(key)) {
          targetBranchId = branchByNameMap.get(key)!;
        } else {
          const newBrId = `br-folder-${Date.now()}-${createdBranches.length}`;
          const newBranch: LegalBranch = {
            id: newBrId,
            name: b.subFolderBranch.trim(),
            description: `تم إنشاؤه تلقائياً من مجلد: ${b.subFolderBranch.trim()}`,
            icon: 'Folder'
          };
          createdBranches.push(newBranch);
          branchByNameMap.set(key, newBrId);
          targetBranchId = newBrId;
        }
      }

      const targetBranchName =
        branches.find(br => br.id === targetBranchId)?.name ||
        createdBranches.find(br => br.id === targetBranchId)?.name ||
        'قانون';

      const bookId = `book-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`;
      const hasPdfBinary = !!(b.pdfBuffer && b.pdfBuffer.byteLength > 0);
      if (hasPdfBinary && b.pdfBuffer) {
        pdfEntries.push({ id: bookId, data: b.pdfBuffer, fileName: b.file.name });
      }

      return {
        id: bookId,
        title: b.title.trim() || 'كتاب قانوني بدون عنوان',
        author: b.author.trim() || 'مؤلف غير محدد',
        branchId: targetBranchId,
        publisher: b.publisher.trim() || 'دار نشر قانونية',
        year: b.year.trim() || new Date().getFullYear().toString(),
        edition: b.edition.trim() || 'الطبعة الأولى',
        totalPages: b.totalPages,
        pages: b.pages,
        hasPdfBinary,
        isScanned: b.isScanned,
        createdAt: Date.now() + idx,
        pdfFileName: b.file.name,
        tags: [targetBranchName]
      };
    });

    setIsSaving(true);
    setStatusMessage(null);
    try {
      if (pdfEntries.length > 0) {
        await StorageService.saveBookPdfBatch(pdfEntries);
      }
      if (onAddBooks) {
        await onAddBooks(newBooks, createdBranches.length > 0 ? createdBranches : undefined);
      } else if (onAddBook) {
        for (const b of newBooks) {
          await onAddBook(b);
        }
      }
      resetModalState();
      onClose();
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'تعذر حفظ الكتب في قاعدة البيانات المحلية. يرجى المحاولة مرة أخرى أو التحقق من مساحة التخزين.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const currentBook = extractedBooks[activePreviewIndex];
  const hasSubfolders = extractedBooks.some(b => !!b.subFolderBranch);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-[#111218] border border-[#d4af37]/60 rounded-xl shadow-[0_0_25px_rgba(212,175,55,0.25)] overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="bg-[#171822] border-b border-[#2b2d3d] px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[#272316] border border-[#d4af37]/40">
              <Upload className="w-5 h-5 text-[#ffd700]" />
            </div>
            <div>
              <h3 className="font-bold text-[#f5ecd0] text-base">إضافة كتب قانونية أو مجلد كتب كامل (PDF / TXT)</h3>
              <p className="text-xs text-gray-400">
                اختر الفرع فقط ثم حدد كتاباً أو مجلداً كاملاً وسيتعرف البرنامج تلقائياً على البيانات ويستخرج النصوص
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={isProcessing}
            className="text-gray-400 hover:text-white p-1 rounded transition disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Branch Selection & New Branch Action */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#ffd700] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#d4af37]" />
                الفرع القانوني التخصصي للكتب:
              </label>
              <button
                type="button"
                onClick={onOpenBranchManager}
                className="text-[11px] text-[#ffd700] hover:underline flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                إنشاء فرع قانوني جديد
              </button>
            </div>
            <select
              value={selectedBranchId}
              onChange={e => setSelectedBranchId(e.target.value)}
              disabled={isProcessing}
              className="w-full bg-[#0a0b0f] border border-[#2b2d3d] focus:border-[#d4af37] text-gray-200 text-xs sm:text-sm py-2 px-3 rounded-lg outline-none"
            >
              {branches.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {/* Status / Error Banner */}
          {statusMessage && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                statusMessage.type === 'error'
                  ? 'bg-red-950/40 border-red-500/50 text-red-200'
                  : 'bg-amber-950/30 border-amber-500/40 text-amber-200'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Hidden Inputs for Files & Folder */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt,application/pdf,text/plain"
            multiple
            onChange={handleFileInputChange}
            className="hidden"
            data-testid="file-upload-input"
          />
          <input
            ref={setFolderInputAttributes}
            type="file"
            multiple
            onChange={handleFileInputChange}
            className="hidden"
            data-testid="folder-upload-input"
          />

          {/* Upload Drop Area with Explicit File & Folder Buttons */}
          {extractedBooks.length === 0 && !isProcessing && (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center gap-4 transition ${
                isDragging
                  ? 'border-[#ffd700] bg-[#1d1a10] shadow-[0_0_20px_rgba(212,175,55,0.25)]'
                  : 'border-[#36384a] bg-[#0c0d12] hover:border-[#d4af37]/70'
              }`}
            >
              <div className="w-14 h-14 rounded-full bg-[#1b1c28] flex items-center justify-center border border-[#d4af37]/40">
                <FolderOpen className="w-7 h-7 text-[#ffd700]" />
              </div>

              <div className="text-center space-y-1">
                <p className="text-sm font-bold text-gray-100">
                  اختر مجلد كتب كامل أو ملفات PDF / TXT، أو اسحب المجلد وأفلته هنا
                </p>
                <p className="text-xs text-gray-400">
                  يقبل البرنامج رفع مجلدات كاملة (شاملة المجلدات الفرعية) ويستخرج تلقائياً جميع كتب PDF و TXT بداخلها
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="px-4 py-2.5 rounded-lg bg-gradient-to-r from-[#d4af37] to-[#aa820a] hover:from-[#e6be3b] hover:to-[#bd9211] text-black font-bold text-xs flex items-center gap-2 shadow-[0_0_12px_rgba(212,175,55,0.25)] transition cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4" />
                  <span>رفع مجلد كتب كامل (Folder)</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2.5 rounded-lg bg-[#1a1c26] hover:bg-[#252838] text-[#ffd700] border border-[#d4af37]/60 font-semibold text-xs flex items-center gap-2 transition cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>اختيار كتاب أو عدة كتب (PDF / TXT)</span>
                </button>
              </div>
            </div>
          )}

          {/* Progress / Loading state */}
          {isProcessing && (
            <div className="p-8 bg-[#0d0e14] border border-[#262836] rounded-xl text-center space-y-4">
              <Loader2 className="w-8 h-8 text-[#ffd700] animate-spin mx-auto" />
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-gray-200">{progressText}</p>
                <div className="w-full max-w-md mx-auto h-2.5 bg-[#1b1c26] rounded-full overflow-hidden border border-[#2e3040]">
                  <div
                    className="h-full bg-gradient-to-r from-[#d4af37] to-[#ffd700] transition-all duration-200"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <p className="text-[11px] font-mono text-[#ffd700]">{progressPercent}%</p>
              </div>
              <p className="text-xs text-gray-400">
                يجري تجهيز الفهارس وتفكيك الصفحات لتكون قابلة للبحث الفوري بدون إنترنت...
              </p>
            </div>
          )}

          {/* Extracted Books Review Form (Auto-detected details) */}
          {extractedBooks.length > 0 && currentBook && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#151620] px-3 py-2 rounded-lg border border-[#2b2d3d] text-xs">
                <span className="text-emerald-400 flex items-center gap-1.5 font-semibold">
                  <CheckCircle className="w-4 h-4" />
                  تم التعرف على {extractedBooks.length} كتاب بنجاح!
                </span>

                <div className="flex items-center gap-2 flex-wrap">
                  {extractedBooks.length > 1 && (
                    <div className="flex items-center gap-1 flex-wrap max-w-xs">
                      {extractedBooks.slice(0, 12).map((_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setActivePreviewIndex(i)}
                          className={`w-6 h-6 rounded text-xs font-mono font-bold ${
                            activePreviewIndex === i
                              ? 'bg-[#d4af37] text-black'
                              : 'bg-[#222432] text-gray-300 hover:text-white'
                          }`}
                        >
                          {i + 1}
                        </button>
                      ))}
                      {extractedBooks.length > 12 && (
                        <select
                          value={activePreviewIndex}
                          onChange={e => setActivePreviewIndex(Number(e.target.value))}
                          className="bg-[#0e0f14] border border-[#343647] text-[11px] text-gray-200 px-1.5 py-0.5 rounded outline-none"
                        >
                          {extractedBooks.map((bk, idx) => (
                            <option key={idx} value={idx}>
                              {idx + 1}. {bk.title.slice(0, 28)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={resetModalState}
                    className="text-[11px] text-gray-300 hover:text-[#ffd700] bg-[#1f212d] px-2 py-1 rounded border border-[#333648] flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>تغيير المجلد / الملفات</span>
                  </button>
                </div>
              </div>

              {/* Optional subfolder -> branch mapping checkbox */}
              {hasSubfolders && (
                <label className="flex items-center gap-2 bg-[#161722] border border-[#d4af37]/35 rounded-lg px-3 py-2 text-xs text-[#f3e5ab] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoBranchFromSubfolders}
                    onChange={e => setAutoBranchFromSubfolders(e.target.checked)}
                    className="accent-[#d4af37]"
                  />
                  <span>
                    تصنيف الكتب تلقائياً في أفرع حسب أسماء المجلدات الفرعية داخل المجلد المرفوع (أو اتركه غير محدد لإدراجها جميعاً في الفرع المختار أعلاه)
                  </span>
                </label>
              )}

              {/* Relative Path badge when imported from a folder */}
              {currentBook.relativePath && currentBook.relativePath !== currentBook.file.name && (
                <div className="text-[11px] text-gray-400 bg-[#0d0e14] border border-[#222432] px-3 py-1.5 rounded flex items-center gap-1.5 truncate">
                  <FolderOpen className="w-3.5 h-3.5 text-[#d4af37] shrink-0" />
                  <span className="truncate">المسار داخل المجلد: {currentBook.relativePath}</span>
                </div>
              )}

              {/* Editable Fields for the active extracted book */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-gray-400 font-medium flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5 text-[#d4af37]" />
                    عنوان الكتاب (المستخرج تلقائياً):
                  </label>
                  <input
                    type="text"
                    value={currentBook.title}
                    onChange={e => {
                      const updated = [...extractedBooks];
                      updated[activePreviewIndex].title = e.target.value;
                      setExtractedBooks(updated);
                    }}
                    className="w-full bg-[#090a0e] border border-[#2d2f3e] focus:border-[#d4af37] rounded p-2 text-gray-100 text-xs font-semibold outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-gray-400 font-medium flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-[#d4af37]" />
                    اسم المؤلف:
                  </label>
                  <input
                    type="text"
                    value={currentBook.author}
                    onChange={e => {
                      const updated = [...extractedBooks];
                      updated[activePreviewIndex].author = e.target.value;
                      setExtractedBooks(updated);
                    }}
                    className="w-full bg-[#090a0e] border border-[#2d2f3e] focus:border-[#d4af37] rounded p-2 text-gray-100 text-xs outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-gray-400 font-medium flex items-center gap-1">
                    <Building className="w-3.5 h-3.5 text-[#d4af37]" />
                    دار النشر / المطبعة:
                  </label>
                  <input
                    type="text"
                    value={currentBook.publisher}
                    onChange={e => {
                      const updated = [...extractedBooks];
                      updated[activePreviewIndex].publisher = e.target.value;
                      setExtractedBooks(updated);
                    }}
                    className="w-full bg-[#090a0e] border border-[#2d2f3e] focus:border-[#d4af37] rounded p-2 text-gray-100 text-xs outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-gray-400 font-medium flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-[#d4af37]" />
                    سنة النشر:
                  </label>
                  <input
                    type="text"
                    value={currentBook.year}
                    onChange={e => {
                      const updated = [...extractedBooks];
                      updated[activePreviewIndex].year = e.target.value;
                      setExtractedBooks(updated);
                    }}
                    className="w-full bg-[#090a0e] border border-[#2d2f3e] focus:border-[#d4af37] rounded p-2 text-gray-100 text-xs outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-gray-400 font-medium flex items-center gap-1">
                    <BookOpen className="w-3.5 h-3.5 text-[#d4af37]" />
                    الطبعة:
                  </label>
                  <input
                    type="text"
                    value={currentBook.edition}
                    onChange={e => {
                      const updated = [...extractedBooks];
                      updated[activePreviewIndex].edition = e.target.value;
                      setExtractedBooks(updated);
                    }}
                    className="w-full bg-[#090a0e] border border-[#2d2f3e] focus:border-[#d4af37] rounded p-2 text-gray-100 text-xs outline-none"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-gray-400 font-medium">عدد الصفحات المستخرجة:</label>
                  <div className="bg-[#090a0e] border border-[#2d2f3e] rounded p-2 text-gray-300 text-xs font-mono">
                    {currentBook.totalPages} صفحة
                    {currentBook.isScanned && (
                      <span className="mr-2 text-amber-400">(مستند مصور / OCR)</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Sample extracted text snippet */}
              <div className="bg-[#0b0c10] border border-[#242634] p-3 rounded-lg space-y-1">
                <span className="text-[11px] text-gray-400 font-semibold">
                  {currentBook.isScanned && currentBook.pdfBuffer
                    ? 'ملف PDF مصور — سيتم حفظ صفحات الملف الأصلية كاملةً وعرضها مباشرة داخل القارئ:'
                    : 'عينة من نص الصفحة الأولى:'}
                </span>
                <p className="text-xs text-gray-300 font-amiri line-clamp-3 leading-relaxed">
                  {currentBook.pages[0]?.text || '—'}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="bg-[#171822] border-t border-[#2b2d3d] px-5 py-3 flex items-center justify-between">
          <button
            type="button"
            onClick={handleClose}
            disabled={isProcessing || isSaving}
            className="px-4 py-1.5 text-xs text-gray-400 hover:text-white disabled:opacity-40"
          >
            إلغاء
          </button>

          {extractedBooks.length > 0 && (
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={isSaving}
              className="px-6 py-2 bg-gradient-to-r from-[#d4af37] to-[#aa820a] hover:from-[#e6be3b] hover:to-[#bd9211] text-black font-bold text-xs rounded-lg shadow-[0_0_15px_rgba(212,175,55,0.3)] transition flex items-center gap-1.5 disabled:opacity-60"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
              <span>
                {isSaving
                  ? 'جاري الحفظ والفهرسة...'
                  : `إدراج في المكتبة وفهرسة البحث (${extractedBooks.length} كتاب)`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
