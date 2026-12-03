import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync, statSync, mkdirSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';

const bookKey=/^[a-f0-9]{64}$/;
const sectionKey=/^s[0-9]{1,4}-[a-z0-9-]{1,80}$/;
const openDBs=new Map(), indexes=new Map(), audioCache=new Map();
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const blank=v=>!(String(v??'').match(/\p{L}|\p{N}/u));
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'});
export function limaDate(date=new Date()){const obj=Object.fromEntries(dateFormat.formatToParts(date).map(p=>[p.type,p.value]));return obj.year+'-'+obj.month+'-'+obj.day;}
function database(root){
 const path=process.env.READING_PROGRESS_DB??join(root,'biblioteca','progress.sqlite');
 if(openDBs.has(path))return openDBs.get(path);
 mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const db=new DatabaseSync(path);if(path!==':memory:')chmodSync(path,0o600);
 db.exec(`
 PRAGMA busy_timeout=2000;
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS reading_activity (book TEXT NOT NULL,event TEXT NOT NULL,date TEXT NOT NULL,read_s REAL NOT NULL,listen_s REAL NOT NULL,new_blocks INTEGER NOT NULL,PRIMARY KEY(book,event));
 CREATE INDEX IF NOT EXISTS reading_activity_book_day ON reading_activity(book,date);
 CREATE TABLE IF NOT EXISTS reading_coverage (book TEXT NOT NULL,page INTEGER NOT NULL,block INTEGER NOT NULL,PRIMARY KEY(book,page,block));
 CREATE TABLE IF NOT EXISTS reading_resume (book TEXT NOT NULL,mode TEXT NOT NULL,payload TEXT NOT NULL,ts INTEGER NOT NULL,PRIMARY KEY(book,mode));
 CREATE TABLE IF NOT EXISTS listening_ranges (book TEXT NOT NULL,section TEXT NOT NULL,mark INTEGER NOT NULL,ranges TEXT NOT NULL,PRIMARY KEY(book,section,mark));`);
 openDBs.set(path,db);
 return db;
}
export function progressIndex(booksRoot,id){
 if(!bookKey.test(id))return null;
 const dir=join(booksRoot,id),file=join(dir,'book.json');
 let meta,stamp;try{const s=statSync(file);stamp=s.mtimeMs+':'+s.size;const old=indexes.get(file);if(old?.stamp===stamp)return old;meta=json(file)}catch{return null}
 const ready=new Set([...(meta.ready??[]),...(meta.issues??[])]);
 let source=null,cover=null;try{source=json(join(dir,'source.json')).pages}catch{}try{cover=json(join(dir,'p0.json')).coverPage}catch{}
 const units=new Map(), headings=[], sections=[];let pending=0,total=0;
 const size=Math.min(2000,Math.max(0,Number(meta.total)||0));
 for(let page=1;page<=size;page++){
  if(page===cover)continue;
  if(!ready.has(page)){if(!source || !blank(source[page-1]))pending++;continue;}
  try{
   const p=json(join(dir,'p'+page+'.json'));if(p.needsOcr || !Array.isArray(p.blocks))continue;
   const eligible=new Set();
   for(const [i,b] of p.blocks.entries())if(!b.hideInReader && !['figure','code'].includes(b.kind) && b.renderKind!=='code' && !blank(b.text)){eligible.add(i);if(b.kind==='heading')headings.push({page,block:i,label:String(b.text).trim().slice(0,180)});}
   if(eligible.size){units.set(page,eligible);total+=eligible.size;}
  }catch{pending++}
 }
 let presentation;try{presentation=json(join(dir,'p0.json')).outline}catch{}
 for(const a of (presentation?.length?presentation:meta.outline??[])){
   const p=Number(a.page);if(Number.isInteger(p)&&p>0&&p<=size)sections.push({page:p,heading:a.heading,level:a.level??0,label:String(a.es??a.label??'').slice(0,180)});
 }
 const result={stamp,meta,units,sections,headings,total,pending,dir};if(indexes.size>=24)indexes.delete(indexes.keys().next().value);indexes.set(file,result);return result;
}
const readResume=(db,id,mode)=>{const row=db.prepare('SELECT payload,ts FROM reading_resume WHERE book=? AND mode=?').get(id,mode);return row?{...JSON.parse(row.payload),updatedAt:row.ts}:null};
function resume(db,id,mode,payload,ts){db.prepare('INSERT INTO reading_resume VALUES (?,?,?,?) ON CONFLICT(book,mode) DO UPDATE SET payload=excluded.payload,ts=excluded.ts WHERE excluded.ts>=reading_resume.ts').run(id,mode,JSON.stringify(payload),ts);}
export function readProgress(root,booksRoot,id,now=new Date()){
 const table=progressIndex(booksRoot,id);if(!table)return null;
 const db=database(root);
 const read=readResume(db,id,'read'),audio=readResume(db,id,'audio');
 if(read){const h=table.headings.findLast(x=>x.page<read.page||x.page===read.page&&x.block<=read.block);
  const c=table.sections.findLast(x=>x.level===0&&x.page<=read.page);
  if(h||c)read.label=h?.label??c.label;
 }
 const covered=db.prepare('SELECT page,block FROM reading_coverage WHERE book=?').all(id).filter(r=>table.units.get(r.page)?.has(r.block)).length;
 const total=table.total, date=limaDate(now);
 const history=db.prepare('SELECT date,SUM(read_s) readingSeconds,SUM(listen_s) listeningSeconds,SUM(new_blocks) covered FROM reading_activity WHERE book=? AND date<=? GROUP BY date ORDER BY date DESC LIMIT 30').all(id,date);
 const stamp=Math.max(read?.updatedAt??0,audio?.updatedAt??0);
 return {percent:table.pending?null:total?Math.min(100,Math.floor(covered*100/total)):0,covered,total,provisional:!!table.pending,read,audio,history,lastActivityAt:stamp||null};
}

