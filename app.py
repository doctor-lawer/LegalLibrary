import os, sys, re, shutil, sqlite3, subprocess, threading, queue
from pathlib import Path
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import fitz
from PIL import Image, ImageTk
import arabic_reshaper
from bidi.algorithm import get_display

NAME = "المكتبة القانونية الشاملة"
def rootdir():
    return Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
DATA = rootdir() / "LibraryData"
BOOKS = DATA / "books"
DB = DATA / "library.sqlite3"
def tidy(s): return re.sub(r"\s+", " ", s or "").strip()
def norm(s):
    return (s or "").lower().translate(str.maketrans({"أ":"ا","إ":"ا","آ":"ا","ى":"ي","ة":"ه","ؤ":"و","ئ":"ي","ـ":""}))
def disp(s):
    try: return get_display(arabic_reshaper.reshape(str(s or "")))
    except Exception: return str(s or "")
BRANCHES = ["مدني","جنائي","تجاري","إداري","دستوري","مرافعات","إثبات","أحوال شخصية","عمل","ضرائب","دولي","فقه قانوني","أخرى"]

class App:
 def __init__(self, root):
  self.root=root; root.title(NAME); root.geometry("1250x800"); root.minsize(950,600)
  DATA.mkdir(parents=True,exist_ok=True); BOOKS.mkdir(parents=True,exist_ok=True)
  self.db=sqlite3.connect(DB,check_same_thread=False)
  self.db.execute("PRAGMA journal_mode=WAL")
  self.db.executescript("""CREATE TABLE IF NOT EXISTS books(id INTEGER PRIMARY KEY,title TEXT,author TEXT,publisher TEXT,branch TEXT,path TEXT UNIQUE,pages INTEGER);
  CREATE TABLE IF NOT EXISTS pages(id INTEGER PRIMARY KEY,book_id INTEGER,page_no INTEGER,text TEXT,UNIQUE(book_id,page_no));"""); self.db.commit()
  self.q=queue.Queue(); self.data={}; self.doc=None; self.path=None; self.page_no=1; self.photo=None; self.zoom=1.1
  self.theme_mode="light"
  st=ttk.Style()
  try: st.theme_use("clam")
  except: pass
  self.style=st
  self.apply_theme()
  top=ttk.Frame(root,padding=12,style="Header.TFrame"); top.pack(fill="x")
  ttk.Label(top,text=disp(NAME),font=("Arial",18,"bold"),style="Header.TLabel").pack(side="right")
  ttk.Label(top,text=disp("بحث عربي وإنجليزي • يعمل محليًا دون إنترنت"),style="HeaderSub.TLabel").pack(side="left",padx=8)
  self.theme_button=ttk.Button(top,text=disp("☾ الوضع الداكن"),command=self.toggle_theme,style="Gold.TButton")
  self.theme_button.pack(side="left",padx=8)
  bar=ttk.Frame(root,padding=(10,0,10,7)); bar.pack(fill="x")
  ttk.Button(bar,text=disp("＋ إضافة PDF أو مجموعة كتب"),command=self.add).pack(side="right",padx=4)
  ttk.Button(bar,text=disp("فتح مجلد المكتبة"),command=self.openfolder).pack(side="left",padx=4)
  ttk.Button(bar,text=disp("نسخ قاعدة البيانات"),command=self.backup).pack(side="left",padx=4)
  sr=ttk.LabelFrame(root,text=disp("البحث في نصوص الكتب"),padding=8); sr.pack(fill="x",padx=10,pady=(0,6))
  self.query=tk.StringVar(); ent=ttk.Entry(sr,textvariable=self.query,font=("Arial",13),justify="right"); ent.pack(side="right",fill="x",expand=True,padx=8); ent.bind("<Return>",lambda _:self.search())
  ttk.Button(sr,text=disp("بحث"),command=self.search).pack(side="right")
  ttk.Label(sr,text=disp("الفرع:")).pack(side="right",padx=5)
  self.branch=tk.StringVar(value="كل الفروع")
  self.bc=ttk.Combobox(sr,textvariable=self.branch,state="readonly",width=18,values=["كل الفروع"]+BRANCHES); self.bc.pack(side="right")
  pan=ttk.Panedwindow(root,orient="horizontal"); pan.pack(fill="both",expand=True,padx=10,pady=4)
  lf=ttk.Frame(pan,padding=4); rf=ttk.Frame(pan,padding=4); pan.add(lf,weight=1); pan.add(rf,weight=4)
  ttk.Label(lf,text=disp("فهرس الكتب")).pack(anchor="e")
  self.books=ttk.Treeview(lf,columns=("branch","pages"),show="tree headings")
  self.books.heading("#0",text=disp("عنوان الكتاب")); self.books.heading("branch",text=disp("الفرع")); self.books.heading("pages",text=disp("صفحات"))
  self.books.column("#0",width=220); self.books.column("branch",width=95); self.books.column("pages",width=55)
  self.books.pack(fill="both",expand=True); self.books.bind("<<TreeviewSelect>>",self.book_selected)
  self.tabs=ttk.Notebook(rf); self.tabs.pack(fill="both",expand=True)
  self.readtab=ttk.Frame(self.tabs,padding=5); self.restab=ttk.Frame(self.tabs,padding=5)
  self.tabs.add(self.readtab,text=disp("قارئ الكتاب")); self.tabs.add(self.restab,text=disp("نتائج البحث"))
  nav=ttk.Frame(self.readtab); nav.pack(fill="x",pady=(0,5))
  ttk.Button(nav,text=disp("السابق ◀"),command=self.prev).pack(side="right",padx=2)
  ttk.Button(nav,text=disp("التالي ▶"),command=self.next).pack(side="right",padx=2)
  ttk.Label(nav,text=disp("صفحة:")).pack(side="right",padx=2)
  self.pvar=tk.StringVar(value="1"); pe=ttk.Entry(nav,textvariable=self.pvar,width=6,justify="center"); pe.pack(side="right"); pe.bind("<Return>",lambda _:self.goto())
  ttk.Button(nav,text=disp("انتقال"),command=self.goto).pack(side="right",padx=2)
  ttk.Button(nav,text=disp("− تصغير"),command=lambda:self.zoom_by(-.15)).pack(side="left",padx=2)
  ttk.Button(nav,text=disp("＋ تكبير"),command=lambda:self.zoom_by(.15)).pack(side="left",padx=2)
  self.pinfo=ttk.Label(nav,text=disp("اختر كتابًا من الفهرس")); self.pinfo.pack(side="right",padx=8)
  view=ttk.Frame(self.readtab); view.pack(fill="both",expand=True)
  self.canvas=tk.Canvas(view,bg="#DDE2E8",highlightthickness=0); vs=ttk.Scrollbar(view,orient="vertical",command=self.canvas.yview); hs=ttk.Scrollbar(view,orient="horizontal",command=self.canvas.xview)
  self.canvas.configure(yscrollcommand=vs.set,xscrollcommand=hs.set)
  self.canvas.grid(row=0,column=0,sticky="nsew"); vs.grid(row=0,column=1,sticky="ns"); hs.grid(row=1,column=0,sticky="ew")
  view.rowconfigure(0,weight=1); view.columnconfigure(0,weight=1)
  ttk.Label(self.restab,text=disp("انقر مرتين على النتيجة لفتح الصفحة المطابقة داخل القارئ")).pack(anchor="e")
  self.results=ttk.Treeview(self.restab,columns=("book","page","author","publisher","branch"),show="headings")
  for c,t,w in [("book","اسم الكتاب",230),("page","صفحة PDF",75),("author","المؤلف",120),("publisher","الناشر / المطبعة",140),("branch","الفرع",95)]:
   self.results.heading(c,text=disp(t)); self.results.column(c,width=w,anchor="e")
  self.results.pack(fill="both",expand=True); self.results.bind("<<TreeviewSelect>>",lambda _:self.snippet()); self.results.bind("<Double-1>",lambda _:self.open_result())
  self.snip=tk.Text(self.restab,height=5,wrap="word",font=("Arial",11),state="disabled"); self.snip.pack(fill="x",pady=6)
  ttk.Button(self.restab,text=disp("نسخ المقتطف"),command=self.copy_snippet).pack(anchor="e")
  self.status=tk.StringVar(value=disp("جاهز. أضف ملفات PDF لبدء الفهرسة.")); ttk.Label(root,textvariable=self.status,anchor="e",padding=7,style="Status.TLabel").pack(fill="x")
  self.apply_theme()
  self.refresh(); root.after(150,self.poll)
 def apply_theme(self):
  """Apply a restrained navy-and-gold palette in light or dark mode."""
  dark = getattr(self, "theme_mode", "light") == "dark"
  if dark:
   c = {"bg":"#172233", "panel":"#202E42", "field":"#111B29", "fg":"#F1F3F6", "muted":"#B9C3D0", "gold":"#D6B46A", "gold_active":"#E5C982", "select":"#344963", "canvas":"#101722", "border":"#3A4A60"}
  else:
   c = {"bg":"#F4F6F9", "panel":"#FFFFFF", "field":"#FFFFFF", "fg":"#1E2D43", "muted":"#657286", "gold":"#B18A3B", "gold_active":"#D0AC5B", "select":"#E9DFC8", "canvas":"#DDE2E8", "border":"#D6DCE5"}
  self.colors = c
  self.root.configure(bg=c["bg"])
  st = getattr(self, "style", ttk.Style())
  st.configure(".", background=c["bg"], foreground=c["fg"], font=("Arial", 10))
  st.configure("TFrame", background=c["bg"])
  st.configure("Header.TFrame", background="#14263D")
  st.configure("Header.TLabel", background="#14263D", foreground="#E4C477", font=("Arial", 18, "bold"))
  st.configure("HeaderSub.TLabel", background="#14263D", foreground="#E5EAF0", font=("Arial", 10))
  st.configure("TLabel", background=c["bg"], foreground=c["fg"])
  st.configure("Status.TLabel", background=c["panel"], foreground=c["muted"])
  st.configure("TLabelframe", background=c["bg"], foreground=c["gold"], bordercolor=c["border"])
  st.configure("TLabelframe.Label", background=c["bg"], foreground=c["gold"], font=("Arial", 10, "bold"))
  st.configure("TButton", background=c["panel"], foreground=c["fg"], bordercolor=c["border"], padding=(10, 6))
  st.map("TButton", background=[("active", c["select"])], foreground=[("disabled", c["muted"])])
  st.configure("Gold.TButton", background=c["gold"], foreground="#14263D", bordercolor=c["gold"], padding=(10, 6), font=("Arial", 10, "bold"))
  st.map("Gold.TButton", background=[("active", c["gold_active"])], foreground=[("active", "#14263D")])
  st.configure("TEntry", fieldbackground=c["field"], foreground=c["fg"], insertcolor=c["fg"], bordercolor=c["border"], padding=5)
  st.configure("TCombobox", fieldbackground=c["field"], background=c["panel"], foreground=c["fg"], arrowcolor=c["gold"], bordercolor=c["border"], padding=4)
  st.map("TCombobox", fieldbackground=[("readonly", c["field"])], foreground=[("readonly", c["fg"])], selectbackground=[("readonly", c["select"])], selectforeground=[("readonly", c["fg"])])
  st.configure("Treeview", rowheight=30, background=c["panel"], fieldbackground=c["panel"], foreground=c["fg"], bordercolor=c["border"], lightcolor=c["border"], darkcolor=c["border"], font=("Arial", 10))
  st.configure("Treeview.Heading", background="#203650", foreground="#E4C477", relief="flat", font=("Arial", 10, "bold"), padding=7)
  st.map("Treeview", background=[("selected", c["select"])], foreground=[("selected", c["fg"])])
  st.configure("TNotebook", background=c["bg"], bordercolor=c["border"])
  st.configure("TNotebook.Tab", background=c["panel"], foreground=c["fg"], padding=(14, 8))
  st.map("TNotebook.Tab", background=[("selected", c["gold"])], foreground=[("selected", "#14263D")])
  if hasattr(self, "canvas"):
   self.canvas.configure(bg=c["canvas"])
  if hasattr(self, "snip"):
   self.snip.configure(bg=c["field"], fg=c["fg"], insertbackground=c["fg"], selectbackground=c["select"], relief="flat", highlightthickness=1, highlightbackground=c["border"])
  if hasattr(self, "theme_button"):
   self.theme_button.configure(text=disp("☀ الوضع الفاتح" if dark else "☾ الوضع الداكن"))

 def toggle_theme(self):
  self.theme_mode = "dark" if self.theme_mode == "light" else "light"
  self.apply_theme()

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
  if not paths:return
  w=tk.Toplevel(self.root); w.title(disp("تصنيف الكتب")); w.transient(self.root); w.grab_set()
  ttk.Label(w,text=disp("اختر الفرع القانوني للملفات المحددة:")).pack(padx=15,pady=10)
  v=tk.StringVar(value="مدني"); ttk.Combobox(w,textvariable=v,state="readonly",values=BRANCHES).pack(padx=15)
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
     meta=doc.metadata or {}; title=tidy(meta.get("title")) or p.stem; author=tidy(meta.get("author")); pub=tidy(meta.get("producer") or meta.get("creator"))
     with self.db:
      self.db.execute("INSERT OR IGNORE INTO books(title,author,publisher,branch,path,pages) VALUES(?,?,?,?,?,?)",(title,author,pub,branch,str(dst),len(doc)))
      bid=self.db.execute("SELECT id FROM books WHERE path=?",(str(dst),)).fetchone()[0]
      for n,page in enumerate(doc,1):
       self.db.execute("INSERT OR REPLACE INTO pages(book_id,page_no,text) VALUES(?,?,?)",(bid,n,page.get_text("text") or ""))
    self.q.put(("status",f"فهرسة {i}/{len(paths)}: {title}"))
   self.q.put(("done",f"تمت إضافة وفهرسة {len(paths)} ملف. OCR العربي للكتب المصورة سيكون في المرحلة التالية."))
  except Exception as e:self.q.put(("error",f"تعذر إضافة الكتب: {e}"))
 def refresh(self):
  for x in self.books.get_children():self.books.delete(x)
  for bid,title,branch,pages in self.db.execute("SELECT id,title,branch,pages FROM books ORDER BY title COLLATE NOCASE").fetchall():
   self.books.insert("","end",iid=str(bid),text=disp(title),values=(disp(branch or ""),pages))
  branches=sorted(set(x[0] for x in self.db.execute("SELECT DISTINCT branch FROM books").fetchall() if x[0]))
  self.bc["values"]=["كل الفروع"]+branches
 def book_selected(self,_=None):
  sel=self.books.selection()
  if sel:
   row=self.db.execute("SELECT path FROM books WHERE id=?",(int(sel[0]),)).fetchone()
   if row:self.load(row[0],1)
 def load(self,path,page=1):
  try:
   if self.doc:self.doc.close()
   self.doc=fitz.open(path); self.path=path; self.page_no=max(1,min(int(page),len(self.doc)))
   self.tabs.select(self.readtab); self.render()
  except Exception as e:messagebox.showerror(NAME,disp(f"تعذر فتح الكتاب: {e}"))
 def render(self):
  if not self.doc:return
  try:
   pg=self.doc[self.page_no-1]; pix=pg.get_pixmap(matrix=fitz.Matrix(self.zoom,self.zoom),alpha=False)
   im=Image.frombytes("RGB",[pix.width,pix.height],pix.samples); self.photo=ImageTk.PhotoImage(im)
   self.canvas.delete("all"); self.canvas.create_image(10,10,anchor="nw",image=self.photo)
   self.canvas.configure(scrollregion=(0,0,pix.width+20,pix.height+20))
   self.pvar.set(str(self.page_no)); self.pinfo.configure(text=disp(f"من {len(self.doc)}"))
   row=self.db.execute("SELECT title FROM books WHERE path=?",(self.path,)).fetchone()
   self.root.title(disp(f"{row[0] if row else NAME} — صفحة {self.page_no}"))
  except Exception as e:self.status.set(disp(f"تعذر عرض الصفحة: {e}"))
 def prev(self):
  if self.doc and self.page_no>1:self.page_no-=1; self.render()
 def next(self):
  if self.doc and self.page_no<len(self.doc):self.page_no+=1; self.render()
 def goto(self):
  if not self.doc:return
  try:
   n=int(self.pvar.get())
   if n<1 or n>len(self.doc):raise ValueError
   self.page_no=n; self.render()
  except ValueError:messagebox.showwarning(NAME,disp(f"أدخل رقم صفحة من 1 إلى {len(self.doc)}."))
 def zoom_by(self,x):self.zoom=min(3,max(.45,self.zoom+x)); self.render()
 def search(self):
  q=tidy(self.query.get())
  if not q:messagebox.showinfo(NAME,disp("اكتب كلمة أو عبارة للبحث.")); return
  for x in self.results.get_children():self.results.delete(x)
  sql="SELECT b.title,b.author,b.publisher,b.branch,b.path,p.page_no,p.text FROM pages p JOIN books b ON b.id=p.book_id"; params=[]
  if self.branch.get()!="كل الفروع":sql+=" WHERE b.branch=?"; params=[self.branch.get()]
  found=[]; terms=[norm(t) for t in q.split() if norm(t)]
  for title,author,pub,branch,path,page,text in self.db.execute(sql,params).fetchall():
   nt=norm(text)
   if terms and all(t in nt for t in terms):found.append((str(title or "").casefold(),page,title,author,pub,branch,path,text))
  found.sort(key=lambda x:(x[0],x[1])); self.data={}
  for i,(_,page,title,author,pub,branch,path,text) in enumerate(found):
   iid=str(i); self.results.insert("","end",iid=iid,values=(disp(title),page,disp(author or "—"),disp(pub or "—"),disp(branch or "")))
   self.data[iid]=(path,page,text,q,title)
  self.status.set(disp(f"عدد مواضع البحث: {len(found)}")); self.tabs.select(self.restab)
  if not found:messagebox.showinfo(NAME,disp("لا توجد نتائج. قد يكون الكتاب مصورًا ويحتاج إلى OCR."))
 def snippet(self):
  sel=self.results.selection()
  if not sel:return
  path,page,text,q,title=self.data[sel[0]]; pos=norm(text).find(norm(q))
  excerpt=text[max(0,pos-220):pos+450] if pos>=0 else text[:650]
  self.snip.configure(state="normal"); self.snip.delete("1.0","end")
  self.snip.insert("1.0",disp(f"الكتاب: {title} | صفحة PDF: {page}\n\n{tidy(excerpt)}")); self.snip.configure(state="disabled")
 def open_result(self):
  sel=self.results.selection()
  if sel:
   path,page,*_=self.data[sel[0]]; self.load(path,page)
 def copy_snippet(self):
  try:
   self.root.clipboard_clear(); self.root.clipboard_append(self.snip.get("1.0","end-1c")); self.status.set(disp("تم نسخ المقتطف."))
  except Exception as e:messagebox.showerror(NAME,str(e))
 def openfolder(self):
  DATA.mkdir(exist_ok=True,parents=True)
  try:
   if sys.platform.startswith("win"):os.startfile(DATA)
   elif sys.platform=="darwin":subprocess.Popen(["open",str(DATA)])
   else:subprocess.Popen(["xdg-open",str(DATA)])
  except Exception as e:messagebox.showerror(NAME,str(e))
 def backup(self):
  dest=filedialog.asksaveasfilename(defaultextension=".sqlite3",initialfile="legal_library_backup.sqlite3",filetypes=[("SQLite","*.sqlite3")])
  if dest:
   try:self.db.commit(); shutil.copy2(DB,dest); messagebox.showinfo(NAME,disp("تم نسخ قاعدة البيانات. احتفظ أيضًا بمجلد LibraryData/books."))
   except Exception as e:messagebox.showerror(NAME,str(e))
if __name__=="__main__":
 root=tk.Tk(); App(root); root.mainloop()
