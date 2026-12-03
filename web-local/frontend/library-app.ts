import {Annotation,Fragment,clip,paintNotes,readNotes,saveNotes,selectionFragment} from './annotations';
import {ReaderTheme} from './theme';
import {NgTemplateOutlet} from '@angular/common';
import {Component,signal,computed,HostListener,OnInit,OnDestroy,ViewChild} from '@angular/core';
import {tokenize} from './reader-text.mjs';
import {ProgressClient,ProgressStats} from './progress-client';
type Heading={page:number;label:string;level:number;heading?:number;headingEnd?:number;es?:string};
type Presentation={outline:Heading[];cover:string;coverPage?:number;coverOnly?:boolean};
type Book={id:string;created?:number;title:string;author:string;status:string;total:number;ready:number[];issues:number[];outline:Heading[];page?:number;working?:number[];error?:string};
type BasePart=ReturnType<typeof tokenize>[number];
type Part=BasePart & {asset?:string;source?:number; entries?:{text:string;number?:number;source:number}[]; start?:number};
type AudioSection={id:string;page:number;heading:number;endPage:number;endHeading:number;label:string;state:string};
type AudioMark={page:number;block:number;start:number;end:number};
type LayoutBlock={kind:string;text:string;asset?:string;number?:number;links?:string[];renderText?:string;hideInReader?:boolean;renderKind?:string};
function layoutParts(d:{blocks?:LayoutBlock[];markdown?:string}):Part[]{
 if(!Array.isArray(d.blocks))return tokenize(d.markdown??'');
 const out:Part[]=[];
 for(const [source,b] of d.blocks.entries()){
  if(b.hideInReader)continue;
  if(b.renderKind==='code'){out.push({text:b.renderText??b.text,pieces:[],kind:'code',source});continue;}
  if(b.kind==='bullet'||b.kind==='ordered'){
   const kind=b.kind==='bullet'?'bullet-group':'ordered-group';
   let group=out.at(-1);
   if(group?.kind!==kind){group={kind,text:'',pieces:[],entries:[],start:b.number};out.push(group)}
   group.entries!.push({text:b.text,number:b.number,source});continue;
  }
  const part=tokenize(b.text)[0];
  const pieces=(part?.pieces??[]).flatMap(piece=>{
   if(!piece.url)return [piece];
   const url=piece.url;
   const exact=(b.links??[]).find(u=>url.startsWith(u)&&/^[.,;:!?]+$/.test(url.slice(u.length)));
   if(!exact)return [piece];
   return piece.text===url?[{...piece,text:exact,url:exact},{text:url.slice(exact.length)}]:[{...piece,url:exact}];
  });
  out.push({text:b.renderText??b.text,pieces,kind:b.kind==='paragraph'?'p':b.kind,asset:b.asset,source});
 }
 return out;
}
type Document={page:number;markdown:string;needsOcr?:boolean;parts:Part[]};
const path=(id:string)=>'/api/libros/'+id;
const remember=(id:string,n:number,off:number)=>{try{localStorage.setItem('lector-libro:'+id,JSON.stringify([n,off]))}catch{}};
const remembered=(id:string)=>{try{return JSON.parse(localStorage.getItem('lector-libro:'+id)??'[1,0]') as [number,number]}catch{return [1,0] as [number,number]}};
type Bookmark={n:number;offset:number;anchor?:string;anchorOffset?:number};
function loadBookmark(id:string):Bookmark|null{
 try{const x=JSON.parse(localStorage.getItem('lector-marcapaginas:'+id)??'null');
  return x&&Number.isInteger(x.n)&&x.n>0&&Number.isFinite(x.offset)?x:null;
 }catch{return null;}
}
const completedEnough=(b:Book)=>b.ready.length+b.issues.length>=b.total;
const seq=(a:number,b:number)=>Array.from({length:Math.max(0,b-a+1)},(_,i)=>a+i);
@Component({selector:'lecture-app',standalone:true,imports:[ReaderTheme,NgTemplateOutlet],template:`
@if(!book()){
<header class="owned-top"><div class="wrap"><strong>Biblioteca</strong><reader-theme></reader-theme></div></header>
<main class="wrap owned-library">
 <div class="owned-title"><h1>Mis libros</h1>
 @if(!readOnlyLibrary){<input #file type="file" accept="application/pdf,.pdf" hidden (change)="upload(file)"><button class="primary" type="button" [disabled]="busy()" (click)="file.click()">{{busy()?'Agregando…':'+ Agregar PDF'}}</button>}
 @else if(localPreview){<a class="primary owned-local-link" [href]="localLibraryUrl">Agregar PDF en la Mac ↗</a>}
 </div>
 @if(readOnlyLibrary && !localPreview){<p class="owned-library-hint">Para agregar libros, abre la biblioteca en tu Mac mini.</p>}
 @if(alert()){<p class="owned-alert" role="status">{{alert()}}</p>}
 @if(loading()){<p>Cargando biblioteca…</p>}@else if(!books().length){
  <div class="owned-empty"><span aria-hidden="true">▤</span><h2>Tu biblioteca está vacía</h2><p>Agrega un PDF para empezar a leerlo en español.</p></div>
 }@else{
  <div class="owned-grid">@for(b of books();track b.id){
   <article class="owned-card owned-progress-card">
    <span class="owned-cover" aria-hidden="true">@if(!coverErrors().has(b.id)&&b.total){<img [src]="asset(b.id,'f1.png')" (error)="coverError(b.id)" alt="" loading="lazy">}@else{ {{b.title}} }</span>
    <div class="owned-card-details">
     <strong>{{b.title}}</strong>@if(b.author){<span>{{b.author}}</span>}
     <div class="reading-progress-metric"><span>Avance del libro</span><b>{{progressLabel(b)}}</b></div>
     <div class="reading-progress-track" role="progressbar" aria-label="Avance del libro" [attr.aria-valuenow]="progressPercent(b)" aria-valuemin="0" aria-valuemax="100"><span [style.width.%]="progressPercent(b) ?? 0"></span></div>
     @if(progress()[b.id]?.read;as point){<small class="owned-resume-label">Pág. {{point.page}} @if(point.label){· {{point.label}}}</small>}
     @else if(progress()[b.id]?.audio;as point){<small class="owned-resume-label">Último audio · {{audioStamp(point.seconds)}}</small>}
     @if(completedPages(b)<(b.total||1)){<small>{{completedPages(b)}} de {{b.total || '…'}} páginas listas</small>}
     <div class="owned-card-actions"><button class="reader-resume-action" type="button" (click)="open(b)">{{progress()[b.id]?.read ? 'Continuar lectura' : 'Abrir libro'}} →</button>
     @if(progress()[b.id]?.audio;as point){@if(!point.complete){<button class="reader-resume-action is-secondary" type="button" (click)="openAndResumeAudio(b)">Retomar audio</button>}}</div>
    </div>
   </article>
  }</div>
 }
</main>
}@else{
 @if(book();as b){
 <div class="reading-shell editorial owned-reader" [class.panel-hidden]="!panel()" [class.has-audio]="activeAudio()">
 <div class="editorial-top"><button type="button" class="editorial-icon" aria-label="Volver a Mis libros" (click)="close()">←</button><button type="button" class="editorial-wordmark" (click)="close()">Biblioteca</button><div class="reader-top-actions">
 <button class="reader-progress-mobile" type="button" [attr.aria-expanded]="toolMenu()==='progress'" [attr.aria-label]="'Avance del libro: '+progressLabel(b)" (click)="toggleTool('progress')">{{progressLabel(b)}}</button>
 <button class="editorial-icon editorial-top-search" type="button" aria-label="Índice" [attr.aria-expanded]="panel()" (click)="toggleIndex()">☷ <small>Índice</small></button>
 @if(audioSections().length){
 <button type="button" class="editorial-icon" aria-label="Audio" title="Audio" [attr.aria-expanded]="toolMenu()==='audio'" (click)="toggleTool('audio')"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M3 14v-2a9 9 0 0 1 18 0v2M6 13H4a1 1 0 0 0-1 1v4a2 2 0 0 0 2 2h1a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1zm12 0h2a1 1 0 0 1 1 1v4a2 2 0 0 1-2 2h-1a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z"/></svg></button>
 }
 @if(b.total){
 <button type="button" class="editorial-icon bookmark-icon" aria-label="Marcapáginas" title="Marcapáginas" [class.has-bookmark]="bookmark()" [attr.aria-expanded]="toolMenu()==='bookmark'" (click)="toggleTool('bookmark')"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 3.5h12v16.7l-6-4-6 4z"/></svg></button>
 }
 <reader-theme></reader-theme>
 </div></div>
 <article class="reading-column" aria-label="Lectura">
   <h1>{{ chapter() ? headingName(chapter()!) : b.title }}</h1>
   @if(b.status==='cancelado'){<div class="reading-pending" role="status">Traducción cancelada. Puedes revisar las páginas ya traducidas.</div>}
   @if(b.status==='error'){<div class="reading-pending">{{b.error}} <button class="secondary" type="button" (click)="retry()">Reintentar</button></div>}
   @if(b.status==='indexando'||b.status==='en cola'){<p role="status">Preparando el PDF…</p>}
   <details class="reader-notes">
     <summary>Anotaciones ({{notes().length}})</summary>
     @if(!notes().length){<small>Selecciona un fragmento para resaltarlo o agregar una nota.</small>}
     @for(n of notes();track n.id){
       <div class="reader-note">
        <button type="button" class="note-quote" (click)="jumpToNote(n)">{{n.quote.trim()}}</button>
        @if(n.kind==='text'){<div>{{n.text}}</div>}
        @if(n.kind==='voice'){<button type="button" class="secondary" (click)="playVoice(n)">{{voicePlaying()===n.id?'Detener voz':'Oír nota de voz'}}</button>}
       </div>
     }
   </details>
   @if(b.total){
   @for(n of pages();track n){
    <section class="reading-page owned-page" [attr.id]="'op-'+n">
     <small class="owned-page-label">Pág. {{n}} <a [href]="original(b.id,n)" target="_blank" rel="noopener">Original ↗</a></small>
     @if(content()[n];as p){
      @if(p.needsOcr){
       @if(coverPages()[b.id]===n){<figure class="reader-book-cover"><a [href]="original(b.id,n)" target="_blank" rel="noopener"><img [src]="asset(b.id,'f1.png')" loading="lazy" [alt]="'Portada de '+b.title"></a></figure>}
       @else{<div class="reading-pending">Esta página no tiene texto extraíble. Puedes ver el <a [href]="original(b.id,n)" target="_blank" rel="noopener">original</a>.</div>}
      }
      @for(part of p.parts;track $index){
       @switch(part.kind){
        @case('heading'){<h2 [class.narrating]="cue()===cueId(n,part.source)" [attr.data-audio-cue]="cueId(n,part.source)" [attr.id]="'op-'+n+'-h-'+headingNumber(p.parts,$index)">{{part.text}}</h2>}
        @case('figure'){
          @if(part.asset){<figure><a [href]="asset(b.id,part.asset)" target="_blank" rel="noopener"><img [src]="asset(b.id,part.asset)" loading="lazy" [alt]="'Figura de la página '+n"></a></figure>}
          @else{<p class="owned-figure-original"><a [href]="original(b.id,n)" target="_blank" rel="noopener">Ver figura en el PDF original ↗</a></p>}
        }
        @case('bullet-group'){<ul class="owned-book-list">@for(item of part.entries;track $index){<li [class.narrating]="cue()===cueId(n,item.source)" [attr.data-audio-cue]="cueId(n,item.source)">{{item.text}}</li>}</ul>}
        @case('ordered-group'){<ol class="owned-book-list" [attr.start]="part.start ?? 1">@for(item of part.entries;track $index){<li [attr.value]="item.number" [class.narrating]="cue()===cueId(n,item.source)" [attr.data-audio-cue]="cueId(n,item.source)">{{item.text}}</li>}</ol>}
        @case('caption'){<p class="owned-caption" [class.narrating]="cue()===cueId(n,part.source)" [attr.data-audio-cue]="cueId(n,part.source)">{{part.text}}</p>}
        @case('code'){<pre class="book-code" tabindex="0"><code>{{part.text}}</code></pre>}
        @default{<p [class.narrating]="cue()===cueId(n,part.source)" [attr.data-audio-cue]="cueId(n,part.source)">@if(part.kind==='li'){<span aria-hidden="true">• </span>}@for(piece of part.pieces;track $index){@if(piece.url){<a [href]="piece.url" target="_blank" rel="noopener noreferrer">{{piece.text}}</a>}@else if(piece.style==='b'){<strong>{{piece.text}}</strong>}@else if(piece.style==='i'){<em>{{piece.text}}</em>}@else if(piece.style==='code'){<code>{{piece.text}}</code>}@else { {{piece.text}} } }</p>}
       }
      }
     }@else{<div class="reading-pending">{{b.status==='cancelado'?'Página no traducida.':'El texto aparecerá cuando se traduzca esta página.'}}</div>}
    </section>
   }
   }
 </article>
 @if(toolMenu()==='progress'){
   <section class="reader-tools-popover reader-progress-popover" aria-label="Avance del libro">
    <div class="reader-tools-header"><strong>Avance del libro</strong><button type="button" class="editorial-icon" aria-label="Cerrar avance" (click)="toolMenu.set(null)">×</button></div>
    <div class="reading-progress-metric"><span>Leído o escuchado</span><b>{{progressLabel(b)}}</b></div>
    <div class="reading-progress-track" role="progressbar" aria-label="Avance del libro" [attr.aria-valuenow]="progressPercent(b)" aria-valuemin="0" aria-valuemax="100"><span [style.width.%]="progressPercent(b) ?? 0"></span></div>
    <small>{{dailyProgress(b)}}</small>
    @if(progress()[b.id]?.read){<button class="reader-resume-action" type="button" (click)="resumeReading()">Continuar lectura →</button>}
    @if(progress()[b.id]?.audio;as point){@if(!point.complete){<button class="reader-resume-action is-secondary" type="button" (click)="resumeAudio()">Retomar audio · {{audioStamp(point.seconds)}}</button>}}
    <ng-container [ngTemplateOutlet]="historyTemplate"></ng-container>
   </section>
 }
 @if(toolMenu()==='bookmark'){
  <section class="reader-tools-popover" aria-label="Marcapáginas del libro">
   <div class="reader-tools-header"><strong>Marcapáginas</strong><button type="button" class="editorial-icon" aria-label="Cerrar marcapáginas" (click)="toolMenu.set(null)">×</button></div>
   @if(bookmark();as mark){<div class="bookmark-saved-page">Página {{mark.n}}</div><button type="button" class="primary" (click)="goBookmark()">Volver al marcapáginas</button>}
   <button type="button" class="secondary" (click)="markPage()">{{bookmark()?'Guardar el punto actual':'Guardar marcapáginas'}}</button>
  </section>
 }
 @if(toolMenu()==='audio'){
  <section class="reader-tools-popover" aria-label="Audios del capítulo">
   <div class="reader-tools-header"><strong>Escuchar con Sohee</strong><button type="button" class="editorial-icon" aria-label="Cerrar lista de audios" (click)="toolMenu.set(null)">×</button></div>
   <div class="reader-tools-meta">{{audioReady()}} de {{audioSections().length}} secciones listas en el libro</div>
   @for(a of chapterAudio();track a.id){
    <div class="audio-section-line">
      <span>{{audioLabel(a)}}</span>
      @if(a.state==='listo'){<button type="button" class="secondary" [attr.aria-label]="'Escuchar '+audioLabel(a)" (click)="startAudio(a)">Escuchar</button>}
      @else{<small [class.audio-working]="a.state==='generando'||a.state==='reintentando'">{{audioState(a.state)}}</small>}
    </div>
   }@empty{<p>No hay secciones con audio en este capítulo todavía.</p>}
  </section>
 }
 @if(activeAudio();as playing){
  <section class="audio-library owned-audio-player" aria-label="Reproductor del libro">
   <audio #player hidden preload="metadata"
    (loadedmetadata)="audioLoaded(player)" (timeupdate)="syncAudio(player)" (play)="syncAudio(player)"
    (pause)="syncAudio(player)" (seeking)="progressAudioSeek()" (seeked)="syncAudio(player)" (ended)="advanceAudio(player)"></audio>
   <div class="owned-audio-top">
    <button class="audio-play" type="button" [attr.aria-label]="audioPlaying()?'Pausar':'Reproducir'" (click)="togglePlayback(player)">
     @if(audioPlaying()){<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zm5 0h3v14h-3z" fill="currentColor"/></svg>}
     @else{<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5.5v13l10-6.5z" fill="currentColor"/></svg>}
    </button>
    <strong class="owned-audio-name" title="{{audioLabel(playing)}}">{{audioLabel(playing)}}</strong>
    <select class="audio-speed" aria-label="Velocidad de reproducción" (change)="setPlaybackRate(player,+$any($event.target).value)">
     @for(rate of audioRates;track rate){<option [value]="rate" [selected]="rate===playbackRate()">{{rate}}×</option>}
    </select>
    <button type="button" class="audio-follow-btn" aria-label="Seguir audio" title="Seguir audio" [attr.aria-pressed]="followAudio()" (click)="followAudio.set(!followAudio())">
     <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4.5 4.5h5m5 0h5m0 0v5m0 5v5m0 0h-5m-5 0h-5m0 0v-5m0-5v-5M9 12h6"/></svg>
    </button>
    <button type="button" class="audio-close-btn" aria-label="Cerrar reproductor" title="Cerrar reproductor" (click)="closeAudio()">×</button>
   </div>
   <div class="owned-audio-timeline">
    <span>{{audioStamp(audioSeek() ?? audioTime())}}</span>
    <input type="range" min="0" [max]="audioDuration() || 0" step="0.1" [value]="audioSeek() ?? audioTime()" [disabled]="!audioDuration()" aria-label="Posición del audio" [attr.aria-valuetext]="audioStamp(audioSeek() ?? audioTime())" (input)="audioSeek.set(+$any($event.target).value)" (change)="applySeek(player,+$any($event.target).value)" (pointercancel)="audioSeek.set(null)">
    <span>{{audioStamp(audioDuration())}}</span>
   </div>
  </section>
 }
 @if(selection();as selected){
  @if(!editing()){
   <div class="selection-bar" aria-label="Acciones del fragmento" [style.left.px]="selectionPosition().x" [style.top.px]="selectionPosition().y" (pointerdown)="retainSelection()">
    <button type="button" class="secondary" (click)="listenFrom(selected)">Escuchar desde aquí</button>
    <button type="button" class="secondary" (click)="addHighlight(selected)">Resaltar</button>
    <button type="button" class="secondary" (click)="editNote(selected)">Nota</button>
   </div>
  }
 }
 @if(editing();as editor){
  <div class="annotation-editor" role="dialog" aria-label="Agregar nota">
   <strong>Nota</strong>
   <blockquote>{{editor.fragment.quote.trim()}}</blockquote>
   <textarea #noteText aria-label="Tu nota" placeholder="Escribe tu nota" rows="4" maxlength="4000"></textarea>
   <div class="note-editor-actions">
    <button class="primary" type="button" (click)="saveText(noteText.value)">Guardar texto</button>
    <button class="secondary" type="button" [disabled]="!canRecord" (click)="recordVoice()">{{recording()?'Detener y guardar':'Grabar voz'}}</button>
    <label class="secondary annotation-file">Adjuntar audio<input type="file" accept="audio/*,.m4a,.aac,.mp3,.wav,.webm" (change)="voiceFile($any($event.target))"></label>
    <button class="secondary" type="button" (click)="closeEditor()">Cancelar</button>
   </div>
   @if(!canRecord){<p class="note-mic-help">El micrófono necesita HTTPS. En este enlace puedes adjuntar una grabación desde Archivos.</p>}
  </div>
 }
 @if(noteNotice()){<div class="annotation-notice" role="status">{{noteNotice()}}</div>}
 <nav class="editorial-footer" aria-label="Navegación del libro">
   <progress [value]="Math.min(current(),b.total)" [max]="b.total||1" aria-label="Posición en el libro"></progress>
   <div class="editorial-footer-inner"><button class="editorial-arrow" type="button" aria-label="Anterior" [disabled]="index()<=0" (click)="step(-1)">◂</button><div><button class="editorial-footer-title" type="button" (click)="panel.set(!panel())">{{ b.title }} &nbsp; ☷</button><span>@if(b.total){Página {{current()}} de {{b.total}}}</span>

   </div><button class="editorial-arrow"  type="button" aria-label="Siguiente" [disabled]="index()>=chapters().length-1" (click)="step(1)">▸</button></div>
 </nav>
 @if(panel()){
 <aside class="reading-sidebar" aria-label="Índice y progreso">
   <div class="editorial-panel-close"><button class="editorial-icon" type="button" aria-label="Cerrar índice" (click)="panel.set(false)">×</button></div>
   <div class="editorial-bookinfo owned-meta"><div><h2>{{b.title}}</h2>@if(b.author){<span class="editorial-author">{{b.author}}</span>}<p><a [href]="original(b.id,current())" target="_blank" rel="noopener">Abrir PDF original ↗</a></p></div></div>
   <div class="editorial-book-progress reader-progress-desktop">
    <div class="reading-progress-metric"><span>Avance del libro</span><b>{{progressLabel(b)}}</b></div>
    <div class="reading-progress-track" role="progressbar" aria-label="Avance del libro" [attr.aria-valuenow]="progressPercent(b)" aria-valuemin="0" aria-valuemax="100"><span [style.width.%]="progressPercent(b) ?? 0"></span></div>
    <small>{{dailyProgress(b)}}</small>
    @if(progress()[b.id]?.read){<button class="reader-resume-action" type="button" (click)="resumeReading()">Continuar lectura →</button>}
    @if(progress()[b.id]?.audio;as point){@if(!point.complete){<button class="reader-resume-action is-secondary" type="button" (click)="resumeAudio()">Retomar audio · {{audioStamp(point.seconds)}}</button>}}
    <ng-container [ngTemplateOutlet]="historyTemplate"></ng-container>
   </div>
   @if(completedPages(b)<(b.total||1)||nonCoverIssues(b)){<div class="editorial-book-progress"><progress [value]="completedPages(b)" [max]="b.total||1" aria-label="Páginas listas"></progress><div><strong>{{completedPages(b)}} de {{b.total||'…'}} páginas listas</strong></div>@if(b.page && b.status==='traduciendo'){<small aria-live="polite">{{b.working?.length===2 ? "Traduciendo págs. "+b.working!.join(" y ") : "Traduciendo pág. "+b.page}}</small>}@if(nonCoverIssues(b)){<small>{{nonCoverIssues(b)}} sin texto extraíble</small>}</div>}
   <div class="editorial-tabs"><button aria-pressed="true" type="button">Contenido</button></div>
   <nav class="reading-toc" aria-label="Contenido del libro">@for(c of chapters();track c.page){
    <div class="editorial-chapter" [class.current-chapter]="chapter()?.page===c.page"><button type="button" class="chapter-link" [attr.aria-current]="chapter()?.page===c.page?'location':null" (click)="select(c.page)">{{headingName(c)}}</button>
    @if(chapter()?.page===c.page && subsections(c).length){<ul>@for(h of subsections(c);track $index){<li><button type="button" (click)="select(h.page,h.heading)">{{headingName(h)}}</button></li>}</ul>}
    </div>
   }</nav>
 </aside>
 }
 <ng-template #historyTemplate>
  @if(recentHistory(b).length){
   <details class="reader-progress-history"><summary>Últimos 7 días</summary>
    @for(day of recentHistory(b);track day.date){
     <div><span>{{day.date.slice(8,10)}}/{{day.date.slice(5,7)}}</span><small>{{minutes(day.readingSeconds)}} lectura · {{minutes(day.listeningSeconds)}} audio</small></div>
    }
   </details>
  }
 </ng-template>
 </div>
 }
}
`})
export class LibraryApp implements OnInit,OnDestroy{
 readonly localPreview=location.port==='4182' && ['127.0.0.1','localhost'].includes(location.hostname);
 readonly readOnlyLibrary=this.localPreview || location.port==='4183';
 readonly localLibraryUrl=location.protocol+'//'+location.hostname+':4180/';
 readonly Math=Math;
 readonly books=signal<Book[]>([]);readonly book=signal<Book|null>(null);
 readonly busy=signal(false);readonly loading=signal(true);readonly alert=signal('');
 readonly panel=signal(!matchMedia('(max-width:760px)').matches);
 readonly current=signal(1);readonly first=signal(1);
 readonly content=signal<Record<number,Document>>({});
 readonly bookmark=signal<Bookmark|null>(null);
 readonly toolMenu=signal<'audio'|'bookmark'|'progress'|null>(null);
 readonly progress=signal<Record<string,ProgressStats>>({});
 private tracker=new ProgressClient((id,stats)=>this.progress.update(x=>({...x,[id]:stats})));
 private progressTimer:number|undefined;
 private trackingDelay=0;
 private progressRefresh=0;
 private limaDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'});
 progressPercent(b:Book){const p=this.progress()[b.id];return p?p.percent:(b.total&&completedEnough(b)?0:null);}
 progressLabel(b:Book){const p=this.progressPercent(b);return p===null?'—':p===0&&(this.progress()[b.id]?.covered??0)>0?'<1 %':p+' %';}
 minutes(s:number){return s>0&&s<60?'<1 min':Math.round(s/60)+' min';}
 private dayKey(date:Date){const d=Object.fromEntries(this.limaDay.formatToParts(date).map(x=>[x.type,x.value]));return d.year+'-'+d.month+'-'+d.day;}
 recentHistory(b:Book){const after=this.dayKey(new Date(Date.now()-6*86400000));return (this.progress()[b.id]?.history??[]).filter(x=>x.date>=after);}
 dailyProgress(b:Book){
  const row=this.progress()[b.id]?.history.find(x=>x.date===this.dayKey(new Date()));
  return 'Hoy · '+this.minutes(row?.readingSeconds??0)+' de lectura · '+this.minutes(row?.listeningSeconds??0)+' de audio';
 }
 private async readProgress(id?:string){
  try{
   const res=await fetch('/api/progreso'+(id?'/'+id:''));if(!res.ok)return;
   if(id){const value=await res.json();this.progress.update(x=>({...x,[id]:value}));}
   else {const {books}=await res.json();if(books)this.progress.update(x=>({...x,...books}));}
  }catch{}
 }
 resumeReading(){
  const b=this.book(),p=b&&this.progress()[b.id]?.read;if(!b||!p)return;
  this.select(p.page);
  this.wanted={n:p.page,offset:0,anchor:this.cueId(p.page,p.block),anchorOffset:0};
 }
 async resumeAudio(){
  const b=this.book(),p=b&&this.progress()[b.id]?.audio;if(!b||!p||p.complete)return;
  await this.refreshAudio(b.id);
  const section=this.audioSections().find(s=>s.id===p.section&&s.state==='listo');
  if(section&&this.book()?.id===b.id){if(p.page&&!this.pages().includes(p.page))this.select(p.page);await this.startAudio(section,p.seconds);}
 }
 openAndResumeAudio(b:Book){this.open(b);void this.resumeAudio();}
 progressAudioSeek(){this.tracker.audioSeek();}
 @HostListener('window:online') @HostListener('window:pagehide') syncProgress(){void this.tracker.flush();}
 @HostListener('document:visibilitychange') progressVisibility(){if(document.hidden)void this.tracker.flush();else{this.tracker.activity();void this.readProgress(this.book()?.id);}}
 @HostListener('window:pointerdown') @HostListener('window:keydown') progressActivity(){this.tracker.activity();}

