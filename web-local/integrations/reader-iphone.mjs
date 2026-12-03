import {createServer,request} from 'node:http';
import {readFileSync} from 'node:fs';
const configPath=process.env.READER_IPHONE_CONFIG??new URL('../reader-iphone-private.json',import.meta.url);
const config=JSON.parse(readFileSync(configPath,'utf8'));
const id=config.bookId, host=process.env.READER_TAIL_IP;
if(!/^[a-f0-9]{64}$/.test(id??'')||!Array.isArray(config.ips)||!config.ips.length||!host){
 throw new Error('Configura el libro, las IP autorizadas y READER_TAIL_IP para arrancar el lector privado.');
}
const api='/api/libros/'+id;
const progress='/api/progreso/'+id;
const base=new Set(['/','/styles.css','/app.js',api]);
const assets=/^\/(?:original\.pdf|p\d{1,4}\.json|f\d{1,4}\.png|fig\d{1,4}-\d{1,3}\.png|audio\/(?:status\.json|s\d{1,4}-\d{1,3}-[a-f0-9]{16}\.(?:m4a|json)))$/;
createServer((req,res)=>{
  const src=req.socket.remoteAddress;
  // Bound only to the Tailscale interface; authorize the observed peer's address, not HTTP headers.
  if(!config.ips.includes(src)){
    res.writeHead(403,{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'}).end('Acceso solo desde el iPhone autorizado en Tailscale.');return;
  }
  const route=req.url?.split('?')[0]??'';
  const progressWrite=route===progress&&req.method==='POST';
  if(!['GET','HEAD'].includes(req.method)&&!progressWrite){res.writeHead(405,{'Allow':route===progress?'GET, HEAD, POST':'GET, HEAD'}).end();return}
  if(progressWrite){
    const sameOrigin='http://'+req.socket.localAddress+':'+req.socket.localPort;
    const size=Number(req.headers['content-length']);
    if(req.headers.origin!==sameOrigin||req.headers.host!==sameOrigin.slice(7)||!/^application\/json(?:;|$)/i.test(req.headers['content-type']??'')){
      res.writeHead(403).end();return;
    }
    if(!Number.isInteger(size)||size<2||size>20480||req.headers['transfer-encoding']){res.writeHead(413).end();return}
  }
  const list=route==='/api/libros';
  const progressList=route==='/api/progreso';
  if(!list&&!progressList&&route!==progress&&!base.has(route)&&!(route.startsWith(api)&&assets.test(route.slice(api.length)))){res.writeHead(404).end();return}
  const headers={host:'127.0.0.1:4182'};
  if(progressWrite){
    headers.origin='http://127.0.0.1:4182';
    headers['content-type']=req.headers['content-type'];
    headers['content-length']=req.headers['content-length'];
  }
  if(!list&&req.headers.range)headers.range=req.headers.range;
  const up=request({host:'127.0.0.1',port:4182,path:list?api:progressList?progress:route,method:req.method,headers},r=>{
   if(list&&r.statusCode===200&&req.method==='GET'){
    let data='';r.setEncoding('utf8');
    r.on('data',c=>{data+=c;if(data.length>2_000_000)r.destroy()});
    r.on('error',()=>{if(!res.headersSent)res.writeHead(502).end()});
    r.on('end',()=>{try{const result=JSON.stringify({books:[JSON.parse(data)]});res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'}).end(result)}catch{res.writeHead(502).end()}});
    return;
   }
   if(progressList&&r.statusCode===200&&req.method==='GET'){
    let data='';r.setEncoding('utf8');r.on('data',c=>{data+=c;if(data.length>100000)r.destroy()});
    r.on('error',()=>{if(!res.headersSent)res.writeHead(502).end()});
    r.on('end',()=>{try{const value=JSON.parse(data);res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify({books:{[id]:value}}))}catch{if(!res.headersSent)res.writeHead(502).end()}});
    return;
   }
   res.writeHead(r.statusCode??502,{...r.headers,'cache-control':'private, no-store'});
   r.pipe(res);res.on('close',()=>r.destroy());
  });
  up.setTimeout(15000,()=>up.destroy());up.on('error',()=>{if(!res.headersSent)res.writeHead(502).end();else res.destroy()});if(progressWrite){req.on('aborted',()=>up.destroy());req.pipe(up)}else up.end();
}).listen(4183,host,()=>console.log('lector privado listo'));
