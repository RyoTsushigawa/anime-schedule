import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
// The Awards part of the votes helper: secret ballots in KV until "Auflösen".
const origin='https://ryotsushigawa.github.io';
function kv(){
 const data=new Map();
 return {data,
  get:async key=>data.has(key)?data.get(key):null,
  put:async (key,value)=>{data.set(key,value);},
  delete:async key=>{data.delete(key);},
  list:async ({prefix})=>({keys:[...data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})};
}
const call=async (env,path,body,method=body?'POST':'GET')=>{
 const res=await worker.fetch(new Request('https://votes.test'+path,{method,headers:{Origin:origin,'X-Person-Pin':'1234',...(body&&{'Content-Type':'application/json'})},...(body&&{body:JSON.stringify(body)})}),env);
 return {status:res.status,body:await res.json()};
};
const season='Herbst 2040';

test('before Auflösen only the names of who voted are given out',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren',opening:'Gachiakuta'}})).status,200);
 assert.equal((await call(env,'/awards/ballot',{season,person:'Belly',picks:{best:'Frieren'}})).status,200);
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.deepEqual(state,{season,revealed:false,voters:['Belly','Rei'],closesAt:'2040-12-31T23:00:00.000Z',closed:false});
 assert.doesNotMatch(JSON.stringify(state),/Frieren/);
});

test('voting again replaces the ballot; Auflösen shows all and closes voting',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren'}});
 await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Dandadan',ending:'Frieren'}});
 assert.equal((await call(env,'/awards/reveal',{season})).status,200);
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.equal(state.revealed,true);
 assert.deepEqual(state.ballots,[{person:'Rei',picks:{best:['Dandadan'],ending:['Frieren']}}]);
 const late=await call(env,'/awards/ballot',{season,person:'Belly',picks:{best:'Frieren'}});
 assert.equal(late.status,409);
 // another season is separate
 assert.equal((await call(env,'/awards?season=Winter%202027')).body.revealed,false);
});

test('bad input, empty seasons and a missing store are refused',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 for(const body of [
  {season:'Guckplan Herbst 2026',person:'Rei',picks:{best:'X'}},
  {season,person:'<b>Rei</b>',picks:{best:'X'}},
  {season,person:'Rei',picks:{worst:'X'}},
  {season,person:'Rei',picks:{best:''}},
  {season,person:'Rei',picks:{best:'<script>'}},
  {season,person:'Rei',picks:['X']},
 ])assert.equal((await call(env,'/awards/ballot',body)).status,400,JSON.stringify(body));
 assert.equal((await call(env,'/awards/reveal',{season})).status,409);
 assert.equal((await call({SITE_ORIGIN:origin},'/awards?season='+encodeURIComponent(season))).status,503);
 const foreign=await worker.fetch(new Request('https://votes.test/awards?season=Herbst%202026',{headers:{Origin:'https://evil.test'}}),env);
 assert.equal(foreign.status,403);
});

test('with a group code set, Awards need it too',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv(),GROUP_ACCESS_CODE:'TEST-ONLY-MEMBER-CODE-934257'};
 assert.equal((await call(env,'/awards?season='+encodeURIComponent(season))).status,401);
});

test('points: up to three different picks per category in order; an old single pick still counts',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:['Frieren','Dandadan','Gachiakuta'],villain:['Sukuna (JJK)'],comedy:['','Spy x Family']}})).status,200);
 assert.equal((await call(env,'/awards/ballot',{season,person:'Mia',picks:{best:'Frieren'}})).status,200);
 for(const picks of [{best:['A','B','C','D']},{best:['A','A']},{best:['<b>']},{nope:['A']}])
  assert.equal((await call(env,'/awards/ballot',{season,person:'Bad',picks})).status,400,JSON.stringify(picks));
 await call(env,'/awards/reveal',{season});
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.deepEqual(state.ballots,[{person:'Mia',picks:{best:['Frieren']}},{person:'Rei',picks:{best:['Frieren','Dandadan','Gachiakuta'],villain:['Sukuna (JJK)'],comedy:['','Spy x Family']}}]);
});

