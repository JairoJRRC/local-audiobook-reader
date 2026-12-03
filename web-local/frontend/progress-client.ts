export type ProgressStats={
 percent:number|null; covered:number; total:number; provisional:boolean;
 read:{page:number;block:number;label?:string;updatedAt:number}|null;
 audio:{section:string;seconds:number;page:number|null;complete:boolean;updatedAt:number}|null;
 history:{date:string;readingSeconds:number;listeningSeconds:number;covered:number}[];
 lastActivityAt:number|null;
};
type ReadEvent={mode:'read';page:number;block:number;seconds:number;reached:boolean};
type AudioEvent={mode:'audio';section:string;from:number;to:number;seconds:number};
type EventRecord=(ReadEvent|AudioEvent)&{id:string;ts:number};
type PlaySample={section:string;from:number;to:number;seconds:number;now:number;playing:boolean};
const qkey='lector-actividad-pendiente:v1';
const api='/api/progreso';
let sequence=0;
function newId(){
 if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
 const bytes=crypto.getRandomValues(new Uint32Array(2));
 return Date.now().toString(36)+'-'+bytes[0].toString(36)+bytes[1].toString(36)+'-'+(++sequence);
}
function getPending():Record<string,EventRecord[]>{
 try{const x=JSON.parse(localStorage.getItem(qkey)??'{}');return x&&typeof x==='object'&&!Array.isArray(x)?x:{};}catch{return {}}
}
function savePending(x:Record<string,EventRecord[]>){try{localStorage.setItem(qkey,JSON.stringify(x));}catch{}}
export class ProgressClient{
 constructor(private onUpdate:(id:string,stats:ProgressStats)=>void){}
 private book:string|null=null;
 private activeUntil=0;
 private sampleAt=0;
 private dwell=new Map<string,number>();
 private queue:Record<string,EventRecord[]>=getPending();
 private sending=new Set<string>();
 private audio:PlaySample|null=null;
 change(id:string|null){this.flushAudio();this.book=id;this.dwell.clear();this.sampleAt=performance.now();this.activeUntil=this.sampleAt+65000;this.audio=null;}
 activity(){this.activeUntil=performance.now()+65000;}
 private add(book:string,e:ReadEvent|AudioEvent){
  const next={...e,id:newId(),ts:Date.now()} as EventRecord;
  const local=this.queue[book]??[];
  const all=getPending();const remote=all[book]??[];
  const events=[...new Map([...remote,...local,next].map(x=>[x.id,x])).values()].slice(-240);
  this.queue[book]=events;all[book]=events;savePending(all);
 }
 reading(allowed:boolean){
  const now=performance.now(),dt=Math.min(2.6,Math.max(0,(now-this.sampleAt)/1000));this.sampleAt=now;
  if(!allowed||!this.book||!dt||now>this.activeUntil||document.hidden||!document.hasFocus())return;
  const top=75,bottom=innerHeight-(innerWidth<=760?95:115);
  const line=top+(bottom-top)*.52;
  let nearest:HTMLElement|null=null,dist=Infinity;
  for(const elem of document.querySelectorAll<HTMLElement>('.owned-page [data-audio-cue]')){
   if(!/^\d+-\d+$/.test(elem.dataset.audioCue??''))continue;
   const r=elem.getBoundingClientRect(),visible=Math.min(bottom,r.bottom)-Math.max(top,r.top);
   if(visible<Math.min(r.height*.6,55)||r.height<1)continue;
   const distance=Math.abs((Math.min(bottom,r.bottom)+Math.max(top,r.top))*.5-line);
   if(distance<dist){nearest=elem;dist=distance;}
  }
  if(!nearest)return;
  const cue=nearest.dataset.audioCue!;
  const words=(nearest.textContent??'').trim().split(/\s+/).length;
  const needed=Math.min(16,Math.max(4,words*.14));
  const previous=this.dwell.get(cue)??0,next=previous+dt;
  this.dwell.set(cue,next);
  const [page,block]=cue.split('-').map(Number);
  // Aggregate active time without recording instant navigation or scroll positions.
  if(next>=needed&&previous<needed){this.add(this.book,{mode:'read',page,block,reached:true,seconds:Math.min(next,45)});}
  else if(next>=needed&&Math.floor((next-needed)/8)>Math.floor((previous-needed)/8)){this.add(this.book,{mode:'read',page,block,reached:false,seconds:8});}
 }
 audioSeek(){this.flushAudio();this.audio=null;}
 audioSample(player:HTMLAudioElement,section:string){
  if(!this.book||player.seeking){this.audioSeek();return;}
  const now=performance.now(),cur=player.currentTime,previous=this.audio;
  const playing=!player.paused&&!player.ended;
  if(!Number.isFinite(cur))return;
  if(!previous||previous.section!==section){this.flushAudio();this.audio={section,from:cur,to:cur,seconds:0,now,playing};return;}
  const delta=cur-previous.to,wall=(now-previous.now)/1000,rate=player.playbackRate||1;
  if(previous.playing&&delta>0&&delta<=wall*rate+.32&&wall<42){
   const secs=delta/rate;
   if(previous.seconds+secs>40){this.flushAudio();previous.from=previous.to;}
   previous.seconds+=secs;previous.to=cur;previous.now=now;previous.playing=playing;
   if(previous.seconds>=6||!playing)this.flushAudio();
  }else{
   if(Math.abs(delta)>.02||!playing){this.flushAudio();previous.from=cur;previous.to=cur;}
   previous.now=now;previous.playing=playing;
  }
 }
 flushAudio(){
  const a=this.audio;
  if(!a||!this.book)return;
  if(a.seconds>=.05&&a.to-a.from>=.01)this.add(this.book,{mode:'audio',section:a.section,from:a.from,to:a.to,seconds:a.seconds});
  a.from=a.to;a.seconds=0;
 }
 async flush(){
  this.flushAudio();
  const entries=Object.entries(this.queue);
  await Promise.all(entries.map(async ([book,events])=>{
   if(!events.length||this.sending.has(book))return;
   const out=events.slice(0,40);this.sending.add(book);
   try{
    const r=await fetch(api+'/'+book,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({events:out}),keepalive:true});
    if(r.ok||r.status===404){
      if(r.ok)this.onUpdate(book,await r.json());
      const sent=new Set(out.map(e=>e.id));const all=getPending();
      this.queue[book]=(this.queue[book]??[]).filter(e=>!sent.has(e.id));
      all[book]=(all[book]??[]).filter(e=>!sent.has(e.id));
      if(!all[book].length)delete all[book];savePending(all);
    }
   }catch{}finally{this.sending.delete(book)}
  }));
 }
}