 toggleIndex(){this.toolMenu.set(null);this.panel.update(v=>!v)}
 toggleTool(menu:'audio'|'bookmark'|'progress'){
  const next=this.toolMenu()===menu?null:menu;this.toolMenu.set(next);
  if(next&&matchMedia('(max-width:760px)').matches)this.panel.set(false);
 }
 closeAudio(){
  this.audioRequest++;
  const player=document.querySelector<HTMLAudioElement>('.audio-library audio');
  if(player){player.pause();this.syncAudio(player)}
  this.activeAudio.set(null);this.pendingSeek=null;this.cue.set('');
 }
 @HostListener('document:keydown.escape') escapeTools(){this.toolMenu.set(null)}

 markPage(){
  const b=this.book();if(!b||!b.total)return;
  const line=100;
  const sections=[...document.querySelectorAll<HTMLElement>('.owned-page')];
  const page=sections.filter(e=>e.getBoundingClientRect().top<=line).at(-1)??sections[0];
  if(!page)return;
  const n=Number(page.id.slice(3));if(!Number.isInteger(n)||n<1)return;
  const top=page.getBoundingClientRect().top;
  const matching=[...page.querySelectorAll<HTMLElement>('[data-audio-cue]')].find(e=>{
   const box=e.getBoundingClientRect();return box.top<=line&&box.bottom>line;
  });
  const mark:Bookmark={n,offset:line-top};
  if(matching?.dataset.audioCue&&/^\d+-\d+$/.test(matching.dataset.audioCue)){
   mark.anchor=matching.dataset.audioCue;mark.anchorOffset=line-matching.getBoundingClientRect().top;
  }
  try{localStorage.setItem('lector-marcapaginas:'+b.id,JSON.stringify(mark));this.bookmark.set(mark);this.toolMenu.set(null);this.notice('Marcapáginas guardado en la página '+n+'.')}
  catch{this.notice('No se pudo guardar el marcapáginas en este navegador.');}
 }
 goBookmark(){
  const b=this.book(),mark=this.bookmark();if(!b||!mark||mark.n>b.total)return;
  this.toolMenu.set(null);
  document.querySelector<HTMLAudioElement>('.audio-library audio')?.pause();
  this.current.set(mark.n);this.first.set(this.chapters().filter(x=>x.page<=mark.n).at(-1)?.page??1);
  this.wanted={...mark};this.restoring=true;
  if(matchMedia('(max-width:760px)').matches)this.panel.set(false);
  void this.refresh(b.id);
 }

