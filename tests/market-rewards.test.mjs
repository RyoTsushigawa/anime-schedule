import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import {bindLedger} from './wallet-ledger-stub.mjs';
import './votes-identity-stub.mjs';

const origin='https://ryotsushigawa.github.io';
const season='Herbst 2026',day='2026-11-25',person='Rei';
const key='market:'+season+':'+person;
const legacyKey='stock:'+season+':'+person;
const env=()=>({SITE_ORIGIN:origin,TEST_NOW:String(Date.parse(day+'T15:00:00Z')),
 AWARDS:{get:async()=>null,put:async()=>{},list:async()=>({keys:[],list_complete:true})}});
const request=async(e,path,body)=>{
 const response=await worker.fetch(new Request('https://votes.test'+path,{method:body?'POST':'GET',
  headers:{Origin:origin,'Content-Type':'application/json','X-Person':person,'X-Person-Pin':'1234'},
  ...(body&&{body:JSON.stringify(body)})}),e);
 return {status:response.status,body:await response.json()};
};

test('daily games credit the stock-only account and a stock purchase uses that balance',async()=>{
 const e=env(),ledger=bindLedger(e),real=globalThis.fetch;
 globalThis.fetch=async (u,o)=>{
  if(String(u).includes('boerse-prices.json'))return new Response(JSON.stringify({seasons:{[season]:{days:[day],shows:{A:{closes:[50]}}}}}));
  return real(u,o);
 };
 try{
  const result={person,day,score:5};
  const cover=await request(e,'/stocks/earn/cover',result);
  assert.equal(cover.status,200,JSON.stringify(cover.body));
  assert.equal(cover.body.earned,25);
  assert.equal((await request(e,'/stocks/earn/cover',result)).status,409);
  assert.equal((await request(e,'/stocks/earn/quiz',result)).body.earned,25);
  assert.equal((await request(e,'/stocks/earn/duel',{person,day,score:10})).body.earned,25);
  assert.equal((await request(e,'/stocks/earn/synopsis',{person,day,solved:true,tries:1})).body.earned,20);
  for(const [level,earned] of [['normal',10],['hard',20],['extreme',35]]) {
   const r=await request(e,'/stocks/earn/wordle',{person,day,mode:'daily',won:true,level});
   assert.equal(r.body.earned,earned,JSON.stringify(r.body));
  }
  assert.equal(JSON.parse(ledger.records.get(key)).cash,1160);
  assert.equal(ledger.records.has(legacyKey),false,'game rewards must not create a shared account');
  const trade=await request(e,'/stocks/trade',{person,season,title:'A',qty:21});
  assert.equal(trade.status,200,JSON.stringify(trade.body));
  assert.equal(trade.body.account.cash,109);
  assert.equal(trade.body.account.holdings.A,21);
  const account=await request(e,'/stocks?season='+encodeURIComponent(season)+'&person='+person);
  assert.equal(account.body.account.cash,109);
 }finally{globalThis.fetch=real;}
});

test('migration preserves existing stock holdings, cash and reward history exactly once',async()=>{
 const e=env(),ledger=bindLedger(e);
 const old={person,cash:430,pending:[{amount:50,on:'2026-11-26'}],holdings:{A:3},trades:[],lastQuizDay:day,earned:12,payouts:[{kind:'quiz',amount:12,day}]};
 ledger.records.set(legacyKey,JSON.stringify(old));
 const claim=()=>request(e,'/stocks/earn/cover',{person,day,score:5});
 assert.equal((await claim()).body.earned,25);
 const account=JSON.parse(ledger.records.get(key));
 assert.equal(account.cash,455);
 assert.deepEqual(account.holdings,old.holdings);
 assert.deepEqual(account.pending,old.pending);
 assert.equal(ledger.records.has(legacyKey),false,'nothing left in the old record');
 assert.equal(ledger.records.get('market-legacy:'+season+':'+person),JSON.stringify(old));
 assert.equal((await claim()).status,409);
 assert.equal((await request(e,'/stocks/earn/quiz',{person,day,score:5})).status,409);
 assert.equal(JSON.parse(ledger.records.get(key)).cash,455);
});

test('with member access enabled, the chosen PIN identity can receive its daily reward',async()=>{
 const e={...env(),GROUP_ACCESS_CODE:'test-code-long-enough'},ledger=bindLedger(e);
 const response=await worker.fetch(new Request('https://votes.test/stocks/earn/quiz',{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json','X-Person':'Matthias','X-Person-Pin':'1234'},
  body:JSON.stringify({person:'Matthias',day,score:5})}),e);
 assert.equal(response.status,200,await response.clone().text());
 assert.equal(JSON.parse(ledger.records.get('market:'+season+':Matthias')).cash,1025);
});

