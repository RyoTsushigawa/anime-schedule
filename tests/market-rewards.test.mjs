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
 assert.equal(JSON.parse(ledger.records.get(legacyKey)).cash,0);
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
 const winter='Winter 2027',key='market:'+winter+':Rei';
 ledger.records.set('stock:'+winter+':Rei',JSON.stringify({person:'Rei',cash:1037,earned:37,holdings:{},pending:[],trades:[],payouts:[
  {day:'2026-12-18',kind:'quiz',amount:25},{day:'2026-12-19',kind:'cover',amount:12}
 ]}));
 const requestToday=()=>request(e,'/stocks/earn/quiz',{person:'Rei',day:'2026-12-19',score:5});
 assert.equal((await requestToday()).status,409,'the scheduled make-good already covers today');
 const wallet=JSON.parse(ledger.records.get(key));
 assert.equal(wallet.cash,1320);
 assert.deepEqual(wallet.payouts.filter(p=>p.kind==='game_compensation').map(p=>p.amount),[135,148]);
 for(const name of ['Ryo','Marvin','Marius','Belly','Maria','Terra','Blue','Quecks','Ceddl','Matthias','Sophie'])
  assert.equal(JSON.parse(ledger.records.get('market:'+winter+':'+name)).cash,1320,name);
 assert.equal(JSON.parse(ledger.records.get('stock:'+winter+':Rei')).cash,0);
 assert.equal((await requestToday()).status,409);
 assert.equal(JSON.parse(ledger.records.get(key)).cash,1320,'no duplicate catch-up');
});
