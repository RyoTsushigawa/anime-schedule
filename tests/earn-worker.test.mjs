import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
// Börse-Taler from the daily quiz and Season Preview votes: only from now on, once each
const origin='https://ryotsushigawa.github.io';
const privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'});
function kv(){
 const data=new Map();
 return {data,get:async k=>data.has(k)?data.get(k):null,put:async (k,v)=>{data.set(k,v);},delete:async k=>{data.delete(k);},
  list:async ({prefix})=>({keys:[...data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})};
}
// 25 Nov 2026: Herbst 2026 is trading (Winter 2027 opens on 18 Dec)
const env=(now='2026-11-25T15:00:00Z')=>({SITE_ORIGIN:origin,AWARDS:kv(),SHEET_ID:'s',TEST_NOW:String(Date.parse(now)),
 GOOGLE_SERVICE_ACCOUNT_EMAIL:'x@y.iam.gserviceaccount.com',GOOGLE_PRIVATE_KEY:privateKey});
const call=async (e,path,body,pin=true)=>{
 const res=await worker.fetch(new Request('https://votes.test'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(pin&&{'X-Person-Pin':'1234'})},body:JSON.stringify(body)}),e);
 return {status:res.status,body:await res.json()};
};
const cash=(e,person,season='Herbst 2026')=>JSON.parse(e.AWARDS.data.get('stock:'+season+':'+person)||'null')?.cash;
// a Sheet with many shows; cells start as given
async function withSheet(cells,run,tab='Winter 2027'){
 const real=globalThis.fetch,rows=[['Anime Titel','Uhrzeit','Rei','MaRyo'],...Object.keys(cells).map(t=>[t,'',cells[t],'Default'])];
 globalThis.fetch=async (url,o={})=>{
  const u=decodeURIComponent(String(url));
  if(u.includes('oauth2.googleapis.com/token'))return new Response(JSON.stringify({access_token:'t'}));
  if(u.includes('fields=sheets'))return new Response(JSON.stringify({sheets:[{properties:{sheetId:17,title:tab}}]}));
  if(u.includes('A1:AZ2000'))return new Response(JSON.stringify({values:rows}));
  const m=u.match(/!([A-Z]+)(\d+)/);
  if(m&&u.includes('/values/')){const col=m[1].charCodeAt(0)-65,row=rows[Number(m[2])-1];
   if(o.method==='PUT'){row[col]=JSON.parse(o.body).values[0][0];return new Response(JSON.stringify({updatedCells:1}));}
   return new Response(JSON.stringify({values:[[row[col]]]}));}
  return real(url,o);
 };
 try{await run();}finally{globalThis.fetch=real;}
}
const vote=(e,title,choice,person='Rei')=>call(e,'/vote',{gid:'17',title,person,choice},false);

test('a vote pays 3 Taler for each of your filled-in shows not paid yet (earlier votes too); a change or a reset pays nothing',async()=>{
 const e=env();
 await withSheet({A:'Default',B:'Ja',amount:'5'},async()=>{
  assert.equal((await vote(e,'A','Ja')).body.earned,6,'A now, B from before');
  assert.equal(cash(e,'Rei'),1006);
  assert.equal((await vote(e,'A','Nein')).body.earned,undefined,'change');
  await vote(e,'A','Default');
  assert.equal((await vote(e,'A','Ja')).body.earned,undefined,'reset and again');
  assert.equal(cash(e,'Rei'),1006);
 });
});

test('opening the preview pays for votes cast before, once',async()=>{
 const e=env();
 await withSheet({A:'Ja',B:'Nein',C:'Default'},async()=>{
  assert.equal((await call(e,'/vote/earn',{gid:'17',person:'Rei'},false)).body.earned,6);
  assert.equal((await call(e,'/vote/earn',{gid:'17',person:'Rei'},false)).body.earned,0);
  assert.equal(cash(e,'Rei'),1006);
 });
});

test('an old preview (season started more than four weeks ago) pays nothing',async()=>{
 const e=env();
 await withSheet({A:'Ja'},async()=>{
  assert.equal((await call(e,'/vote/earn',{gid:'17',person:'Rei'},false)).body.earned,0);
 },'Herbst 2026');
});

