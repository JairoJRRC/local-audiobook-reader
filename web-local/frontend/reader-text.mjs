const low=(s)=>s.replace(/[\s\u00a0]+/g,' ').trim();
export function tokenize(md){
 const parts=[];let buffer=[],kind='p',inCode=false;
 const append=(k,t)=>{if(!t.trim())return;const pieces=[];let start=0;
  if(k==='p'||k==='li'){const matches=t.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>\]]+)/g);for(const m of matches){const i=m.index;if(i>start)pieces.push({text:t.slice(start,i)});pieces.push({text:m[1]||m[3],url:m[2]||m[3]});start=i+m[0].length}}
  if(start<t.length)pieces.push({text:t.slice(start)});parts.push({kind:k,text:t,pieces: pieces.flatMap(x=>x.url?[x]:x.text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g).filter(Boolean).map((value)=>value.startsWith('**')&&value.endsWith('**')?{text:value.slice(2,-2),style:'b'}:value.startsWith('*')&&value.endsWith('*')?{text:value.slice(1,-1),style:'i'}:value.startsWith('`')&&value.endsWith('`')?{text:value.slice(1,-1),style:'code'}:{text:value}))});
 };
 const flush=()=>{if(buffer.length)append(kind,kind==='code'?buffer.join('\n'):low(buffer.join(' ')));buffer=[];kind='p'};
 for(const raw of md.split('\n')){
  const t=raw.trim();if(t.startsWith('```')){flush();inCode=!inCode;kind=inCode?'code':'p';continue}
  if(inCode){buffer.push(raw);continue}if(!t){flush();continue}
  if(t==='[FIGURA]'){flush();append('figure',t);continue}
  if(/^#{1,5}\s/.test(t)){flush();append('heading',t.replace(/^#+\s+/,''));continue}
  if(/^[-*•]\s|^\d+\.\s/.test(t)){flush();append('li',t.replace(/^[-*•]\s+/,''));continue}
  buffer.push(t);
 }
 flush();return parts;
}
