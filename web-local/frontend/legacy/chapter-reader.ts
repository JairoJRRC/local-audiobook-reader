import {ReaderTheme} from '../theme';
import {tokenize} from '../reader-text.mjs';
import {Component,signal,computed,OnInit,OnDestroy,HostListener,output} from '@angular/core';
const chapters=[
{n:1,title:'Encadenamiento de prompts',first:23,last:35,sections:[
[23,'Visión general del patrón'],[24,'Limitaciones de un solo prompt'],[25,'Aplicaciones y casos de uso'],[29,'Ejemplo práctico de código'],[31,'Ingeniería de contexto y de prompts'],[32,'De un vistazo'],[34,'Puntos clave'],[35,'Conclusión y referencias']] as [number,string][]},
{n:2,title:'Enrutamiento',first:36,last:49,sections:[
[36,'Visión general del patrón'],[38,'Aplicaciones y casos de uso'],[39,'Ejemplo práctico con LangChain'],[42,'Ejemplo práctico con Google ADK'],[47,'De un vistazo'],[48,'Puntos clave y conclusión'],[49,'Referencias']] as [number,string][]}
];
const figs:Record<number,{name:string;labels:string}>={31:{name:'Figura 1. Ingeniería de contexto',labels:'El contexto abarca RAG, ingeniería de prompts, estado e historial, memoria y salidas estructuradas.'},34:{name:'Figura 2. Encadenamiento de prompts',labels:'La salida de cada agente alimenta el siguiente paso de la cadena.'},48:{name:'Figura 1. Patrón de enrutamiento',labels:'Un modelo de lenguaje enruta la solicitud hacia el agente adecuado y la salida vuelve al usuario.'}};
const key='reader:adp:v2';
const offsets=(n:number)=>Math.max(0,Math.floor(n/60))+':'+String(Math.floor(n)%60).padStart(2,'0');
const ids=(a:number,b:number)=>Array.from({length:b-a+1},(_,i)=>i+a);
function get(k:string){try{return JSON.parse(localStorage.getItem(key+k)??'null')}catch{return null}}
function set(k:string,v:unknown){try{localStorage.setItem(key+k,JSON.stringify(v))}catch{}}
type Progress={status:string;page?:number;done:number;total:number;ready:number[]};
type Inline={text:string;url?:string;style?:'b'|'i'|'code'};
type Part={kind:string;text:string;pieces:Inline[]};
type Page={page:number;links:string[];parts:Part[]};
type Cue={index:number;start:number;end:number};
@Component({selector:'chapter-reader',standalone:true,imports:[ReaderTheme],template:`
<div class="reading-shell editorial" [class.panel-hidden]="!panel()" [class.editorial-focus]="focusMode()" [style.--reader-font.px]="font()">
 <div class="editorial-top">
   <button class="editorial-icon" aria-label="Biblioteca" (click)="back.emit()">☰</button>
   <button class="editorial-wordmark" (click)="back.emit()">Biblioteca</button>
   <button class="editorial-icon editorial-top-search" aria-label="Buscar en el capítulo" (click)="switchPanel('search')">⌕</button><reader-theme></reader-theme>
 </div>
 <article class="reading-column" aria-label="Capítulo">
   <h1>capítulo {{chapter().n}}. {{chapter().title}}</h1>
   @for(n of listed();track n){
     <section class="reading-page" [attr.id]="'rp-'+n">
     @if(sectionName(n);as name){<h2>{{name}}</h2>}
     @if(content()[n];as p){
        @for(part of p.parts;track $index){
          <div class="editorial-cue" [attr.id]="'cue-'+n+'-'+$index" [class.cue-playing]="spokenPage()===n && spokenIndex()===$index">
          @switch(part.kind){
           @case('figure'){ @if(figures[n];as f){<figure><a [href]="'/lector/fig-'+n+'.png'" target="_blank" rel="noopener"><img [src]="'/lector/fig-'+n+'.png'" [alt]="f.name"></a><figcaption><strong>{{f.name}}</strong><div>{{f.labels}}</div></figcaption></figure>} }
           @case('heading'){ @if(part.text.toLowerCase()!==sectionName(n)?.toLowerCase()){<h3>{{part.text}}</h3>} }
           @case('code'){ <pre><code>{{part.text}}</code></pre> }
           @default{ <p [class.reader-list]="part.kind==='li'">@if(part.kind==='li'){<span aria-hidden="true">• </span>}@for(piece of part.pieces;track $index){@if(piece.url){<a [href]="piece.url" target="_blank" rel="noopener noreferrer">{{piece.text}}</a>}@else if(piece.style==='b'){<strong>{{piece.text}}</strong>}@else if(piece.style==='i'){<em>{{piece.text}}</em>}@else if(piece.style==='code'){<code>{{piece.text}}</code>}@else { {{piece.text}} } }</p>}
          }
          </div>
        }
        @if(p.links.length){<details><summary>Enlaces del original</summary>@for(link of p.links;track link){<a class="original-link" [href]="link" target="_blank" rel="noopener noreferrer">{{link}}</a>}</details>}
     }@else{<div class="reading-pending">{{progress().status==='revisar'?'Esta parte quedó pendiente de revisión.':'Esta parte se mostrará al terminar su traducción.'}} <a [href]="pdf(n)" target="_blank" rel="noopener">Ver original ↗</a></div>}
     </section>
   }
 </article>
 <div class="editorial-tools" aria-label="Herramientas de lectura">
   <button class="editorial-icon" aria-label="Índice del libro" title="Índice" [class.tool-active]="panel() && view()==='contents'" (click)="toggleContents()">☷</button>
   <button class="editorial-icon" aria-label="Buscar en el capítulo" title="Buscar" (click)="switchPanel('search')">⌕</button><reader-theme></reader-theme>
   <button class="editorial-icon tools-settings" aria-label="Ajustes de lectura" title="Ajustes" (click)="switchPanel('settings')">⚙</button>
   <button class="editorial-icon" [attr.aria-label]="focusMode()?'Salir del modo enfoque':'Modo enfoque'" title="Modo enfoque" (click)="toggleFocus()">⛶</button>
 </div>
 @if(trackPage()>0){
   <div class="editorial-player" aria-label="Reproductor del lector">
     <div><strong>Sohee</strong><small>Pág. {{trackPage()}}</small></div>
     <audio controls [src]="'/lector/sync-audio-'+trackPage()+'.m4a'" preload="metadata" (loadedmetadata)="loaded($event)" (timeupdate)="audioTime($event)" (play)="syncAt($event,true)" (seeked)="syncAt($event,true)" (ended)="advance()" aria-label="Narración de Sohee"></audio>
     <label class="follow-audio"><input type="checkbox" [checked]="follow()" (change)="changeFollow($event)"> Seguir audio</label>
   </div>
 }
 <nav class="editorial-footer" aria-label="Navegación entre capítulos">
   <progress [value]="chapterPercent()" max="100" aria-label="Avance en el capítulo"></progress>
   <div class="editorial-footer-inner">
     <button class="editorial-arrow" type="button" [disabled]="chapter().n===1" aria-label="Capítulo anterior" (click)="go(23)">◂</button>
     <div><button class="editorial-footer-title" type="button" (click)="toggleContents()">{{chapter().n}}. {{chapter().title}} &nbsp; ☷</button><span>Agentic Design Patterns</span></div>
     <button class="editorial-arrow" type="button" [disabled]="chapter().n===2" aria-label="Siguiente capítulo" (click)="go(36)">▸</button>
   </div>
 </nav>
 @if(panel()){
 <aside class="reading-sidebar" aria-label="Índice y audio">
   <div class="editorial-panel-close"><button class="editorial-icon" type="button" aria-label="Cerrar panel" (click)="panel.set(false)">×</button></div>
   @if(view()==='search'){
     <section class="editorial-subpanel"><h2>Buscar en este capítulo</h2><input #needle type="search" aria-label="Buscar texto" placeholder="Escribe una palabra" (input)="term.set(needle.value)">
     @if(term().trim()){<p>{{hits().length}} resultados en el texto disponible</p>
      @for(h of hits();track h.n){<button class="editorial-result" type="button" (click)="go(h.n)"><strong>Página {{h.n}}</strong><span>{{h.text}}</span></button>}
     }</section>
   }@else if(view()==='settings'){
     <section class="editorial-subpanel"><h2>Ajustes de lectura</h2><p>Tamaño del texto</p>
      <button class="editorial-outline" aria-label="Reducir letra" (click)="resize(-2)">A−</button>
      <button class="editorial-outline" aria-label="Aumentar letra" (click)="resize(2)">A+</button>
      <button class="editorial-outline" (click)="resize(0)">Restablecer</button>
      <p><button class="editorial-outline" (click)="toggleFocus()">Modo enfoque</button></p>
     </section>
   }@else{
     @if(details()){
     <div class="editorial-bookinfo">
      <div class="editorial-cover" aria-hidden="true"><small>ANTONIO GULLI</small><strong>Agentic<br>Design<br>Patterns</strong><svg viewBox="0 0 70 36"><path d="M9 27 34 8l27 19M9 27h52"/><circle cx="9" cy="27" r="5"/><circle cx="34" cy="8" r="5"/><circle cx="61" cy="27" r="5"/></svg></div>
      <div><h2>Agentic Design Patterns</h2><span class="editorial-author">Antonio Gulli</span><p><a [href]="pdf(current())" target="_blank" rel="noopener">Abrir PDF original ↗</a></p></div>
     </div>
     <div class="reading-audio">
      <div class="audio-actions"><button class="editorial-outline" type="button" (click)="audio(false)">▷ Audio de esta sección</button><button class="editorial-outline" type="button" (click)="audio(true)">♫ Audiolibro del capítulo</button></div>
      @if(audioStatus()){<p aria-live="polite">{{audioStatus()}}</p>}
     </div>
     <div class="editorial-book-progress"><progress [value]="bookPercent()" max="100" aria-label="Avance de lectura"></progress><div><strong>{{bookPercent()}}% leído</strong>@if(progress().done<27){<span>{{progress().done}}/27 traducidas</span>}</div></div>
     }
     <button class="editorial-details-toggle" type="button" [attr.aria-expanded]="details()" (click)="details.set(!details())">{{details()?'⌃ Ocultar detalles':'⌄ Mostrar detalles'}}</button>
     <div class="editorial-tabs"><button [attr.aria-pressed]="view()==='contents'" (click)="view.set('contents')">Contenido</button><button [attr.aria-pressed]="view()==='marks'" (click)="view.set('marks')">Marcadores</button></div>
     @if(view()==='contents'){
     <nav class="reading-toc" aria-label="Índice">
       @for(ch of chapters;track ch.n){
        <div class="editorial-chapter" [class.current-chapter]="chapter().n===ch.n">
         <button type="button" class="chapter-link" [attr.aria-current]="chapter().n===ch.n?'true':null" (click)="go(ch.first)">{{ch.n}}. {{ch.title}}</button>
         @if(chapter().n===ch.n){
         <span class="chapter-read-label">{{chapterPercent()}}% leído</span>
         <ul>@for(part of ch.sections;track part[0]){<li><button type="button" [attr.aria-current]="activeSection()===part[0]?'location':null" (click)="go(part[0])">{{part[1]}}</button></li>}</ul>
         }
        </div>
       }
     </nav>
     }@else{
      <section class="editorial-subpanel"><button class="editorial-outline" (click)="addMark()">Marcar este punto</button>
       @if(!marks().length){<p>No tienes marcadores todavía.</p>}
       @for(mark of marks();track mark.n){<div class="editorial-mark"><button class="editorial-result" (click)="go(mark.n,mark.offset)">Página {{mark.n}} · {{mark.title}}</button><button class="editorial-icon" aria-label="Quitar marcador" (click)="removeMark(mark.n)">×</button></div>}
      </section>
     }
   }
 </aside>
 }
</div>`})
export class ChapterReader implements OnInit,OnDestroy{
 readonly back=output<void>();
 readonly panel=signal(!matchMedia('(max-width:760px)').matches);
 readonly view=signal('contents');
 readonly details=signal(true);
 readonly focusMode=signal(false);
 readonly font=signal(Number(get(':font'))||18);
 readonly fraction=signal(0);
 readonly term=signal('');
 readonly marks=signal<{n:number;offset:number;title:string}[]>(get(':marks')??[]);
 readonly bookPercent=computed(()=>Math.round((this.current()-23+this.fraction())/27*100));
 readonly chapterPercent=computed(()=>Math.round((this.current()-this.chapter().first+this.fraction())/(this.chapter().last-this.chapter().first+1)*100));
 readonly hits=computed(()=>{const q=this.term().trim().toLocaleLowerCase();if(!q)return [];return this.listed().flatMap(n=>{
 const text=this.content()[n]?.parts.map(p=>p.text).join(' ')??'';const i=text.toLocaleLowerCase().indexOf(q);return i<0?[]:[{n,text:text.slice(Math.max(0,i-45),i+q.length+80)}];
 })});
 switchPanel(v:string){this.focusMode.set(false);this.panel.set(true);this.view.set(v)}
 toggleContents(){if(this.panel()&&this.view()==='contents')this.panel.set(false);else this.switchPanel('contents')}
 toggleFocus(){this.focusMode.update(v=>!v);this.panel.set(!this.focusMode());if(!this.focusMode())this.view.set('contents')}
 resize(step:number){const f=step?Math.min(26,Math.max(14,this.font()+step)):18;this.font.set(f);set(':font',f)}
 addMark(){const n=this.current(),offset=Number(get(':offset'))||0,title=this.sectionName(this.activeSection())??this.chapter().title;this.marks.update(a=>[...a.filter(m=>m.n!==n),{n,offset,title}]);set(':marks',this.marks())}
 removeMark(n:number){this.marks.update(a=>a.filter(m=>m.n!==n));set(':marks',this.marks())}
 readonly figures=figs;readonly chapters=chapters;
 readonly chapter=signal(get(':page')>=36?chapters[1]:chapters[0]);
 readonly current=signal(Number(get(':page'))||23);
 readonly progress=signal<Progress>({status:'traduciendo',done:0,total:27,ready:[]});
 readonly content=signal<Record<number,Page>>({});
 readonly listed=computed(()=>ids(this.chapter().first,this.chapter().last));
 readonly activeSection=computed(()=>this.chapter().sections.filter(s=>s[0]<=this.current()).at(-1)?.[0]??this.chapter().first);
 readonly audioStatus=signal('');
 readonly trackPage=signal(0);
 readonly follow=signal(get(':follow')!==false);
 readonly spokenPage=signal(0);readonly spokenIndex=signal(-1);
 private cueCache:Record<number,Cue[]>={};
 private cueLoading=new Set<number>();
 private revealTicket=0;
 changeFollow(e:Event){const on=(e.target as HTMLInputElement).checked;this.follow.set(on);set(':follow',on);
  const a=this.player();if(on&&a)this.trackCue(a,true);
 }
 private player(){return document.querySelector<HTMLAudioElement>('.editorial-player audio')}
 syncAt(e:Event,force=false){this.trackCue(e.target as HTMLAudioElement,force)}
 private async cueLoad(n:number,a:HTMLAudioElement){
  if(this.cueLoading.has(n))return;this.cueLoading.add(n);
  try{const r=await fetch('/lector/sync-'+n+'.json');if(!r.ok)return;const d=await r.json();
   if(d.page===n&&d.marks.length){this.cueCache[n]=d.marks;if(this.trackPage()===n)this.trackCue(a,true)}
  }catch{}finally{this.cueLoading.delete(n)}
 }
 private reveal(n:number,index:number){
  const ticket=++this.revealTicket;
  if(n<this.chapter().first||n>this.chapter().last){
   this.chapter.set(n>=36?chapters[1]:chapters[0]);this.current.set(n);void this.refresh();
  }
  let attempt=0;
  const move=()=>{
   if(ticket!==this.revealTicket||!this.follow())return;
   const element=document.getElementById('cue-'+n+'-'+index);
   if(!element){if(++attempt<25)window.setTimeout(move,80);return}
   const rect=element.getBoundingClientRect();
   const footer=document.querySelector('.editorial-player')?.getBoundingClientRect().top??window.innerHeight-110;
   if(rect.top<66||rect.top>footer-70)window.scrollTo({top:Math.max(0,window.scrollY+rect.top-102),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  };
  requestAnimationFrame(()=>requestAnimationFrame(move));
 }
 private trackCue(a:HTMLAudioElement,force=false){
  const n=this.trackPage();
  if(!n||a.ended||a.getAttribute('src')!=='/lector/sync-audio-'+n+'.m4a')return;
  const list=this.cueCache[n];if(!list){void this.cueLoad(n,a);return}
  const cue=list.find(c=>a.currentTime>=c.start&&a.currentTime<c.end);
  if(!cue)return;
  if(force||n!==this.spokenPage()||cue.index!==this.spokenIndex()){
   this.spokenPage.set(n);this.spokenIndex.set(cue.index);
   if(this.follow()&&(!a.paused||force))this.reveal(n,cue.index);
  }
 }
 readonly pdf=(n:number)=>'/libros/agentic-design-patterns.pdf#page='+n;
 private timer:number|undefined; private fetching=new Set<number>(); private queue:number[]=[];private waiting:number[]=[];private change=0;private startOffset=0;private scrollPaused=true;
 ngOnInit(){this.refresh();this.timer=window.setInterval(()=>this.refresh(),3000);this.go(this.current(),Number(get(':offset'))||0)}
 ngOnDestroy(){window.clearInterval(this.timer)}
 sectionName(n:number){return this.chapter().sections.find(s=>s[0]===n)?.[1]}
 go(n:number,offset=0){
   if(n<23||n>49)n=23;
   const ch=n>=36?chapters[1]:chapters[0];this.chapter.set(ch);this.current.set(n);this.fraction.set(0);this.scrollPaused=true;
   set(':page',n);set(':offset',offset);this.refresh();
   requestAnimationFrame(()=>requestAnimationFrame(()=>{const e=document.getElementById('rp-'+n);if(n===ch.first&&offset===0)window.scrollTo(0,0);else if(e)window.scrollTo(0,window.scrollY+e.getBoundingClientRect().top+offset-105);this.scrollPaused=false}));
 }
 @HostListener('window:scroll') scroll(){if(this.scrollPaused)return;const e=[...document.querySelectorAll<HTMLElement>('.reading-page')].filter(e=>e.getBoundingClientRect().top<=125).at(-1);
  if(e){const n=Number(e.id.slice(3)),off=Math.max(0,105-e.getBoundingClientRect().top);this.current.set(n);this.fraction.set(Math.min(.999,off/Math.max(1,e.offsetHeight)));set(':page',n);set(':offset',off)}
 }
 async refresh(){
  try{const r=await fetch('/lector/translation.json');if(!r.ok)return;const p:Progress=await r.json();this.progress.set(p);
   for(const n of this.listed()){if(!p.ready.includes(n)||this.content()[n]||this.fetching.has(n))continue;
    this.fetching.add(n);void fetch('/lector/p'+n+'.json').then(x=>x.ok?x.json():null).then(d=>{if(d)this.content.update(prev=>({...prev,[n]:{...d,parts:tokenize(d.markdown)}}))}).finally(()=>this.fetching.delete(n))}
   if(this.waiting.length){const a=await fetch('/api/lector/audio');if(a.ok){const j=await a.json();
    if(this.waiting.every(n=>j.ready.includes(n))){const list=this.waiting;this.waiting=[];this.begin(list);this.audioStatus.set('Audio preparado. Pulsa reproducir si no empieza solo.');}
    else if(j.status==='error'){this.waiting=[];this.audioStatus.set('No se pudo terminar el audio. Puedes reintentar.')}
    else this.audioStatus.set('Generando audio: '+this.waiting.filter(n=>j.ready.includes(n)).length+' de '+this.waiting.length+' partes.')}}}
  catch{}
 }
 async audio(full:boolean){
  const c=this.chapter(),start=full?c.first:this.activeSection(),next=c.sections.find(x=>x[0]>start)?.[0];
  const list=ids(start,full?c.last:(next??c.last+1)-1);const token=++this.change;
  if(!list.every(n=>this.progress().ready.includes(n))){this.audioStatus.set('Espera a que termine de traducirse '+(full?'el capítulo.':'esta sección.'));return}
  this.audioStatus.set('Preparando audio…');
  try{const r=await fetch('/api/lector/audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pages:list})});const j=await r.json();if(token!==this.change)return;
   if(!r.ok){this.audioStatus.set(j.message??'No pude generar el audio.');return}
   if(list.every(n=>j.ready.includes(n))){this.begin(list);this.audioStatus.set('');}
   else{this.waiting=list;this.audioStatus.set('Generando con Sohee…');}
  }catch{this.audioStatus.set('No pude conectar con el servidor local.')}
 }
 begin(list:number[]){if(matchMedia('(max-width:760px)').matches)this.panel.set(false);const last=get(':track');const i=list.includes(last)?list.indexOf(last):0;this.queue=list.slice(i);this.startOffset=Number(get(':sync-audio-'+this.queue[0]))||0;const old=this.trackPage();this.trackPage.set(this.queue[0]);
  if(old===this.queue[0]){const a=this.player();if(a)void a.play().catch(()=>{})}
 }
 loaded(e:Event){const a=e.target as HTMLAudioElement;if(this.startOffset>0&&this.startOffset<a.duration-1)a.currentTime=this.startOffset;this.startOffset=0;void this.cueLoad(this.trackPage(),a);void a.play().catch(()=>{})}
 audioTime(e:Event){const a=e.target as HTMLAudioElement;if(a.currentTime<a.duration-.4&&!a.ended){set(':track',this.trackPage());set(':sync-audio-'+this.trackPage(),Math.floor(a.currentTime));this.trackCue(a)}}
 advance(){set(':sync-audio-'+this.trackPage(),0);this.spokenPage.set(0);this.spokenIndex.set(-1);this.queue.shift();if(this.queue.length)this.trackPage.set(this.queue[0]);else this.audioStatus.set('Fin de la narración.')}
}
