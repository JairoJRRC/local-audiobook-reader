"""Generate and cache locally narrated sections for uploaded PDF books."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import wave

ROOT=Path(__file__).resolve().parents[1]
BOOKS=Path(os.environ.get('READER_LIBRARY_ROOT',ROOT/'biblioteca/importados'))
SR=24000
VOICE='Sohee'
MODEL='mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit'
model=None

def read(p):
 return json.loads(p.read_text(encoding='utf-8'))

def save(p,value):
 tmp=p.with_name(p.name+'.tmp')
 tmp.write_text(json.dumps(value,ensure_ascii=False),encoding='utf-8')
 tmp.replace(p)

def chunks(text):
 words=[]
 for phrase in re.split(r'(?<=[.!?])\s+',text):
  x=phrase.split()
  if words and len(words)+len(x)>90:
   yield ' '.join(words);words=[]
  while len(x)>90:yield ' '.join(x[:90]);x=x[90:]
  words+=x
 if words:yield ' '.join(words)

def progress(book):
 meta=read(book/'book.json')
 if meta.get('status')=='cancelado' or not meta.get('total'):return None
 index=read(book/'p0.json')
 total=meta['total']
 starts={(1,-1):'Inicio'}
 for e in index['outline']:
  p=e.get('page');h=e.get('heading',-1)
  if isinstance(p,int) and 1<=p<=total and isinstance(h,int) and -1<=h<999:
   starts[(p,h)]=e.get('es') or e['label']
 coords=sorted(starts)
 return meta,[(a,b,starts[a]) for a,b in zip(coords,coords[1:]+[(total+1,-1)])]

def get_blocks(book,a,b,ready,issues,cover_page):
 last=b[0] if b[1]>=0 else b[0]-1
 pages=range(a[0],last+1)
 if any(p not in ready and not (p in issues and p==cover_page) for p in pages):return None
 out=[]
 for p in pages:
  if p not in ready:continue
  blocks=read(book/f'p{p}.json').get('blocks',[])
  h=-1;start=0;end=len(blocks)
  for i,v in enumerate(blocks):
   if v['kind']=='heading':
    h+=1
    if p==a[0] and h==a[1]:start=i
    if p==b[0] and h==b[1]:end=i;break
  for i in range(start,end):
   v=blocks[i]
   if v['kind'] in ('figure','code'):continue
   text=re.sub(r'https?://[^\s]+',' ',v.get('text','')).strip()
   if text:out.append((p,i,text))
 return out

def titled_blocks(book,section,blocks):
 index=read(book/'p0.json')['outline']
 meta=read(book/'book.json')
 p,h=section['page'],section['heading']
 entry=next((e for e in index if e['page']==p and e.get('heading',-1)==h),None)
 primary=[e for e in index if e['level']==0 and (e['page'],e.get('heading',-1))<=(p,h)]
 # The importer can recognize a numbered chapter that the graphical index missed.
 primary.extend(e for e in meta.get('outline',[]) if e['page']<=p and re.fullmatch(r'Chapter\s+\d+: [^,]{2,120}',e['label'],re.I) and not any(i['page']==e['page'] for i in primary) and not any(i['page']<e['page'] and (re.match(r'(?:Chapter|Capítulo)\s+(\d+)',i['label'],re.I) or ('',''))[1]==re.match(r'Chapter\s+(\d+)',e['label'],re.I)[1] for i in primary))
 chapter=max(primary,key=lambda e:e['page'],default=None)
 def page_titles(e):
  try:return [(i,b['text']) for i,b in enumerate(read(book/f"p{e['page']}.json")['blocks']) if b['kind']=='heading']
  except (OSError,KeyError,ValueError):return []
 def label(e):
  if e is None:return ''
  titles=page_titles(e)
  start=e.get('heading')
  if isinstance(start,int) and 0<=start<len(titles):
   stop=e.get('headingEnd',start)
   return ' '.join(t for _,t in titles[start:stop+1])
  if re.match(r'Chapter\s+\d+',e['label'],re.I):
   translated=next((t for _,t in titles if re.match(r'Capítulo\s+\d+',t,re.I)),None)
   if translated:return translated
  return e.get('es') or e['label']
 def normalized(t):return re.sub(r'[^\w]+',' ',t.casefold()).strip()
 def spoken(t):
  t=re.sub(r'^Chapter\s+(\d+)\s*[:.\-]?\s*',lambda m:'Capítulo '+m[1]+'. ',t,flags=re.I)
  t=re.sub(r'^(Capítulo\s+\d+)\s*[:.\-]\s*',lambda m:m[1]+'. ',t,flags=re.I)
  return t.rstrip(' .')+'.'
 part=label(entry) or section['label']
 whole=label(chapter)
 intro=' '.join(spoken(t) for t in (whole,part) if t and (t!=whole or normalized(whole)!=normalized(part)))
 if not intro:intro=spoken(part or whole)
 cut=[]
 if entry is not None and entry.get('heading',-1)>=0:
  titles=page_titles(entry);start=entry['heading'];end=entry.get('headingEnd',start)
  cut=[i for i,_ in titles[start:end+1]]
 anchor=cut[0] if cut else -1
 return [(p,anchor,intro)]+[(page,i,t) for page,i,t in blocks if page!=p or i not in cut]

def synth(text,depth=0):
 import numpy as np
 import mlx.core as mx
 words=text.split();n=len(words)
 if not any(c.isalnum() for c in text):return
 for seed in (42,72,19):
  mx.random.seed(seed)
  values=list(model.generate_custom_voice(text=text,speaker=VOICE,language='Spanish',max_tokens=1450))
  if not values or any(v.sample_rate!=SR for v in values):continue
  a=np.concatenate([np.asarray(v.audio).reshape(-1) for v in values]);sec=len(a)/SR
  peak=np.max(abs(a),initial=0)
  if np.isfinite(a).all() and peak>.01 and max(.24,.16*n)<sec<max(5,1.25*n):
   yield a,peak;return
 if n>1 and depth<6:
  mid=n//2
  yield from synth(' '.join(words[:mid]),depth+1)
  yield from synth(' '.join(words[mid:]),depth+1)
 else:raise ValueError(f'Validación de duración o señal ({n} palabras; profundidad {depth})')

def build_audio(folder,sid,blocks):
 global model
 import numpy as np
 import mlx.core as mx
 from mlx_audio.tts.utils import load_model
 if model is None:model=load_model(MODEL)
 wav=folder/(sid+'.partial.wav');encoded=folder/(sid+'.partial.m4a')
 marks=[];pos=0
 try:
  with wave.open(str(wav),'wb') as dst:
   dst.setparams((1,2,SR,0,'NONE','not compressed'))
   for page,block,text in blocks:
    start=pos
    if not any(c.isalnum() for c in text):continue
    for phrase in chunks(text):
     for a,peak in synth(phrase):
      dst.writeframes((a*(.85/peak)*32767).astype('<i2').tobytes())
      gap=int(SR*.22);dst.writeframes(b'\0'*gap*2);pos+=len(a)+gap
    if pos>start:marks.append(dict(page=page,block=block,start=round(start/SR,4),end=round(pos/SR,4)))
  subprocess.run(['/usr/bin/afconvert','-f','m4af','-d','aac','-b','64000',str(wav),str(encoded)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=90)
  if not marks or encoded.stat().st_size<512:raise ValueError('Audio vacío')
  encoded.replace(folder/(sid+'.m4a'))
  save(folder/(sid+'.json'),dict(duration=pos/SR,marks=marks,voice=VOICE))
  return pos/SR
 finally:
  wav.unlink(missing_ok=True);encoded.unlink(missing_ok=True)

def find_work(book):
 info=progress(book)
 if info is None:return
 meta,sections=info
 cover=read(book/'p0.json').get('coverPage')
 ready=set(meta['ready']);issues=set(meta.get('issues',[]))
 folder=book/'audio';folder.mkdir(exist_ok=True)
 try:prior={s['id']:s for s in read(folder/'status.json')['sections']}
 except (FileNotFoundError,KeyError,ValueError):prior={}
 status=[];jobs=[]
 for a,b,label in sections:
  section=dict(page=a[0],heading=a[1],endPage=b[0],endHeading=b[1],label=label,state='esperando')
  blocks=get_blocks(book,a,b,ready,issues,cover)
  digest=hashlib.sha256(json.dumps([VOICE,a,b,blocks],ensure_ascii=False).encode()).hexdigest()[:16]
  sid=f's{a[0]}-{a[1]+1}-{digest}'
  section['id']=sid
  if blocks is None:
   if meta['status'] in ('listo','revisar','error'):section['state']='traducción pendiente'
  elif not blocks:section['state']='sin narración'
  elif (folder/(sid+'.m4a')).exists() and (folder/(sid+'.json')).exists():section['state']='listo'
  else:
   old=prior.get(sid,{})
   section['attempts']=min(2,old.get('attempts',0))
   if section['attempts']>=2:section['state']='error'
   else:section['state']='en cola';jobs.append((section,blocks))
  status.append(section)
 return folder,status,jobs

def run_once():
 for book in sorted(BOOKS.iterdir()):
  if not re.fullmatch(r'[a-f0-9]{64}',book.name) or not (book/'p0.json').exists():continue
  record=find_work(book)
  if not record:continue
  folder,status,jobs=record
  if jobs:
   # Start with the agreed Chapter 1 demonstration, then resume normal reading order.
   index=next((i for i,(s,_) in enumerate(jobs) if (s['page']==29 and 'código práctico' in s['label'].casefold()) or (s['page']==23 and s['heading']==1 and re.search(r'prompt',s['label'],re.I))),0)
   section,blocks=jobs[index]
   section['state']='generando'
   save(folder/'status.json',dict(voice=VOICE,sections=status))
   try:
    duration=build_audio(folder,section['id'],titled_blocks(book,section,blocks))
    section['state']='listo'
    print('audio listo con títulos',section['id'],round(duration,1),flush=True)
   except Exception as e:
    section['attempts']+=1
    section['state']='error' if section['attempts']>=2 else 'reintentando'
    print('audio falló',section['id'],type(e).__name__,str(e) if isinstance(e,ValueError) and str(e).startswith('Validación de duración') else '',flush=True)
   save(folder/'status.json',dict(voice=VOICE,sections=status))
   return True
  save(folder/'status.json',dict(voice=VOICE,sections=status))
 return False

if __name__=='__main__':
 while True:
  try:worked=run_once()
  except (OSError,KeyError,ValueError) as exc:
   print('cola de audio:',type(exc).__name__,flush=True);worked=False
  time.sleep(4 if worked else 14)