test('Ceddl of the Year: candidates are collected, without doubles, and closed after Auflösen',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 const add=await call(env,'/awards/ceddl',{season,name:'Anya Forger',anime:'Spy x Family',by:'Rei'});
 assert.equal(add.status,200);
 assert.equal((await call(env,'/awards/ceddl',{season,name:'anya forger',anime:'spy x family'})).body.duplicate,true);
 await call(env,'/awards/ceddl',{season,name:'Frieren',anime:'Frieren'});
 let list=(await call(env,'/awards/ceddl?season='+encodeURIComponent(season))).body.candidates;
 assert.deepEqual(list.map(c=>c.name),['Anya Forger','Frieren']);
 assert.equal(list[0].by,'Rei');
 assert.equal((await call(env,'/awards/ceddl/remove',{season,id:list[1].id})).status,200);
 assert.equal((await call(env,'/awards/ceddl',{season,name:''})).status,400);
 await call(env,'/awards/ballot',{season,person:'Rei',picks:{ceddl:['Anya Forger (Spy x Family)']}});
 await call(env,'/awards/reveal',{season});
 assert.equal((await call(env,'/awards/ceddl',{season,name:'Late',anime:'X'})).status,409);
 list=(await call(env,'/awards/ceddl?season='+encodeURIComponent(season))).body.candidates;
 assert.deepEqual(list.map(c=>c.name),['Anya Forger']);
});

test('U54: voting closes by itself when the next season starts; Auflösen still works',async t=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2040-12-31T22:59:00Z')});
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren'}})).status,200);
 assert.equal((await call(env,'/awards?season='+encodeURIComponent(season))).body.closed,false);
 t.mock.timers.setTime(Date.parse('2040-12-31T23:00:00Z'));
 const late=await call(env,'/awards/ballot',{season,person:'Belly',picks:{best:'Frieren'}});
 assert.equal(late.status,409);
 assert.match(late.body.error,/geschlossen/);
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.equal(state.closed,true);
 assert.deepEqual(state.voters,['Rei']);
 assert.equal((await call(env,'/awards/reveal',{season})).status,200);
});

test('U59: skipped categories are kept apart from picks and shown after Auflösen',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren'},skipped:['villain','ceddl']})).status,200);
 assert.equal((await call(env,'/awards/ballot',{season,person:'Belly',picks:{},skipped:['best']})).status,200,'a ballot of only skips counts');
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren'},skipped:['best']})).status,400,'skipped and picked at once');
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{},skipped:['worst']})).status,400);
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{}})).status,400);
 await call(env,'/awards/reveal',{season});
 const {ballots}=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.deepEqual(ballots,[{person:'Belly',picks:{},skipped:['best']},{person:'Rei',picks:{best:['Frieren']},skipped:['villain','ceddl']}]);
});

test('the Awards deadline is midnight German time in summer time too', async () => {
  const env={SITE_ORIGIN:origin,AWARDS:kv()};
  assert.equal((await call(env,'/awards?season=Sommer%202040')).body.closesAt,'2040-09-30T22:00:00.000Z');
  assert.equal((await call(env,'/awards?season=Winter%202040')).body.closesAt,'2040-03-31T22:00:00.000Z');
});

test('Auflösen pays 10 Taler per category won with your 12 points into that season\'s Börse account', async () => {
  const env = { SITE_ORIGIN: origin, AWARDS: kv() };
  await call(env, '/awards/ballot', { season, person: 'Rei', picks: { best: ['Frieren'], villain: ['Omega'] } });
  await call(env, '/awards/ballot', { season, person: 'Belly', picks: { best: ['Frieren', 'Dandadan'], villain: ['Zeta'] } });
  await call(env, '/awards/ballot', { season, person: 'Mia', picks: { best: ['Dandadan'] } });
  const r = await call(env, '/awards/reveal', { season });
  // best: Frieren 24 vs Dandadan 22; villain: Omega and Zeta 12 each, Omega first by name
  assert.deepEqual(r.body.bonus, { Rei: 20, Belly: 10 });
  const rei = JSON.parse(env.AWARDS.data.get('stock:' + season + ':Rei'));
  assert.equal(rei.cash, 1020);
  assert.deepEqual(rei.payouts, [{ day: rei.payouts[0].day, kind: 'awards', hits: 2, amount: 20 }]);
  assert.equal(env.AWARDS.data.has('stock:' + season + ':Mia'), false);
});

import {bindLedger} from './wallet-ledger-stub.mjs';

test('a failed payout commit leaves reveal retryable and no bonus is duplicated',async()=>{
 const e={SITE_ORIGIN:origin,AWARDS:kv()},ledger=bindLedger(e);
 for(const person of ['Rei','Belly'])assert.equal((await call(e,'/awards/ballot',{season,person,picks:{best:'Frieren'}})).status,200);
 ledger.failNext=true;
 assert.equal((await call(e,'/awards/reveal',{season})).status,503);
 assert.equal((await call(e,'/awards?season='+encodeURIComponent(season))).body.revealed,false);
 assert.deepEqual((await call(e,'/awards/reveal',{season})).body.bonus,{Belly:10,Rei:10});
 assert.equal((await call(e,'/awards/reveal',{season})).status,200);
 for(const person of ['Belly','Rei'])assert.equal(JSON.parse(ledger.records.get('stock:'+season+':'+person)).cash,1010);
});
