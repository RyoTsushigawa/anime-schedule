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
const get=(e,person)=>call(e,'/stocks?all=1&season='+encodeURIComponent(season)+(person?'&person='+person:''));

test('the whole season is open: from 14 days before the start until a week after the next season starts',async()=>{
 const {url}=site({});
 for(const [now,open] of [['2026-12-17T12:00:00Z',false],['2026-12-19T12:00:00Z',true],['2027-03-20T12:00:00Z',true],['2027-04-07T12:00:00Z',true],['2027-04-08T12:00:00Z',false]])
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
 // halted: your own shares can still be sold (not short), and that doesn't push the next close
 const store=kv(),h=env(url,'2027-01-04T15:00:00Z',store);
 store.data.set('market:'+season+':Rei',JSON.stringify({person:'Rei',cash:500,holdings:{Dandadan:3},trades:[],payouts:[]}));
 r=await call(h,'/stocks/trade',{season,person:'Rei',title:'Dandadan',qty:-2});
 assert.equal(r.status,200);
 assert.deepEqual(r.body.account.holdings,{Dandadan:1});
 assert.equal((await call(h,'/stocks/trade',{season,person:'Rei',title:'Dandadan',qty:-2})).status,409,'no short sale while halted');
 assert.equal(store.data.has('flow:'+season+':2027-01-04'),false,'no selling pressure from a halted day');
 for(const body of [{title:'Frieren',qty:0},{title:'Frieren',qty:1.5},{title:'Frieren',qty:51},{title:'Nope',qty:1},{title:'<b>',qty:1}])
  assert.equal((await call(e,'/stocks/trade',{season,person:'Mia',...body})).status,400,JSON.stringify(body));
 assert.equal((await call(env(url,'2027-04-09T12:00:00Z'),'/stocks/trade',{season,person:'Mia',title:'Frieren',qty:1})).status,409,'season over');
});

test('shorts risen over 1000 Taler block only more shorting, not buying, covering or selling own shares',async()=>{
 const {url}=site({Frieren:{closes:[100,110]},Dandadan:{closes:[100]}});
 const store=kv(),e=env(url,'2027-01-04T15:00:00Z',store);
 store.data.set('market:'+season+':Mia',JSON.stringify({person:'Mia',cash:900,holdings:{Frieren:-10,Dandadan:2},trades:[],payouts:[]}));
 const go=(title,qty)=>call(e,'/stocks/trade',{season,person:'Mia',title,qty});
 assert.equal((await go('Dandadan',1)).status,200,'buy another show');
 assert.equal((await go('Dandadan',-1)).status,200,'sell own shares');
 assert.equal((await go('Dandadan',-3)).status,400,'no new short');
 assert.equal((await go('Frieren',-1)).status,400,'no bigger short');
 assert.equal((await go('Frieren',1)).status,200,'cover part of the short, still over the limit before it');
 const r=await call(e,'/stocks/sell-all',{season,person:'Mia'});
 assert.equal(r.status,200);
 assert.deepEqual(r.body.account.holdings,{Frieren:-9});
});

