import os, sys, re, shutil, sqlite3, subprocess, threading, queue
from pathlib import Path
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import fitz

NAME = "المكتبة القانونية الشاملة"
def rootdir():
    return Path(sys.executable).resolve().parent if getattr(sys,"frozen",False) else Path(__file__).resolve().parent
DATA = rootdir() / "LibraryData"
BOOKS = DATA / "books"
DB = DATA / "library.sqlite3"
def tidy(s): return re.sub(r"\s+"," ",s or "").strip()
def norm(s): return (s or "").lower().translate(str.maketrans({"أ":"ا","إ":"ا","آ":"ا","ى":"ي","ة":"ه","ؤ":"و","ئ":"ي"}))

class App:
 def __init__(self, root):
  self.root=root; root.title(NAME); root.geometry("1120x720"); root.minsize(850,560)
  DATA.mkdir(parents=True,exist_ok=True); BOOKS.mkdir(parents=True,exist_ok=True)
  self.db=sqlite3.connect(DB,check_same_thread=False)
  self.db.executescript("""CREATE TABLE IF NOT EXISTS books(id INTEGER PRIMARY KEY,title TEXT,author TEXT,publisher TEXT,branch TEXT,path TEXT UNIQUE,pages INTEGER);
  CREATE TABLE IF NOT EXISTS pages(id INTEGER PRIMARY KEY,book_id INTEGER,page_no INTEGER,text TEXT,UNIQUE(book_id,page_no));"""); self.db.commit()
  self.q=queue.Queue(); self.data={}
  st=ttk.Style()
  try: st.theme_use("clam")
  except: pass
  st.configure("Treeview",rowheight=27)
  top=ttk.Frame(root,padding=12); top.pack(fill="x")
  ttk.Label(top,text=NAME,font=("Arial",17,"bold")).pack(side="right")
  ttk.Label(top,text="بحث عربي وإنجليزي • يعمل محليًا دون إنترنت").pack(side="left")
  bar=ttk.Frame(root,padding=(12,0,12,8)); bar.pack(fill="x")
  ttk.Button(bar,text="＋ إضافة PDF أو مجموعة كتب",command=self.add).pack(side="right",padx=4)
  ttk.Button(bar,text="فتح مجلد المكتبة",command=self.openfolder).pack(side="left",padx=4)
  ttk.Button(bar,text="نسخ قاعدة البيانات",command=self.backup).pack(side="left",padx=4)
  sr=ttk.LabelFrame(root,text="البحث في نصوص الكتب",padding=10); sr.pack(fill="x",padx=12,pady=(0,8))
  self.query=tk.StringVar(); e=ttk.Entry(sr,textvariable=self.query,font=("Arial",13),justify="right"); e.pack(side="right",fill="x",expand=True,padx=8); e.bind("<Return>",lambda _:self.search())
  ttk.Button(sr,text="بحث",command=self.search).pack(side="right")
  ttk.Label(sr,text="الفرع:").pack(side="right",padx=5)
  self.branch=tk.StringVar(value="كل الفروع")
  self.bc=ttk.Combobox(sr,textvariable=self.branch,state="readonly",width=18,values=["كل الفروع","مدني","جنائي","تجاري","إداري","دستوري","مرافعات","إثبات","أحوال شخصية","عمل","ضرائب","دولي","فقه قانوني","أخرى"]); self.bc.pack(side="right")
  pan=ttk.Panedwindow(root,orient="horizontal"); pan.pack(fill="both",expand=True,padx=12,pady=4)
  lf=ttk.Frame(pan); rf=ttk.Frame(pan); pan.add(lf,weight=1); pan.add(rf,weight=3)
  ttk.Label(lf,text="الكتب المضافة").pack(anchor="e")
  self.books=ttk.Treeview(lf,columns=("branch","pages"),show="tree headings")
  self.books.heading("#0",text="عنوان الكتاب"); self.books.heading("branch",text="الفرع"); self.books.heading("pages",text="صفحات")
  self.books.column("#0",width=220); self.books.column("branch",width=90); self.books.column("pages",width=55); self.books.pack(fill="both",expand=True)
  ttk.Label(rf,text="نتائج البحث — مرتبة حسب الكتاب ثم الصفحة").pack(anchor="e")
  self.results=ttk.Treeview(rf,columns=("book","page","author","publisher","branch"),show="headings")
  for c,t,w in [("book","اسم الكتاب",230),("page","صفحة PDF",75),("author","المؤلف",120),("publisher","الناشر / المطبعة",140),("branch","الفرع",95)]:
   self.results.heading(c,text=t); self.results.column(c,width=w,anchor="e")
  self.results.pack(fill="both",expand=True); self.results.bind("<<TreeviewSelect>>",lambda _:self.snippet()); self.results.bind("<Double-1>",lambda _:self.openpdf())
  self.snip=tk.Text(rf,height=6,wrap="word",font=("Arial",11),state="disabled"); self.snip.pack(fill="x",pady=8)
  self.status=tk.StringVar(value="جاهز. أضف ملفات PDF لبدء الفهرسة."); ttk.Label(root,textvariable=self.status,anchor="e",padding=8).pack(fill="x")
  self.refresh(); root.after(150,self.poll)
 def poll(self):
  try:
   while True:
    typ,msg=self.q.get_nowait(); self.status.set(msg)
    if typ=="done": self.refresh(); messagebox.showinfo(NAME,msg)
    if typ=="error": messagebox.showerror(NAME,msg)
  except queue.Empty: pass
  self.root.after(150,self.poll)
 def add(self):
  paths=filedialog.askopenfilenames(title="اختر ملفات PDF",filetypes=[("PDF","*.pdf")])
  if not paths:return
  w=tk.Toplevel(self.root); w.title("تصنيف الكتب"); w.transient(self.root); w.grab_set()
  ttk.Label(w,text="اختر الفرع القانوني للملفات المحددة:").pack(padx=15,pady=10)
  v=tk.StringVar(value="مدني"); ttk.Combobox(w,textvariable=v,state="readonly",values=["مدني","جنائي","تجاري","إداري","دستوري","مرافعات","إثبات","أحوال شخصية","عمل","ضرائب","دولي","فقه قانوني","أخرى"]).pack(padx=15)
  result=[]
  def go(): result.append(v.get()); w.destroy()
  ttk.Button(w,text="متابعة",command=go).pack(pady=12); self.root.wait_window(w)
  if result: threading.Thread(target=self.importer,args=(paths,result[0]),daemon=True).start()
 def importer(self,paths,branch):
  try:
   for i,src in enumerate(paths,1):
    p=Path(src); dst=BOOKS/p.name
    if dst.exists(): dst=BOOKS/(p.stem+"_"+str(abs(hash(str(p))))+p.suffix)
    shutil.copy2(p,dst); doc=fitz.open(dst); meta=doc.metadata or {}
    title=tidy(meta.get("title")) or p.stem; author=tidy(meta.get("author")); publisher=tidy(meta.get("producer") or meta.get("creator"))
    cur=self.db.execute("INSERT OR REPLACE INTO books(title,author,publisher,branch,path,pages) VALUES(?,?,?,?,?,?)",(title,author,publisher,branch,str(dst),len(doc)))
    bid=self.db.execute("SELECT id FROM books WHERE path=?",(str(dst),)).fetchone()[0]; self.db.execute("DELETE FROM pages WHERE book_id=?",(bid,))
    for n,page in enumerate(doc,1): self.db.execute("INSERT OR REPLACE INTO pages(book_id,page_no,text) VALUES(?,?,?)",(bid,n,page.get_text("text") or ""))
    self.db.commit(); self.q.put(("status",f"فهرسة {i}/{len(paths)}: {title}"))
   self.q.put(("done",f"تمت إضافة وفهرسة {len(paths)} ملف. ملفات PDF المصورة تحتاج OCR غير مدمج في هذه النسخة الأولية."))
  except Exception as e:self.q.put(("error",f"تعذر إضافة الكتب: {e}"))
 def refresh(self):
  for x in self.books.get_children():self.books.delete(x)
  rows=self.db.execute("SELECT id,title,branch,pages FROM books ORDER BY title COLLATE NOCASE").fetchall()
  for r in rows:self.books.insert("","end",iid=str(r[0]),text=r[1],values=(r[2],r[3]))
  branches=sorted(set(x[0] for x in self.db.execute("SELECT DISTINCT branch FROM books").fetchall() if x[0]))
  self.bc["values"]=["كل الفروع"]+branches
 def search(self):
  q=tidy(self.query.get())
  if not q:messagebox.showinfo(NAME,"اكتب كلمة أو عبارة للبحث.");return
  for x in self.results.get_children():self.results.delete(x)
  sql="SELECT b.title,b.author,b.publisher,b.branch,b.path,p.page_no,p.text FROM pages p JOIN books b ON b.id=p.book_id"
  params=[]
  if self.branch.get()!="كل الفروع":sql+=" WHERE b.branch=?";params=[self.branch.get()]
  rows=self.db.execute(sql,params).fetchall(); found=[]; terms=norm(q).split()
  for title,author,publisher,branch,path,page,text in rows:
   if all(t in norm(text) for t in terms):found.append((title.casefold(),page,title,author,publisher,branch,path,text))
  found.sort(key=lambda x:(x[0],x[1])); self.data={}
  for i,(_,page,title,author,pub,branch,path,text) in enumerate(found):
   iid=str(i); self.results.insert("","end",iid=iid,values=(title,page,author or "—",pub or "—",branch));self.data[iid]=(path,page,text,q,title)
  self.status.set(f"عدد مواضع البحث: {len(found)}")
  if not found:messagebox.showinfo(NAME,"لا توجد نتائج. إذا كان PDF مصورًا فقد يحتاج إلى OCR.")
 def snippet(self):
  s=self.results.selection()
  if not s:return
  path,page,text,q,title=self.data[s[0]]; pos=norm(text).find(norm(q))
  excerpt=text[max(0,pos-220):pos+450] if pos>=0 else text[:650]
  self.snip.configure(state="normal");self.snip.delete("1.0","end");self.snip.insert("1.0",f"الكتاب: {title} | صفحة PDF: {page}\n\n{tidy(excerpt)}");self.snip.configure(state="disabled")
 def openpdf(self):
  s=self.results.selection()
  if not s:return
  try:
   path,page,*_=self.data[s[0]]
   if sys.platform.startswith("win"):os.startfile(path)
   elif sys.platform=="darwin":subprocess.Popen(["open",path])
   else:subprocess.Popen(["xdg-open",path])
  except Exception as e:messagebox.showerror(NAME,str(e))
 def openfolder(self):
  DATA.mkdir(exist_ok=True,parents=True)
  if sys.platform.startswith("win"):os.startfile(DATA)
  elif sys.platform=="darwin":subprocess.Popen(["open",str(DATA)])
  else:subprocess.Popen(["xdg-open",str(DATA)])
 def backup(self):
  dest=filedialog.asksaveasfilename(defaultextension=".sqlite3",initialfile="legal_library_backup.sqlite3",filetypes=[("SQLite","*.sqlite3")])
  if dest:
   try:self.db.commit();shutil.copy2(DB,dest);messagebox.showinfo(NAME,"تم نسخ قاعدة البيانات. احتفظ أيضًا بمجلد LibraryData/books.")
   except Exception as e:messagebox.showerror(NAME,str(e))
if __name__=="__main__":
 root=tk.Tk();App(root);root.mainloop()
