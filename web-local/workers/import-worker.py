import json, os, pathlib, subprocess, sys, re, time
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import pymupdf as fitz
from pdf_layout import prepare_page, translate_page
from book_presentation import presentation
book=pathlib.Path(sys.argv[1])
def read(name):return json.loads((book/name).read_text(encoding='utf8'))
def save(name,data):
 path=book/name;tmp=path.with_suffix('.tmp');tmp.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8');tmp.replace(path)
meta=read('book.json')
jxa="""ObjC.import('PDFKit');ObjC.import('AppKit');function run(a){
 const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));if(!d||d.isLocked||d.pageCount<1||d.pageCount>2000)throw Error('PDF protegido o fuera del límite');
 const attrs=d.documentAttributes; const un=v=>{try{return ObjC.unwrap(v)||''}catch(e){return ''}};
 const pages=[],outline=[];function walk(o,level){
 if(!o||level>3)return;for(let i=0;i<o.numberOfChildren;i++){const c=o.childAtIndex(i);try{const p=c.destination.page;let n=d.indexForPage(p)+1;if(n>=1&&n<=d.pageCount)outline.push({page:n,label:un(c.label),level});}catch(e){}walk(c,level+1);}
 }
 try{walk(d.outlineRoot,0)}catch(e){}
 for(let i=0;i<d.pageCount;i++){const p=d.pageAtIndex(i),t=un(p.string);pages.push(t);if(t.includes('\\ufffc')||t.trim().length<12){
 try{const im=p.thumbnailOfSizeForBox($.NSMakeSize(950,1360),0),bm=$.NSBitmapImageRep.imageRepWithData(im.TIFFRepresentation);bm.representationUsingTypeProperties(4,$.NSDictionary.dictionary).writeToFileAtomically(a[0].replace(/original.pdf$/,'f'+(i+1)+'.png'),true)}catch(e){}
 }}
 return JSON.stringify({pages,outline: outline.slice(0,400),title:un(attrs.objectForKey($.PDFDocumentTitleAttribute)),author:un(attrs.objectForKey($.PDFDocumentAuthorAttribute))});
}"""
def update(**fields):
 meta.update(fields);save('book.json',meta)
try:
 update(status='indexando',error=None)
 src=book/'source.json'
 if not src.exists():
  raw=subprocess.check_output(['/usr/bin/osascript','-l','JavaScript','-e',jxa,str(book/'original.pdf')],text=True,timeout=300)
  parsed=json.loads(raw);save('source.json',parsed)
 else:parsed=read('source.json')
 pages=parsed['pages'];total=len(pages)
 try:presentation(book)
 except Exception as e:print('índice o portada no disponibles',type(e).__name__,flush=True)
 title=(parsed.get('title') or meta['title']).strip()[:160]
 author=(parsed.get('author') or '').strip()[:130]
 outline=parsed.get('outline',[])
 if not outline:
  for n,t in enumerate(pages,1):
   m=re.search(r'(?mi)^\s*((?:chapter|cap[ií]tulo|part|parte)\s+[\divxlcm]+[.:\s]+[^\n]{2,100})$',t[:850])
   if m:outline.append({'page':n,'label':m.group(1).strip(),'level':0})
 ready=[];issues=[]
 for n in range(1,total+1):
  if (book/f'p{n}.json').exists():
   if read(f'p{n}.json').get('needsOcr'):issues.append(n)
   else:ready.append(n)
 update(title=title,author=author,total=total,outline=outline,ready=ready,issues=issues,status='traduciendo')
 concurrency=1 if os.environ.get('READER_TRANSLATION_CONCURRENCY')=='1' else 2
 failed=[]
 done=set(ready)|set(issues)
 pending=iter(n for n in range(1,total+1) if n not in done)
 update(failed=failed,retrying=False,working=[],concurrency=concurrency)
 def retry(operation,n):
  for attempt in range(2):
   try:return operation()
   except Exception as e:
    print('fallo pagina',n,'intento',attempt+1,type(e).__name__,flush=True)
    if attempt==0:time.sleep(2)
  return None
 def saved(n,data):
  if data is None:failed.append(n);failed.sort();return
  save(f'p{n}.json',data)
  if data.get('needsOcr'):issues.append(n);issues.sort()
  else:ready.append(n);ready.sort()
  print('traducida',n,total,flush=True)
 def stalled():
  skipped=set(failed)
  return any(n+1 in skipped and n+2 in skipped for n in skipped)
 with fitz.open(book/'original.pdf') as pdf, ThreadPoolExecutor(max_workers=concurrency) as pool:
  jobs={}
  exhausted=False
  def report():
   work=sorted(jobs.values())
   update(ready=ready,issues=issues,failed=failed,working=work,page=work[0] if work else meta.get('page'))
  while jobs or not exhausted:
   while not exhausted and not stalled() and len(jobs)<concurrency:
    n=next(pending,None)
    if n is None:exhausted=True;break
    # PyMuPDF stays on the coordinator thread. Only the calls to Qwen run concurrently.
    raw=retry(lambda:prepare_page(pdf,n,book),n)
    if raw is None or raw.get('needsOcr'):
     saved(n,raw);report();continue
    jobs[pool.submit(retry,lambda data=raw:translate_page(data),n)]=n
    report()
   if jobs:
    completed,_=wait(jobs,return_when=FIRST_COMPLETED)
    for f in sorted(completed,key=lambda f:jobs[f]):
     n=jobs.pop(f);saved(n,f.result())
    report()
   elif stalled():
    raise RuntimeError('Fallaron tres páginas seguidas. Pulsa Reintentar para continuar sin perder el avance.')
 if failed:raise RuntimeError(f'Quedaron {len(failed)} páginas pendientes. Pulsa Reintentar para procesar solo lo que falta.')
 update(status='revisar' if issues else 'listo',page=None,working=[])
except Exception as e:
 update(status='error',error=str(e) if isinstance(e,RuntimeError) else 'No se pudo leer este PDF. Comprueba que no esté protegido y no supere 2 000 páginas.')
 print(type(e).__name__,str(e),flush=True)
 sys.exit(1)