test('a flow statistics failure does not report a committed trade as failed',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const e=env(url), put=e.AWARDS.put;
 e.AWARDS.put=async(key,value)=>{if(key.startsWith('flow:'))throw Error('flow unavailable');return put(key,value);};
 const trade=await call(e,'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:1});
 assert.equal(trade.status,200);
 assert.equal(trade.body.account.holdings.Frieren,1);
 assert.equal(JSON.parse(e.AWARDS.data.get('market:'+season+':Rei')).holdings.Frieren,1);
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
 const state=(await get(env(url,'2027-04-09T12:00:00Z',store))).body;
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
 const e=env(url),wallet='market:'+season+':Rei';
 const trade=title=>call(e,'/stocks/trade',{season,person:'Rei',title,qty:1});
 const ledger=bindLedger(e);
 assert.equal((await trade('Frieren')).status,200);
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

// After the migrations an old stock: record is never read or changed by market operations.
test('daily reward credits, stock purchases and settled sale proceeds stay in the market wallet',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const e=env(url),ledger=bindLedger(e),person='Rei';
 const legacyKey='stock:'+season+':'+person,marketKey='market:'+season+':'+person;
 const legacy=JSON.stringify({person,cash:5000,holdings:{},pending:[],trades:[]});
 ledger.records.set('market-migration:v1','1');
 ledger.records.set('market-migration:bets-v2','1');
 ledger.records.set(legacyKey,legacy);
 ledger.records.set(marketKey,JSON.stringify({person,cash:80,pending:[],holdings:{},trades:[],carriedFrom:null}));
 const claim=await call(e,'/stocks/earn/quiz',{person,day:'2027-01-04',score:5});
 assert.equal(claim.status,200);
 assert.equal(claim.body.earned,25);
 assert.equal((await get(e,person)).body.account.cash,105);
 const trade=qty=>call(e,'/stocks/trade',{person,season,title:'Frieren',qty});
 assert.equal((await trade(2)).status,400,'only the market balance may fund a stock purchase');
 const buy=await trade(1);
 assert.equal(buy.status,200);
 assert.equal(buy.body.account.cash,4);
 assert.equal((await trade(-1)).status,200);
 e.TEST_NOW=at('2027-01-05T15:00:00Z');
 const next=await get(e,person);
 assert.equal(next.body.account.cash,103,'sale proceeds settle into the market balance');
 assert.equal(ledger.records.get(legacyKey),legacy,'other balances are unchanged by every market operation');
});

test('season rollover only imports stock-market assets and cash',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const e=env(url,'2027-01-10T15:00:00Z'),ledger=bindLedger(e),person='Rei';
 const prior='Herbst 2026',legacyKey='stock:'+prior+':'+person;
 const legacy=JSON.stringify({person,cash:9000,holdings:{Frieren:100},pending:[],trades:[]});
 ledger.records.set('market-migration:v1','1');
 ledger.records.set('market-migration:bets-v2','1');
 ledger.records.set(legacyKey,legacy);
 ledger.records.set('market:'+prior+':'+person,JSON.stringify({person,cash:200,holdings:{},pending:[],trades:[],
  closed:{day:'2027-01-08',buyback:[],collectibles:[],moved:{},movedValue:0}}));
 const account=(await get(e,person)).body.account;
 assert.equal(account.cash,1200);
 assert.deepEqual(account.holdings,{});
 const claim=await call(e,'/stocks/earn/quiz',{person,day:'2027-01-10',score:5});
 assert.equal(claim.status,200);
 assert.equal((await get(e,person)).body.account.cash,1225);
 assert.equal(ledger.records.get(legacyKey),legacy);
 assert.equal(ledger.records.has('stock:'+season+':'+person),false);
});


test('the ranking goes by trading profit: Taler from games, votes and the Club do not count',async()=>{
 const {url}=site({Frieren:{closes:[100,120]}});
 const store=kv(),e=env(url,'2027-01-04T15:00:00Z',store);
 // Mia traded well; Rei only collected game Taler (one payout from before the counter, one with it)
 store.data.set('market:'+season+':Mia',JSON.stringify({person:'Mia',cash:880,holdings:{Frieren:1},trades:[],payouts:[]}));
 store.data.set('market:'+season+':Rei',JSON.stringify({person:'Rei',cash:1150,holdings:{},trades:[],payouts:[{day:'2027-01-02',kind:'wordle',amount:100},{day:'2027-01-03',kind:'dividend',amount:50}]}));
 const board=(await get(e)).body.ranking;
 assert.deepEqual(board.map(r=>[r.person,r.value,r.earned,r.profit]),[['Rei',1150,100,50],['Mia',1000,0,0]]);
 assert.deepEqual(board.map(r=>[r.person,r.stocks,r.cash]),[['Rei',0,1150],['Mia',120,880]],'shares at the close and the rest');
 assert.equal(board.some(r=>r.holdings),false,'what someone holds stays hidden');
 assert.equal(board.some(r=>'bets' in r),false,'no open bets, no count');
});

