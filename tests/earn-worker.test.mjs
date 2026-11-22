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

test('a vote pays 1 Taler for each of your filled-in shows not paid yet (earlier votes too); a change or a reset pays nothing',async()=>{
 const e=env();
 await withSheet({A:'Default',B:'Ja',amount:'5'},async()=>{
  assert.equal((await vote(e,'A','Ja')).body.earned,2,'A now, B from before');
  assert.equal(cash(e,'Rei'),1002);
  assert.equal((await vote(e,'A','Nein')).body.earned,undefined,'change');
  await vote(e,'A','Default');
  assert.equal((await vote(e,'A','Ja')).body.earned,undefined,'reset and again');
  assert.equal(cash(e,'Rei'),1002);
 });
});

test('opening the preview pays for votes cast before, once',async()=>{
 const e=env();
 await withSheet({A:'Ja',B:'Nein',C:'Default'},async()=>{
  assert.equal((await call(e,'/vote/earn',{gid:'17',person:'Rei'},false)).body.earned,2);
  assert.equal((await call(e,'/vote/earn',{gid:'17',person:'Rei'},false)).body.earned,0);
  assert.equal(cash(e,'Rei'),1002);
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
  assert.equal((await vote(e,'A','Ja','MaRyo')).body.earned,2);
  assert.equal(cash(e,'Ryo'),1001);assert.equal(cash(e,'Marvin'),1001);
 });
});

test('a whole preview in one sitting pays in full (each show once), at most 100',async()=>{
 const titles=Object.fromEntries(Array.from({length:105},(_,i)=>['S'+i,'Default']));
 const e=env();
 await withSheet(titles,async()=>{
  for(let i=0;i<60;i++)await vote(e,'S'+i,'Ja');
  assert.equal(cash(e,'Rei'),1060);
  for(let i=60;i<105;i++)await vote(e,'S'+i,'Ja');
  assert.equal(cash(e,'Rei'),1100);
 });
});

test('the quiz: today only, once a day, with the daily reward tiers, with the person confirmed',async()=>{
 const e=env();
 assert.equal((await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-24',score:5})).status,409);
 assert.equal((await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:9})).status,400);
 assert.equal((await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:4},false)).status,401);
 const r=await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:4});
 assert.equal(r.body.earned,1);assert.equal(cash(e,'Rei'),1001);
 assert.equal((await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:5})).status,409,'once a day');
});

test('the newest trading season gets it (Winter 2027 from 18 Dec)',async()=>{
 const e=env('2026-12-20T15:00:00Z');
 await call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-12-20',score:3});
 assert.equal(cash(e,'Rei','Winter 2027'),1001);
});

test('daily game rewards match difficulty and score, with separate receipts for each game', async () => {
 const e = env(), ledger = bindLedger(e);
 const base = {person:'Rei', day:'2026-11-25'};
 const award = (kind, result) => call(e, '/stocks/earn/'+kind, {...base,...result});
 assert.equal((await award('quiz',{score:5})).body.earned,2);
 assert.equal((await award('cover',{score:3})).body.earned,1);
 assert.equal((await award('cover',{score:5})).status,409);
 for (const bad of [{mode:'endless',level:'extreme',won:true},{mode:'daily',level:'hard',won:false},{mode:'daily',level:'__proto__',won:true}])
  assert.equal((await award('wordle',bad)).status,400);
 for (const [level,earned] of [['normal',0],['hard',1],['extreme',2]]) {
  const result = {mode:'daily',level,won:true};
  assert.equal((await award('wordle',result)).body.earned,earned);
  assert.equal((await award('wordle',result)).status,409);
 }
 assert.equal((await award('synopsis',{score:5})).status,404);
 const wallet = JSON.parse(ledger.records.get('stock:Herbst 2026:Rei'));
 assert.equal(wallet.cash,1006);
 assert.deepEqual(wallet.payouts.map(p=>[p.kind,p.amount]),[['quiz',2],['cover',1],['wordle',1],['wordle',2]]);
});

test('a failed wallet write leaves the quiz retryable and credits it once',async()=>{
 const e=env(), put=e.AWARDS.put;
 const claim=()=>call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:3});
 e.AWARDS.put=async(key,value)=>{if(key.startsWith('stock:'))throw Error('wallet unavailable');return put(key,value);};
 assert.equal((await claim()).status,500);
 assert.equal(cash(e,'Rei'),undefined);
 e.AWARDS.put=put;
 assert.equal((await claim()).body.earned,1);
 assert.equal((await claim()).status,409);
 assert.equal(cash(e,'Rei'),1001);
});

test('a day\'s votes are one history entry',async()=>{
 const e=env();
 await withSheet({A:'Default',B:'Default',C:'Default'},async()=>{
  for(const t of ['A','B','C'])await vote(e,t,'Ja');
  const payouts=JSON.parse(e.AWARDS.data.get('stock:Herbst 2026:Rei')).payouts;
  assert.deepEqual(payouts,[{day:'2026-11-25',kind:'vote',amount:3,count:3}]);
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
  assert.equal((await claim()).body.earned,2);
  assert.equal((await claim()).body.earned,0);
  for(const person of ['Marvin','Ryo'])assert.equal(JSON.parse(ledger.records.get('stock:Herbst 2026:'+person)).cash,1001);
 });
});

test('resetting a wallet does not reopen a paid quiz claim, including legacy wallet receipts',async()=>{
 for(const priorWallet of ['new','ledger','legacy']){
  const e={...env(),BOERSE_RESET_KEY:'reset-fixture'},ledger=bindLedger(e);
  const claim=()=>call(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-11-25',score:3});
  if(priorWallet==='new')assert.equal((await claim()).status,200);
  else (priorWallet==='ledger'?ledger.records:e.AWARDS.data).set('stock:Herbst 2026:Rei',JSON.stringify({person:'Rei',cash:1003,lastQuizDay:'2026-11-25'}));
  const reset=await worker.fetch(new Request('https://votes.test/stocks/reset',{method:'POST',
   headers:{Origin:origin,'Content-Type':'application/json','X-Borse-Reset-Key':'reset-fixture'},body:JSON.stringify({season:'Herbst 2026'})}),e);
  assert.equal(reset.status,200);
  assert.equal((await claim()).status,409);
  assert.equal(ledger.records.has('stock:Herbst 2026:Rei'),false);
 }
});
