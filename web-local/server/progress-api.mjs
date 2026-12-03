import {listProgress,readProgress,recordProgress} from './progress-store.mjs';
const limit=20*1024;
const reply=(res,status,data)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(data));
export async function progressHandler(req,res,url,{root,booksRoot}){
 if(url!=='/api/progreso'&&!url.startsWith('/api/progreso/'))return false;
 try{
  const id=/^\/api\/progreso\/([a-f0-9]{64})$/.exec(url)?.[1];
  if(url!=='/api/progreso'&&!id){reply(res,404,{});return true;}
  if(req.method==='GET'){
   const info=id?readProgress(root,booksRoot,id):{books:listProgress(root,booksRoot)};
   reply(res,info?200:404,info??{});return true;
  }
  if(req.method!=='POST'||!id){reply(res,405,{});return true;}
  if(req.headers.origin!=='http://'+req.headers.host || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')){reply(res,403,{});return true;}
  const n=Number(req.headers['content-length']);
  if(n>limit){reply(res,413,{});return true;}
  let size=0,chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>limit){reply(res,413,{});return true;}chunks.push(chunk);}
  let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{reply(res,400,{});return true;}
  if(!Array.isArray(body?.events)||body.events.length>60){reply(res,400,{});return true;}
  const info=recordProgress(root,booksRoot,id,body.events);
  reply(res,info?200:404,info??{});
 }catch(err){if(!res.headersSent)reply(res,500,{});console.error('Progreso local:',err.code??err.name)}
 return true;
}