test('multi-season: +1000 a season, a 2-cour moves along, Sammlerstücke stay, the rest bought back at −10 %, up to 1000 carried, Tresor',async()=>{
 const {url,file}=site({Frieren:{closes:[100]},Witch:{closes:[120]}});
 file.seasons['Herbst 2026']={days:['2026-12-31'],shows:{Witch:{closes:[120]},Zombie:{closes:[100]},Ramparts:{closes:[90]},Blue:{closes:[50]}}};
 const store=kv();
 // end of Herbst 2026: 600 cash; Witch goes on in Winter (a 2-cour), Ramparts is a Sammlerstück, Blue is not,
 // and 2 Zombie were sold short
 store.data.set('market:Herbst 2026:Rei',JSON.stringify({person:'Rei',cash:600,holdings:{Witch:5,Zombie:-2,Ramparts:3,Blue:4},collect:['Ramparts'],trades:[],payouts:[]}));
 store.data.set('market:Herbst 2026:Mia',JSON.stringify({person:'Mia',cash:1000,holdings:{},trades:[],payouts:[]}));
 // the finished season, valued as switched for everyone: 600 − 2·110 + 4·45 (bought back) + 3·90 (kept) + 5·120 (goes on) = 1430
 const herbst=(await call(env(url,'2027-01-09T12:00:00Z',store),'/stocks?season='+encodeURIComponent('Herbst 2026'))).body;
 assert.deepEqual(herbst.ranking.map(r=>[r.person,r.value,r.profit]),[['Rei',1430,430],['Mia',1000,0]]);
 // before the season is over nothing is carried (the new season's account opens 14 days early)
 assert.equal((await get(env(url,'2026-12-20T12:00:00Z',store),'Rei')).body.account.cash,1000);
 // still nothing carried in the extra week Herbst trades after New Year
 assert.equal((await get(env(url,'2027-01-05T12:00:00Z',store),'Rei')).body.account.cash,1000);
 // after 8 January: 1000 fresh + at most 1000 cash (here all 560), and the Witch shares, which keep trading
 const e=env(url,'2027-01-09T12:00:00Z',store);
 const winter=(await get(e,'Rei')).body;
 assert.equal(winter.account.cash,1560);
 assert.deepEqual(winter.account.holdings,{Witch:5});
 assert.equal(winter.account.carried,560+600,'the season starts from the carried cash and the shares that moved');
 const old=JSON.parse(store.data.get('market:Herbst 2026:Rei'));
 assert.equal(old.cash,560);
 assert.deepEqual(old.closed.buyback.map(b=>[b.title,b.qty,b.price]),[['Zombie',2,110],['Blue',-4,45]]);
 assert.deepEqual(old.closed.collectibles,[{title:'Ramparts',count:3,price:90}]);
 // the season's profit starts from 1000 + carry; Mia moved along too, with all her 1000 cash
 assert.deepEqual(winter.ranking.map(r=>[r.person,r.profit]).sort(),[['Mia',0],['Rei',0]]);
 assert.equal((await get(e,'Rei')).body.account.cash,1560,'opening again changes nothing');
 // all seasons: profits, the Tresor (560 cash + 270 kept − 560 carried) and the Sammlerstücke
 const rei=winter.allTime.find(r=>r.person==='Rei');
 assert.deepEqual([rei.profit,rei.seasons,rei.tresor],[430,2,270]);
 assert.deepEqual(rei.collectibles,[{title:'Ramparts',count:3,price:90,season:'Herbst 2026'}]);
});

test('Sammlerstücke are marked on shares you hold; "Alles verkaufen" sells everything else at the close',async()=>{
 const {url}=site({Frieren:{closes:[100,110]},Dandadan:{closes:[100,90]},Bleach:{closes:[100,80],halted:'2027-01-05'}});
 const store=kv(),e=env(url,'2027-01-05T15:00:00Z',store);
 store.data.set('market:'+season+':Rei',JSON.stringify({person:'Rei',cash:500,holdings:{Frieren:2,Dandadan:3,Bleach:1},trades:[],payouts:[]}));
 assert.equal((await call(e,'/stocks/collect',{season,person:'Rei',title:'Sakamoto',on:true})).status,400,'not held');
 assert.deepEqual((await call(e,'/stocks/collect',{season,person:'Rei',title:'Frieren',on:true})).body.account.collect,['Frieren']);
 const r=await call(e,'/stocks/sell-all',{season,person:'Rei'});
 assert.equal(r.status,200);
 assert.deepEqual(r.body.sold.map(x=>[x.title,x.qty,x.price]),[['Dandadan',3,90],['Bleach',1,80]],'halted today, sold all the same');
 assert.deepEqual(r.body.skipped,[]);
 assert.deepEqual(r.body.account.holdings,{Frieren:2});
 assert.equal(r.body.account.pending[0].amount,3*90-1,'paid the next day, one fee per show');
 assert.deepEqual(JSON.parse(store.data.get('flow:'+season+':2027-01-05')),{Dandadan:-3},'the halted sale pushes nothing');
 assert.equal((await call(e,'/stocks/collect',{season,person:'Rei',title:'Frieren',on:false})).body.account.collect.length,0);
});

