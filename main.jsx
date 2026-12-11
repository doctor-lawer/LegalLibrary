import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';

const STORAGE_KEY = 'talaat_legal_library_data_v1';

const DEFAULT_DATA = {
  branches: [
    {
      id: 'civil',
      name: 'القانون المدني',
      judgments: [
        {
          id: 'j1',
          title: 'الطعن رقم 142 لسنة 85 ق — بطلان العقد والمسؤولية المدنية',
          sourceType: 'مرجع أساسي',
          notes: 'مبدأ قضائي مسجل ضمن فروع القانون المدني وأحكام النقض.'
        }
      ],
      importedFiles: []
    },
    {
      id: 'criminal',
      name: 'القانون الجنائي',
      judgments: [
        {
          id: 'j2',
          title: 'الطعن رقم 8910 لسنة 90 ق — أركان الجريمة وتقدير الأدلة',
          sourceType: 'مرجع أساسي',
          notes: 'مبدأ قضائي مسجل ضمن فروع القانون الجنائي.'
        }
      ],
      importedFiles: []
    },
    {
      id: 'cassation',
      name: 'أحكام النقض',
      judgments: [
        {
          id: 'j3',
          title: 'مجموعة المبادئ القانونية — نقض مدني وجنائي وإداري',
          sourceType: 'تفريع تلقائي',
          notes: 'يعرض تلقائياً كافة الأحكام المضافة عبر الفروع القانونية.'
        }
      ],
      importedFiles: []
    }
  ]
};

function loadLibraryState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DATA;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.branches) || parsed.branches.length === 0) {
      return DEFAULT_DATA;
    }
    return parsed;
  } catch {
    return DEFAULT_DATA;
  }
}

