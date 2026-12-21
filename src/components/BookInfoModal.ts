import React, { useState, useEffect } from 'react';
import { LegalBook, LegalBranch } from '../types/library';
import {
  Info,
  User,
  Building,
  Calendar,
  Layers,
  Copy,
  Check,
  Trash2,
  X,
  Pencil,
  Save,
  FileDown,
} from 'lucide-react';
import { formatLegalCitation } from '../utils/arabicUtils';
import { exportBookAsText, exportBookAsHtmlDoc } from '../utils/shamelaUtils';

interface BookInfoModalProps {
  book: LegalBook;
  branch?: LegalBranch;
  branches?: LegalBranch[];
  isOpen: boolean;
  onClose: () => void;
  onDeleteBook: (bookId: string) => void;
  onUpdateBook?: (book: LegalBook) => Promise<void> | void;
}

export const BookInfoModal: React.FC<BookInfoModalProps> = ({
  book,
  branch,
  branches = [],
  isOpen,
  onClose,
  onDeleteBook,
  onUpdateBook,
}) => {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [publisher, setPublisher] = useState(book.publisher || '');
  const [year, setYear] = useState(book.year || '');
  const [edition, setEdition] = useState(book.edition || '');
  const [branchId, setBranchId] = useState(book.branchId);
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    setTitle(book.title);
    setAuthor(book.author);
    setPublisher(book.publisher || '');
    setYear(book.year || '');
    setEdition(book.edition || '');
    setBranchId(book.branchId);
    setIsEditing(false);
    setSavedFeedback(false);
  }, [book, isOpen]);

  if (!isOpen) return null;

  const handleCopyBibliography = () => {
    const biblio = formatLegalCitation(
      book.title,
      book.author,
      1,
      book.publisher,
      book.year,
      undefined,
      book.edition
    );
    navigator.clipboard.writeText(biblio);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !onUpdateBook) return;
    await onUpdateBook({
      ...book,
      title: title.trim(),
      author: author.trim() || 'مؤلف غير محدد',
      publisher: publisher.trim() || undefined,
      year: year.trim() || undefined,
      edition: edition.trim() || undefined,
      branchId,
    });
    setIsEditing(false);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 2500);
  };

  const handleExportBook = (format: 'txt' | 'doc') => {
    const brName = branch?.name || 'القانون';
    const content =
      format === 'txt'
        ? exportBookAsText(book, brName)
        : exportBookAsHtmlDoc(book, brName);
    const mime =
      format === 'txt'
        ? 'text/plain;charset=utf-8'
        : 'application/msword;charset=utf-8';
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

  const handleDelete = () => {
    if (confirm(`هل أنت متأكد من حذف كتاب "${book.title}" نهائياً من المكتبة؟`)) {
      onDeleteBook(book.id);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-lg bg-[#111218] border border-[#d4af37]/60 rounded-xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-[#171822] border-b border-[#2b2d3d] px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[#272316] border border-[#d4af37]/40">
              <Info className="w-5 h-5 text-[#ffd700]" />
            </div>
            <div>
              <h3 className="font-bold text-[#f5ecd0] text-base">
                بطاقة الكتاب وتوثيقه العلمي
              </h3>
              <p className="text-xs text-gray-400">
                عرض وتعديل بيانات الكتاب أو تصديره بنظام المكتبة الشاملة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق بطاقة الكتاب"
            className="text-gray-400 hover:text-white p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-xs text-gray-200">
          {savedFeedback && (
            <div className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/50 text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>تم حفظ تعديلات بطاقة الكتاب بنجاح.</span>
            </div>
          )}

          {isEditing ? (
            <form
              onSubmit={handleSaveEdit}
              className="bg-[#0c0d13] border border-[#262837] rounded-lg p-4 space-y-3"
            >
              <div>
                <label className="text-gray-400 block mb-1">عنوان الكتاب:</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full bg-[#151620] border border-[#323548] focus:border-[#d4af37] rounded px-3 py-1.5 text-gray-100 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-gray-400 block mb-1">المؤلف:</label>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    className="w-full bg-[#151620] border border-[#323548] focus:border-[#d4af37] rounded px-3 py-1.5 text-gray-100 outline-none"
                  />
                </div>
                <div>
                  <label className="text-gray-400 block mb-1">القسم / الفرع:</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full bg-[#151620] border border-[#323548] focus:border-[#d4af37] rounded px-2.5 py-1.5 text-gray-100 outline-none"
                  >
                    {branches.map((br) => (
                      <option key={br.id} value={br.id}>
                        {br.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-gray-400 block mb-1">المطبعة / دار النشر:</label>
                  <input
                    type="text"
                    value={publisher}
                    onChange={(e) => setPublisher(e.target.value)}
                    className="w-full bg-[#151620] border border-[#323548] focus:border-[#d4af37] rounded px-3 py-1.5 text-gray-100 outline-none"
                  />
                </div>
                <div>
                  <label className="text-gray-400 block mb-1">سنة النشر:</label>
                  <input
                    type="text"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="w-full bg-[#151620] border border-[#323548] focus:border-[#d4af37] rounded px-3 py-1.5 text-gray-100 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-gray-400 block mb-1">الطبعة:</label>
                <input
                  type="text"
                  value={edition}
                  onChange={(e) => setEdition(e.target.value)}
                  className="w-full bg-[#151620] border border-[#323548] focus:border-[#d4af37] rounded px-3 py-1.5 text-gray-100 outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-3 py-1.5 rounded bg-[#222431] text-gray-300 hover:text-white"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[#d4af37] hover:bg-[#e5c14d] text-black font-bold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>حفظ التعديلات</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="bg-[#0c0d13] border border-[#262837] rounded-lg p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] text-gray-400 block mb-1">
                    عنوان الكتاب:
                  </span>
                  <h2 className="text-base font-bold text-[#ffd700] leading-snug">
                    {book.title}
                  </h2>
                </div>
                {onUpdateBook && (
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="px-2.5 py-1 rounded bg-[#1d1f2b] hover:bg-[#2a2d3d] text-[#ffd700] border border-[#35384b] flex items-center gap-1 shrink-0"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>تعديل</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#1e202d]">
                <div>
                  <span className="text-gray-400 block mb-0.5">المؤلف:</span>
                  <span className="font-semibold text-gray-100 flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-[#d4af37]" />
                    {book.author}
                  </span>
                </div>

                <div>
                  <span className="text-gray-400 block mb-0.5">القسم العلمي:</span>
                  <span className="font-semibold text-gray-100 flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5 text-[#d4af37]" />
                    {branch?.name || 'فرع قانوني'}
                  </span>
                </div>

                <div>
                  <span className="text-gray-400 block mb-0.5">
                    المطبعة / دار النشر:
                  </span>
                  <span className="font-semibold text-gray-100 flex items-center gap-1">
                    <Building className="w-3.5 h-3.5 text-[#d4af37]" />
                    {book.publisher || 'غير محدد'}
                  </span>
                </div>

                <div>
                  <span className="text-gray-400 block mb-0.5">
                    سنة النشر والطبعة:
                  </span>
                  <span className="font-semibold text-gray-100 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-[#d4af37]" />
                    {book.year ? `${book.year}م` : '—'} ({book.edition || 'طبعة معتمدة'})
                  </span>
                </div>

                <div>
                  <span className="text-gray-400 block mb-0.5">
                    عدد الصفحات المفهرسة:
                  </span>
                  <span className="font-mono tabular-nums font-bold text-[#ffd700] text-sm">
                    {book.totalPages || book.pages.length} صفحة
                  </span>
                </div>

                {book.pdfFileName && (
                  <div>
                    <span className="text-gray-400 block mb-0.5">ملف المصدر:</span>
                    <span className="font-mono text-gray-300 truncate block">
                      {book.pdfFileName}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Export & Citation Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyBibliography}
                className="px-3 py-2 bg-[#252737] hover:bg-[#303348] text-[#ffd700] border border-[#d4af37]/40 rounded-lg flex items-center gap-1.5 font-semibold transition"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? 'تم النسخ' : 'نسخ التوثيق'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportBook('txt')}
                className="px-3 py-2 bg-[#1a1c26] hover:bg-[#242736] text-emerald-300 border border-emerald-500/30 rounded-lg flex items-center gap-1.5 font-semibold transition"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>تصدير TXT</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportBook('doc')}
                className="px-3 py-2 bg-[#1a1c26] hover:bg-[#242736] text-indigo-300 border border-indigo-500/30 rounded-lg flex items-center gap-1.5 font-semibold transition"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>تصدير Word</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleDelete}
              className="px-3 py-2 text-red-400 hover:text-red-300 hover:bg-red-950/40 border border-red-500/30 rounded-lg flex items-center gap-1.5 transition text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف الكتاب</span>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-[#171822] border-t border-[#2b2d3d] px-5 py-3 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-1.5 bg-[#252736] hover:bg-[#303346] text-gray-200 text-xs font-semibold rounded transition"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