 readonly presentation=signal<Presentation|null>(null);
 readonly coverErrors=signal<Set<string>>(new Set());
 readonly coverPages=signal<Record<string,number>>({});
 private coverChecks=new Set<string>();
 private rememberCover(id:string,p:Presentation){
  if((p.coverPage===2||p.coverOnly===true)&&Number.isInteger(p.coverPage))this.coverPages.update(x=>({...x,[id]:p.coverPage!}));
 }
 completedPages(b:Book){return b.ready.length+Number(b.issues.includes(this.coverPages()[b.id])&&!b.ready.includes(this.coverPages()[b.id]))}
 nonCoverIssues(b:Book){return b.issues.filter(p=>p!==this.coverPages()[b.id]).length}
 private async cardCover(b:Book){
  if(!b.issues.length||this.coverPages()[b.id]||this.coverChecks.has(b.id))return;
  this.coverChecks.add(b.id);
  try{const r=await fetch(this.asset(b.id,'p0.json'));if(r.ok)this.rememberCover(b.id,await r.json());}
  catch{}finally{this.coverChecks.delete(b.id)}
 }
 readonly headings=signal<Record<number,string[]>>({});
 readonly audioSections=signal<AudioSection[]>([]);
 readonly activeAudio=signal<AudioSection|null>(null);
 readonly audioTime=signal(0);
 readonly audioDuration=signal(0);
 readonly audioPlaying=signal(false);
 readonly audioSeek=signal<number|null>(null);
 readonly audioRates=[0.75,1,1.25,1.5,1.75,2];
 readonly playbackRate=signal(this.savedPlaybackRate());
 private audioRequest=0;
 private playerEl?:HTMLAudioElement;
 @ViewChild('player') set mediaPlayer(player:{nativeElement:HTMLAudioElement}|undefined){
  this.playerEl=player?.nativeElement;
  if(this.playerEl&&this.activeAudio())this.loadAudioSource(this.playerEl);
 }
 private savedPlaybackRate(){
  try{const rate=Number(localStorage.getItem('lector-velocidad-audio'));if(this.audioRates.includes(rate))return rate;}catch{}
  return 1;
 }
 setPlaybackRate(player:HTMLAudioElement,rate:number){
  if(!this.audioRates.includes(rate))return;
  this.playbackRate.set(rate);player.defaultPlaybackRate=rate;player.playbackRate=rate;
  try{localStorage.setItem('lector-velocidad-audio',String(rate))}catch{}
 }
 private loadAudioSource(player:HTMLAudioElement){
  const id=this.book()?.id,s=this.activeAudio()?.id;if(!id||!s)return;
  player.defaultPlaybackRate=this.playbackRate();
  player.src=this.asset(id,'audio/'+s+'.m4a');player.playbackRate=this.playbackRate();
  void player.play().catch(e=>{if(e.name!=='AbortError'&&this.activeAudio()?.id===s)this.notice('Pulsa Reproducir para continuar.');});
 }
 async advanceAudio(player:HTMLAudioElement){
  const current=this.activeAudio(),id=this.book()?.id,request=this.audioRequest;
  this.syncAudio(player);if(!id||!current||!player.ended)return;
  await this.refreshAudio(id);
  if(this.audioRequest!==request||this.activeAudio()?.id!==current.id||this.book()?.id!==id||!player.ended)return;
  const next=this.audioSections().find(s=>(s.page>current.page||s.page===current.page&&s.heading>current.heading)&&s.state!=='sin narración');
  if(!next)return;
  if(next.state!=='listo'){this.notice('La siguiente sección aún no tiene audio listo.');return;}
  await this.startAudio(next,0,true);
 }