function LegalLibraryApp() {
  const [library, setLibrary] = useState(loadLibraryState);
  const [selectedBranchId, setSelectedBranchId] = useState(() => loadLibraryState().branches[0].id);
  const [branchInput, setBranchInput] = useState('');
  const [judgmentTitle, setJudgmentTitle] = useState('');
  const [judgmentNotes, setJudgmentNotes] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const fileInputRef = useRef(null);
  const backupInputRef = useRef(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
    } catch {
      setStatusMessage('تعذر حفظ التغييرات في التخزين المحلي.');
    }
  }, [library]);

  const activeBranch =
    library.branches.find((item) => item.id === selectedBranchId) || library.branches[0];

  const allJudgments = library.branches.flatMap((branch) =>
    branch.judgments.map((j) => ({ ...j, branchName: branch.name, branchId: branch.id }))
  );

  const visibleJudgments =
    activeBranch?.id === 'cassation'
      ? allJudgments
      : (activeBranch?.judgments || []).map((j) => ({
          ...j,
          branchName: activeBranch.name,
          branchId: activeBranch.id
        }));

  const filteredJudgments = visibleJudgments.filter((item) => {
    const q = searchQuery.trim();
    if (!q) return true;
    return (
      item.title.includes(q) ||
      (item.notes && item.notes.includes(q)) ||
      (item.branchName && item.branchName.includes(q))
    );
  });

  function handleAddBranch(e) {
    e.preventDefault();
    const name = branchInput.trim();
    if (!name) return;

    const newBranch = {
      id: `branch_${Date.now()}`,
      name,
      judgments: [],
      importedFiles: []
    };

    setLibrary((prev) => ({
      ...prev,
      branches: [...prev.branches, newBranch]
    }));
    setSelectedBranchId(newBranch.id);
    setBranchInput('');
    setStatusMessage(`تمت إضافة الفرع القانوني: ${name}`);
  }

  function handleAddJudgment(e) {
    e.preventDefault();
    const title = judgmentTitle.trim();
    if (!title || !activeBranch) return;

    const entry = {
      id: `judgment_${Date.now()}`,
      title,
      sourceType: activeBranch.id === 'cassation' ? 'حكم نقض مباشر' : 'مرتبط بالفرع',
      notes: judgmentNotes.trim()
    };

    setLibrary((prev) => ({
      ...prev,
      branches: prev.branches.map((branch) =>
        branch.id === activeBranch.id
          ? { ...branch, judgments: [entry, ...branch.judgments] }
          : branch
      )
    }));

    setJudgmentTitle('');
    setJudgmentNotes('');
    setStatusMessage('تمت إضافة الحكم والمرجع وحفظه.');
  }

  function handleFilesSelected(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length || !activeBranch) return;

    const records = files.map((file) => ({
      id: `file_${Date.now()}_${file.name}`,
      name: file.name,
      sizeKb: Math.max(1, Math.round(file.size / 1024)),
      type: file.type || 'ملف مرفق'
    }));

    setLibrary((prev) => ({
      ...prev,
      branches: prev.branches.map((branch) =>
        branch.id === activeBranch.id
          ? { ...branch, importedFiles: [...records, ...(branch.importedFiles || [])] }
          : branch
      )
    }));

    e.target.value = '';
    setStatusMessage(`تم إرفاق ${records.length} ملف ضمن فرع ${activeBranch.name}.`);
  }

  function handleExportBackup() {
    const blob = new Blob([JSON.stringify(library, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `legal-library-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatusMessage('تم تصدير نسخة احتياطية JSON بنجاح.');
  }

  function handleImportBackup(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (!Array.isArray(parsed.branches) || parsed.branches.length === 0) {
          setStatusMessage('ملف النسخة الاحتياطية غير صالح أو فارغ.');
          return;
        }
        setLibrary(parsed);
        setSelectedBranchId(parsed.branches[0].id);
        setStatusMessage('تم استيراد النسخة الاحتياطية JSON وتحديث المكتبة.');
      } catch {
        setStatusMessage('تعذر قراءة ملف JSON المحدد.');
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  }

  return (
    <div
      dir="rtl"
      style={{
        fontFamily: 'Tahoma, Segoe UI, Arial, sans-serif',
        backgroundColor: '#f8fafc',
        color: '#0f172a',
        minHeight: '100vh',
        padding: '1.5rem'
      }}
    >
      <div style={{ maxWidth: '1160px', margin: '0 auto' }}>
        <header
          style={{
            backgroundColor: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: '10px',
            padding: '1rem 1.25rem',
            marginBottom: '1.25rem',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <img
              src="./logo.png"
              alt="شعار المكتبة القانونية"
              style={{ width: '48px', height: '48px', objectFit: 'contain', borderRadius: '8px' }}
            />
            <div>
              <h1 style={{ margin: 0, fontSize: '1.5rem' }}>المكتبة القانونية</h1>
              <p style={{ margin: '0.25rem 0 0', color: '#475569', fontSize: '0.92rem' }}>
                تنظيم الفروع القانونية وأحكام النقض والمراجع المحلية
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث في الأحكام والمراجع..."
              style={{
                minWidth: '240px',
                padding: '0.55rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid #94a3b8',
                fontSize: '0.95rem'
              }}
            />
            <button
              type="button"
              onClick={handleExportBackup}
              style={{
                padding: '0.52rem 0.8rem',
                borderRadius: '8px',
                border: '1px solid #1e293b',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                cursor: 'pointer',
                fontSize: '0.88rem'
              }}
            >
              تصدير JSON
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportBackup}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              style={{
                padding: '0.52rem 0.8rem',
                borderRadius: '8px',
                border: '1px solid #1e293b',
                backgroundColor: '#f1f5f9',
                color: '#0f172a',
                cursor: 'pointer',
                fontSize: '0.88rem'
              }}
            >
              استيراد JSON
            </button>
          </div>
        </header>

        {statusMessage && (
          <div
            style={{
              backgroundColor: '#ecfdf5',
              border: '1px solid #6ee7b7',
              color: '#065f46',
              padding: '0.65rem 1rem',
              borderRadius: '8px',
              marginBottom: '1rem',
              fontSize: '0.92rem'
            }}
          >
            {statusMessage}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '290px 1fr', gap: '1.25rem' }}>
          <aside
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '10px',
              padding: '1rem',
              alignSelf: 'start'
            }}
          >
            <h2 style={{ marginTop: 0, fontSize: '1.1rem', marginBottom: '0.75rem' }}>
              الفروع القانونية
            </h2>

            <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 1rem 0' }}>
              {library.branches.map((branch) => {
                const isSelected = branch.id === activeBranch?.id;
                const count =
                  branch.id === 'cassation' ? allJudgments.length : branch.judgments.length;

                return (
                  <li key={branch.id} style={{ marginBottom: '0.45rem' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedBranchId(branch.id)}
                      style={{
                        width: '100%',
                        textAlign: 'right',
                        padding: '0.6rem 0.75rem',
                        borderRadius: '8px',
                        border: isSelected ? '1px solid #1e293b' : '1px solid #e2e8f0',
                        backgroundColor: isSelected ? '#1e293b' : '#f8fafc',
                        color: isSelected ? '#ffffff' : '#0f172a',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '0.95rem'
                      }}
                    >
                      <span>{branch.name}</span>
                      <span style={{ fontSize: '0.82rem', opacity: 0.85 }}>{count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <form onSubmit={handleAddBranch} style={{ display: 'flex', gap: '0.4rem' }}>
              <input
                type="text"
                value={branchInput}
                onChange={(e) => setBranchInput(e.target.value)}
                placeholder="اسم فرع قانوني جديد"
                style={{
                  flex: 1,
                  padding: '0.48rem 0.6rem',
                  borderRadius: '8px',
                  border: '1px solid #94a3b8'
                }}
              />
              <button
                type="submit"
                style={{
                  padding: '0.48rem 0.8rem',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#0f172a',
                  color: '#ffffff',
                  cursor: 'pointer'
                }}
              >
                إضافة
              </button>
            </form>
          </aside>

          <section
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '10px',
              padding: '1.15rem'
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                borderBottom: '1px solid #e2e8f0',
                paddingBottom: '0.8rem',
                marginBottom: '1rem'
              }}
            >
              <h2 style={{ margin: 0, fontSize: '1.2rem' }}>{activeBranch?.name}</h2>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                  onChange={handleFilesSelected}
                  style={{ display: 'none' }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    padding: '0.5rem 0.85rem',
                    borderRadius: '8px',
                    border: '1px solid #1e293b',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    cursor: 'pointer',
                    fontSize: '0.9rem'
                  }}
                >
                  إرفاق PDF / صور / Word
                </button>
              </div>
            </div>

            <form
              onSubmit={handleAddJudgment}
              style={{
                display: 'grid',
                gap: '0.6rem',
                marginBottom: '1.25rem',
                backgroundColor: '#f8fafc',
                padding: '0.9rem',
                borderRadius: '8px',
                border: '1px solid #e2e8f0'
              }}
            >
              <input
                type="text"
                value={judgmentTitle}
                onChange={(e) => setJudgmentTitle(e.target.value)}
                placeholder="عنوان الحكم أو المرجع القانوني (مثال: طعن نقض مدني رقم ...)"
                style={{
                  padding: '0.55rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid #94a3b8'
                }}
              />
              <textarea
                rows={2}
                value={judgmentNotes}
                onChange={(e) => setJudgmentNotes(e.target.value)}
                placeholder="ملخص أو ملاحظات قانونية (اختياري)"
                style={{
                  padding: '0.55rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid #94a3b8',
                  resize: 'vertical'
                }}
              />
              <div>
                <button
                  type="submit"
                  style={{
                    padding: '0.5rem 1rem',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: '#1e293b',
                    color: '#ffffff',
                    cursor: 'pointer'
                  }}
                >
                  حفظ في الفرع الحالي
                </button>
              </div>
            </form>

            <div>
              <h3 style={{ marginTop: 0, fontSize: '1.05rem' }}>
                الأحكام والمراجع المسجلة ({filteredJudgments.length})
              </h3>

              {filteredJudgments.length === 0 ? (
                <p style={{ color: '#64748b' }}>لا توجد عناصر مطابقة للعرض حالياً.</p>
              ) : (
                <div style={{ display: 'grid', gap: '0.65rem' }}>
                  {filteredJudgments.map((item) => (
                    <article
                      key={item.id}
                      style={{
                        border: '1px solid #e2e8f0',
                        borderRadius: '8px',
                        padding: '0.8rem 1rem',
                        backgroundColor: '#ffffff'
                      }}
                    >
                      <div style={{ fontWeight: 'bold', marginBottom: '0.25rem' }}>{item.title}</div>
                      <div style={{ fontSize: '0.82rem', color: '#475569', marginBottom: '0.35rem' }}>
                        الفرع: {item.branchName} — {item.sourceType}
                      </div>
                      {item.notes && (
                        <p style={{ margin: 0, color: '#334155', fontSize: '0.92rem' }}>{item.notes}</p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>

            {(activeBranch?.importedFiles || []).length > 0 && (
              <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #e2e8f0' }}>
                <h3 style={{ marginTop: 0, fontSize: '1.05rem' }}>الملفات المرفقة في هذا الفرع</h3>
                <ul style={{ paddingRight: '1.2rem', margin: 0, lineHeight: 1.8 }}>
                  {activeBranch.importedFiles.map((file) => (
                    <li key={file.id}>
                      {file.name} ({file.sizeKb} KB)
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <LegalLibraryApp />
  </React.StrictMode>
);
