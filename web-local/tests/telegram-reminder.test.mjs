import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildMessage,createState,privateMatch,telegram,tick,when} from '../integrations/telegram-reminder.mjs';
const date=(h,m='00')=>new Date('2026-12-02T'+h+':'+m+':00Z');
test('Lima slots and short catch-up windows',()=>{
 for(const [hour,slot] of [['13','morning'],['18','midday'],['00','evening']])assert.equal(when(date(hour)).slot,slot);
 assert.equal(when(date('13','04')).slot,'morning');
 assert.equal(when(date('13','05')).slot,undefined);
 assert.equal(when(date('00')).date,'2026-12-01');
});
test('only a direct private from/chat match with the fresh code can pair',()=>{
 const message={chat:{type:'private',id:45},from:{id:45,is_bot:false},text:'/start abc'};
 assert.equal(privateMatch({message},'abc'),45);
 assert.equal(privateMatch({message:{...message,chat:{type:'group',id:45}}},'abc'),null);
 assert.equal(privateMatch({message:{...message,from:{id:46,is_bot:false}}},'abc'),null);
 assert.equal(privateMatch({message},'abcd'),null);
});
test('idle until paired, no burst, concurrency dedupe and pause/resume',async()=>{
 const state=createState(':memory:');
 let sent=0;
 const load=async()=>{await Promise.resolve();return 'Resumen'};
 const send=async(c,text)=>{assert.equal(c.chat,45);assert.equal(text,'Resumen');sent++;};
 assert.equal(await tick({state,load,send,now:date('13')}),'inactive');
 state.pair(45,99);
 assert.equal(await tick({state,load,send,now:date('13','28')}),'inactive');
 const outcomes=await Promise.all(Array.from({length:3},()=>tick({state,load,send,now:date('13')})));
 assert.equal(outcomes.filter(i=>i==='enviado').length,1);
 assert.equal(sent,1);
 state.toggle(false);
 assert.equal(await tick({state,load,send,now:date('18')}),'inactive');
 state.toggle(true);
 assert.equal(await tick({state,load,send,now:date('18')}),'enviado');
 assert.equal(sent,2);
 state.close();
});
test('no retry after ambiguous Telegram response',async()=>{
 const state=createState(':memory:');state.pair(45,99);
 let requests=0;
 const api=telegram('FAKE_TOKEN',async(addr,params)=>{
  assert.equal(addr,'https://api.telegram.org/botFAKE_TOKEN/sendMessage');
  assert.equal(params.redirect,'error');
  assert.equal(JSON.parse(params.body).chat_id,45);
  requests++;
  throw Error('transport failure');
 });
 const load=async()=>({text:'aviso'}),send=(c,p)=>api('sendMessage',{chat_id:c.chat,...p});
 assert.equal(await tick({state,load,send,now:date('18')}),'sin confirmar');
 assert.equal(await tick({state,load,send,now:date('18','01')}),'duplicate');
 assert.equal(state.latest().status,'sin confirmar');
 assert.equal(requests,1);state.close();
});
test('different notifications and fallback on an unsummarized chapter',()=>{
 const opts={book:{title:'Agentic Design Patterns'},progress:{percent:18,read:{page:29},history:[{date:'2026-12-02',readingSeconds:725,listeningSeconds:45}]},day:'2026-12-02',chapter:{position:29,current:'Capítulo 1',next:{title:'Enrutamiento'}}};
 assert.match(buildMessage({...opts,slot:'morning'}),/cinco minutos/);
 assert.match(buildMessage({...opts,slot:'midday'}),/12 min de lectura · <1 min de audio/);
 assert.match(buildMessage({...opts,slot:'evening'}),/Próximo capítulo: Enrutamiento/);
 assert.doesNotMatch(buildMessage({...opts,slot:'midday'}),/Enrutamiento/);
 assert.doesNotMatch(buildMessage({...opts,slot:'evening',progress:{percent:null}}),/%/);
});