function number(v,low,high){return typeof v==='number'&&Number.isFinite(v)&&v>=low&&v<=high;}
function boundedIndex(v,low,high){return Number.isInteger(v)&&v>=low&&v<=high;}
function getAudio(table,section){
 if(typeof section!=='string'||!sectionKey.test(section))return null;
 const path=join(table.dir,'audio',section+'.json');
 try{const stamp=statSync(path).mtimeMs;const old=audioCache.get(path);if(old?.stamp===stamp)return old.data;
  const data=json(path);if(!number(data.duration,0.01,72000)||!Array.isArray(data.marks)||data.voice!=='Sohee')return null;
  if(audioCache.size>=96)audioCache.delete(audioCache.keys().next().value);
  audioCache.set(path,{stamp,data});return data;}catch{return null}
}
function merge(ranges,a,b){
 const arr=[...ranges,[a,b]].sort((x,y)=>x[0]-y[0]),out=[];
 for(const pair of arr){const last=out.at(-1);if(last&&pair[0]<=last[1]+.025)last[1]=Math.max(last[1],pair[1]);else out.push(pair);}
 return out;
}
export function recordProgress(root,booksRoot,id,entries,now=new Date()){
 const table=progressIndex(booksRoot,id);if(!table)return null;
 const db=database(root),present=now.getTime(),exists=db.prepare('SELECT 1 FROM reading_activity WHERE book=? AND event=?');
 const add=db.prepare('INSERT OR IGNORE INTO reading_coverage VALUES (?,?,?)');
 const covered=db.prepare('SELECT 1 FROM reading_coverage WHERE book=? AND page=? AND block=?');
 const event=db.prepare('INSERT INTO reading_activity VALUES (?,?,?,?,?,?)');
 const getRange=db.prepare('SELECT ranges FROM listening_ranges WHERE book=? AND section=? AND mark=?');
 const setRange=db.prepare('INSERT INTO listening_ranges VALUES (?,?,?,?) ON CONFLICT(book,section,mark) DO UPDATE SET ranges=excluded.ranges');
 const delRange=db.prepare('DELETE FROM listening_ranges WHERE book=? AND section=? AND mark=?');
 let accepted=0;
 db.exec('BEGIN IMMEDIATE');
 try{
 for(const e of entries){
  if(!e||typeof e.id!=='string'||!/^[a-zA-Z0-9-]{10,80}$/.test(e.id))continue;
  if(exists.get(id,e.id)){accepted++;continue;}
  if(!number(e.ts,present-14*86400000,present+60000))continue;
  const t=Math.min(present,e.ts), day=limaDate(new Date(t));
  if(e.mode==='read'){
   if(!boundedIndex(e.page,1,2000)||!boundedIndex(e.block,0,5000)||!table.units.get(e.page)?.has(e.block)||!number(e.seconds,0,45))continue;
   const count=e.reached===true?Number(add.run(id,e.page,e.block).changes):0;
   event.run(id,e.id,day,e.seconds,0,count);
   resume(db,id,'read',{page:e.page,block:e.block},t);
  }else if(e.mode==='audio'){
   const a=getAudio(table,e.section);
   if(!a||!number(e.from,0,a.duration+0.75)||!number(e.to,e.from,a.duration+0.75)||!number(e.seconds,0.05,45)||e.to-e.from>e.seconds*2.15+0.25||e.to-e.from<0.01)continue;
   let count=0;
   for(const [i,m] of a.marks.entries()){
    if(!table.units.get(m.page)?.has(m.block)||!number(m.start,0,a.duration)||!number(m.end,m.start,a.duration+0.2)||m.end<=m.start||covered.get(id,m.page,m.block))continue;
    const from=Math.max(e.from,m.start),to=Math.min(e.to,m.end);if(to<=from)continue;
    const existing=getRange.get(id,e.section,i);
    const ranges=merge(existing?JSON.parse(existing.ranges):[],from,to).slice(0,240);
    if(ranges.reduce((sum,[start,end])=>sum+end-start,0)>=(m.end-m.start)*.86){count+=Number(add.run(id,m.page,m.block).changes);delRange.run(id,e.section,i);}
    else setRange.run(id,e.section,i,JSON.stringify(ranges));
   }
   const last=a.marks.findLast(m=>m.start<=e.to && m.block>=0);
   resume(db,id,'audio',{section:e.section,seconds:Math.min(e.to,a.duration),page:last?.page??null,complete:e.to>=a.duration-0.65},t);
   event.run(id,e.id,day,0,e.seconds,count);
  }else continue;
  accepted++;
 }
 db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 return {accepted,...readProgress(root,booksRoot,id,now)};
}
export function listProgress(root,booksRoot,now=new Date()){
 const output={};
 for(const {book} of database(root).prepare('SELECT DISTINCT book FROM reading_resume').all()){const p=readProgress(root,booksRoot,book,now);if(p)output[book]=p;}
 return output;
}
