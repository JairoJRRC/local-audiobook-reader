import {ReaderTheme} from './theme';
import '@angular/compiler';
import {Component, provideZonelessChangeDetection, signal} from '@angular/core';
import {bootstrapApplication} from '@angular/platform-browser';
import {StudyReader} from './legacy/study-reader';
import {ChapterReader} from './legacy/chapter-reader';
import {LibraryApp} from './library-app';

const key='lectura-local:introduccion:1';
const doneKey=key+':done';
function get(k:string){try{return localStorage.getItem(k)}catch{return null}}
function set(k:string,v:string){try{localStorage.setItem(k,v)}catch{}}
function now(){return Math.max(0, Number(get(key))||0)}
function stamp(n:number){return Math.floor(n/60)+':'+String(Math.floor(n)%60).padStart(2,'0')}
@Component({selector:'lecture-app',imports:[StudyReader,ChapterReader,ReaderTheme],template:`
<header><div class="wrap"><button class="mark" type="button" (click)="library()" aria-label="Ir a Biblioteca"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 8c4-2 8-1 11 2 3-3 7-4 11-2v16c-4-2-8-1-11 2-3-3-7-4-11-2zM16 10v16"/></svg></button><button class="brand" type="button" (click)="library()">Biblioteca</button><reader-theme></reader-theme></div></header>
<main class="wrap" [class.reading-app]="opened()&&edition()">
@if (!opened()) {
  <h1>Mis libros</h1>
  <button class="book" type="button" (click)="open()">
    <span class="cover"><svg viewBox="0 0 160 122" aria-hidden="true"><path d="M35 82 80 35l45 47M35 82h90"/><circle cx="35" cy="82" r="9"/><circle cx="80" cy="35" r="11"/><circle cx="125" cy="82" r="9"/></svg><span class="cover-title">Agentic<br>Design Patterns</span></span>
    <span class="book-info"><strong>Agentic Design Patterns</strong><span>Antonio Gulli</span></span>
  </button>
} @else {
  <button class="back" type="button" (click)="library()">← Mis libros</button>
  <div class="book-head"><div><h1>Agentic Design Patterns</h1><p>Antonio Gulli</p></div><a class="secondary" href="/libros/agentic-design-patterns.pdf" target="_blank" rel="noopener">Abrir PDF ↗</a></div>
  <div class="reader-switch"><button class="secondary" type="button" (click)="edition.set(!edition())">{{edition()?"Ver demo de páginas 14–15":"Leer capítulos en español"}}</button></div>
  @if(edition()){<chapter-reader (back)="library()"></chapter-reader>} @else {
  <button class="secondary study-toggle" type="button" (click)="study.set(!study())">{{study()?"Ver introducción del capítulo 1":"Ver demo de estudio · páginas 14–15"}}</button>
  @if(study()){<study-reader></study-reader>} @else {
  <section class="reader">
    <h2>¿Qué quieres escuchar?</h2>
    <form (submit)="submit($event,request)"><input #request required maxlength="180" aria-label="¿Qué quieres escuchar?" placeholder="Ej. Léeme la introducción"><button class="primary" type="submit">Enviar</button></form>
    <button class="secondary next" type="button" (click)="ask('Continuemos')">Continuar{{ position() > 0 ? ' · '+time(position()) : '' }}</button>
    @if (answer()) {<p class="answer" aria-live="polite">{{ answer() }}</p>}
    @if (present()) {
      <div class="audio"><h3>Introducción · Prompt Chaining</h3>
      <audio #player controls [attr.autoplay]="auto() ? '' : null" preload="metadata" src="/audio/introduccion" aria-label="Introducción con Sohee" (loadedmetadata)="restore(player)" (timeupdate)="save(player)" (pause)="save(player)" (ended)="finish()"></audio></div>
    }
  </section>
  }
  }
}
</main>`})
class App{
  readonly opened=signal(['#estudio','#lector'].includes(location.hash));
  readonly edition=signal(location.hash!=='#estudio');
  readonly study=signal(true);
  readonly answer=signal('');
  readonly present=signal(false);
  readonly auto=signal(false);
  readonly position=signal(now());
  private last=-1;
  private restoring=false;
  time=stamp;
  open(){this.opened.set(true);this.study.set(true);this.edition.set(true)}
  library(){this.opened.set(false);this.answer.set('');this.present.set(false);this.auto.set(false)}
  submit(event:Event,input:HTMLInputElement){event.preventDefault();const value=input.value.trim();if(value){this.ask(value);input.value=''}}
  ask(value:string){
    const s=value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    if(/\b(continuemos|continuar|sigue|sigamos|reanudar)\b/.test(s)){
      if(get(doneKey)==='1'){this.present.set(false);this.answer.set('Terminaste la introducción. La siguiente sección es Limitations of single prompts; todavía no tiene audio.');return}
      this.answer.set(now()?'Retoma la introducción en '+stamp(now())+'.':'Puedes empezar por la introducción.');
      this.present.set(true);return;
    }
    if(/\b(repite|reinicia|desde el inicio|desde el principio)\b/.test(s)&&/introduccion/.test(s)){
      set(doneKey,'0');set(key,'0');this.position.set(0);
      const player=document.querySelector('audio');if(player)player.currentTime=0;
      this.present.set(true);this.answer.set('Aquí tienes la introducción desde el inicio.');return;
    }
    if(/\bintroduccion\b/.test(s)){
      this.answer.set('Aquí tienes la introducción.');this.present.set(true);return;
    }
    this.answer.set('En esta demo solo puedes pedir la introducción o escribir «continuemos».');this.present.set(false);
  }
  restore(p:HTMLAudioElement){this.restoring=true;const t=now();if(t>0&&t<p.duration-1)p.currentTime=t;this.restoring=false}
  save(p:HTMLAudioElement){const t=Math.floor(p.currentTime);if(this.restoring||p.ended||!Number.isFinite(p.duration)||t>=p.duration-0.5||t===this.last)return;this.last=t;if(t>0)set(doneKey,'0');set(key,String(t));this.position.set(t)}
  finish(){set(doneKey,'1');set(key,'0');this.last=-1;this.position.set(0)}
}
bootstrapApplication(['#lector','#estudio'].includes(location.hash)?App:LibraryApp,{providers:[provideZonelessChangeDetection()]}).catch(console.error);