test('the Gesamtwertung only for who asks for it (it reads every account of every season)',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const store=kv(),e=env(url,'2027-01-04T15:00:00Z',store);
 await call(e,'/stocks/trade',{season,person:'Rei',title:'Frieren',qty:1});
 assert.equal((await call(e,'/stocks?season='+encodeURIComponent(season))).body.allTime,undefined);
 assert.equal((await call(e,'/stocks?all=1&season='+encodeURIComponent(season))).body.allTime[0].person,'Rei');
});

test('season bets (Season Club): one tip each in the first week, the 3-week bet settles mid-season, the end bet at season end',async()=>{
 const {url,file}=site({});
 file.seasons[season]={days:[],shows:{}};
 const store=kv();
 const bet=(e,phase,stake,leg)=>call(e,'/stocks/bet',{season,person:'Rei',type:'score',phase,stake,legs:[leg]});
 // 1 Dec 2026: before Winter 2027 starts, both bets are open
 const pre=env(url,'2026-12-01T15:00:00Z',store);
 // the small bet: the score after 3 weeks, at most 50 Taler
 assert.equal((await bet(pre,'early',60,{title:'Frieren',kind:'over',target:75,mediaId:11})).status,400);
 const earlyBet=await bet(pre,'early',50,{title:'Frieren',kind:'over',target:75,mediaId:11});
 assert.equal(earlyBet.status,200);
 assert.equal(earlyBet.body.bet.odds,1.9);
 assert.equal(earlyBet.body.account.cash,950);
 // the big bet: the end score, up to 200 Taler
 const endBet=await bet(pre,'end',200,{title:'Dandadan',kind:'over',target:80,mediaId:22});
 assert.equal(endBet.status,200);
 assert.equal(endBet.body.bet.odds,2.6);
 const refundBet=await bet(pre,'end',50,{title:'Unscored Show',kind:'under',target:70});
 assert.equal(refundBet.body.account.cash,700);
 // one tip per bet, no trend bets, one bet per show and kind, stake limits
 assert.equal((await call(pre,'/stocks/bet',{season,person:'Rei',type:'score',phase:'end',stake:50,legs:[{title:'Frieren',kind:'over',target:70},{title:'Bleach',kind:'over',target:70}]})).status,400);
 assert.equal((await bet(pre,'end',50,{title:'Frieren',kind:'trend',pick:'up'})).status,400);
 assert.equal((await bet(pre,'end',50,{title:'dandadan',kind:'under',target:75})).status,409,'already an end bet on this show');
 assert.equal((await bet(pre,'end',50,{title:'Frieren',kind:'over',target:70,mediaId:11})).status,200,'an end bet next to the 3-week bet');
 assert.equal((await bet(pre,'end',5,{title:'Frieren',kind:'over',target:70})).status,400);
 assert.equal((await bet(pre,'end',250,{title:'Frieren',kind:'over',target:70})).status,400);
 // at most 3 shows per season (Frieren, Dandadan, Unscored Show): no fourth
 assert.equal((await bet(pre,'early',20,{title:'Bleach',kind:'over',target:70})).status,409,'a fourth show');
 assert.equal((await bet(pre,'early',20,{title:'Dandadan',kind:'over',target:70,mediaId:22})).status,200,'more bets on one of the three');
 // no more daily bets; both bets close after the first week of the season
 assert.equal((await call(pre,'/stocks/bet',{season,person:'Rei',type:'daily',title:'Frieren',pick:'up',stake:50})).status,410);
 assert.equal((await bet(env(url,'2027-01-06T12:00:00Z',store),'early',20,{title:'Unscored Show',kind:'over',target:70})).status,200,'still open in week 1');
 assert.equal((await bet(env(url,'2027-01-10T12:00:00Z',store),'early',20,{title:'Frieren',kind:'under',target:60})).status,409,'closed after week 1');
 // open stakes count toward the ranking value; the ranking says how many season bets are open (not on what)
 assert.equal((await get(env(url,'2027-01-10T12:00:00Z',store),'Rei')).body.ranking.find(r=>r.person==='Rei').bets,6);
 assert.equal((await get(env(url,'2027-01-10T12:00:00Z',store),'Rei')).body.ranking.find(r=>r.person==='Rei').value,1000);
 // after 3 weeks the score freezes at 76: the 3-week bet settles at once, the end bets stay open
 file.seasons[season]={days:['2027-01-22'],shows:{
  Frieren:{id:11,closes:[108],earlyScore:76,startScore:76,score:76},
  Dandadan:{id:22,closes:[104],earlyScore:78,startScore:78,score:78},
  Bleach:{id:44,closes:[100],earlyScore:72,startScore:72,score:72},
  'Unscored Show':{id:33,closes:[100],score:null},
 }};
 const afterFreeze=(await get(env(url,'2027-01-23T12:00:00Z',store),'Rei')).body.account;
 assert.equal(afterFreeze.bets[0].status,'won');
 assert.equal(afterFreeze.bets[0].payout,95);
 assert.equal(afterFreeze.bets[1].status,'open');
 // 3 weeks: Frieren 76 ≥ 75 (95), Dandadan 78 ≥ 70 (32), unscored refunded (20); season end: Dandadan 82 ≥ 80
 // (200×2.6), unscored refunded (50), Frieren 79 ≥ 70 (50×1.6)
 file.seasons[season]={days:['2027-01-22','2027-03-31'],shows:{
  Frieren:{id:11,closes:[108,115],earlyScore:76,startScore:76,score:79},
  Dandadan:{id:22,closes:[104,120],earlyScore:78,startScore:78,score:82},
  Bleach:{id:44,closes:[100,90],earlyScore:72,startScore:72,score:69},
  'Unscored Show':{id:33,closes:[100,100],score:null},
 }};
 const ended=(await get(env(url,'2027-04-09T12:00:00Z',store),'Rei')).body.account;
 assert.deepEqual(ended.bets.map(b=>[b.legs[0].title,b.status,b.payout]),[['Frieren','won',95],['Dandadan','won',520],['Unscored Show','void',50],['Frieren','won',80],['Dandadan','won',32],['Unscored Show','void',20]]);
 assert.equal(ended.cash,1000-50-200-50-50-20-20+95+520+50+80+32+20);
 assert.equal((await get(env(url,'2027-04-10T12:00:00Z',store),'Rei')).body.account.cash,ended.cash,'reading again does not pay twice');
});

