import os, sys, re, shutil, sqlite3, subprocess, threading, queue, io
from pathlib import Path
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import fitz
from PIL import Image, ImageTk, ImageOps, ImageFilter
import pytesseract
import arabic_reshaper
from bidi.algorithm import get_display

NAME = "المكتبة القانونية الشاملة"

def rootdir():
    return Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent

DATA = rootdir() / "LibraryData"
BOOKS = DATA / "books"
DB = DATA / "library.sqlite3"

def tidy(s):
    return re.sub(r"\s+", " ", s or "").strip()

def norm(s):
    s = re.sub(r"[\u064B-\u065F\u0670]", "", s or "")
    return s.lower().translate(str.maketrans({"أ":"ا","إ":"ا","آ":"ا","ى":"ي","ة":"ه","ؤ":"و","ئ":"ي","ـ":""}))

def disp(s):
    try:
        return get_display(arabic_reshaper.reshape(str(s or "")))
    except Exception:
        return str(s or "")

def display_lines(text, width=92):
    out = []
    for paragraph in str(text or "").splitlines() or [""]:
        words = paragraph.split()
        line = ""
        for word in words:
            if line and len(line) + len(word) + 1 > width:
                out.append(disp(line))
                line = word
            else:
                line = (line + " " + word).strip()
        out.append(disp(line))
    return "\n".join(out)

def tesseract_paths():
    base = Path(getattr(sys, "_MEIPASS", rootdir())) / "Tesseract-OCR"
    return base / "tesseract.exe", base / "tessdata"

def configure_tesseract():
    exe, tessdata = tesseract_paths()
    if not exe.is_file() or not (tessdata / "ara.traineddata").is_file() or not (tessdata / "eng.traineddata").is_file():
        return False
    pytesseract.pytesseract.tesseract_cmd = str(exe)
    os.environ["TESSDATA_PREFIX"] = str(tessdata)
    try:
        languages = pytesseract.get_languages(config=f'--tessdata-dir "{tessdata}"')
        return "ara" in languages and "eng" in languages
    except Exception:
        return False

BRANCHES = ["مدني","جنائي","تجاري","إداري","دستوري","مرافعات","إثبات","أحوال شخصية","عمل","ضرائب","دولي","فقه قانوني","أخرى"]

