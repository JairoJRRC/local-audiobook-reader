import {readFileSync} from 'node:fs';
import {tokenize} from '../../frontend/reader-text.mjs';
const d=JSON.parse(readFileSync(process.argv[2],'utf8'));
const blocks=tokenize(d.markdown).map((x,index)=>{
 const text=x.kind==='figure'?'Consulta la figura en la lectura.':x.kind==='code'?'El ejemplo de código está disponible en la lectura.':x.pieces.filter(p=>!p.url||p.text!==p.url).map(p=>p.text).join('').replace(/https?:\/\/\S+/g,'').trim();
 return {index,text};
}).filter(x=>x.text);
process.stdout.write(JSON.stringify(blocks));
