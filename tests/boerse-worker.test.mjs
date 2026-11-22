import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
// Anime-Börse in the votes helper: trading at the day's close, fees, T+1, short sales, circuit breaker
const origin='https://ryotsushigawa.github.io';
function kv(){
 const data=new Map();
 return {data,get:async key=>data.has(key)?data.get(key):null,put:async (key,value)=>{data.set(key,value);},delete:async key=>{data.delete(key);},
  list:async ({prefix})=>({keys:[...data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})};
}
let n=0;
// a fresh "site" per test, with its own boerse-prices.json
function site(shows){
 const url='https://site'+(++n)+'.test/';
 const file={seasons:{'Winter 2027':{days:['2027-01-04'],shows}}};
 const real=globalThis.fetch;
 globalThis.fetch=async (u,init)=>String(u).startsWith(url+'boerse-prices.json')?new Response(JSON.stringify(file)):real(u,init);
 return {url,file};
}
const at=iso=>String(Date.parse(iso));
const env=(url,now='2027-01-04T15:00:00Z',store=kv())=>({SITE_ORIGIN:origin,AWARDS:store,SITE_URL:url,TEST_NOW:at(now)});
const call=async (e,path,body)=>{
 const res=await worker.fetch(new Request('https://votes.test'+path,{method:body?'POST':'GET',headers:{Origin:origin,'X-Person-Pin':'1234',...(body&&{'Content-Type':'application/json'})},...(body&&{body:JSON.stringify(body)})}),e);
 return {status:res.status,body:await res.json()};
};
const season='Winter 2027';
const get=(e,person)=>call(e,'/stocks?season='+encodeURIComponent(season)+(person?'&person='+person:''));

test('the whole season is open: from 14 days before the start until the next season',async()=>{
 const {url}=site({});
 for(const [now,open] of [['2026-12-17T12:00:00Z',false],['2026-12-19T12:00:00Z',true],['2027-03-20T12:00:00Z',true],['2027-04-01T12:00:00Z',false]])
  assert.equal((await get(env(url,now))).body.open,open,now);
});

test('buy at the close plus a fee; a sale pays the next day (T+1); value and ranking',async()=>{
 const {url,file}=site({Frieren:{closes:[100,120]},Dandadan:{closes:[100,80]}});
 const store=kv(),e=env(url,'2027-01-04T15:00:00Z',store);
 let r=await call(e,'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:5});
 assert.equal(r.status,200);
 assert.equal(r.body.account.cash,1000-600-1);
 r=await call(e,'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:-2});
 assert.equal(r.body.account.cash,399,'not yet');
 assert.deepEqual(r.body.account.pending,[{amount:239,on:'2027-01-05'}]);
 // the same day: that money can't buy yet
 assert.equal((await call(e,'/stocks/trade',{season,person:'Rei',title:'Dandadan',qty:5})).status,400);
 file.seasons[season].days.push('2027-01-05');file.seasons[season].shows.Frieren.closes.push(130);
 const next={...e,TEST_NOW:at('2027-01-05T15:00:00Z')};
 const state=(await get(next,'Rei')).body;
 assert.equal(state.account.cash,638);
 assert.deepEqual(state.account.holdings,{Frieren:3});
 assert.equal(state.ranking[0].person,'Rei');
 assert.equal(state.portfolios,undefined,'holdings stay private during the season');
});

test('short sales up to 1000 Taler; circuit breaker halts a show for the day; bad input',async()=>{
 const {url}=site({Frieren:{closes:[100,120]},Dandadan:{closes:[100,90],halted:'2027-01-04'}});
 const e=env(url);
 let r=await call(e,'/stocks/trade',{season,person:'Mia',title:'Frieren',qty:-8});
 assert.equal(r.status,200);
 assert.deepEqual(r.body.account.holdings,{Frieren:-8});
 assert.equal((await call(e,'/stocks/trade',{season,person:'Mia',title:'Frieren',qty:-1})).status,400,'over 1000 Taler short');
 r=await call(e,'/stocks/trade',{season,person:'Mia',title:'Dandadan',qty:1});
 assert.equal(r.status,409);
 assert.match(r.body.error,/Circuit Breaker/);
 for(const body of [{title:'Frieren',qty:0},{title:'Frieren',qty:1.5},{title:'Frieren',qty:51},{title:'Nope',qty:1},{title:'<b>',qty:1}])
  assert.equal((await call(e,'/stocks/trade',{season,person:'Mia',...body})).status,400,JSON.stringify(body));
 assert.equal((await call(env(url,'2027-04-02T12:00:00Z'),'/stocks/trade',{season,person:'Mia',title:'Frieren',qty:1})).status,409,'season over');
});

test('a flow statistics failure does not report a committed trade as failed',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const e=env(url), put=e.AWARDS.put;
 e.AWARDS.put=async(key,value)=>{if(key.startsWith('flow:'))throw Error('flow unavailable');return put(key,value);};
 const trade=await call(e,'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:1});
 assert.equal(trade.status,200);
 assert.equal(trade.body.account.holdings.Frieren,1);
 assert.equal(JSON.parse(e.AWARDS.data.get('stock:'+season+':Rei')).holdings.Frieren,1);
});

test('opening hours: orders from 8 to 24 German time only',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const store=kv();
 let r=await call(env(url,'2027-01-04T23:00:00Z',store),'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:1});
 assert.equal(r.status,409);
 assert.match(r.body.error,/8 bis 24/);
 assert.equal((await call(env(url,'2027-01-04T22:59:59Z',store),'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:1})).status,200);
 assert.equal((await get(env(url,'2027-01-04T22:30:00Z',store))).body.market,true);
 assert.equal((await get(env(url,'2027-01-04T23:00:00Z',store))).body.market,false);
 assert.equal((await call(env(url,'2027-01-04T07:05:00Z',store),'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:1})).status,200);
});

test('after the season everyone sees everyone\'s holdings',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const store=kv();
 await call(env(url,'2027-01-04T15:00:00Z',store),'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:2});
 const state=(await get(env(url,'2027-04-02T12:00:00Z',store))).body;
 assert.deepEqual(state.portfolios.map(p=>[p.person,p.holdings]),[['Rei',{Frieren:2}]]);
});

test('limit orders: placed any time, filled at the first new close that reaches the limit, cancelled, or failed',async()=>{
 const {url,file}=site({Frieren:{closes:[100]},Dandadan:{closes:[100]}});
 file.seasons[season].days=['2027-01-03'];
 const store=kv(),evening=env(url,'2027-01-04T22:30:00Z',store);
 // a late-night limit order can still be placed
 let r=await call(evening,'/stocks/order',{season,person:'Rei',title:'Frieren',qty:3,limit:90});
 assert.equal(r.status,200);
 assert.equal(r.body.account.orders.length,1);
 assert.equal(r.body.account.orders[0].placed,'2027-01-04');
 // a limit the price already meets: just trade
 assert.equal((await call(evening,'/stocks/order',{season,person:'Rei',title:'Frieren',qty:1,limit:120})).status,409);
 assert.equal((await call(evening,'/stocks/order',{season,person:'Rei',title:'Frieren',qty:1,limit:0})).status,400);
 assert.equal((await call(evening,'/stocks/order',{season,person:'Rei',title:'Nope',qty:1,limit:50})).status,400);
 // a sell order for Dandadan at 130 (a short sale), then cancelled
 r=await call(evening,'/stocks/order',{season,person:'Rei',title:'Dandadan',qty:-2,limit:130});
 const id=r.body.account.orders.find(o=>o.title==='Dandadan').id;
 assert.equal((await call(evening,'/stocks/order/cancel',{season,person:'Rei',id})).body.account.orders.length,1);
 assert.equal((await call(evening,'/stocks/order/cancel',{season,person:'Rei',id})).status,404);
 // the 4 Jan close: 95, not low enough; the 5 Jan close: 88, filled at 88
 file.seasons[season].days.push('2027-01-04');file.seasons[season].shows.Frieren.closes.push(95);file.seasons[season].shows.Dandadan.closes.push(100);
 let state=(await get(env(url,'2027-01-05T09:00:00Z',store),'Rei')).body;
 assert.equal(state.account.orders.length,1);
 file.seasons[season].days.push('2027-01-05');file.seasons[season].shows.Frieren.closes.push(88);file.seasons[season].shows.Dandadan.closes.push(100);
 // anyone reading the Börse fills it (the ranking is right for all)
 state=(await get(env(url,'2027-01-06T09:00:00Z',store))).body;
 assert.equal(state.ranking.find(x=>x.person==='Rei').value,1000-1+3*0);
 state=(await get(env(url,'2027-01-06T09:00:00Z',store),'Rei')).body;
 assert.deepEqual(state.account.orders,[]);
 assert.deepEqual(state.account.holdings,{Frieren:3});
 assert.equal(state.account.cash,1000-3*88-1);
 assert.deepEqual(state.account.trades.at(-1),{day:'2027-01-05',title:'Frieren',qty:3,price:88,fee:1,limit:90});
 assert.equal(state.account.orderLog[0].status,'filled');
 // an order that can't be paid fails and says why
 await call(env(url,'2027-01-06T10:00:00Z',store),'/stocks/order',{season,person:'Rei',title:'Dandadan',qty:50,limit:90});
 file.seasons[season].days.push('2027-01-06');file.seasons[season].shows.Frieren.closes.push(88);file.seasons[season].shows.Dandadan.closes.push(80);
 state=(await get(env(url,'2027-01-07T09:00:00Z',store),'Rei')).body;
 assert.equal(state.account.orders.length,0);
 assert.equal(state.account.orderLog.at(-1).status,'failed');
 assert.match(state.account.orderLog.at(-1).reason,/Nicht genug/);
 assert.deepEqual(state.account.holdings,{Frieren:3});
});


test('Sunday dividends are paid once on the shares held at that close; a short pays them', async () => {
  const { url, file } = site({ Frieren: { closes: [100] }, Dandadan: { closes: [100] } });
  file.seasons[season].days = ['2027-01-09'];
  const store = kv();
  await call(env(url, '2027-01-09T10:00:00Z', store), '/stocks/trade', { season, person: 'Rei', title: 'Frieren', qty: 5 });
  await call(env(url, '2027-01-09T10:00:00Z', store), '/stocks/trade', { season, person: 'Rei', title: 'Dandadan', qty: -2 });
  // Sunday 10 Jan: Frieren 120 at 2 %, Dandadan 50 at 1 %
  file.seasons[season].days.push('2027-01-10'); file.seasons[season].shows.Frieren.closes.push(120); file.seasons[season].shows.Dandadan.closes.push(50);
  file.seasons[season].dividends = [{ day: '2027-01-10', rates: { Frieren: 0.02, Dandadan: 0.01 } }];
  let a = (await get(env(url, '2027-01-11T10:00:00Z', store), 'Rei')).body.account;
  const cashAfterTrades = 1000 - 501;
  assert.equal(a.cash, cashAfterTrades + 5 * 120 * 0.02 - 2 * 50 * 0.01 + 199, a.cash);
  assert.deepEqual(a.payouts.map(p => [p.title, p.shares, p.amount]), [['Frieren', 5, 12], ['Dandadan', -2, -1]]);
  // reading again pays nothing twice
  a = (await get(env(url, '2027-01-12T10:00:00Z', store), 'Rei')).body.account;
  assert.equal(a.payouts.length, 2);
});

test('demand: every trade at the current price counts toward the day\'s net shares per show, readable for the close', async () => {
 const {url}=site({Frieren:{closes:[100,120]},Dandadan:{closes:[100,80]}});
 const store=kv(),e=env(url,'2027-01-04T15:00:00Z',store);
 await call(e,'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:5});
 await call(e,'/stocks/trade',{season,person:'Mia',title:'Frieren',qty:3});
 await call(e,'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:-2});
 await call(e,'/stocks/trade',{season,person:'Mia',title:'Dandadan',qty:-4});
 const r=await call(e,'/stocks/flow?season='+encodeURIComponent(season)+'&day=2027-01-04');
 assert.equal(r.status,200);
 assert.deepEqual(r.body.flow,{Frieren:6,Dandadan:-4});
 assert.deepEqual((await call(e,'/stocks/flow?season='+encodeURIComponent(season)+'&day=2027-01-05')).body.flow,{});
 assert.equal((await call(e,'/stocks/flow?season='+encodeURIComponent(season)+'&day=x')).status,400);
});

import {bindLedger} from './wallet-ledger-stub.mjs';

test('simultaneous trades both persist and inherit the existing balance',async()=>{
 const {url}=site({Frieren:{closes:[100]},Dandadan:{closes:[120]}});
 const e=env(url),wallet='stock:'+season+':Rei';
 const trade=title=>call(e,'/stocks/trade',{season,person:'Rei',title,qty:1});
 assert.equal((await trade('Frieren')).status,200);
 const ledger=bindLedger(e);
 const replies=await Promise.all([trade('Frieren'),trade('Dandadan')]);
 assert.deepEqual(replies.map(r=>r.status),[200,200]);
 const result=JSON.parse(ledger.records.get(wallet));
 assert.deepEqual(result.holdings,{Frieren:2,Dandadan:1});
 assert.equal(result.cash,677);
 assert.equal((await get(e,'Rei')).body.account.cash,677);
});

test('a season reset clears old and new wallets and requires the reset key',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const e={...env(url),BOERSE_RESET_KEY:'reset-fixture'};
 const trade=person=>call(e,'/stocks/trade',{season,person,title:'Frieren',qty:1});
 assert.equal((await trade('Mia')).status,200);
 bindLedger(e);
 assert.equal((await trade('Rei')).status,200);
 const reset=key=>worker.fetch(new Request('https://votes.test/stocks/reset',{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json','X-Borse-Reset-Key':key},body:JSON.stringify({season})}),e);
 assert.equal((await reset('bad')).status,403);
 assert.equal((await reset('reset-fixture')).status,200);
 for(const person of ['Mia','Rei'])assert.equal((await get(e,person)).body.account.cash,1000);
 assert.equal((await trade('Mia')).body.account.cash,899);
});