test('bets placed before the change (combos, trends, daily close bets) still settle as placed',async()=>{
 const {url,file}=site({Frieren:{closes:[100]},Dandadan:{closes:[100]}});
 file.seasons[season].days=['2027-01-04'];
 const store=kv(),key='market:'+season+':Rei';
 store.data.set(key,JSON.stringify({person:'Rei',cash:750,holdings:{},trades:[],bets:[
  {id:'b_d1',type:'daily',placed:'2027-01-04',afterDay:'2027-01-04',title:'Frieren',pick:'up',refClose:100,stake:100,odds:1.9,potential:190,status:'open'},
  {id:'b_k1',type:'score',phase:'end',placed:'2026-12-01',stake:150,odds:5.2,potential:780,status:'open',legs:[
   {title:'Frieren',kind:'trend',pick:'up',mediaId:11,odds:2},{title:'Dandadan',kind:'over',target:80,mediaId:22,odds:2.6}]},
 ]}));
 file.seasons[season].days.push('2027-01-05');
 file.seasons[season].shows.Frieren.closes.push(105);
 file.seasons[season].shows.Dandadan.closes.push(95);
 const daily=(await get(env(url,'2027-01-05T10:00:00Z',store),'Rei')).body.account;
 assert.deepEqual(daily.bets.map(b=>b.status),['won','open']);
 assert.equal(daily.cash,750+190);
 file.seasons[season]={days:['2027-01-22','2027-03-31'],shows:{
  Frieren:{id:11,closes:[108,115],earlyScore:76,startScore:76,score:79},
  Dandadan:{id:22,closes:[104,120],earlyScore:78,startScore:78,score:82}}};
 const ended=(await get(env(url,'2027-04-09T12:00:00Z',store),'Rei')).body.account;
 assert.equal(ended.bets[1].status,'won');
 assert.equal(ended.bets[1].payout,780);
 assert.equal(ended.cash,750+190+780);
});