 audioStamp(t:number){
  const secs=Math.floor(Math.max(0,t||0));
  return Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0');
 }
 togglePlayback(player:HTMLAudioElement){
  if(player.paused)void player.play().catch(()=>this.notice('No pude iniciar este audio.'));
  else player.pause();
 }
 applySeek(player:HTMLAudioElement,t:number){
  if(Number.isFinite(player.duration)&&Number.isFinite(t)){
   this.tracker.audioSeek();player.currentTime=Math.min(player.duration,Math.max(0,t));
   this.syncAudio(player);
  }
  this.audioSeek.set(null);
 }

 readonly cue=signal('');
 readonly followAudio=signal(true);
 readonly selection=signal<Fragment|null>(null);
 readonly editing=signal<{fragment:Fragment}|null>(null);
 readonly selectionPosition=signal({x:8,y:60});
 readonly notes=signal<Annotation[]>([]);
 readonly noteNotice=signal('');
 readonly recording=signal(false);
 readonly voicePlaying=signal('');
 readonly canRecord=!!(window.isSecureContext&&navigator.mediaDevices?.getUserMedia&&window.MediaRecorder);
 private recorder:MediaRecorder|null=null;
 private recordingTimer:number|undefined;
 private noteTimer:number|undefined;
 private heldUntil=0;
 private voiceContext:AudioContext|null=null;
 private voiceSource:AudioBufferSourceNode|null=null;
 private pendingSeek:number|null=null;
 private jumpCue='';
 retainSelection(){this.heldUntil=Date.now()+650}
 @HostListener('document:selectionchange') captureSelection(){
  if(this.editing()||!this.book()||Date.now()<this.heldUntil)return;
  const fragment=selectionFragment();
  this.selection.set(fragment);if(fragment)this.positionActions();
 }
 private positionActions(){
  const sel=window.getSelection();if(!sel||sel.isCollapsed||!sel.rangeCount)return;
  const r=sel.getRangeAt(0).getBoundingClientRect(),v=window.visualViewport;
  const left=v?.offsetLeft??0,top=v?.offsetTop??0,w=v?.width??innerWidth,h=v?.height??innerHeight;
  const width=Math.min(320,w-16);
  const x=Math.max(left+8,Math.min(r.left+r.width/2-width/2,left+w-width-8));
  const low=top+h-145;
  const above=r.top-53;
  const y=Math.max(top+55,Math.min(r.bottom+12<=low?r.bottom+12:above,low));
  this.selectionPosition.set({x,y});
 }
 clearSelection(){this.heldUntil=0;this.selection.set(null);window.getSelection()?.removeAllRanges()}
 notice(message:string){
  window.clearTimeout(this.noteTimer);this.noteNotice.set(message);
  this.noteTimer=window.setTimeout(()=>this.noteNotice.set(''),4300);
 }
 rememberNote(fragment:Fragment,kind:Annotation['kind'],text?:string,nid?:string){
  const id=this.book()?.id;if(!id)return;
  const item={...fragment,kind,text,id:nid??this.noteId()};
  const all=[...this.notes(),item];
  try{saveNotes(id,all);this.notes.set(all);this.repaint()}catch{this.notice('No se pudo guardar en este navegador.');return;}
  this.notice(kind==='highlight'?'Fragmento resaltado':'Nota guardada en este dispositivo');
 }
 noteId(){return Date.now().toString(36)+'-'+Array.from(crypto.getRandomValues(new Uint32Array(2))).map(x=>x.toString(36)).join('-')}
 addHighlight(fragment:Fragment){
  if(!this.notes().some(x=>x.kind==='highlight'&&x.cue===fragment.cue&&x.offset===fragment.offset&&x.quote===fragment.quote))this.rememberNote(fragment,'highlight');
  this.clearSelection();
 }
 editNote(fragment:Fragment){this.editing.set({fragment});this.clearSelection()}
 closeEditor(){
  this.editing.set(null);
  if(this.recorder?.state==='recording')this.recorder.stop();
 }
 saveText(text:string){
  const e=this.editing();
  if(!e||!text.trim())return;
  this.rememberNote(e.fragment,'text',text.trim());this.closeEditor();
 }
 async voiceFile(input:HTMLInputElement){
  const file=input.files?.[0];input.value='';if(file)await this.storeVoice(file)
 }
 private async storeVoice(blob:Blob){
  const e=this.editing(), book=this.book()?.id;if(!e||!book)return;
  if(!blob.size||blob.size>12*1024*1024){this.notice('El audio debe pesar menos de 12 MB.');return;}
  const id=this.noteId();
  try{
   await clip(book+':'+id,blob);
   if(this.book()?.id!==book||this.editing()!==e)return;
   this.rememberNote(e.fragment,'voice',undefined,id);this.closeEditor();
  }catch{this.notice('No se pudo guardar esta nota de voz.');}
 }
 async recordVoice(){
  if(this.recorder?.state==='recording'){this.recorder.stop();return;}
  if(!this.canRecord)return;
  const editor=this.editing();
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:true});
   if(!editor||editor!==this.editing()){stream.getTracks().forEach(t=>t.stop());return}
   const r=new MediaRecorder(stream),parts:Blob[]=[];this.recorder=r;
   r.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
   r.onstop=()=>{
    window.clearTimeout(this.recordingTimer);stream.getTracks().forEach(t=>t.stop());this.recording.set(false);this.recorder=null;
    if(this.editing()===editor)void this.storeVoice(new Blob(parts,{type:r.mimeType}));
   };
   r.start();this.recording.set(true);this.recordingTimer=window.setTimeout(()=>{if(r.state==='recording')r.stop()},120000);
  }catch{this.notice('No pude usar el micrófono. Puedes adjuntar un audio.');}
 }
 async playVoice(note:Annotation){
  const id=this.book()?.id;if(!id)return;
  try{
   if(this.voiceSource){this.voiceSource.stop();this.voiceSource=null;if(this.voicePlaying()===note.id){this.voicePlaying.set('');return;}}
   const c=this.voiceContext??=new AudioContext();await c.resume();
   const blob=await clip(id+':'+note.id);if(!blob)throw Error();
   const buffer=await c.decodeAudioData(await blob.arrayBuffer());
   if(this.book()?.id!==id)return;
   const source=c.createBufferSource();source.buffer=buffer;source.connect(c.destination);
   const bookPlayer=document.querySelector<HTMLAudioElement>('.audio-library audio');bookPlayer?.pause();
   this.voiceSource=source;this.voicePlaying.set(note.id);
   source.onended=()=>{if(this.voiceSource===source){this.voiceSource=null;this.voicePlaying.set('');}};source.start();
  }catch{this.notice('No pude reproducir esta grabación. Prueba con un archivo M4A.');}
 }
 jumpToNote(note:Annotation){
  const page=Number(note.cue.split('-')[0]);if(!page)return;
  this.jumpCue=note.cue;this.select(page);
 }
 private repaint(){requestAnimationFrame(()=>paintNotes(this.notes()));}
 async listenFrom(fragment:Fragment){
  const id=this.book()?.id;if(!id)return;
  const req=++this.audioRequest;
  const [page,block]=fragment.cue.split('-').map(Number);
  this.clearSelection();
  const candidates=this.audioSections().filter(s=>s.state==='listo'&&s.page<=page&&s.endPage>=page).reverse();
  for(const s of candidates){
   try{
    const r=await fetch(this.asset(id,'audio/'+s.id+'.json'));if(!r.ok||this.book()?.id!==id)continue;
    const marks:AudioMark[]=(await r.json()).marks;
    const mark=marks.find(m=>m.page===page&&m.block===block);
    if(req!==this.audioRequest||this.book()?.id!==id)return;
    if(mark){this.openAudio(s,marks,mark.start);return;}
   }catch{}
  }
  this.notice('Aún no hay audio disponible para este fragmento.');
 }

 private audioMarks:AudioMark[]=[];
 private sectionSeen='';
 readonly audioReady=computed(()=>this.audioSections().filter(s=>s.state==='listo').length);
 readonly chapterAudio=computed(()=>{
  const chapter=this.chapter();if(!chapter)return [];
  const end=this.chapters()[this.index()+1]?.page??Infinity;
  return this.audioSections().filter(s=>s.page>=chapter.page&&s.page<end&&s.state!=='sin narración');
 });
 cueId(n:number,block?:number){return block===undefined?'missing':n+'-'+block}
 audioLabel(s:AudioSection){
  const h=this.presentation()?.outline.find(x=>x.page===s.page&&(x.heading??-1)===s.heading);
  return h?this.headingName(h):s.label;
 }
 audioState(s:string){return ({esperando:'Esperando traducción','traducción pendiente':'Traducción pendiente','en cola':'En cola',generando:'Generando…',reintentando:'Reintentando…',error:'No se pudo generar'} as Record<string,string>)[s]??s}
 async startAudio(section:AudioSection,seek:number|null=null,advance=false){
  const id=this.book()?.id;if(!id)return;
  const req=++this.audioRequest;
  try{
   const r=await fetch(this.asset(id,'audio/'+section.id+'.json'));if(!r.ok)throw Error();
   const {marks}=await r.json();if(this.book()?.id!==id||this.audioRequest!==req||(advance&&!this.playerEl?.ended))return;
   if(advance&&this.followAudio()&&!this.pages().includes(section.page))this.select(section.page,section.heading<0?undefined:section.heading);
   this.openAudio(section,marks,seek);
  }catch{if(this.book()?.id===id&&this.audioRequest===req)this.notice('No pude abrir el audio de esta sección.');}
 }
 private openAudio(section:AudioSection,marks:AudioMark[],seek:number|null=null){
  this.tracker.audioSeek();this.toolMenu.set(null);this.audioMarks=marks;this.cue.set('');this.sectionSeen='';
  const current=this.activeAudio();
  if(current?.id===section.id){
   const player=document.querySelector<HTMLAudioElement>('.audio-library audio');
   if(player){if(seek!==null)player.currentTime=seek;void player.play().catch(()=>this.notice('Pulsa Reproducir para continuar.'));return;}
  }
  this.audioTime.set(0);this.audioDuration.set(0);this.audioPlaying.set(false);this.audioSeek.set(null);
  this.pendingSeek=seek;this.activeAudio.set(section);
  if(this.playerEl)this.loadAudioSource(this.playerEl);
 }
 audioLoaded(player:HTMLAudioElement){
  const id=this.book()?.id,s=this.activeAudio()?.id;if(!id||!s)return;
  try{
   const t=this.pendingSeek??Number(localStorage.getItem('lector-audio:'+id+':'+s));
   if(t>=0&&t<player.duration-1)player.currentTime=t;
  }catch{}
  this.pendingSeek=null;this.syncAudio(player);
  player.playbackRate=this.playbackRate();
 }
 syncAudio(player:HTMLAudioElement){
  const id=this.book()?.id,s=this.activeAudio()?.id;if(!id||!s||player.readyState===0)return;
  if(player.currentSrc===new URL(this.asset(id,'audio/'+s+'.m4a'),location.origin).href)this.tracker.audioSample(player,s);
  this.audioTime.set(player.currentTime||0);this.audioDuration.set(Number.isFinite(player.duration)?player.duration:0);this.audioPlaying.set(!player.paused&&!player.ended);
  try{localStorage.setItem('lector-audio:'+id+':'+s,String(player.currentTime))}catch{}
  const mark=this.audioMarks.find(v=>v.start<=player.currentTime&&player.currentTime<v.end);
  if(!mark){this.cue.set('');return;}
  const cue=this.cueId(mark.page,mark.block);this.cue.set(cue);
  if(this.followAudio()&&!player.paused&&this.sectionSeen!==cue){
   const e=document.querySelector('[data-audio-cue="'+cue+'"]');if(!e)return;
   this.sectionSeen=cue;const box=e.getBoundingClientRect();
   if(box.top<80||box.bottom>innerHeight-95)e.scrollIntoView({block:'center',behavior:'smooth'});
  }
 }
 private async refreshAudio(id:string){
  try{const r=await fetch(this.asset(id,'audio/status.json'));if(r.ok&&this.book()?.id===id)this.audioSections.set((await r.json()).sections)}catch{}
 }

 coverError(id:string){this.coverErrors.update(x=>new Set([...x,id]))}
 headingNumber(parts:Part[],i:number){return parts.slice(0,i).filter(p=>p.kind==='heading').length}
 headingName(h:Heading){
  const labels=this.headings()[h.page];
  if(labels&&h.heading!==undefined&&labels[h.heading])return labels.slice(h.heading,(h.headingEnd??h.heading)+1).join(' ');
  return h.es??h.label;
 }
 subsections(c:Heading){
  const next=this.chapters().find(h=>h.page>c.page)?.page??Infinity;
  return (this.presentation()?.outline??this.book()?.outline??[]).filter(h=>h.level>0&&h.page>=c.page&&h.page<next);
 }

 readonly chapters=computed(()=>{
  const b=this.book();if(!b?.total)return [];
  const h=(this.presentation()?.outline??b.outline).filter(x=>x.level===0).sort((a,c)=>a.page-c.page);
  const has=new Set<number>();const all=h.filter(x=>!has.has(x.page)&&!!has.add(x.page));
  if(!all.length)return Array.from({length:Math.ceil(b.total/12)},(_,i)=>({page:i*12+1,label:'Páginas '+(i*12+1)+'–'+Math.min(b.total,i*12+12),level:0}));
  if(all[0].page>1)all.unshift({page:1,label:'Inicio',level:0});
  return all;
 });
 readonly index=computed(()=>Math.max(0,this.chapters().findIndex(x=>x.page===this.first())));
 readonly chapter=computed(()=>this.chapters()[this.index()]);
 readonly pages=computed(()=>{const c=this.chapter(),b=this.book();if(!c||!b)return [];return seq(c.page,(this.chapters()[this.index()+1]?.page??b.total+1)-1)});
 private timer:number|undefined;private inflight=new Set<string>();private wanted:(Bookmark&{heading?:number})|null=null;private restoring=false;
 original=(id:string,n:number)=>path(id)+'/original.pdf#page='+n;
 asset=(id:string,name:string)=>path(id)+'/'+name;
 ngOnInit(){
  void this.list();void this.route();void this.readProgress();void this.tracker.flush();
  this.timer=window.setInterval(()=>{const b=this.book();if(b){void this.refreshAudio(b.id);if(!['listo','revisar','error'].includes(b.status)||!this.content()[this.current()])void this.refresh(b.id)}else void this.list()},3000);
  this.progressTimer=window.setInterval(()=>{
   const b=this.book();
   this.tracker.reading(!!b&&!this.restoring&&!this.audioPlaying()&&!this.editing()&&!this.toolMenu()&&performance.now()>=this.trackingDelay&&!(this.panel()&&innerWidth<=760));
   if(++this.progressRefresh%4===0)void this.tracker.flush();
   if(this.progressRefresh%8===0&&!document.hidden)void this.readProgress(b?.id);
  },2000);
 }
 ngOnDestroy(){window.clearInterval(this.timer);window.clearInterval(this.progressTimer);void this.tracker.flush();}
 @HostListener('window:hashchange') async route(){
  const m=/^#libro-([a-f0-9]{64})$/.exec(location.hash);
  if(!m){if(this.book())this.close(false);return}
  try{const r=await fetch(path(m[1]));if(r.ok)this.open(await r.json(),false)}catch{}
 }
 async list(){
  try{const r=await fetch('/api/libros');if(!r.ok)throw Error();const data=await r.json();this.books.set(data.books);for(const b of data.books)void this.cardCover(b);if(this.alert()==='No pude abrir la biblioteca.')this.alert.set('')}
  catch{if(!this.busy())this.alert.set('No pude abrir la biblioteca.')}
  finally{this.loading.set(false)}
 }
 async upload(input:HTMLInputElement){
  const file=input.files?.[0];input.value='';if(!file||this.busy())return;
  this.busy.set(true);this.alert.set('');
  try{
   const r=await fetch('/api/libros',{method:'POST',headers:{'Content-Type':'application/pdf','X-Book-Name':encodeURIComponent(file.name)},body:file});
   if(!r.ok){
    const result=await r.json().catch(()=>null);
    const reason=r.status===405?'Esta vista no admite cargas. Abre la biblioteca local en tu Mac mini.'
      :r.status===403?'La biblioteca rechazó la carga desde esta dirección. Ábrela en la Mac mini desde su enlace local.'
      :r.status===413?'El PDF supera el límite de 150 MB.'
      :'No se pudo guardar el PDF. Inténtalo de nuevo desde la biblioteca local.';
    this.alert.set(typeof result?.message==='string' ? result.message : reason);return;
   }
   const result=await r.json();this.open(result);void this.list();
  }catch{this.alert.set('No se completó la carga del PDF. Comprueba que el lector local esté abierto y vuelve a intentarlo.')}
  finally{this.busy.set(false)}
 }
 open(b:Book,hash=true){
  if(this.book()?.id===b.id)return;
  this.tracker.change(b.id);this.trackingDelay=performance.now()+2600;void this.tracker.flush();void this.readProgress(b.id);
  this.book.set(b);this.toolMenu.set(null);this.bookmark.set(loadBookmark(b.id));this.content.set({});this.presentation.set(null);this.headings.set({});this.audioSections.set([]);this.activeAudio.set(null);this.cue.set('');this.notes.set(readNotes(b.id));this.clearSelection();this.repaint();void this.refreshAudio(b.id);this.panel.set(!matchMedia('(max-width:760px)').matches);
  const saved=remembered(b.id+':'+(b.created??0));const requested=Number(new URLSearchParams(location.search).get('pagina'));const point=hash?this.progress()[b.id]?.read:null;const [n,offset]=!hash&&Number.isInteger(requested)&&requested>=1&&requested<=b.total?[requested,0]:point?[point.page,0]:saved;this.current.set(n);this.first.set(this.chapters().filter(x=>x.page<=n).at(-1)?.page??1);
  this.wanted={n,offset,...(point?{anchor:this.cueId(point.page,point.block),anchorOffset:0}:{})};this.restoring=true;
  if(hash)history.pushState(null,'',location.pathname+'#libro-'+b.id);
  void this.refresh(b.id);window.scrollTo(0,0);
 }
 close(hash=true){document.querySelector<HTMLAudioElement>('.audio-library audio')?.pause();this.tracker.change(null);void this.tracker.flush();void this.readProgress();this.audioRequest++;this.toolMenu.set(null);this.closeEditor();this.clearSelection();this.notes.set([]);this.repaint();if(this.voiceSource){this.voiceSource.stop();this.voiceSource=null;this.voicePlaying.set('')}this.activeAudio.set(null);this.audioSections.set([]);this.cue.set('');this.book.set(null);this.bookmark.set(null);this.content.set({});this.wanted=null;this.restoring=false;if(hash)history.pushState(null,'',location.pathname);window.scrollTo(0,0);void this.list()}
 select(n:number,heading?:number){
  const b=this.book();if(!b)return;
  this.trackingDelay=performance.now()+2500;this.toolMenu.set(null);this.current.set(n);this.first.set(this.chapters().filter(x=>x.page<=n).at(-1)?.page??1);
  this.restoring=true;this.wanted={n,offset:0,heading};remember(b.id+':'+(b.created??0),n,0);
  if(matchMedia('(max-width:760px)').matches)this.panel.set(false);
  void this.refresh(b.id);
 }
 step(d:number){const n=this.chapters()[this.index()+d];if(n)this.select(n.page)}
 async retry(){const b=this.book();if(!b)return;const r=await fetch(path(b.id)+'/reintentar',{method:'POST'});if(r.ok)this.book.set(await r.json());void this.refresh(b.id)}
 private async refresh(id:string){
  try{
   const r=await fetch(path(id));if(!r.ok||this.book()?.id!==id)return;
   const b:Book=await r.json();if(this.book()?.id!==id)return;
   this.book.set(b);
   if(!this.presentation()&&b.total){
    const metadata=await fetch(this.asset(id,'p0.json'));
    if(this.book()?.id!==id)return;
    if(metadata.ok){
     const p:Presentation=await metadata.json();this.presentation.set(p);this.rememberCover(id,p);
     this.first.set(this.chapters().filter(x=>x.page<=this.current()).at(-1)?.page??1);
    }
   }
   if(this.wanted&&b.total){this.wanted.n=Math.min(this.wanted.n,b.total);this.first.set(this.chapters().filter(x=>x.page<=this.wanted!.n).at(-1)?.page??1)}
   const visible=this.pages().filter(n=>b.ready.includes(n)||b.issues.includes(n));
   const extras=[...new Set((this.presentation()?.outline??[]).map(h=>h.page))].filter(n=>b.ready.includes(n)&&!visible.includes(n)&&!this.headings()[n]).slice(0,8);
   void Promise.all(extras.map(async n=>{
    const key=id+':toc:'+n;
    if(this.inflight.has(key))return;this.inflight.add(key);
    try{const r=await fetch(this.asset(id,'p'+n+'.json'));if(r.ok){const d=await r.json();if(this.book()?.id===id)this.headings.update(x=>({...x,[n]:Array.isArray(d.blocks)?d.blocks.filter((p:LayoutBlock)=>p.kind==='heading').map((p:LayoutBlock)=>p.text):[]}))}}
    catch{}finally{this.inflight.delete(key)}
   }));
   await Promise.all(visible.map(async n=>{
    const key=id+':'+n;if(this.content()[n]||this.inflight.has(key))return;this.inflight.add(key);
    try{const r=await fetch(this.asset(id,'p'+n+'.json'));if(r.ok){const d=await r.json();if(this.book()?.id===id){const parts=layoutParts(d);this.content.update(x=>({...x,[n]:{...d,parts}}));this.headings.update(x=>({...x,[n]:parts.filter(p=>p.kind==='heading').map(p=>p.text)}));}}}
    finally{this.inflight.delete(key)}
   }));
   this.repaint();
   if(this.book()?.id===id&&this.wanted&&b.total){
    const w=this.wanted;this.wanted=null;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
     if(this.book()?.id!==id)return;
     const target=this.jumpCue;this.jumpCue='';
     const locate=(v:string|undefined)=>v&&/^\d+-\d+$/.test(v)?document.querySelector('[data-audio-cue="'+v+'"]'):null;
     const anchored=locate(w.anchor);
     const e=locate(target)??anchored??(w.heading===undefined?null:document.getElementById('op-'+w.n+'-h-'+w.heading))??document.getElementById('op-'+w.n);
     if(!target&&!anchored&&w.n===this.first()&&!w.offset&&w.heading===undefined)window.scrollTo(0,0);
     else if(e)window.scrollTo(0,window.scrollY+e.getBoundingClientRect().top+(anchored&&!target?(w.anchorOffset??0):w.offset)-100);
     this.restoring=false;
    }));
   }
  }catch{}
 }
 @HostListener('window:scroll') scroll(){
  this.tracker.activity();this.trackingDelay=performance.now()+1300;
  if(this.selection()&&Date.now()>=this.heldUntil)this.positionActions();
  const b=this.book();if(!b||this.restoring)return;
  const e=[...document.querySelectorAll<HTMLElement>('.owned-page')].filter(x=>x.getBoundingClientRect().top<=104).at(-1);
  if(e){const n=Number(e.id.slice(3));this.current.set(n);remember(b.id+':'+(b.created??0),n,Math.max(0,100-e.getBoundingClientRect().top))}
 }
}
