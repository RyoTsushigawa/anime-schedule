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
 const e={SITE_ORIGIN:origin,SITE_URL:base,AWARDS:kv(),TEST_NOW:Date.parse(now)};
 bindLedger(e);
 return e;
};
const call=async(e,kind,body,who='Terra')=>{
 const path='/club'+(!body?'?kind='+kind+'&season='+encodeURIComponent(season):'');
 const headers={Origin:origin,'X-AniList-Token':who==='Terra'?'tok-TerraAni':'tok-RyoTsushigawa'};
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

test('draft uses exclusive anime picks, allows own revisions, rejects duplicates',async()=>{
 const e=env('2026-12-12T12:00:00Z');
 assert.equal((await call(e,'draft',{ids:[11,22]})).status,200);
 assert.equal((await call(e,'draft',{ids:[11]},'Ryo')).status,409);
 assert.equal((await call(e,'draft',{ids:[44]},'Ryo')).status,400,'confirmed sequel must be excluded');
 assert.equal((await call(e,'draft',{ids:[33]},'Ryo')).status,200);
 assert.equal((await call(e,'draft',{ids:[55]},'Terra')).status,200);
 const state=await call(e,'draft');
 assert.deepEqual(state.body.teams.Terra,[55]);
 assert.deepEqual(state.body.teams.Ryo,[33]);
 assert.equal((await call(e,'draft',{ids:[55,55]})).status,400);
 assert.equal((await call(e,'draft',{ids:[999]})).status,400);
 assert.equal((await call(e,'draft',{ids:[11,22,33,44,55]})).status,400);
 e.TEST_NOW=Date.parse('2027-01-01T00:00:00Z');
 assert.equal((await call(e,'draft',{ids:[22]})).status,409);
});

test('leftovers from the season before do not count in the draft',async()=>{
 const e=env('2026-12-12T12:00:00Z');
 assert.equal((await call(e,'draft',{ids:[66]})).status,400,'second cour of an autumn show');
 assert.equal((await call(e,'draft',{ids:[77]})).status,400,'premiered in November');
 assert.equal((await call(e,'draft',{ids:[11]})).status,200);
});

test('a show only known as starting in December counts for the winter draft',async()=>{
 const e=env('2026-12-12T12:00:00Z');
 assert.equal((await call(e,'draft',{ids:[88]})).status,200);
});
