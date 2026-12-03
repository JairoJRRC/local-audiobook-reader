export type Fragment={cue:string;quote:string;offset:number};
export type Annotation=Fragment&{id:string;kind:'highlight'|'text'|'voice';text?:string};
const prefix='lector-anotaciones:';
export function readNotes(id:string):Annotation[]{
 try{const x=JSON.parse(localStorage.getItem(prefix+id)??'[]');return Array.isArray(x)?x:[]}catch{return []}
}
export function saveNotes(id:string,notes:Annotation[]){
 localStorage.setItem(prefix+id,JSON.stringify(notes));
}
export function selectionFragment():Fragment|null{
 const s=window.getSelection();
 if(!s||s.isCollapsed||!s.rangeCount)return null;
 const r=s.getRangeAt(0);
 const element=r.startContainer.nodeType===1?r.startContainer as Element:r.startContainer.parentElement;
 const node=element?.closest<HTMLElement>('[data-audio-cue]');
 if(!node||node.dataset.audioCue==='missing'||!node.contains(r.endContainer))return null;
 const text=r.toString().slice(0,1800);
 if(!text.trim())return null;
 const lead=document.createRange();lead.selectNodeContents(node);lead.setEnd(r.startContainer,r.startOffset);
 return {cue:node.dataset.audioCue!,quote:text,offset:lead.toString().length};
}
export function paintNotes(notes:Annotation[]){
 const api=(CSS as any).highlights;
 const ctor=(window as any).Highlight;
 if(!api||!ctor)return;
 const ranges:Range[]=[];
 for(const n of notes){
  const el=document.querySelector('[data-audio-cue="'+n.cue.replace(/[^0-9-]/g,'')+'"]');
  if(!el)continue;
  const full=el.textContent??'';
  let start=n.offset;
  if(full.slice(start,start+n.quote.length)!==n.quote)start=full.indexOf(n.quote);
  if(start<0)continue;
  const end=start+n.quote.length, walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  let count=0,node:Node|null,range:Range|null=null;
  while(node=walk.nextNode()){
   const size=node.textContent?.length??0;
   if(!range&&start<=count+size){range=document.createRange();range.setStart(node,start-count);}
   if(range&&end<=count+size){range.setEnd(node,end-count);ranges.push(range);break;}
   count+=size;
  }
 }
 api.set('reader-noted',new ctor(...ranges));
}
function openDb():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open('reader-local-notes',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('clips');
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
}
export async function clip(id:string,blob?:Blob):Promise<Blob|undefined>{
 const db=await openDb();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction('clips',blob?'readwrite':'readonly');
  const req=blob?tx.objectStore('clips').put(blob,id):tx.objectStore('clips').get(id);
  tx.oncomplete=()=>resolve(blob?undefined:req.result);
  tx.onerror=()=>reject(tx.error);
  tx.onabort=()=>reject(tx.error);
 })}finally{db.close();}
}
