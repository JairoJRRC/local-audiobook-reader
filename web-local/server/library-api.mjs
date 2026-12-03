import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir,readdir,readFile,writeFile,rename,open,unlink,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {booksRoot as root,pythonPath as python} from '../config/paths.mjs';
const worker=fileURLToPath(new URL('../workers/import-worker.py',import.meta.url));
const max=150*1024*1024;
const load=async id=>JSON.parse(await readFile(join(root,id,'book.json'),'utf8'));
const reply=(res,code,body)=>res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(body));
let active=null;const queue=[];
function add(id){
 if(active!==id&&!queue.includes(id))queue.push(id);
 drain();
}
function drain(){
 if(active||!queue.length)return;
 const id=queue.shift();active=id;
 const child=spawn(python,['-u',worker,join(root,id)],{stdio:['ignore','inherit','inherit']});
 let done=false;
 const release=async (code,error)=>{
  if(done)return;done=true;
  if(code!==0){try{const m=await load(id);if(m.status!=='error'){
   m.status='error';m.error='La traducción se interrumpió. Puedes reintentar sin perder el avance.';
   const dir=join(root,id);await writeFile(join(dir,'server-book.tmp'),JSON.stringify(m));await rename(join(dir,'server-book.tmp'),join(dir,'book.json'));
  }}catch{}}
  if(error)console.error('No se pudo iniciar el traductor local',error.code);
  active=null;drain();
 };
 child.once('error',e=>void release(1,e));child.once('exit',code=>void release(code));
}
export async function recoverBooks(){
 await mkdir(root,{recursive:true,mode:0o700});
 for(const e of await readdir(root,{withFileTypes:true})){
  if(!e.isDirectory()||!/^[a-f0-9]{64}$/.test(e.name))continue;
  try{const m=await load(e.name);if(['en cola','indexando','traduciendo'].includes(m.status))add(e.name)}catch{}
 }
}
async function upload(req,res){
 const len=Number(req.headers['content-length']);
 if(!/^application\/pdf(?:;|$)/i.test(req.headers['content-type']??'')){reply(res,415,{message:'Elige un archivo PDF.'});return}
 if(Number.isFinite(len)&&len>max){reply(res,413,{message:'El PDF supera el límite de 150 MB.'});return}
 await mkdir(root,{recursive:true,mode:0o700});
 const tmp=join(root,'.upload-'+randomUUID());let fd;let size=0;let head=Buffer.alloc(0);
 try{
  fd=await open(tmp,'wx',0o600);const hash=createHash('sha256');let over=false;
  for await(const b of req){
   size+=b.length;if(size>max){over=true;continue}
   if(head.length<1024)head=Buffer.concat([head,b.subarray(0,1024-head.length)]);
   hash.update(b);await fd.writeFile(b);
  }
  await fd.close();fd=null;
  if(over){reply(res,413,{message:'El PDF supera el límite de 150 MB.'});return}
  if(size<20||!head.includes('%PDF-')){reply(res,422,{message:'El archivo no parece ser un PDF válido.'});return}
  const id=hash.digest('hex');const dir=join(root,id);
  try{const old=await load(id);reply(res,200,old);return}catch{}
  let title='Nuevo libro';
  try{title=decodeURIComponent(req.headers['x-book-name']??'').replace(/\.pdf$/i,'').replace(/[\u0000-\u001f]/g,'').trim().slice(0,140)||title}catch{}
  const data={id,title,author:'',status:'en cola',created:Date.now(),total:0,ready:[],issues:[],outline:[]};
  const stage=join(root,'.stage-'+randomUUID());await mkdir(stage,{mode:0o700});
  await rename(tmp,join(stage,'original.pdf'));await writeFile(join(stage,'book.json'),JSON.stringify(data),{mode:0o600});
  try{await rename(stage,dir)}catch(e){if(e.code!=='EEXIST'&&e.code!=='ENOTEMPTY')throw e;await unlink(join(stage,'original.pdf'));await unlink(join(stage,'book.json'));const {rmdir}=await import('node:fs/promises');await rmdir(stage);reply(res,200,await load(id));return}
  add(id);reply(res,201,data);
 }catch(e){console.error('Error importando PDF',e.code);if(!res.headersSent)reply(res,500,{message:'No se pudo guardar el PDF en la biblioteca.'})}
 finally{if(fd)await fd.close().catch(()=>{});await unlink(tmp).catch(()=>{})}
}
export async function serveBooks(req,res,url){
 if(url==='/api/libros'){
  if(req.method==='POST'){if(req.headers.origin!=='http://'+req.headers.host){reply(res,403,{});return true}await upload(req,res);return true}
  if(req.method!=='GET'){reply(res,405,{});return true}
  await mkdir(root,{recursive:true,mode:0o700});
  const ids=(await readdir(root,{withFileTypes:true})).filter(e=>e.isDirectory()&&/^[a-f0-9]{64}$/.test(e.name));
  const found=(await Promise.all(ids.map(e=>load(e.name).catch(()=>null)))).filter(Boolean);
  reply(res,200,{books:found.sort((a,b)=>b.created-a.created)});return true;
 }
 const m=/^\/api\/libros\/([a-f0-9]{64})(?:\/(reintentar))?$/.exec(url);
 if(!m)return false;
 const id=m[1];
 try{
  const meta=await load(id);
  if(m[2]){
   if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host){reply(res,403,{});return true}
   if(meta.status==='error'&&active!==id&&!queue.includes(id)){
     meta.status='en cola';meta.error=null;const dir=join(root,id);await writeFile(join(dir,'server-book.tmp'),JSON.stringify(meta));await rename(join(dir,'server-book.tmp'),join(dir,'book.json'));add(id);
   }
  }else if(req.method!=='GET'){reply(res,405,{});return true}
  reply(res,200,meta);
 }catch{reply(res,404,{})}
 return true;
}
export function bookAsset(url){
 const audio=/^\/api\/libros\/([a-f0-9]{64})\/audio\/(status\.json|s\d{1,4}-\d{1,3}-[a-f0-9]{16}\.(?:m4a|json))$/.exec(url);
 if(audio)return [join(root,audio[1],'audio',audio[2]),audio[2].endsWith('.m4a')?'audio/mp4':'application/json'];
 const m=/^\/api\/libros\/([a-f0-9]{64})\/(original\.pdf|p\d{1,4}\.json|f\d{1,4}\.png|fig\d{1,4}-\d{1,3}\.png)$/.exec(url);if(!m)return null;
 return [join(root,m[1],m[2]),m[2].endsWith('.pdf')?'application/pdf':m[2].endsWith('.png')?'image/png':'application/json'];
}
