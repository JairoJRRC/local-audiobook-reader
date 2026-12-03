import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../../biblioteca/lector/',import.meta.url));
const python=fileURLToPath(new URL('../../../.venv-qwen/bin/python',import.meta.url));
const hf=fileURLToPath(new URL('../../../.hf-qwen',import.meta.url));
const known=Array.from({length:27},(_,i)=>i+23);
let job=null;let status='idle';
const ready=()=>known.filter(n=>existsSync(cwd+'sync-audio-'+n+'.m4a')&&existsSync(cwd+'sync-'+n+'.json'));
export async function chapterAudio(req,res){
 const reply=(code,value)=>res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(value));
 if(req.method==='GET'){reply(200,{ready:ready(),status});return}
 if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host||!req.headers['content-type']?.startsWith('application/json')){reply(403,{});return}
 let pages;
 try{const parts=[];let size=0;for await(const b of req){size+=b.length;if(size>4000){reply(413,{});return}parts.push(b)}
  ({pages}=JSON.parse(Buffer.concat(parts)));if(!Array.isArray(pages)||!pages.length||pages.length>14||pages.some(n=>!known.includes(n)))throw Error();
 }catch{reply(400,{});return}
 if(pages.some(n=>!existsSync(cwd+'p'+n+'.json'))){reply(409,{message:'La traducción de esta sección todavía no está completa.'});return}
 const r=ready(),pending=pages.filter(n=>!r.includes(n));
 if(!pending.length){reply(200,{ready:r,status});return}
 if(job){if(pending.every(n=>job.pages.includes(n)))reply(202,{ready:r,status});else reply(409,{message:'Ya hay otro audio en proceso. Vuelve a intentarlo cuando termine.'});return}
 const p=spawn(python,['-u',cwd+'narrar-sync.py',...pending.map(String)],{cwd,env:{...process.env,READER_NODE:process.execPath,HF_HOME:hf,HF_HUB_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1'},stdio:['ignore','inherit','inherit']});
 job={pages:pending};status='running';
 p.once('error',()=>{job=null;status='error'});p.once('exit',code=>{job=null;status=code===0?'ready':'error'});
 reply(202,{ready:r,status});
}
