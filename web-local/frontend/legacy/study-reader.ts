import {Component,signal,computed,OnInit,OnDestroy} from '@angular/core';

type Block={label:string;text:string;start?:number};
type Page={page:number;title:string;blocks:Block[]};
const prefix='audiolibro:agentic:';
const read=(k:string)=>{try{return localStorage.getItem(prefix+k)}catch{return null}};
const write=(k:string,v:string)=>{try{localStorage.setItem(prefix+k,v)}catch{}};
const pos=(n:number)=>Math.max(0,Number(read('audio-'+n))||0);
const clock=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s)%60).padStart(2,'0');
@Component({selector:'study-reader',standalone:true,template:`
<div class="study-nav">
   <div class="study-pages" aria-label="Páginas de la demo">
    @for (n of [14,15];track n) {<button type="button" [attr.aria-pressed]="page()===n" (click)="show(n)">Pág. {{n}}</button>}
   </div>
   <a href="/libros/agentic-design-patterns.pdf#page={{page()}}" target="_blank" rel="noopener">Abrir PDF ↗</a>
</div>
<div class="study-layout">
  <section class="study-document" aria-label="Página del libro">
    <div class="study-tabs"><button type="button" [attr.aria-pressed]="!spanish()" (click)="spanish.set(false)">Original</button><button type="button" [attr.aria-pressed]="spanish()" (click)="spanish.set(true)">Español</button></div>
    @if (!spanish()) {
      <a class="study-preview" href="/estudio/original-{{page()}}.png" target="_blank" rel="noopener" aria-label="Ampliar página original"><img [src]="'/estudio/original-'+page()+'.png'" [alt]="page()===14?'Página con los cinco pasos de un agente de IA':'Página con el diagrama de flujos, RAG, agentes e IA agéntica'"></a>
      <button class="study-figure" type="button" (click)="context(-2)">{{page()===14?'Consultar figura 1':'Consultar figura 2'}}</button>
    } @else {
      <div class="study-text"><h2>{{ doc().title }}</h2>
      @for (b of doc().blocks;track $index) {
        <div class="study-block" [class.active-block]="active() === $index" [class.chosen-block]="selection() === $index">
          <button class="study-paragraph" type="button" [attr.aria-pressed]="selection() === $index" (click)="context($index)"><strong>{{b.label}}</strong><span>{{b.text}}</span></button>
          @if (narration() && b.start !== undefined) {<button type="button" class="study-jump" [attr.aria-label]="'Escuchar '+b.label" (click)="playBlock(b.start)">▶</button>}
        </div>
      }
      <button class="study-figure" type="button" (click)="spanish.set(false)">Ver figura original</button></div>
    }
  </section>
  <aside class="study-side">
    <h2>Escuchar</h2>
    @if (narration()) {
      <button class="primary" type="button" (click)="play(false)">{{seconds()>0?'Retomar página':'Escuchar esta página'}}</button>
      <button class="secondary" type="button" (click)="play(true)">Escuchar páginas 14–15</button>
    } @else {<p aria-live="polite">El audio de esta página aún no está disponible.</p>}
    @if (narration()) {
      @for (n of [page()];track n) {
        <audio controls preload="metadata" [src]="'/estudio/audio-'+n+'.m4a'" [attr.data-page]="n" (loadedmetadata)="loaded($event,n)" (timeupdate)="track($event,n)" (ended)="ended(n)" aria-label="Audio de Sohee"></audio>
      }
      @if (active() >= 0) {<p class="study-current">{{doc().blocks[active()]?.label}}</p>}
    }
    <div class="study-progress"><strong>Tu avance</strong><span>Lectura · pág. {{page()}} de esta demo</span><span>Audio · {{seconds()>0 ? time(seconds()) : 'sin avance en esta página'}}</span></div>
  </aside>
</div>
<section class="study-chat">
  <h2>Pregunta sobre esta página</h2>
  @if (selection() !== -1) {<button class="secondary" type="button" (click)="context(-1)">{{selection()===-2?'Figura':doc().blocks[selection()]?.label}} ×</button>}
  @if (questionAsked()) {<p class="study-question">{{questionAsked()}}</p>}
  @if (answer()) {<p aria-live="polite" class="study-answer">{{answer()}}</p>}
  <form (submit)="ask($event,q)"><input #q maxlength="450" required aria-label="Pregunta sobre el contenido" placeholder="Ej. Explícame esto con un ejemplo"><button class="primary" type="submit" [disabled]="busy()">Enviar</button></form>
</section>`})
export class StudyReader implements OnInit,OnDestroy{
  readonly page=signal(read('page')==='15'?15:14);
  readonly spanish=signal(false);
  readonly selection=signal(-1);
  readonly narrative=signal<Page|null>(null);
  readonly narration=computed(()=>this.narrative()?.page===this.page()?this.narrative():null);
  private readonly pages=signal<Page[]>([]);
  readonly doc=computed(()=>this.narration()??this.pages().find(x=>x.page===this.page())??{page:this.page(),title:'Texto de la demo no disponible',blocks:[]});
  readonly active=signal(-1);
  readonly seconds=signal(pos(this.page()));
  readonly answer=signal('');
  readonly questionAsked=signal('');
  readonly busy=signal(false);
  readonly time=clock;
  private pending:number|null=null;
  private pair=false;
  private timer:number|undefined;
  private chat:AbortController|undefined;
  ngOnInit(){void this.loadPages();this.refresh();this.timer=window.setInterval(()=>{if(!this.narration())this.refresh()},4000)}
  ngOnDestroy(){window.clearInterval(this.timer);this.chat?.abort()}
  private async loadPages(){
    try{
      const response=await fetch('/estudio/translations.json');
      if(response.ok)this.pages.set(await response.json());
    }catch{}
  }
  async refresh(){const n=this.page();try{const r=await fetch('/estudio/page-'+n+'.json');if(!r.ok)return;const p=await r.json();if(this.page()===n&&p.page===n&&p.blocks.every((b:Block)=>typeof b.start==='number'))this.narrative.set(p)}catch{}}
  show(n:number){this.navigate(n,false)}
  private navigate(n:number,keepPair:boolean){
    if(![14,15].includes(n)||this.page()===n)return;
    this.player()?.pause();
    this.chat?.abort();this.busy.set(false);
    this.pair=keepPair;this.pending=keepPair?pos(n):null;
    this.selection.set(-1);this.active.set(-1);this.answer.set('');this.questionAsked.set('');
    this.page.set(n);this.seconds.set(pos(n));write('page',String(n));this.refresh();
  }
  context(n:number){this.selection.set(n);if(n!==-1)document.querySelector<HTMLInputElement>('.study-chat input')?.focus()}
  private player(){return document.querySelector<HTMLAudioElement>('.study-side audio')}
  play(pair:boolean){
    this.pair=pair;
    if(pair&&this.page()===15){this.navigate(14,true);return}
    this.spanish.set(true);
    const a=this.player();if(a)void a.play().catch(()=>{});
  }
  playBlock(t:number|undefined){const a=this.player();if(a&&t!==undefined){this.pair=false;this.spanish.set(true);a.currentTime=t;void a.play().catch(()=>{})}}
  loaded(event:Event,n:number){const a=event.target as HTMLAudioElement;if(n!==this.page())return;const t=this.pending??pos(n);if(t<a.duration-1)a.currentTime=t;
    if(this.pending!==null){this.pending=null;this.spanish.set(true);void a.play().catch(()=>{})}}
  track(event:Event,n:number){
    const a=event.target as HTMLAudioElement;if(this.page()!==n||a.readyState<1||a.ended)return;
    const t=Math.floor(a.currentTime); if(t!==this.seconds()&&a.currentTime<a.duration-.28){
      this.seconds.set(t);write('audio-'+n,String(t));
    }
    const k=this.doc().blocks.findLastIndex(b=>(b.start??Infinity)<=a.currentTime);
    this.active.set(k);
  }
  ended(n:number){if(n!==this.page())return;write('audio-'+n,'0');this.seconds.set(0);this.active.set(-1);if(this.pair&&n===14)this.navigate(15,true);else this.pair=false}
  async ask(event:Event,input:HTMLInputElement){
    event.preventDefault();const q=input.value.trim();if(!q||this.busy())return;
    const abort=new AbortController();this.chat=abort;
    const n=this.page(),i=this.selection();
    this.busy.set(true);this.questionAsked.set(q);this.answer.set('Consultando…');input.value='';
    try{const r=await fetch('/api/estudio/pregunta',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({page:n,selection:i,question:q}),signal:abort.signal});
      const data=await r.json();if(!abort.signal.aborted)this.answer.set(data.answer??'El modelo local no está disponible en este momento.');
    }catch{if(!abort.signal.aborted)this.answer.set('No pude conectar con el modelo local.')}
    finally{if(this.chat===abort)this.busy.set(false)}
  }
}
