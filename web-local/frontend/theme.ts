import {Component,signal} from '@angular/core';
type Theme='auto'|'light'|'dark';
const key='lector-tema';
const media=matchMedia('(prefers-color-scheme: dark)');
function initial():Theme{
 try{const v=localStorage.getItem(key);if(v==='dark'||v==='light')return v}catch{}
 return 'auto';
}
const preference=signal<Theme>(initial());
function apply(){
 const value=preference();
 const dark=value==='dark'||(value==='auto'&&media.matches);
 document.documentElement.dataset.theme=dark?'dark':'light';
 document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#161719':'#f8f9fc');
}
apply();media.addEventListener('change',apply);
@Component({selector:'reader-theme',standalone:true,template:`
 <label class="reader-theme"><span aria-hidden="true">◐</span><select aria-label="Tema de lectura" [value]="preference()" (change)="change($any($event.target).value)">
  <option value="auto">Automático</option><option value="light">Claro</option><option value="dark">Oscuro</option>
 </select></label>`})
export class ReaderTheme{
 readonly preference=preference;
 change(value:Theme){
  if(value!=='auto'&&value!=='light'&&value!=='dark')return;
  preference.set(value);try{localStorage.setItem(key,value)}catch{}apply();
 }
}