test('MaRyo\'s column pays both of its people',async()=>{
 const e=env();
 await withSheet({A:'Default'},async()=>{
  assert.equal((await vote(e,'A','Ja','MaRyo')).body.earned,6);
  assert.equal(cash(e,'Ryo'),1003);assert.equal(cash(e,'Marvin'),1003);
 });
});

test('a whole preview in one sitting pays in full (each show once), at most 100 shows (300 Taler)',async()=>{
 const titles=Object.fromEntries(Array.from({length:105},(_,i)=>['S'+i,'Default']));
 const e=env();
 await withSheet(titles,async()=>{
  for(let i=0;i<60;i++)await vote(e,'S'+i,'Ja');
  assert.equal(cash(e,'Rei'),1180);
  for(let i=60;i<105;i++)await vote(e,'S'+i,'Ja');
  assert.equal(cash(e,'Rei'),1300);
 });
});

test('the quiz: today only, once a day, with the daily reward tiers, with the person confirmed',async()=>{
 const e=env();
 assert.equal((await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-24',score:5})).status,409);
 assert.equal((await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:9})).status,400);
 assert.equal((await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:4},false)).status,401);
 const r=await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:4});
 assert.equal(r.body.earned,12);assert.equal(cash(e,'Rei'),1012);
 assert.equal((await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:5})).status,409,'once a day');
});

test('the newest trading season gets it (Winter 2027 from 18 Dec)',async()=>{
 const e=env('2026-12-20T15:00:00Z');
 await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-12-20',score:3});
 assert.equal(cash(e,'Rei','Winter 2027'),1012);
});

test('Münzwurf: each ending of the season pays once per season, not daily', async () => {
 const e = env(), ledger = bindLedger(e);
 const award = (ending, day='2026-11-25') => call(e, '/stocks/earn/coin', {person:'Rei', day, ending});
 assert.equal((await award('isekai')).body.earned,10);
 assert.equal((await award('isekai')).status,409);
 assert.equal((await award('heads')).body.earned,35);
 assert.equal((await award('festival')).body.earned,15, 'the autumn ending counts in November');
 assert.equal((await award('kotatsu')).status,400, 'a winter ending does not count in November');
 assert.equal((await award('nope')).status,400);
 const wallet = JSON.parse(ledger.records.get('stock:Herbst 2026:Rei'));
 assert.deepEqual(wallet.payouts.map(p=>[p.kind,p.ending,p.amount]),[['coin','isekai',10],['coin','heads',35],['coin','festival',15]]);
});

test('daily game rewards match difficulty and score, including synopsis, with separate receipts', async () => {
 const e = env(), ledger = bindLedger(e);
 const base = {person:'Rei', day:'2026-11-25'};
 const award = (kind, result) => call(e, '/stocks/earn/'+kind, {...base,...result});
 assert.equal((await award('quiz',{score:5})).body.earned,25);
 assert.equal((await award('cover',{score:3})).body.earned,12);
 assert.equal((await award('cover',{score:5})).status,409);
 for (const bad of [{mode:'endless',level:'extreme',won:true},{mode:'daily',level:'hard',won:false},{mode:'daily',level:'__proto__',won:true}])
  assert.equal((await award('wordle',bad)).status,400);
 for (const [level,earned] of [['normal',10],['hard',20],['extreme',35]]) {
  const result = {mode:'daily',level,won:true};
  assert.equal((await award('wordle',result)).body.earned,earned);
  assert.equal((await award('wordle',result)).status,409);
 }
 assert.equal((await award('synopsis',{solved:false,tries:3})).status,400);
 assert.equal((await award('synopsis',{solved:true,tries:0})).status,400);
 assert.equal((await award('synopsis',{solved:true,tries:1})).body.earned,20);
 assert.equal((await award('synopsis',{solved:true,tries:2})).status,409);
 assert.equal((await award('unknown',{score:5})).status,404);
 const wallet = JSON.parse(ledger.records.get('stock:Herbst 2026:Rei'));
 assert.equal(wallet.cash,1000+25+12+10+20+35+20);
 assert.deepEqual(wallet.payouts.map(p=>[p.kind,p.amount]),[['quiz',25],['cover',12],['wordle',10],['wordle',20],['wordle',35],['synopsis',20]]);
});

