import http from 'node:http';
import {serveBooks,bookAsset,recoverBooks} from './library-api.mjs';
import {chapterAudio} from './legacy/chapter-api.mjs';
import {askStudy} from './legacy/study-api.mjs';
import {progressHandler} from './progress-api.mjs';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {booksRoot,progressRoot,webRoot} from '../config/paths.mjs';
import {resolve} from 'node:path';

const assets=new Map([
  ['/',['./dist/index.html','text/html; charset=utf-8']],
  ['/styles.css',['./dist/styles.css','text/css; charset=utf-8']],
  ['/app.js',['./dist/app.js','text/javascript; charset=utf-8']],
  ['/libros/agentic-design-patterns.pdf',['./biblioteca/agentic-design-patterns.pdf','application/pdf']],
  ['/estudio/translations.json',['./biblioteca/estudio/translations.json','application/json']],
  ['/audio/introduccion',['../introduccion-sohee-IMM007/Introduccion-capitulo-1-Sohee.m4a','audio/mp4']]
]);
for(const n of [14,15]){
  for(const [name,type] of [['page-'+n+'.json','application/json'],['original-'+n+'.png','image/png'],['audio-'+n+'.m4a','audio/mp4']])assets.set('/estudio/'+name,['./biblioteca/estudio/'+name,type]);
}
assets.set('/lector/translation.json',['./biblioteca/lector/translation.json','application/json']);
for(let n=23;n<=49;n++){for(const [name,type] of [['p'+n+'.json','application/json'],['sync-'+n+'.json','application/json'],['sync-audio-'+n+'.m4a','audio/mp4'],['fig-'+n+'.png','image/png'],['audio-'+n+'.m4a','audio/mp4']])assets.set('/lector/'+name,['./biblioteca/lector/'+name,type]);}
const port=Number(process.env.READER_PORT)||4180, host='127.0.0.1';
const server=http.createServer(async(req,res)=>{
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host)) {res.writeHead(421).end();return}
  const pathname=req.url?.split('?')[0]??'';
  if(pathname==='/api/progreso'||pathname.startsWith('/api/progreso/')){
    try{if(await progressHandler(req,res,pathname,{root:progressRoot,booksRoot}))return}
    catch(e){console.error('Error en el progreso local:',e.code??e.name);if(!res.headersSent)res.writeHead(500).end();return}
    res.writeHead(404).end();return;
  }
  if(process.env.READER_PREVIEW==='1'&&!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return}
  if(req.url?.startsWith('/api/libros')){try{if(await serveBooks(req,res,req.url.split('?')[0]))return}catch(e){if(!res.headersSent)res.writeHead(500).end();return}}
  if(req.url==='/api/lector/audio'){await chapterAudio(req,res);return}
  if(req.url==='/api/estudio/pregunta'){await askStudy(req,res);return}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD'}).end();return}
  const route=req.url?.split('?')[0]??'',book=bookAsset(route);
  const asset=book??assets.get(route);
  if(!asset){res.writeHead(404).end();return}
  const [path,type]=asset, file=book?path:resolve(webRoot,path);
  try{
    const {size}=await stat(file);
    const headers={'Content-Type':type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-eval'"};
    let status=200,start=0,end=size-1;
    if(type==='audio/mp4'||type==='application/pdf'){
      headers['Accept-Ranges']='bytes';
      if(req.headers.range){
        const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        if(m&&(m[1]||m[2])){
          start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
          end=m[1]&&m[2]?Math.min(end,Number(m[2])):end;
        }
        if(!m||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||(!m[1]&&!m[2])||start>end||start>=size){
          res.writeHead(416,{'Content-Range':'bytes */'+size}).end();return;
        }
        status=206;
        headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
      }
    }
    headers['Content-Length']=end-start+1;
    res.writeHead(status,headers);
    if(req.method==='HEAD'){res.end();return}
    const stream=createReadStream(file,{start,end});
    stream.on('error',()=>res.destroy());
    res.on('close',()=>stream.destroy());
    stream.pipe(res);
  }catch{res.writeHead(404).end()}
});
if(process.env.READER_PREVIEW!=='1')await recoverBooks();
server.listen(port,host,()=>console.log('Biblioteca local: http://'+host+':'+port));