class App:
    def __init__(self, root):
        self.root = root
        root.title(NAME); root.geometry("1380x860"); root.minsize(1050,680)
        DATA.mkdir(parents=True, exist_ok=True); BOOKS.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(DB, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS books(id INTEGER PRIMARY KEY,title TEXT,author TEXT,publisher TEXT,branch TEXT,path TEXT UNIQUE,pages INTEGER);
        CREATE TABLE IF NOT EXISTS pages(id INTEGER PRIMARY KEY,book_id INTEGER,page_no INTEGER,text TEXT,UNIQUE(book_id,page_no));
        CREATE TABLE IF NOT EXISTS branches(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS bookmarks(id INTEGER PRIMARY KEY,book_id INTEGER,page_no INTEGER,note TEXT,UNIQUE(book_id,page_no));
        """); self.db.commit()
        with self.db:
            for (name,) in self.db.execute("SELECT DISTINCT branch FROM books WHERE branch IS NOT NULL AND TRIM(branch)<>''").fetchall():
                self.db.execute("INSERT OR IGNORE INTO branches(name) VALUES(?)", (name,))
            for name in BRANCHES:
                self.db.execute("INSERT OR IGNORE INTO branches(name) VALUES(?)", (name,))

        self.q = queue.Queue(); self.data = {}; self.doc = None; self.path = None; self.current_book_id = None
        self.page_no = 1; self.photo = None; self.zoom = 1.15; self.view_mode = "pdf"
        self.raw_text_buffer = ""; self.last_query_terms = []
        self.theme_mode = "dark"
        st = ttk.Style()
        try: st.theme_use("clam")
        except Exception: pass
        self.style = st; self.apply_theme()

        # Header
        top = ttk.Frame(root, padding=10, style="Header.TFrame"); top.pack(fill="x")
        ttk.Label(top, text=disp(NAME), font=("Arial", 18, "bold"), style="Header.TLabel").pack(side="right")
        ttk.Label(top, text=disp("نسخة الباحث القانوني • بحث فوري وتوثيق آلي"), style="HeaderSub.TLabel").pack(side="left", padx=8)
        self.theme_button = ttk.Button(top, text=disp("☀ الوضع الفاتح"), command=self.toggle_theme, style="Gold.TButton")
        self.theme_button.pack(side="left", padx=8)

        # Main Toolbar (Shamela Style)
        bar = ttk.Frame(root, padding=(10, 4, 10, 6)); bar.pack(fill="x")
        ttk.Button(bar, text=disp("＋ إضافة كتب PDF"), command=self.add, style="Gold.TButton").pack(side="right", padx=3)
        ttk.Button(bar, text=disp("بطاقة الكتاب"), command=self.edit_book_card).pack(side="right", padx=3)
        ttk.Button(bar, text=disp("إدارة الفروع"), command=self.manage_branches).pack(side="right", padx=3)
        ttk.Button(bar, text=disp("المفضلة والعلامات"), command=self.show_bookmarks).pack(side="right", padx=3)
        ttk.Button(bar, text=disp("فتح المجلد"), command=self.openfolder).pack(side="left", padx=3)
        ttk.Button(bar, text=disp("نسخ احتياطي"), command=self.backup).pack(side="left", padx=3)
        self.index_button = ttk.Button(bar, text=disp("إخفاء شجرة الكتب"), command=self.toggle_index)
        self.index_button.pack(side="left", padx=3)

        # Search Bar
        sr = ttk.LabelFrame(root, text=disp("محرك البحث في المتون القانونية"), padding=8); sr.pack(fill="x", padx=10, pady=(0, 6))
        self.query = tk.StringVar()
        ent = ttk.Entry(sr, textvariable=self.query, font=("Arial", 13), justify="right")
        ent.pack(side="right", fill="x", expand=True, padx=8); ent.bind("<Return>", lambda _: self.search())
        ttk.Button(sr, text=disp("بحث"), command=self.search, style="Gold.TButton").pack(side="right", padx=2)

        ttk.Label(sr, text=disp("الخيارات:")).pack(side="right", padx=(8, 3))
        self.search_mode = tk.StringVar(value="كل الكلمات")
        ttk.Combobox(sr, textvariable=self.search_mode, state="readonly", width=13, values=["كل الكلمات", "أي كلمة", "العبارة كاملة"]).pack(side="right", padx=2)

        ttk.Label(sr, text=disp("النطاق:")).pack(side="right", padx=(8, 3))
        self.search_scope = tk.StringVar(value="كل المكتبة")
        self.scope_box = ttk.Combobox(sr, textvariable=self.search_scope, state="readonly", width=15, values=["كل المكتبة", "الكتاب المفتوح فقط"])
        self.scope_box.pack(side="right", padx=2)

        ttk.Label(sr, text=disp("الفرع:")).pack(side="right", padx=(8, 3))
        self.branch = tk.StringVar(value="كل الفروع")
        self.bc = ttk.Combobox(sr, textvariable=self.branch, state="readonly", width=16, values=["كل الفروع"] + self.branch_names())
        self.bc.pack(side="right", padx=2)

        # Main Paned Workspace
        pan = ttk.Panedwindow(root, orient="horizontal"); pan.pack(fill="both", expand=True, padx=10, pady=4)
        lf = ttk.Frame(pan, padding=4); rf = ttk.Frame(pan, padding=4)
        pan.add(lf, weight=1); pan.add(rf, weight=4)
        self.main_pan = pan; self.index_frame = lf; self.index_visible = True

        # Left Sidebar: Book Tree & Quick Title Filter
        ttk.Label(lf, text=disp("شجرة الأقسام والكتب"), font=("Arial", 10, "bold")).pack(anchor="e")
        filter_fr = ttk.Frame(lf); filter_fr.pack(fill="x", pady=4)
        self.book_filter = tk.StringVar()
        self.book_filter.trace_add("write", lambda *_: self.refresh())
        ttk.Entry(filter_fr, textvariable=self.book_filter, justify="right").pack(side="right", fill="x", expand=True)
        ttk.Label(filter_fr, text=disp("تصفية:")).pack(side="right", padx=(0, 4))

        self.books = ttk.Treeview(lf, columns=("pages",), show="tree headings")
        self.books.heading("#0", text=disp("الفرع / عنوان الكتاب"), anchor="e")
        self.books.heading("pages", text=disp("صفحات"), anchor="center")
        self.books.column("#0", width=240, anchor="e"); self.books.column("pages", width=55, anchor="center")
        self.books.pack(fill="both", expand=True); self.books.bind("<<TreeviewSelect>>", self.book_selected)

        # Right Workspace: Reader (Top) & Results (Bottom)
        vertical = ttk.Panedwindow(rf, orient="vertical"); vertical.pack(fill="both", expand=True)
        reader = ttk.Frame(vertical, padding=3); results_panel = ttk.Frame(vertical, padding=3)
        vertical.add(reader, weight=5); vertical.add(results_panel, weight=2)

        # Reader Navigation & Tools
        nav = ttk.Frame(reader); nav.pack(fill="x", pady=(0, 5))
        ttk.Button(nav, text=disp("الأول ⏮"), command=self.first_page).pack(side="right", padx=1)
        ttk.Button(nav, text=disp("السابق ◀"), command=self.prev).pack(side="right", padx=1)
        ttk.Button(nav, text=disp("التالي ▶"), command=self.next).pack(side="right", padx=1)
        ttk.Button(nav, text=disp("الأخير ⏭"), command=self.last_page).pack(side="right", padx=1)

        ttk.Label(nav, text=disp("ص:")).pack(side="right", padx=(6, 2))
        self.pvar = tk.StringVar(value="1")
        pe = ttk.Entry(nav, textvariable=self.pvar, width=5, justify="center")
        pe.pack(side="right"); pe.bind("<Return>", lambda _: self.goto())
        ttk.Button(nav, text=disp("انتقال"), command=self.goto).pack(side="right", padx=2)
        self.pinfo = ttk.Label(nav, text=disp("اختر كتابًا من الشجرة")); self.pinfo.pack(side="right", padx=8)

        # Left side of Reader Bar: View Toggle, Bookmark, Citation Copy, Zoom, OCR
        ttk.Button(nav, text=disp("OCR للكتاب"), command=self.ocr_selected, style="Gold.TButton").pack(side="left", padx=2)
        self.view_btn = ttk.Button(nav, text=disp("عرض النص المستخرج"), command=self.toggle_view_mode)
        self.view_btn.pack(side="left", padx=2)
        ttk.Button(nav, text=disp("نسخ موثّق"), command=self.copy_with_citation).pack(side="left", padx=2)