test('a failed wallet write leaves the quiz retryable and credits it once',async()=>{
 const e=env(), put=e.AWARDS.put;
 const claim=()=>call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:3});
 e.AWARDS.put=async(key,value)=>{if(key.startsWith('stock:'))throw Error('wallet unavailable');return put(key,value);};
 assert.equal((await claim()).status,500);
 assert.equal(cash(e,'Rei'),undefined);
 e.AWARDS.put=put;
 assert.equal((await claim()).body.earned,12);
 assert.equal((await claim()).status,409);
 assert.equal(cash(e,'Rei'),1012);
});

test('a day\'s votes are one history entry',async()=>{
 const e=env();
 await withSheet({A:'Default',B:'Default',C:'Default'},async()=>{
  for(const t of ['A','B','C'])await vote(e,t,'Ja');
  const payouts=JSON.parse(e.AWARDS.data.get('stock:Herbst 2026:Rei')).payouts;
  assert.deepEqual(payouts,[{day:'2026-11-25',kind:'vote',amount:9,count:3}]);
 });
});

import {bindLedger} from './wallet-ledger-stub.mjs';

test('both halves of MaRyo get the vote reward once after a failed commit',async()=>{
 const e=env(),ledger=bindLedger(e);
 await withSheet({A:'Default'},async()=>{
  ledger.failNext=true;
  const saved=await vote(e,'A','Ja','MaRyo');
  assert.equal(saved.status,200);
  assert.equal(saved.body.earned,undefined);
  assert.equal(ledger.records.size,0);
  const claim=()=>call(e,'/vote/earn',{gid:'17',person:'MaRyo'},false);
  assert.equal((await claim()).body.earned,6);
  assert.equal((await claim()).body.earned,0);
  for(const person of ['Marvin','Ryo'])assert.equal(JSON.parse(ledger.records.get('stock:Herbst 2026:'+person)).cash,1003);
 });
});

test('resetting a wallet does not reopen a paid quiz claim',async()=>{
 for(const priorWallet of ['new','ledger']){
  const e={...env(),BOERSE_RESET_KEY:'reset-fixture'},ledger=bindLedger(e);
  const claim=()=>call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:3});
  if(priorWallet==='new')assert.equal((await claim()).status,200);
  else ledger.records.set('stock:Herbst 2026:Rei',JSON.stringify({person:'Rei',cash:1012,lastQuizDay:'2026-11-25'}));
  const reset=await worker.fetch(new Request('https://votes.test/stocks/reset',{method:'POST',
   headers:{Origin:origin,'Content-Type':'application/json','X-Borse-Reset-Key':'reset-fixture'},body:JSON.stringify({season:'Herbst 2026'})}),e);
  assert.equal(reset.status,200);
  assert.equal((await claim()).status,409);
  assert.equal(ledger.records.has('stock:Herbst 2026:Rei'),false);
 }
});

test('Troddl review pays 25 Taler once per show and never duplicates on edits or delete+repost',async()=>{
 const e=env();
 assert.equal((await call(e,'/troddl/pen',{person:'Rei',pen:'Kritiker Rei'})).status,200);
 const longText='Eine wunderbare Reise durch Zeit und Erinnerung mit herausragender Musik, ruhigem Tempo und liebevoll gezeichneten Figuren. '.repeat(3);
 const review={person:'Rei',mediaId:12345,title:'Frieren',season:'Herbst 2026',score:90,text:longText};
 const first=await call(e,'/troddl/review',review);
 assert.equal(first.status,200);
 assert.equal(first.body.earned,25);
 assert.equal(cash(e,'Rei'),1025);
 const edited=await call(e,'/troddl/review',{...review,score:92});
 assert.equal(edited.body.earned,undefined);
 assert.equal(cash(e,'Rei'),1025);
 await call(e,'/troddl/review/delete',{person:'Rei',mediaId:12345});
 const repost=await call(e,'/troddl/review',review);
 assert.equal(repost.body.earned,undefined);
 assert.equal(cash(e,'Rei'),1025);
});

