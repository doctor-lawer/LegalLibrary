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
    return (s or "").lower().translate(str.maketrans({"أ":"ا","إ":"ا","آ":"ا","ى":"ي","ة":"ه","ؤ":"و","ئ":"ي","ـ":""}))

def disp(s):
    try:
        return get_display(arabic_reshaper.reshape(str(s or "")))
    except Exception:
        return str(s or "")

def display_lines(text, width=92):
    """Shape and reorder Arabic one visual line at a time to avoid Tk wrapping bidi text incorrectly."""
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
    """Configure bundled Tesseract and verify Arabic/English language files."""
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
        root.title(NAME); root.geometry("1350x850"); root.minsize(1000,650)
        DATA.mkdir(parents=True, exist_ok=True); BOOKS.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(DB, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS books(id INTEGER PRIMARY KEY,title TEXT,author TEXT,publisher TEXT,branch TEXT,path TEXT UNIQUE,pages INTEGER);
        CREATE TABLE IF NOT EXISTS pages(id INTEGER PRIMARY KEY,book_id INTEGER,page_no INTEGER,text TEXT,UNIQUE(book_id,page_no));
        CREATE TABLE IF NOT EXISTS branches(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE);
        """); self.db.commit()
        with self.db:
            for (name,) in self.db.execute("SELECT DISTINCT branch FROM books WHERE branch IS NOT NULL AND TRIM(branch)<>''").fetchall():
                self.db.execute("INSERT OR IGNORE INTO branches(name) VALUES(?)", (name,))
            for name in BRANCHES:
                self.db.execute("INSERT OR IGNORE INTO branches(name) VALUES(?)", (name,))
        self.q=queue.Queue(); self.data={}; self.doc=None; self.path=None; self.page_no=1; self.photo=None; self.zoom=1.1
        self.theme_mode="dark"
        st=ttk.Style()
        try: st.theme_use("clam")
        except Exception: pass
        self.style=st; self.apply_theme()

        top=ttk.Frame(root,padding=12,style="Header.TFrame"); top.pack(fill="x")
        ttk.Label(top,text=disp(NAME),font=("Arial",18,"bold"),style="Header.TLabel").pack(side="right")
        ttk.Label(top,text=disp("بحث عربي وإنجليزي • يعمل محليًا دون إنترنت"),style="HeaderSub.TLabel").pack(side="left",padx=8)
        self.theme_button=ttk.Button(top,text=disp("☾ الوضع الداكن"),command=self.toggle_theme,style="Gold.TButton"); self.theme_button.pack(side="left",padx=8)
        bar=ttk.Frame(root,padding=(10,0,10,7)); bar.pack(fill="x")
        ttk.Button(bar,text=disp("＋ إضافة PDF أو مجموعة كتب"),command=self.add,style="Gold.TButton").pack(side="right",padx=4)
        ttk.Button(bar,text=disp("إدارة الفروع القانونية"),command=self.manage_branches).pack(side="right",padx=4)
        ttk.Button(bar,text=disp("فتح مجلد المكتبة"),command=self.openfolder).pack(side="left",padx=4)
        ttk.Button(bar,text=disp("نسخ قاعدة البيانات"),command=self.backup).pack(side="left",padx=4)
        self.index_button=ttk.Button(bar,text=disp("إظهار فهرس الكتب"),command=self.toggle_index)
        self.index_button.pack(side="left",padx=4)

        sr=ttk.LabelFrame(root,text=disp("البحث في نصوص الكتب"),padding=8); sr.pack(fill="x",padx=10,pady=(0,6))
        self.query=tk.StringVar(); ent=ttk.Entry(sr,textvariable=self.query,font=("Arial",13),justify="right")
        ent.pack(side="right",fill="x",expand=True,padx=8); ent.bind("<Return>",lambda _:self.search())
        ttk.Button(sr,text=disp("بحث"),command=self.search).pack(side="right")
        ttk.Label(sr,text=disp("طريقة البحث:")).pack(side="right",padx=(10,4))
        self.search_mode=tk.StringVar(value="كل الكلمات")
        self.search_mode_box=ttk.Combobox(sr,textvariable=self.search_mode,state="readonly",width=13,values=["كل الكلمات","أي كلمة","العبارة كاملة"])
        self.search_mode_box.pack(side="right",padx=3)
        ttk.Label(sr,text=disp("الفرع:")).pack(side="right",padx=5)
        self.branch=tk.StringVar(value="كل الفروع")
        self.bc=ttk.Combobox(sr,textvariable=self.branch,state="readonly",width=18,values=["كل الفروع"]+self.branch_names()); self.bc.pack(side="right")

        pan=ttk.Panedwindow(root,orient="horizontal"); pan.pack(fill="both",expand=True,padx=10,pady=4)
        lf=ttk.Frame(pan,padding=4); rf=ttk.Frame(pan,padding=4); pan.add(rf,weight=5)
        self.main_pan=pan; self.index_frame=lf; self.index_visible=False
        ttk.Label(lf,text=disp("فهرس الكتب")).pack(anchor="e")
        self.books=ttk.Treeview(lf,columns=("branch","pages"),show="tree headings")
        self.books.heading("#0",text=disp("عنوان الكتاب")); self.books.heading("branch",text=disp("الفرع")); self.books.heading("pages",text=disp("صفحات"))
        self.books.column("#0",width=220); self.books.column("branch",width=95); self.books.column("pages",width=55)
        self.books.pack(fill="both",expand=True); self.books.bind("<<TreeviewSelect>>",self.book_selected)

        vertical=ttk.Panedwindow(rf,orient="vertical"); vertical.pack(fill="both",expand=True)
        reader=ttk.Frame(vertical,padding=3); results_panel=ttk.Frame(vertical,padding=3)
        vertical.add(reader,weight=5); vertical.add(results_panel,weight=2)
        nav=ttk.Frame(reader); nav.pack(fill="x",pady=(0,5))
        ttk.Button(nav,text=disp("السابق ◀"),command=self.prev).pack(side="right",padx=2)
        ttk.Button(nav,text=disp("التالي ▶"),command=self.next).pack(side="right",padx=2)
        ttk.Label(nav,text=disp("صفحة:")).pack(side="right",padx=2)
        self.pvar=tk.StringVar(value="1"); pe=ttk.Entry(nav,textvariable=self.pvar,width=6,justify="center")
        pe.pack(side="right"); pe.bind("<Return>",lambda _:self.goto())
        ttk.Button(nav,text=disp("انتقال"),command=self.goto).pack(side="right",padx=2)
        ttk.Button(nav,text=disp("− تصغير"),command=lambda:self.zoom_by(-.15)).pack(side="left",padx=2)
        ttk.Button(nav,text=disp("＋ تكبير"),command=lambda:self.zoom_by(.15)).pack(side="left",padx=2)
        ttk.Button(nav,text=disp("OCR للكتاب المحدد"),command=self.ocr_selected,style="Gold.TButton").pack(side="left",padx=8)
        self.pinfo=ttk.Label(nav,text=disp("اختر كتابًا من الفهرس")); self.pinfo.pack(side="right",padx=8)

        view=ttk.Frame(reader); view.pack(fill="both",expand=True)
        self.pdf_frame=ttk.Frame(view); self.text_frame=ttk.Frame(view)
        self.pdf_frame.grid(row=0,column=0,sticky="nsew"); self.text_frame.grid(row=0,column=0,sticky="nsew")
        self.canvas=tk.Canvas(self.pdf_frame,bg="#101722",highlightthickness=0)
        vs=ttk.Scrollbar(self.pdf_frame,orient="vertical",command=self.canvas.yview)
        hs=ttk.Scrollbar(self.pdf_frame,orient="horizontal",command=self.canvas.xview)
        self.canvas.configure(yscrollcommand=vs.set,xscrollcommand=hs.set)
        self.canvas.grid(row=0,column=0,sticky="nsew"); vs.grid(row=0,column=1,sticky="ns"); hs.grid(row=1,column=0,sticky="ew")
        self.pdf_frame.rowconfigure(0,weight=1); self.pdf_frame.columnconfigure(0,weight=1)
        self.textview=tk.Text(self.text_frame,wrap="word",font=("Arial",14),state="disabled",padx=22,pady=18,undo=False)
        text_scroll=ttk.Scrollbar(self.text_frame,orient="vertical",command=self.textview.yview)
        self.textview.configure(yscrollcommand=text_scroll.set)
        self.textview.grid(row=0,column=0,sticky="nsew"); text_scroll.grid(row=0,column=1,sticky="ns")
        self.text_frame.rowconfigure(0,weight=1); self.text_frame.columnconfigure(0,weight=1); self.text_frame.grid_remove()
        view.rowconfigure(0,weight=1); view.columnconfigure(0,weight=1)

        ttk.Label(results_panel,text=disp("نتائج البحث — اختر نتيجة لعرض المقتطف، وانقر مرتين لفتح الصفحة")).pack(anchor="e")
        self.results=ttk.Treeview(results_panel,columns=("book","page","author","publisher","branch"),show="headings",height=5)
        for c,t,w in [("book","اسم الكتاب",230),("page","صفحة PDF",75),("author","المؤلف",120),("publisher","الناشر / المطبعة",140),("branch","الفرع",95)]:
            self.results.heading(c,text=disp(t)); self.results.column(c,width=w,anchor="e")
        self.results.pack(fill="both",expand=True); self.results.bind("<<TreeviewSelect>>",lambda _:self.snippet()); self.results.bind("<Double-1>",lambda _:self.open_result())
        ttk.Button(results_panel,text=disp("فتح موضع النتيجة"),command=self.open_result,style="Gold.TButton").pack(side="right",pady=4)
        ttk.Button(results_panel,text=disp("نسخ المقتطف"),command=self.copy_snippet).pack(side="right",padx=6,pady=4)
        self.status=tk.StringVar(value=disp("جاهز. أضف ملفات PDF لبدء الفهرسة."))
        ttk.Label(root,textvariable=self.status,anchor="e",padding=7,style="Status.TLabel").pack(fill="x")
        self.apply_theme(); self.refresh(); root.after(150,self.poll); root.protocol("WM_DELETE_WINDOW", self.close_app)

    def apply_theme(self):
        dark=getattr(self,"theme_mode","light")=="dark"
        c=({"bg":"#080808","panel":"#151515","field":"#090909","fg":"#F5F1E8","muted":"#BDB8AD","gold":"#D4AF37","gold_active":"#F0D36D","select":"#3B2D0C","canvas":"#080808","border":"#8E2525"} if dark else
           {"bg":"#F4F6F9","panel":"#FFFFFF","field":"#FFFFFF","fg":"#1E2D43","muted":"#657286","gold":"#B18A3B","gold_active":"#D0AC5B","select":"#E9DFC8","canvas":"#DDE2E8","border":"#D6DCE5"})
        self.colors=c; self.root.configure(bg=c["bg"]); st=getattr(self,"style",ttk.Style())
        st.configure(".",background=c["bg"],foreground=c["fg"],font=("Arial",10))
        st.configure("TFrame",background=c["bg"]); st.configure("Header.TFrame",background="#050505")
        st.configure("Header.TLabel",background="#050505",foreground="#D4AF37",font=("Arial",18,"bold"))
        st.configure("HeaderSub.TLabel",background="#050505",foreground="#F0F0F0",font=("Arial",10))
        st.configure("TLabel",background=c["bg"],foreground=c["fg"]); st.configure("Status.TLabel",background=c["panel"],foreground=c["muted"])
        st.configure("TLabelframe",background=c["bg"],foreground=c["gold"],bordercolor=c["border"])
        st.configure("TLabelframe.Label",background=c["bg"],foreground=c["gold"],font=("Arial",10,"bold"))
        st.configure("TButton",background=c["panel"],foreground=c["fg"],bordercolor=c["border"],padding=(10,6))
        st.map("TButton",background=[("active",c["select"])],foreground=[("disabled",c["muted"])])
        st.configure("Gold.TButton",background=c["gold"],foreground="#090909",bordercolor=c["gold"],padding=(10,6),font=("Arial",10,"bold"))
        st.map("Gold.TButton",background=[("active",c["gold_active"])],foreground=[("active","#090909")])
        st.configure("TEntry",fieldbackground=c["field"],foreground=c["fg"],insertcolor=c["fg"],bordercolor=c["border"],padding=5)
        st.configure("TCombobox",fieldbackground=c["field"],background=c["panel"],foreground=c["fg"],arrowcolor=c["gold"],bordercolor=c["border"],padding=4)
        st.map("TCombobox",fieldbackground=[("readonly",c["field"])],foreground=[("readonly",c["fg"])],selectbackground=[("readonly",c["select"])],selectforeground=[("readonly",c["fg"])])
        st.configure("Treeview",rowheight=30,background=c["panel"],fieldbackground=c["panel"],foreground=c["fg"],bordercolor=c["border"],lightcolor=c["border"],darkcolor=c["border"],font=("Arial",10))
        st.configure("Treeview.Heading",background="#111111",foreground="#D4AF37",relief="flat",font=("Arial",10,"bold"),padding=7)
        st.map("Treeview",background=[("selected",c["select"])],foreground=[("selected",c["fg"])])
        if hasattr(self,"canvas"): self.canvas.configure(bg=c["canvas"])
        for attr in ("textview",):
            if hasattr(self,attr):
                getattr(self,attr).configure(bg=c["field"],fg=c["fg"],insertbackground=c["fg"],selectbackground=c["select"],relief="flat",highlightthickness=1,highlightbackground=c["border"])
        if hasattr(self,"theme_button"): self.theme_button.configure(text=disp("☀ الوضع الفاتح" if dark else "☾ الوضع الداكن"))

    def toggle_theme(self):
        self.theme_mode="dark" if self.theme_mode=="light" else "light"; self.apply_theme()

    def poll(self):
        try:
            while True:
                typ,msg=self.q.get_nowait(); self.status.set(disp(msg))
                if typ=="done": self.refresh(); messagebox.showinfo(NAME,disp(msg))
                elif typ=="error": messagebox.showerror(NAME,disp(msg))
        except queue.Empty: pass
        self.root.after(150,self.poll)

    def add(self):
        paths=filedialog.askopenfilenames(title="اختر ملفات PDF",filetypes=[("PDF","*.pdf")])
        if not paths: return
        w=tk.Toplevel(self.root); w.title(disp("تصنيف الكتب")); w.transient(self.root); w.grab_set()
        ttk.Label(w,text=disp("اختر الفرع القانوني للملفات المحددة:")).pack(padx=15,pady=10)
        branches=self.branch_names(); v=tk.StringVar(value=branches[0] if branches else "أخرى")
        ttk.Combobox(w,textvariable=v,state="readonly",values=branches).pack(padx=15)
        res=[]
        def go(): res.append(v.get()); w.destroy()
        ttk.Button(w,text=disp("متابعة"),command=go).pack(pady=12); self.root.wait_window(w)
        if res: threading.Thread(target=self.importer,args=(paths,res[0]),daemon=True).start()

    def importer(self,paths,branch):
        try:
            for i,src in enumerate(paths,1):
                p=Path(src); dst=BOOKS/p.name
                if dst.exists(): dst=BOOKS/(p.stem+"_"+str(abs(hash(str(p))))+p.suffix)
                shutil.copy2(p,dst)
                with fitz.open(dst) as doc:
                    meta=doc.metadata or {}; title=tidy(meta.get("title")) or p.stem
                    author=tidy(meta.get("author")); pub=tidy(meta.get("producer") or meta.get("creator"))
                    with self.db:
                        self.db.execute("INSERT OR IGNORE INTO books(title,author,publisher,branch,path,pages) VALUES(?,?,?,?,?,?)",(title,author,pub,branch,str(dst),len(doc)))
                        bid=self.db.execute("SELECT id FROM books WHERE path=?",(str(dst),)).fetchone()[0]
                        for n,page in enumerate(doc,1):
                            self.db.execute("INSERT OR REPLACE INTO pages(book_id,page_no,text) VALUES(?,?,?)",(bid,n,page.get_text("text") or ""))
                self.q.put(("status",f"فهرسة {i}/{len(paths)}: {title}"))
            self.q.put(("done",f"تمت إضافة وفهرسة {len(paths)} ملف. للكتب المصوّرة، اختر الكتاب واضغط «OCR للكتاب المحدد»."))
        except Exception as e: self.q.put(("error",f"تعذر إضافة الكتب: {e}"))

    def ocr_selected(self):
        sel=self.books.selection()
        if not sel:
            messagebox.showinfo(NAME,disp("اختر كتابًا من الفهرس أولًا.")); return
        row=self.db.execute("SELECT id,path,title FROM books WHERE id=?",(int(sel[0]),)).fetchone()
        if not row: return
        if not configure_tesseract():
            exe,tessdata=tesseract_paths()
            messagebox.showerror(NAME,disp("محرك OCR أو ملفات اللغة غير موجودة أو غير قابلة للتحميل.\n\nالمحرك المتوقع:\n"+str(exe)+"\n\nمجلد اللغات:\n"+str(tessdata)+"\n\nأعد بناء نسخة Windows باستخدام workflow المحدّث."))
            return
        bid,path,title=row
        redo_all=messagebox.askyesno(NAME,disp(f"هل تريد إعادة OCR لكل صفحات الكتاب «{title}»؟\n\nنعم: إعادة استخراج النص لكل الصفحات، بما فيها النصوص القديمة المشوّهة.\nلا: معالجة الصفحات التي لا تحتوي على نص محفوظ فقط."))
        threading.Thread(target=self.ocr_book,args=(bid,path,title,redo_all),daemon=True).start()

    @staticmethod
    def prepare_ocr_image(img):
        img=img.convert("L")
        img=ImageOps.autocontrast(img)
        return img.filter(ImageFilter.SHARPEN)

    def ocr_book(self,bid,path,title,redo_all=False):
        try:
            if not configure_tesseract():
                raise RuntimeError("تعذر العثور على محرك Tesseract أو ملفات اللغة ara/eng.")
            _,tessdata=tesseract_paths()
            config=f'--tessdata-dir "{tessdata}" --oem 1 --psm 3'
            with fitz.open(path) as doc:
                todo=[]
                for i,page in enumerate(doc,1):
                    existing=self.db.execute("SELECT text FROM pages WHERE book_id=? AND page_no=?",(bid,i)).fetchone()
                    has_text=bool(existing and tidy(existing[0]))
                    if redo_all or not has_text:
                        # 3x rendering = 216 DPI, balancing OCR quality and processing time.
                        pix=page.get_pixmap(matrix=fitz.Matrix(3,3),alpha=False)
                        todo.append((i,pix.tobytes("png")))
                if not todo:
                    self.q.put(("done",f"الكتاب «{title}» لا يحتوي على صفحات فارغة تحتاج إلى OCR.")); return
                total=len(todo)
                for idx,(page_no,png) in enumerate(todo,1):
                    img=self.prepare_ocr_image(Image.open(io.BytesIO(png)))
                    try:
                        text=pytesseract.image_to_string(img,lang="ara+eng",config=config)
                    except Exception as e:
                        raise RuntimeError("فشل Tesseract في قراءة الصفحة. تحقق من ara.traineddata وeng.traineddata داخل Tesseract-OCR/tessdata. "+str(e))
                    # Keep raw OCR output in the database; reshape only when displaying it.
                    with self.db:
                        self.db.execute("INSERT INTO pages(book_id,page_no,text) VALUES(?,?,?) ON CONFLICT(book_id,page_no) DO UPDATE SET text=excluded.text",(bid,page_no,text))
                    self.q.put(("status",f"OCR: {title} — الصفحة {page_no} ({idx}/{total})"))
            self.q.put(("done",f"اكتمل OCR للكتاب «{title}». أصبح النص المستخرج متاحًا في البحث."))
        except Exception as e: self.q.put(("error",f"تعذر إكمال OCR: {e}"))

    def toggle_index(self):
        if self.index_visible:
            self.main_pan.forget(self.index_frame)
            self.index_visible=False
            self.index_button.configure(text=disp("إظهار فهرس الكتب"))
        else:
            self.main_pan.insert(0,self.index_frame,weight=1)
            self.index_visible=True
            self.index_button.configure(text=disp("إخفاء فهرس الكتب"))

    def refresh(self):
        for x in self.books.get_children(): self.books.delete(x)
        for bid,title,branch,pages in self.db.execute("SELECT id,title,branch,pages FROM books ORDER BY title COLLATE NOCASE").fetchall():
            self.books.insert("","end",iid=str(bid),text=disp(title),values=(disp(branch or ""),pages))
        branches=self.branch_names(); self.bc["values"]=["كل الفروع"]+branches
        if self.branch.get() not in self.bc["values"]: self.branch.set("كل الفروع")

    def branch_names(self):
        return [r[0] for r in self.db.execute("SELECT name FROM branches ORDER BY name COLLATE NOCASE").fetchall()]

    def manage_branches(self):
        win=tk.Toplevel(self.root); win.title(disp("إدارة الفروع القانونية")); win.transient(self.root); win.grab_set(); win.geometry("470x430"); win.minsize(420,360)
        ttk.Label(win,text=disp("أضف فرعًا بالاسم الذي تختاره، أو أعد تسمية فرع موجودًا."),wraplength=420).pack(padx=12,pady=(12,8),anchor="e")
        frame=ttk.Frame(win,padding=10); frame.pack(fill="both",expand=True)
        lb=tk.Listbox(frame,height=12,font=("Arial",11),selectmode="browse",exportselection=False)
        sb=ttk.Scrollbar(frame,orient="vertical",command=lb.yview); lb.configure(yscrollcommand=sb.set)
        lb.pack(side="left",fill="both",expand=True); sb.pack(side="left",fill="y")
        side=ttk.Frame(frame,padding=(10,0,0,0)); side.pack(side="right",fill="y")
        name=tk.StringVar(); ttk.Label(side,text=disp("اسم الفرع")).pack(anchor="e")
        entry=ttk.Entry(side,textvariable=name,justify="right",width=23); entry.pack(pady=(4,10))
        def refresh_list(select_name=None):
            lb.delete(0,"end"); names=self.branch_names()
            for n in names: lb.insert("end",disp(n))
            if select_name in names:
                idx=names.index(select_name); lb.selection_set(idx); lb.see(idx); name.set(select_name)
            elif names: lb.selection_set(0); name.set(names[0])
            else: name.set("")
        def selected_name():
            sel=lb.curselection(); names=self.branch_names()
            return names[sel[0]] if sel and sel[0]<len(names) else None
        def on_select(_=None):
            val=selected_name()
            if val is not None: name.set(val)
        lb.bind("<<ListboxSelect>>",on_select)
        def add_branch():
            val=tidy(name.get())
            if not val: messagebox.showwarning(NAME,disp("اكتب اسم الفرع أولًا."),parent=win); return
            try:
                with self.db: self.db.execute("INSERT INTO branches(name) VALUES(?)",(val,))
            except sqlite3.IntegrityError:
                messagebox.showwarning(NAME,disp("هذا الفرع موجود بالفعل."),parent=win); return
            refresh_list(val); self.refresh()
        def rename_branch():
            old=selected_name(); new=tidy(name.get())
            if not old: messagebox.showwarning(NAME,disp("اختر فرعًا من القائمة."),parent=win); return
            if not new: messagebox.showwarning(NAME,disp("اكتب الاسم الجديد."),parent=win); return
            if new!=old:
                try:
                    with self.db:
                        self.db.execute("UPDATE branches SET name=? WHERE name=?",(new,old))
                        self.db.execute("UPDATE books SET branch=? WHERE branch=?",(new,old))
                except sqlite3.IntegrityError:
                    messagebox.showwarning(NAME,disp("يوجد فرع آخر بهذا الاسم بالفعل."),parent=win); return
            refresh_list(new); self.refresh()
        def delete_branch():
            old=selected_name()
            if not old: messagebox.showwarning(NAME,disp("اختر فرعًا من القائمة."),parent=win); return
            if len(self.branch_names())<=1:
                messagebox.showwarning(NAME,disp("لا يمكن حذف آخر فرع. أضف فرعًا آخر أولًا."),parent=win); return
            count=self.db.execute("SELECT COUNT(*) FROM books WHERE branch=?",(old,)).fetchone()[0]
            if count:
                others=[x for x in self.branch_names() if x!=old]
                move=tk.Toplevel(win); move.title(disp("نقل الكتب قبل الحذف")); move.transient(win); move.grab_set()
                ttk.Label(move,text=disp(f"يوجد {count} كتابًا في هذا الفرع. اختر الفرع الذي ستُنقل إليه الكتب:")).pack(padx=12,pady=12)
                target=tk.StringVar(value=others[0]); ttk.Combobox(move,textvariable=target,state="readonly",values=others,width=28).pack(padx=12)
                chosen=[]
                def confirm_move(): chosen.append(target.get()); move.destroy()
                ttk.Button(move,text=disp("نقل الكتب وحذف الفرع"),command=confirm_move,style="Gold.TButton").pack(pady=12)
                self.root.wait_window(move)
                if not chosen: return
                with self.db:
                    self.db.execute("UPDATE books SET branch=? WHERE branch=?",(chosen[0],old))
                    self.db.execute("DELETE FROM branches WHERE name=?",(old,))
                refresh_list(chosen[0])
            else:
                if not messagebox.askyesno(NAME,disp(f"حذف الفرع «{old}»؟ لا توجد كتب مرتبطة به."),parent=win): return
                with self.db: self.db.execute("DELETE FROM branches WHERE name=?",(old,))
                refresh_list()
            self.refresh()
        ttk.Button(side,text=disp("إضافة فرع"),command=add_branch,style="Gold.TButton").pack(fill="x",pady=3)
        ttk.Button(side,text=disp("إعادة تسمية"),command=rename_branch).pack(fill="x",pady=3)
        ttk.Button(side,text=disp("حذف الفرع"),command=delete_branch).pack(fill="x",pady=3)
        ttk.Button(win,text=disp("إغلاق"),command=win.destroy).pack(pady=(0,12))
        refresh_list(); entry.focus_set()

    def book_selected(self,_=None):
        sel=self.books.selection()
        if sel:
            row=self.db.execute("SELECT path FROM books WHERE id=?",(int(sel[0]),)).fetchone()
            if row: self.load(row[0],1)

    def load(self,path,page=1):
        try:
            if self.doc: self.doc.close()
            self.doc=fitz.open(path); self.path=path; self.page_no=max(1,min(int(page),len(self.doc))); self.render()
        except Exception as e: messagebox.showerror(NAME,disp(f"تعذر فتح الكتاب: {e}"))

    def render(self):
        """Display the original PDF page; extracted/OCR text is reserved for search."""
        if not self.doc: return
        try:
            pg=self.doc[self.page_no-1]
            row=self.db.execute("SELECT title FROM books WHERE path=?",(self.path,)).fetchone()
            self.text_frame.grid_remove(); self.pdf_frame.grid()
            pix=pg.get_pixmap(matrix=fitz.Matrix(self.zoom,self.zoom),alpha=False)
            im=Image.frombytes("RGB",[pix.width,pix.height],pix.samples)
            self.photo=ImageTk.PhotoImage(im)
            self.canvas.delete("all"); self.canvas.create_image(10,10,anchor="nw",image=self.photo)
            self.canvas.configure(scrollregion=(0,0,pix.width+20,pix.height+20))
            self.pvar.set(str(self.page_no))
            self.pinfo.configure(text=disp(f"صفحة {self.page_no} من {len(self.doc)}"))
            self.root.title(disp(f"{row[0] if row else NAME} — صفحة {self.page_no}"))
        except Exception as e:
            self.status.set(disp(f"تعذر عرض الصفحة: {e}"))

    def prev(self):
        if self.doc and self.page_no>1: self.page_no-=1; self.render()
    def next(self):
        if self.doc and self.page_no<len(self.doc): self.page_no+=1; self.render()
    def goto(self):
        if not self.doc: return
        try:
            n=int(self.pvar.get())
            if n<1 or n>len(self.doc): raise ValueError
            self.page_no=n; self.render()
        except ValueError: messagebox.showwarning(NAME,disp(f"أدخل رقم صفحة من 1 إلى {len(self.doc)}."))
    def zoom_by(self,x):
        self.zoom=min(3,max(.45,self.zoom+x)); self.render()

    def search(self):
        q=tidy(self.query.get())
        if not q:
            messagebox.showinfo(NAME,disp("اكتب كلمة أو عبارة للبحث.")); return
        for x in self.results.get_children(): self.results.delete(x)
        sql="SELECT b.title,b.author,b.publisher,b.branch,b.path,p.page_no,p.text FROM pages p JOIN books b ON b.id=p.book_id"
        params=[]
        if self.branch.get()!="كل الفروع":
            sql+=" WHERE b.branch=?"; params=[self.branch.get()]
        sql+=" ORDER BY b.title COLLATE NOCASE, p.page_no"
        mode=self.search_mode.get()
        terms=[norm(t) for t in q.split() if norm(t)]
        nq=norm(q)
        found=[]
        # Stream rows instead of loading the entire library into RAM at once.
        for title,author,pub,branch,path,page,text in self.db.execute(sql,params):
            nt=norm(text or "")
            if mode=="العبارة كاملة":
                matched=bool(nq and nq in nt)
            elif mode=="أي كلمة":
                matched=bool(terms and any(t in nt for t in terms))
            else:
                matched=bool(terms and all(t in nt for t in terms))
            if matched:
                found.append((str(title or "").casefold(),page,title,author,pub,branch,path,text or ""))
        # SQL order is preserved, but this explicit sort keeps stable book/page ordering.
        found.sort(key=lambda x:(x[0],x[1]))
        self.data={}
        for i,(_,page,title,author,pub,branch,path,text) in enumerate(found):
            iid=str(i)
            self.results.insert("","end",iid=iid,values=(disp(title),page,disp(author or "—"),disp(pub or "—"),disp(branch or "")))
            self.data[iid]=(path,page,text,q,title)
        self.status.set(disp(f"عدد مواضع البحث: {len(found)}"))
        if found:
            first=self.results.get_children()
            self.results.selection_set(first[0]); self.results.focus(first[0]); self.snippet()
        else:
            self.show_reader_or_empty()
            messagebox.showinfo(NAME,disp("لا توجد نتائج. قد يكون الكتاب مصورًا ويحتاج إلى OCR."))

    def show_reader_or_empty(self):
        if self.doc:
            self.render()
        else:
            self.pdf_frame.grid_remove(); self.text_frame.grid()
            self.textview.configure(state="normal",wrap="word",justify="right")
            self.textview.delete("1.0","end")
            self.textview.insert("1.0",display_lines("ابدأ بالبحث في الكتب القانونية، أو اختر كتابًا من فهرس الكتب لقراءته."))
            self.textview.configure(state="disabled")
            self.pinfo.configure(text=disp("جاهز للبحث والقراءة"))

    def snippet(self):
        sel=self.results.selection()
        if not sel: return
        path,page,text,q,title=self.data[sel[0]]
        normalized_text=norm(text); normalized_query=norm(q)
        pos=normalized_text.find(normalized_query) if normalized_query else -1
        if pos>=0:
            # Normalization can change character lengths, so use a context window rather than
            # assuming normalized offsets always map exactly to the original string.
            excerpt=text[max(0,min(pos-220,len(text))):min(len(text),pos+max(450,len(q)+220))]
        else:
            excerpt=text[:650]
        row=self.db.execute("SELECT author,publisher,branch FROM books WHERE path=?",(path,)).fetchone()
        author,publisher,branch=row if row else ("","","")
        content=f"مقتطف من نتيجة البحث\nالكتاب: {title}\nصفحة PDF: {page}\nالمؤلف: {author or '—'} | الناشر: {publisher or '—'} | الفرع: {branch or '—'}\n\n{tidy(excerpt)}"
        self.pdf_frame.grid_remove(); self.text_frame.grid()
        self.textview.configure(state="normal",wrap="none",justify="right")
        self.textview.delete("1.0","end")
        self.textview.insert("1.0",display_lines(content))
        self.textview.configure(state="disabled")
        self.textview.yview_moveto(0)
        self.pinfo.configure(text=disp(f"مقتطف البحث — صفحة PDF {page}"))

    def open_result(self):
        sel=self.results.selection()
        if sel:
            path,page,*_=self.data[sel[0]]; self.load(path,page)
    def copy_snippet(self):
        try:
            self.root.clipboard_clear(); self.root.clipboard_append(self.textview.get("1.0","end-1c")); self.status.set(disp("تم نسخ المقتطف."))
        except Exception as e: messagebox.showerror(NAME,str(e))
    def close_app(self):
        try:
            self.db.commit()
            if self.doc: self.doc.close()
            self.db.close()
        except Exception:
            pass
        self.root.destroy()

    def openfolder(self):
        DATA.mkdir(exist_ok=True,parents=True)
        try:
            if sys.platform.startswith("win"): os.startfile(DATA)
            elif sys.platform=="darwin": subprocess.Popen(["open",str(DATA)])
            else: subprocess.Popen(["xdg-open",str(DATA)])
        except Exception as e: messagebox.showerror(NAME,str(e))
    def backup(self):
        dest=filedialog.asksaveasfilename(defaultextension=".sqlite3",initialfile="legal_library_backup.sqlite3",filetypes=[("SQLite","*.sqlite3")])
        if dest:
            try:
                self.db.commit(); shutil.copy2(DB,dest)
                messagebox.showinfo(NAME,disp("تم نسخ قاعدة البيانات. احتفظ أيضًا بمجلد LibraryData/books."))
            except Exception as e: messagebox.showerror(NAME,str(e))

if __name__=="__main__":
    root=tk.Tk()
    App(root)
    root.mainloop()
