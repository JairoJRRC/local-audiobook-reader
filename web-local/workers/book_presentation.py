"""Build a local PDF index and thumbnail, independent of translation state."""
import json
import pathlib
import re
import sys
import pymupdf as fitz
from pdf_layout import extract, save

PRIMARY=re.compile(r'^(?:chapter\s+\d+|appendix\s+[A-Z]|capítulo\s+\d+|apéndice\s+[A-Z])\b',re.I)
FRONT=re.compile(r'^(?:dedication|acknowledg(?:e)?ments?|foreword|preface|introduction|what makes an AI system (?:an )?["“]?agent\b|conclusion|glossary|index of terms|prólogo|prefacio|introducción|conclusión|glosario)\s*[:.]?$',re.I)
def key(s):
 return re.sub(r'[^\w]+',' ',s.casefold()).strip()
def presentation(book, build_version=2):
 book=pathlib.Path(book)
 target=book/'p0.json' # Existing book-local read-only asset route, PDF pages start at 1.
 if target.exists():
  try:
   existing=json.loads(target.read_text())
   if existing.get('version')==build_version and (book/'f1.png').exists():return existing
  except (OSError,ValueError):pass
 with fitz.open(book/'original.pdf') as pdf:
  cover=0
  if len(pdf)>1 and pdf[1].rect.get_area()>0:
   large_image=any(fitz.Rect(im['bbox']).get_area() >= .38*pdf[1].rect.get_area() for im in pdf[1].get_image_info())
   if large_image and len(pdf[1].get_text().split())<=12 and not pdf[0].get_image_info():cover=1
  page=pdf[cover]
  thumb=page.get_pixmap(matrix=fitz.Matrix(360/page.rect.width,360/page.rect.width),alpha=False)
  tmp=book/'cover.tmp'
  tmp.write_bytes(thumb.tobytes('png'));tmp.replace(book/'f1.png')
  bookmarks={}
  for level,label,page_number in pdf.get_toc():
   if 1<=page_number<=len(pdf) and label.strip():
    bookmarks.setdefault(page_number,[]).append({'page':page_number,'level':level-1,'label':label.strip()[:240]})
  found=[];seen=set();last_appendix=0
  for n,page in enumerate(pdf,1):
   blocks=extract(page,book,n,render_figures=False)
   heads=[b['text'] for b in blocks if b['kind']=='heading']
   dest=bookmarks.get(n,[])
   for entry in dest:
    hit=next((i for i,label in enumerate(heads) if key(label)==key(entry['label'])),None)
    if hit is not None:entry['heading']=hit
    found.append(entry)
   if bookmarks or n==1:continue
   lines=[line for b in page.get_text('dict',flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks'] for line in b.get('lines',[]) if any(z['text'].strip() for z in line['spans'])]
   display=lambda line:''.join(z['text'] for z in line['spans']).strip()
   first=display(lines[0]) if lines else ''
   main=PRIMARY.match(first)
   if main or FRONT.fullmatch(first.rstrip('?"”')):
    k=(main.group(0) if main else first).casefold()
    can_add=k not in seen and (k not in ('conclusion','conclusión') or (last_appendix and n>last_appendix))
    if can_add:
     seen.add(k)
     line2=display(lines[1]) if len(lines)>1 else ''
     wrapped=bool(main and line2 and len(line2)<110 and abs(max(z['size'] for z in lines[0]['spans'])-max(z['size'] for z in lines[1]['spans']))<0.25 and lines[1]['bbox'][1]-lines[0]['bbox'][3]<14)
     entry=dict(page=n,level=0,label=first+(' '+line2 if wrapped else ''))
     if heads and key(heads[0])==key(first):
      entry['heading']=0
      if wrapped and len(heads)>1 and key(heads[1])==key(line2):entry['headingEnd']=1
     found.append(entry)
     if main and re.match(r'appendix|apéndice',first,re.I):last_appendix=n
   for i,label in enumerate(heads):
    label=label.strip()
    if not 3<=len(label)<=150 or len(label.split())>20:continue
    if PRIMARY.match(label) or any(e['page']==n and i<=e.get('headingEnd',e.get('heading',-1)) for e in found[-4:] if e['level']==0):continue
    ident=(key(label),n)
    if ident in seen:continue
    seen.add(ident)
    found.append(dict(page=n,level=1,label=label,heading=i))
  if not any(e['level']==0 for e in found):
   total=len(pdf)
   found += [dict(page=n,level=0,label=f'Páginas {n}–{min(n+11,total)}') for n in range(1,total+1,12)]
  found.sort(key=lambda e:(e['page'],e['level'],e.get('heading',0)))
  for e in found:
   try:
    data=json.loads((book/f'p{e["page"]}.json').read_text())
    translated=[b['text'] for b in data['blocks'] if b['kind']=='heading']
    if 'heading' in e and e['heading']<len(translated):e['es']=' '.join(translated[e['heading']:e.get('headingEnd',e['heading'])+1])
   except (FileNotFoundError,KeyError,ValueError):pass
  result=dict(version=build_version,cover='f1.png',coverPage=cover+1,outline=found[:750])
  save(target,result)
  return result

if __name__=='__main__':
 result=presentation(sys.argv[1])
 print(json.dumps(dict(coverPage=result['coverPage'],chapters=sum(e['level']==0 for e in result['outline']),sections=sum(e['level']>0 for e in result['outline'])),ensure_ascii=False))