test('Season Club pays 30 Taler for Prediction Jar and 30 Taler for the first saved Draft list, once per season',async()=>{
 const e={...env('2026-12-02T15:00:00Z'),SITE_URL:'https://club-earn.test/'};
 const real=globalThis.fetch;
 const catalog={seasons:{'winter-2027':[101,102,103,104].map(id=>({english:'Show '+id,premiere:Date.parse('2026-12-30T15:00:00Z')/1000,precision:4,romaji:'Show '+id,cover:`https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx${id}-x.jpg`}))}};
 globalThis.fetch=async (u,o)=>{
  if(String(u).endsWith('seasons.json'))return new Response(JSON.stringify(catalog));
  if(String(u).endsWith('season-sequels.json'))return new Response(JSON.stringify({seasons:{}}));
  return real(u,o);
 };
 try{
  const jar=await call(e,'/club',{kind:'jar',season:'Winter 2027',person:'Rei',picks:{favorite:101,surprise:102,disappointment:103,underdog:104}});
  assert.equal(jar.status,200);
  assert.equal(jar.body.earned,30);
  assert.equal(cash(e,'Rei'),1030);
  const jarAgain=await call(e,'/club',{kind:'jar',season:'Winter 2027',person:'Rei',picks:{favorite:102,surprise:101,disappointment:103,underdog:104}});
  assert.equal(jarAgain.body.earned,undefined);
  const empty=await call(e,'/club',{kind:'draft',season:'Winter 2027',person:'Rei',list:[]});
  assert.equal(empty.status,200);
  assert.equal(empty.body.earned,undefined,'an empty list earns nothing');
  const full=await call(e,'/club',{kind:'draft',season:'Winter 2027',person:'Rei',list:[101,102]});
  assert.equal(full.status,200);
  assert.equal(full.body.earned,30);
  assert.equal(cash(e,'Rei'),1060);
  const fullAgain=await call(e,'/club',{kind:'draft',season:'Winter 2027',person:'Rei',list:[103,104],take:0});
  assert.equal(fullAgain.body.earned,undefined);
  assert.equal(cash(e,'Rei'),1060);
 }finally{globalThis.fetch=real;}
});


test('the daily timer credits the owner the best result of every game once; the public can\'t call it',async()=>{
 const e=env();
 await worker.scheduled({},e);
 assert.equal(cash(e,'Ryo'),1135,'quiz 25 + cover 25 + synopsis 20 + Wordle 10/20/35');
 await worker.scheduled({},e);
 assert.equal(cash(e,'Ryo'),1135,'once a day');
 const f=env();
 assert.equal((await call(f,'/stocks/earn/cover',{person:'Ryo',day:'2026-11-25',score:3})).status,403,'Ryo has an account: no PIN');
 assert.equal((await worker.fetch(new Request('https://votes.test/internal/owner-games',{method:'POST',headers:{Origin:origin}}),f)).status,404);
 assert.equal(cash(f,'Ryo'),undefined);
});

test('an answered advent door pays 10 Taler once; answers from before are paid by the daily timer, once',async()=>{
 const e={...env('2026-12-07T15:00:00Z'),GROUP_ACCESS_CODE:'test-group-code-123456'};
 const save=async (door,text)=>{const res=await worker.fetch(new Request('https://votes.test/advent/answers',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Group-Code':'test-group-code-123456','X-Person-Pin':'1234'},body:JSON.stringify({year:2026,door,person:'Rei',text})}),e);return {status:res.status,body:await res.json()};};
 const first=await save(3,'Meine Antwort');
 assert.equal(first.status,200);assert.equal(first.body.earned,10);assert.equal(cash(e,'Rei'),1010);
 assert.equal((await save(3,'Geändert')).body.earned,undefined);assert.equal(cash(e,'Rei'),1010,'an edit pays nothing');
 assert.equal((await save(0,'Probe')).body.earned,undefined,'the sample door pays nothing');
 // answers saved before doors paid: door 1 by Terra, door 2 by Rei
 for(const [door,person] of [[1,'Terra'],[2,'Rei']])e.AWARDS.data.set(`advent:2026:${door}:${person}`,JSON.stringify({person,text:'alt',updatedAt:'2026-12-02T10:00:00Z'}));
 await worker.scheduled({},e);
 assert.equal(cash(e,'Terra'),1010);assert.equal(cash(e,'Rei'),1020);
 await worker.scheduled({},e);
 assert.equal(cash(e,'Terra'),1010);assert.equal(cash(e,'Rei'),1020,'once');
});