test('bets left in the old stock records move back into the market account once',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const e=env(url,'2026-12-21T15:00:00Z'),ledger=bindLedger(e);
 const open=(id,stake)=>({id,type:'score',phase:'end',placed:'2026-12-20',stake,odds:2,potential:stake*2,legs:[{title:'Frieren',kind:'over',target:70,odds:2}],status:'open'});
 ledger.records.set('market-migration:v1','1');
 // Rei: migrated by v1 (backup kept), cash 0, one bet already paid for
 ledger.records.set('market-legacy:'+season+':Rei','{}');
 ledger.records.set('stock:'+season+':Rei',JSON.stringify({person:'Rei',cash:0,pending:[],holdings:{},trades:[],carriedFrom:null,bets:[open('b_1',100)]}));
 ledger.records.set('market:'+season+':Rei',JSON.stringify({person:'Rei',cash:800,pending:[],holdings:{},trades:[]}));
 // Mia: bet after v1 from a new 1000-Taler record; the stake now comes from her market cash
 ledger.records.set('stock:'+season+':Mia',JSON.stringify({person:'Mia',cash:850,pending:[],holdings:{},trades:[],bets:[open('b_2',150)]}));
 ledger.records.set('market:'+season+':Mia',JSON.stringify({person:'Mia',cash:900,pending:[],holdings:{},trades:[]}));
 // Ceddl: market cash can't cover the stake, so the bet is refunded
 ledger.records.set('stock:'+season+':Ceddl',JSON.stringify({person:'Ceddl',cash:800,pending:[],holdings:{},trades:[],bets:[open('b_3',200)]}));
 ledger.records.set('market:'+season+':Ceddl',JSON.stringify({person:'Ceddl',cash:50,pending:[],holdings:{},trades:[]}));
 const rei=(await get(e,'Rei')).body;
 assert.equal(rei.account.cash,800);
 assert.deepEqual(rei.account.bets.map(b=>b.id),['b_1']);
 assert.equal(rei.ranking.find(r=>r.person==='Rei').value,900,'the open stake counts again');
 const mia=JSON.parse(ledger.records.get('market:'+season+':Mia'));
 assert.equal(mia.cash,750);
 assert.equal(mia.bets[0].status,'open');
 const ceddl=JSON.parse(ledger.records.get('market:'+season+':Ceddl'));
 assert.equal(ceddl.cash,50);
 assert.equal(ceddl.bets[0].status,'void');
 for(const p of ['Rei','Mia','Ceddl'])assert.equal(ledger.records.has('stock:'+season+':'+p),false);
 assert.ok(ledger.records.has('market-legacy:'+season+':Mia:bets'));
 // a new bet is paid from the market account, no second wallet
 const bet=await call(e,'/stocks/bet',{season,person:'Rei',type:'score',phase:'early',stake:50,legs:[{title:'Frieren',kind:'over',target:75,mediaId:11}]});
 assert.equal(bet.status,200,JSON.stringify(bet.body));
 assert.equal(bet.body.account.cash,750);
 assert.equal(ledger.records.has('stock:'+season+':Rei'),false);
 assert.equal(JSON.parse(ledger.records.get('market:'+season+':Rei')).bets.length,2);
});

test('won and refunded bets that v1 dropped from the history come back once, without paying again',async()=>{
 const {url}=site({Frieren:{closes:[100]}});
 const e=env(url,'2026-12-21T15:00:00Z'),ledger=bindLedger(e);
 for(const m of ['v1','bets-v2'])ledger.records.set('market-migration:'+m,'1');
 const won={day:'2026-11-02',kind:'bet',betType:'early',amount:95,stake:50,title:'Frieren'},quiz={day:'2026-12-01',kind:'quiz',amount:25};
 ledger.records.set('market-legacy:'+season+':Rei',JSON.stringify({person:'Rei',cash:700,payouts:[won,quiz]}));
 ledger.records.set('market:'+season+':Rei',JSON.stringify({person:'Rei',cash:700,pending:[],holdings:{},trades:[],payouts:[quiz]}));
 const a=(await get(e,'Rei')).body.account;
 assert.equal(a.cash,700);
 assert.deepEqual(a.payouts,[won,quiz]);
 await get(e,'Rei');
 assert.deepEqual(JSON.parse(ledger.records.get('market:'+season+':Rei')).payouts,[won,quiz]);
});
