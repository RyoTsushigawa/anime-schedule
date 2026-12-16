import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import {bindLedger} from './wallet-ledger-stub.mjs';

const origin='https://ryotsushigawa.github.io';
const base='https://club-mock.test/';
const oldFetch=globalThis.fetch;
globalThis.fetch=(url,init)=>{
 // sequels come from the site's season-sequels.json (worked out on GitHub), not from AniList
 if(String(url)===base+'season-sequels.json')return Promise.resolve(new Response(JSON.stringify({seasons:{'winter-2027':[44]}})));
 if(String(url)===base+'seasons.json')return Promise.resolve(new Response(JSON.stringify({seasons:{
  'winter-2027':[11,22,33,44,55,66,77,88].map(id=>({cover:'https://s4.anilist.co/file/anilistcdn/media/anime/cover/small/bx'+id+'-example.jpg',
   ...(id===77&&{premiere:Date.parse('2026-11-30T15:00:00Z')/1000}),
   // the season's first exact start (Wed 30 Dec): the draft's rounds lock on the four Tuesdays before, from 8 Dec
   ...(id===11&&{premiere:Date.parse('2026-12-30T15:00:00Z')/1000,precision:4}),
   // 88 is only known as "December 2026" (LiveChart precision 2, stored as 1 December): it may still start late in December
   ...(id===88&&{premiere:Date.parse('2026-11-30T23:00:00Z')/1000,precision:2,rough:'December 2026'})})),
  // 66 started in the autumn and goes on in winter (second cour): a leftover, like 77 that premiered in November
  'fall-2026':[66].map(id=>({cover:'https://s4.anilist.co/file/anilistcdn/media/anime/cover/small/bx'+id+'-example.jpg'}))
 }})));
 return oldFetch(url,init);
};
const kv=()=>{
 const data=new Map();
 return {get:async key=>data.get(key)||null,put:async(key,v)=>data.set(key,v),delete:async key=>data.delete(key),
  list:async({prefix})=>({keys:[...data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})};
};
const season='Winter 2027';
const env=(now)=>{
 const e={SITE_ORIGIN:origin,SITE_URL:base,AWARDS:kv(),TEST_NOW:Date.parse(now),DRAFT_GRANTS:{}};
 e.ledgerRecords=bindLedger(e).records;
 return e;
};
const call=async(e,kind,body,who='Terra',asMe=false)=>{
 const path='/club'+(!body?'?kind='+kind+'&season='+encodeURIComponent(season)+(asMe?'&person='+who:''):'');
 const headers={Origin:origin,'X-AniList-Token':{Terra:'tok-TerraAni',Ryo:'tok-RyoTsushigawa',Marvin:'tok-MilkyWay95'}[who]};
 const res=await worker.fetch(new Request('https://votes.test'+path,{method:body?'POST':'GET',headers:{
 ...headers,...(body&&{'Content-Type':'application/json'})},...(body&&{body:JSON.stringify({kind,season,person:who,...body})})}),e);
 return {status:res.status,body:await res.json()};
};
const entries={favorite:11,surprise:22,disappointment:33,underdog:44};

test('prediction jar hides all answers until after the season',async()=>{
 const e=env('2026-12-12T12:00:00Z');
 const saved=await call(e,'jar',{picks:entries});
 assert.equal(saved.status,200);
 assert.equal(saved.body.entries.Terra,undefined);
 const other=await call(e,'jar');
 assert.deepEqual(other.body.submitted,['Terra']);
 assert.equal(JSON.stringify(other.body).includes('11'),false,'anime IDs must not leak');
 e.TEST_NOW=Date.parse('2027-01-10T12:00:00Z');
 assert.equal((await call(e,'jar',{picks:entries})).status,409);
 assert.equal((await call(e,'jar')).body.revealed,false);
 e.TEST_NOW=Date.parse('2027-04-01T10:00:00Z');
 const revealed=await call(e,'jar');
 assert.equal(revealed.body.revealed,true);
 assert.deepEqual(revealed.body.entries.Terra,entries);
});

const lock=n=>Date.parse(['2026-12-07T23:00:00Z','2026-12-14T23:00:00Z','2026-12-21T23:00:00Z','2026-12-28T23:00:00Z'][n-1]);
test('draft calendar: opens a week before the first of four Tuesday locks before the first show',async()=>{
 const e=env('2026-11-30T12:00:00Z');
 const before=await call(e,'draft',{list:[11]});
 assert.equal(before.status,409);assert.match(before.body.error,/öffnet am 1\. Dezember/);
 const state=(await call(e,'draft')).body;
 assert.deepEqual(state.locks,[1,2,3,4].map(lock));
 assert.equal(state.opens,Date.parse('2026-11-30T23:00:00Z'));
 assert.equal(state.open,false);
});
test('draft: picks are secret until the Tuesday; then a snake order settles them, two teams per anime at most',async()=>{
 const e=env('2026-12-02T12:00:00Z');
 assert.equal((await call(e,'draft',{list:[11,22,33]},'Terra')).status,200);
 assert.equal((await call(e,'draft',{list:[11,22]},'Ryo')).status,200);
 assert.equal((await call(e,'draft',{list:[11]},'Marvin')).status,200);
 const open=(await call(e,'draft')).body;
 assert.deepEqual(open.teams,{});assert.deepEqual(open.joined,['Marvin','Ryo','Terra']);
 assert.equal(open.mine,undefined,'nobody sees a list without being confirmed');
 assert.equal(JSON.stringify(open).includes('"list"'),false,'lists stay secret');
 assert.deepEqual((await call(e,'draft',null,'Ryo',true)).body.mine.list,[11,22],'your own list comes back');
 e.TEST_NOW=lock(1)+60000;
 const one=(await call(e,'draft')).body;
 assert.equal(one.settled,1);assert.equal(one.round,2);
 const r=one.rounds[0];
 assert.equal(r.order.length,3);
 assert.deepEqual(r.picks.map(x=>x.person),r.order.filter(p=>r.picks.some(x=>x.person===p)),'picks follow the order');
 assert.ok(one.owners[11]<=2,'an anime on two teams at most');
 assert.equal(r.picks.length,3-(r.order[2]==='Marvin'?1:0),'whoever comes third gets their next free choice, Marvin had none');
 for(const x of r.picks)assert.equal(x.extra,false);
 // round 2 snakes back
 e.TEST_NOW=lock(2)+60000;
 const two=(await call(e,'draft')).body;
 assert.deepEqual(two.rounds[1].order,[...r.order].reverse());
});
test('draft: picks not made are banked and come after everyone\'s regular pick, from what is left',async()=>{
 const e=env('2026-12-02T12:00:00Z');
 assert.equal((await call(e,'draft',{list:[11,22,33],take:0},'Ryo')).status,200,'Ryo banks round 1');
 assert.equal((await call(e,'draft',{list:[11,22,33]},'Terra')).status,200);
 e.TEST_NOW=lock(1)+60000;
 const one=(await call(e,'draft')).body;
 assert.deepEqual(one.teams.Terra,[11]);assert.equal(one.teams.Ryo,undefined);
 // round 2: Ryo may now pick two; Terra one more
 const mine=(await call(e,'draft',null,'Ryo',true)).body.mine;
 assert.equal(mine.allowed,2);
 assert.equal((await call(e,'draft',{list:[11,22,33],take:3},'Ryo')).status,400,'not more than banked');
 e.TEST_NOW=lock(2)+60000;
 const two=(await call(e,'draft')).body;
 const r=two.rounds[1];
 assert.equal(r.picks.filter(x=>x.person==='Ryo').length,2);
 assert.equal(r.picks.filter(x=>x.extra).map(x=>x.person).join(),'Ryo','the banked pick comes in the second pass');
 assert.equal(r.picks.at(-1).person,'Ryo','after everyone\'s regular pick');
 assert.ok(Object.values(two.owners).every(n=>n<=2));
});
test('draft: a pick granted by hand joins the team once a round is settled, even past two teams',async()=>{
 const e=env('2026-12-02T12:00:00Z');e.DRAFT_GRANTS={[season]:[{person:'Marvin',id:11,round:1}]};
 for(const who of ['Terra','Ryo'])assert.equal((await call(e,'draft',{list:[11]},who)).status,200);
 assert.deepEqual((await call(e,'draft')).body.teams,{},'nothing before the first Tuesday');
 e.TEST_NOW=lock(1)+60000;
 const one=(await call(e,'draft')).body;
 assert.deepEqual(one.teams,{Terra:[11],Ryo:[11],Marvin:[11]});assert.equal(one.owners[11],3);
 assert.ok(one.rounds[0].picks.some(x=>x.person==='Marvin'&&x.granted));
 assert.equal((await call(e,'draft',null,'Marvin',true)).body.mine?.allowed??0,0,'it uses his round-1 pick');
 e.TEST_NOW=lock(2)+60000;
 const two=(await call(e,'draft')).body;
 assert.deepEqual(two.teams.Marvin,[11],'granted once');
 assert.equal(two.rounds[1].picks.some(x=>x.granted),false,'it stays in round 1');
});
test('draft: Ryo adds a pick by hand to a settled round, past two teams; nobody else can',async()=>{
 const e=env('2026-12-02T12:00:00Z');
 for(const who of ['Terra','Ryo'])assert.equal((await call(e,'draft',{list:[11]},who)).status,200);
 const grant=(by,body)=>call(e,'draft',{action:'grant',...body},by);
 assert.equal((await grant('Ryo',{to:'Marvin',id:11,round:1})).status,409,'round 1 not settled yet');
 e.TEST_NOW=lock(1)+60000;
 assert.equal((await grant('Terra',{to:'Marvin',id:11,round:1})).status,403);
 assert.equal((await grant('Ryo',{to:'Marvin',id:999,round:1})).status,400);
 const ok=await grant('Ryo',{to:'Marvin',id:11,round:1});
 assert.equal(ok.status,200);
 assert.deepEqual(ok.body.teams.Marvin,[11]);assert.equal(ok.body.owners[11],3);
 assert.ok(ok.body.rounds[0].picks.some(x=>x.person==='Marvin'&&x.granted));
 assert.equal((await grant('Ryo',{to:'Marvin',id:11,round:1})).status,409,'only once');
 assert.equal((await call(e,'draft')).body.owner,'Ryo');
 // undo: only Ryo, only a pick added by hand
 assert.equal((await grant('Terra',{action:'ungrant',to:'Marvin',id:11})).status,403);
 assert.equal((await grant('Ryo',{action:'ungrant',to:'Terra',id:11})).status,404,'a drawn pick stays');
 const off=await grant('Ryo',{action:'ungrant',to:'Marvin',id:11});
 assert.equal(off.status,200);
 assert.deepEqual(off.body.teams.Marvin,[]);assert.equal(off.body.owners[11],2);
 assert.equal(off.body.rounds[0].picks.some(x=>x.granted),false);
 assert.match((await call(e,'draft',null,'Terra',true)).body.mine.at,/^2026-12-02T12:00:00/,'when the list was saved');
});
test('draft: closed after the last lock; sequels, leftovers and unknown anime are refused',async()=>{
 const e=env('2026-12-02T12:00:00Z');
 assert.equal((await call(e,'draft',{list:[44]})).status,400,'confirmed sequel');
 assert.equal((await call(e,'draft',{list:[999]})).status,400);
 assert.equal((await call(e,'draft',{list:[11,11]})).status,400);
 e.TEST_NOW=lock(4)+60000;
 assert.equal((await call(e,'draft',{list:[22]})).status,409);
});
test('draft: teams saved in the first-come draft become the start of the list',async()=>{
 const e=env('2026-12-02T12:00:00Z');
 e.ledgerRecords.set('club:draft:'+season,JSON.stringify({entries:{Terra:[22,33]},updated:'2026-11-25T10:00:00Z'}));
 assert.deepEqual((await call(e,'draft',null,'Terra',true)).body.mine.list,[22,33]);
 e.TEST_NOW=lock(1)+60000;
 assert.deepEqual((await call(e,'draft')).body.teams.Terra,[22]);
});

test('leftovers from the season before do not count in the draft',async()=>{
 const e=env('2026-12-02T12:00:00Z');
 assert.equal((await call(e,'draft',{list:[66]})).status,400,'second cour of an autumn show');
 assert.equal((await call(e,'draft',{list:[77]})).status,400,'premiered in November');
 assert.equal((await call(e,'draft',{list:[11]})).status,200);
});

test('a show only known as starting in December counts for the winter draft',async()=>{
 const e=env('2026-12-02T12:00:00Z');
 assert.equal((await call(e,'draft',{list:[88]})).status,200);
});

test('a person whose login cannot be confirmed gets the reason instead of a silently missing list',async()=>{
 const e=env('2026-12-02T12:00:00Z');
 await call(e,'draft',{list:[22]},'Ryo');
 const path='/club?kind=draft&season='+encodeURIComponent(season)+'&person=Ryo';
 const res=await worker.fetch(new Request('https://votes.test'+path,{headers:{Origin:origin,'X-AniList-Token':'tok-TerraAni'}}),e);
 const body=await res.json();
 assert.equal(res.status,200);
 assert.equal(body.mine,undefined);
 assert.match(body.meError,/nur als Terra/);
 assert.deepEqual(body.joined,['Ryo']);
});