test('the 18/19 December one-time catch-up pays every roster member up to 320 stock Taler, net of earlier earnings',async()=>{
 const e={...env(),DAILY_GAME_REPAIR:'2026-12-18/19',TEST_NOW:String(Date.parse('2026-12-19T15:00:00Z'))},ledger=bindLedger(e);
 const winter='Winter 2027',autumn='Herbst 2026',key='market:'+autumn+':Rei';
 ledger.records.set('stock:'+winter+':Rei',JSON.stringify({person:'Rei',cash:1037,earned:37,holdings:{},pending:[],trades:[],payouts:[
  {day:'2026-12-18',kind:'quiz',amount:25},{day:'2026-12-19',kind:'cover',amount:12}
 ]}));
 const requestToday=()=>request(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-12-19',score:5});
 assert.equal((await requestToday()).status,409,'the scheduled make-good already covers today');
 const wallet=JSON.parse(ledger.records.get(key));
 assert.equal(wallet.cash,1320);
 assert.deepEqual(wallet.payouts.filter(p=>p.kind==='game_compensation').map(p=>p.amount),[135,148]);
 for(const name of ['Ryo','Marvin','Marius','Belly','Maria','Terra','Blue','Quecks','Ceddl','Matthias','Sophie'])
  assert.equal(JSON.parse(ledger.records.get('market:'+autumn+':'+name)).cash,1320,name);
 assert.equal(ledger.records.has('stock:'+winter+':Rei'),false);
 assert.equal(JSON.parse(ledger.records.get('market:'+winter+':Rei')).cash,1000);
 assert.equal((await requestToday()).status,409);
 assert.equal(JSON.parse(ledger.records.get(key)).cash,1320,'no duplicate catch-up');
});

test('previously credited December rewards move from Winter to Herbst; unpaid Advent answers are backfilled once',async()=>{
 const e={...env(),DAILY_GAME_REPAIR:'2026-12-18/19',TEST_NOW:String(Date.parse('2026-12-19T15:00:00Z'))},ledger=bindLedger(e);
 const autumn='market:Herbst 2026:Rei',winter='market:Winter 2027:Rei';
 ledger.records.set('market-migration:v1','1');
 ledger.records.set('market-migration:daily-repair-2026-12-18-19','1');
 ledger.records.set('quiz-last:Rei','2026-12-19');
 ledger.records.set(autumn,JSON.stringify({person,cash:650,earned:100,holdings:{A:3},pending:[],payouts:[{day:'2026-12-17',kind:'quiz',amount:25}]}));
 ledger.records.set(winter,JSON.stringify({person,cash:1330,earned:330,holdings:{},pending:[],payouts:[
  {day:'2026-12-18',kind:'game_compensation',amount:160},
  {day:'2026-12-19',kind:'game_compensation',amount:160},
  {day:'2026-12-18',kind:'advent',door:18,amount:10}
 ]}));
 ledger.records.set('advent:2026:18:Rei',JSON.stringify({person,text:'Antwort',paid:'2026-12-18'}));
 ledger.records.set('advent:2026:19:Rei',JSON.stringify({person,text:'Antwort heute'}));
 const claim=()=>request(e,'/stocks/earn/quiz',{person,day:'2026-12-19',score:5});
 assert.equal((await claim()).status,409);
 const a=JSON.parse(ledger.records.get(autumn)),w=JSON.parse(ledger.records.get(winter));
 assert.equal(a.cash,990,'320 compensation plus 10 earlier Advent plus 10 newly backfilled Advent');
 assert.equal(a.earned,440);
 assert.deepEqual(a.holdings,{A:3});
 assert.equal(w.cash,1000);
 assert.equal(w.earned,0);
 assert.deepEqual(w.payouts,[]);
 assert.equal(JSON.parse(ledger.records.get('advent:2026:19:Rei')).paid,'2026-12-19');
 assert.equal((await claim()).status,409);
 assert.equal(JSON.parse(ledger.records.get(autumn)).cash,990);
});

test('moving an earlier reward does not debit stocks or spend more than the Winter cash available',async()=>{
 const e={...env(),DAILY_GAME_REPAIR:'2026-12-18/19',TEST_NOW:String(Date.parse('2026-12-19T15:00:00Z'))},ledger=bindLedger(e);
 const autumn='market:Herbst 2026:Rei',winter='market:Winter 2027:Rei';
 ledger.records.set('market-migration:v1','1');
 ledger.records.set('market-migration:daily-repair-2026-12-18-19','1');
 ledger.records.set('quiz-last:Rei','2026-12-19');
 ledger.records.set(winter,JSON.stringify({person,cash:50,earned:160,holdings:{A:9},pending:[],payouts:[{day:'2026-12-18',kind:'game_compensation',amount:160}]}));
 await request(e,'/stocks/earn/quiz',{person,day:'2026-12-19',score:5});
 const a=JSON.parse(ledger.records.get(autumn)),w=JSON.parse(ledger.records.get(winter));
 assert.equal(a.cash,1050);
 assert.equal(w.cash,0);
 assert.equal(w.earned,110);
 assert.deepEqual(w.holdings,{A:9});
 assert.equal(w.payouts[0].amount,110);
});

test('a newly answered Advent door during the early trading window pays into Herbst',async()=>{
 const e={...env(),TEST_NOW:String(Date.parse('2026-12-19T15:00:00Z'))},ledger=bindLedger(e);
 const result=await request(e,'/advent/answers',{person,year:2026,door:19,text:'Antwort'});
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(result.body.earned,10);
 assert.equal(JSON.parse(ledger.records.get('market:Herbst 2026:Rei')).cash,1010);
 assert.equal(ledger.records.has('market:Winter 2027:Rei'),false);
});
