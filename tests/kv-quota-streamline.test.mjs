import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import {bindLedger} from './wallet-ledger-stub.mjs';

const origin='https://ryotsushigawa.github.io';

function countedKv(seed={}){
 const data=new Map();
 const meta=new Map();
 for(const [k,v] of Object.entries(seed)){
  if(v&&typeof v==='object'&&'metadata' in v){
   data.set(k,v.value??'1');
   meta.set(k,v.metadata);
  }else{
   data.set(k,v);
  }
 }
 const counts={get:0,getWithMetadata:0,put:0,delete:0,list:0};
 const resetCounts=()=>{for(const k of Object.keys(counts))counts[k]=0;};
 return {
  data,meta,counts,resetCounts,
  get:async key=>{counts.get++;return data.has(key)?data.get(key):null;},
  getWithMetadata:async key=>{counts.getWithMetadata++;return {value:data.has(key)?data.get(key):null,metadata:meta.get(key)??null};},
  put:async(key,value,opts)=>{counts.put++;data.set(key,value);if(opts?.metadata)meta.set(key,opts.metadata);},
  delete:async key=>{counts.delete++;data.delete(key);meta.delete(key);},
  list:async({prefix=''}={})=>{
   counts.list++;
   return {
    keys:[...data.keys()].filter(k=>k.startsWith(prefix)).map(name=>meta.has(name)?{name,metadata:meta.get(name)}:{name}),
    list_complete:true
   };
  }
 };
}

const call=async(env,path,body,headers={},method=body?'POST':'GET')=>{
 const res=await worker.fetch(new Request('https://votes.test'+path,{
  method,
  headers:{Origin:origin,'X-Person-Pin':'1234',...(body&&{'Content-Type':'application/json'}),...headers},
  ...(body&&{body:JSON.stringify(body)})
 }),env);
 return {status:res.status,body:await res.json()};
};

test('WalletLedger migrates legacy KV records (including profiles, shop, tarot) once and performs zero KV ops afterwards',async()=>{
 const now=Date.parse('2026-12-01T18:00:00Z');
 const until=new Date(now+86400000).toISOString();
 const boardId='11111111-1111-4111-8111-111111111111';
 const tarotBytes=new Uint8Array(Buffer.from('legacy-tarot-png'));
 const legacy=countedKv({
  ['board:'+boardId]:{value:'1',metadata:{person:'Rei',text:'Legacy Notiz',at:new Date(now-3600000).toISOString(),until}},
  'advent:2026:1:Rei':JSON.stringify({person:'Rei',text:'Legacy Antwort',updatedAt:new Date(now-1800000).toISOString()}),
  'ballot:Herbst 2040:Rei':JSON.stringify({person:'Rei',picks:{best:['Frieren']},at:new Date(now-1800000).toISOString()}),
  'announcements':JSON.stringify([{id:'a1',kind:'news',title:'Hallo',audience:'all'}]),
  'notify:Rei':JSON.stringify({version:1,on:{board:true},timing:{}}),
  'hub-preferences:Rei':JSON.stringify({version:1,widgets:[{id:'today',visible:true,size:12}],fullDay:false}),
  'profile:Ryo':{value:'1',metadata:{title:'sensei',line:'Legacy Satz',colour:'#5aa9e6',at:new Date(now-1800000).toISOString()}},
  'stock:Herbst 2026:Ryo':JSON.stringify({person:'Ryo',cash:1000,earned:2000}),
  'shop:Ryo':{value:JSON.stringify({owned:['frame-gold'],spent:400,wish:{frame:'frame-gold'}}),metadata:{frame:'frame-gold',title:null,gradient:false}},
  'tarot:Marvin':{value:tarotBytes,metadata:{card:'moon',type:'image/png',credit:'Art: Matcha',at:new Date(now-1800000).toISOString()}},
 });
 const env={SITE_ORIGIN:origin,AWARDS:legacy,TEST_NOW:String(now)};
 bindLedger(env);

 // 1. Initial reads lazily migrate each prefix/key from legacy KV
 const b1=await call(env,'/board');
 assert.equal(b1.status,200);
 assert.deepEqual(b1.body.notes.map(n=>n.text),['Legacy Notiz']);

 const a1=await call(env,'/advent/answers?year=2026&door=1');
 assert.equal(a1.status,200);
 assert.deepEqual(a1.body.answers.map(a=>a.text),['Legacy Antwort']);

 const aw1=await call(env,'/awards?season='+encodeURIComponent('Herbst 2040'));
 assert.equal(aw1.status,200);
 assert.deepEqual(aw1.body.voters,['Rei']);

 const ann1=await call(env,'/announcements');
 assert.equal(ann1.status,200);
 assert.equal(ann1.body.items[0].title,'Hallo');

 const np1=await call(env,'/notify-prefs?person=Rei');
 assert.equal(np1.status,200);
 assert.equal(np1.body.prefs.on.board,true);

 const hp1=await call(env,'/hub-preferences?person=Rei');
 assert.equal(hp1.status,200);
 assert.equal(hp1.body.preferences.widgets[0].id,'today');

 const pr1=await call(env,'/profiles');
 assert.equal(pr1.status,200);
 assert.equal(pr1.body.profiles.Ryo.line,'Legacy Satz');
 assert.equal(pr1.body.shop.Ryo.frame,'frame-gold');

 const sh1=await call(env,'/shop?person=Ryo');
 assert.equal(sh1.status,200);
 assert.equal(sh1.body.balance,1600);
 assert.deepEqual(sh1.body.owned,['frame-gold']);

 const tl1=await call(env,'/tarot');
 assert.equal(tl1.status,200);
 assert.equal(tl1.body.cards.Marvin.card,'moon');

 const ti1=await worker.fetch(new Request('https://votes.test/tarot/image?p=Marvin'),env);
 assert.equal(ti1.status,200);
 assert.equal(ti1.headers.get('Content-Type'),'image/png');
 assert.equal(Buffer.from(await ti1.arrayBuffer()).toString(),'legacy-tarot-png');

 // 2. Reset KV counters: ALL subsequent reads, writes, and deletes on migrated users/prefixes use ZERO KV ops!
 legacy.resetCounts();

 assert.equal((await call(env,'/board')).body.notes.length,1);
 assert.equal((await call(env,'/board',{person:'Rei',text:'Neue Notiz',until:'tomorrow'})).status,200);
 assert.equal((await call(env,'/board')).body.notes.length,2);
 assert.equal((await call(env,'/board/delete',{person:'Rei',id:boardId})).status,200);
 const bAfter=await call(env,'/board');
 assert.deepEqual(bAfter.body.notes.map(n=>n.text),['Neue Notiz'],'deleted legacy board note never resurrects');

 assert.equal((await call(env,'/advent/answers?year=2026&door=1')).body.answers.length,1);
 assert.equal((await call(env,'/advent/answers',{year:2026,door:1,person:'Rei',text:'Aktualisierte Antwort'})).status,200);
 assert.equal((await call(env,'/advent/answers?year=2026&door=1')).body.answers[0].text,'Aktualisierte Antwort');

 assert.equal((await call(env,'/awards/ballot',{season:'Herbst 2040',person:'Rei',picks:{best:'Dandadan'}})).status,200);
 assert.deepEqual((await call(env,'/awards?season='+encodeURIComponent('Herbst 2040'))).body.voters,['Rei']);

 assert.equal((await call(env,'/announcements')).body.items[0].title,'Hallo');
 assert.equal((await call(env,'/notify-prefs',{person:'Rei',prefs:{on:{board:false},timing:{}}})).status,200);
 assert.equal((await call(env,'/notify-prefs?person=Rei')).body.prefs.on.board,false);
 assert.equal((await call(env,'/hub-preferences?person=Rei')).body.preferences.widgets[0].id,'today');

 // Profiles, Shop, and Tarot reads/writes/image fetches must use ZERO KV ops!
 const ryoHdr={'X-AniList-Token':'tok-RyoTsushigawa'};
 // Verify once before resetting or use JWT? Wait: opaque token caches in DO login: too!
 // First test GETs without opaque token:
 assert.equal((await call(env,'/profiles')).body.profiles.Ryo.line,'Legacy Satz');
 assert.equal((await call(env,'/shop?person=Ryo')).body.balance,1600);
 assert.equal((await call(env,'/tarot')).body.cards.Marvin.card,'moon');
 const ti2=await worker.fetch(new Request('https://votes.test/tarot/image?p=Marvin'),env);
 assert.equal(ti2.status,200);
 assert.equal(Buffer.from(await ti2.arrayBuffer()).toString(),'legacy-tarot-png');

 // Test profile & shop & tarot writes with Ryo's JWT (zero legacy login: lookup)
 // login expiry is checked against the real clock, not TEST_NOW (a fixed date here made the test expire)
 const ryoJwt=['e30',Buffer.from(JSON.stringify({sub:'101',exp:Math.floor(Date.now()/1000)+86400})).toString('base64url'),'sig'].join('.');
 const jwtHdr={'X-AniList-Token':ryoJwt};
 assert.equal((await call(env,'/profile',{person:'Ryo',profile:{title:'boss',line:'Neu'}},jwtHdr)).status,200);
 assert.equal((await call(env,'/profiles')).body.profiles.Ryo.line,'Neu');
 assert.equal((await call(env,'/shop',{person:'Ryo',action:'buy',item:'title'},jwtHdr)).body.balance,600);
 assert.equal((await call(env,'/shop',{person:'Ryo',action:'wear',title:'Final Boss'},jwtHdr)).body.wearing.title,'Final Boss');
 assert.equal((await call(env,'/profiles')).body.shop.Ryo.title,'Final Boss');
 // Changing Marvin's tarot card keeps the migrated binary picture with zero KV ops
 assert.equal((await call(env,'/tarot',{person:'Ryo',target:'Marvin',card:'star'},jwtHdr)).status,200);
 assert.equal((await call(env,'/tarot')).body.cards.Marvin.card,'star');
 const ti3=await worker.fetch(new Request('https://votes.test/tarot/image?p=Marvin'),env);
 assert.equal(Buffer.from(await ti3.arrayBuffer()).toString(),'legacy-tarot-png');
 // Removing Marvin's tarot card deletes both image and metadata without touching KV
 assert.equal((await call(env,'/tarot',{person:'Ryo',target:'Marvin',action:'remove'},jwtHdr)).status,200);
 assert.deepEqual((await call(env,'/tarot')).body.cards,{});
 assert.equal((await worker.fetch(new Request('https://votes.test/tarot/image?p=Marvin'),env)).status,404);

 assert.deepEqual(legacy.counts,{get:0,getWithMetadata:0,put:0,delete:0,list:0},'zero KV ops across all migrated routes including profile/shop/tarot');

 // 3. A brand-new person (Belly) checks legacy KV once for pin + notify-prefs, then never again
 assert.equal((await call(env,'/notify-prefs?person=Belly')).body.prefs,null);
 assert.equal(legacy.counts.get,2,'first request for Belly checks legacy pin:Belly and notify:Belly once');
 legacy.resetCounts();
 assert.equal((await call(env,'/notify-prefs?person=Belly')).body.prefs,null);
 assert.equal((await call(env,'/awards/ballot',{season:'Herbst 2040',person:'Belly',picks:{best:'Dandadan'}})).status,200);
 assert.deepEqual(legacy.counts,{get:0,getWithMetadata:0,put:0,delete:0,list:0},'zero KV ops after Belly is migrated');
});

test('deleting a legacy board note or tarot card before listing never resurrects it later',async()=>{
 const now=Date.parse('2026-12-01T18:00:00Z');
 const until=new Date(now+86400000).toISOString();
 const boardId='22222222-2222-4222-8222-222222222222';
 const legacy=countedKv({
  ['board:'+boardId]:{value:'1',metadata:{person:'Rei',text:'Gelöscht vor List',at:new Date(now-3600000).toISOString(),until}},
  'tarot:Marvin':{value:new Uint8Array(Buffer.from('img')),metadata:{card:'moon',type:'image/png',at:new Date(now-3600000).toISOString()}},
 });
 const env={SITE_ORIGIN:origin,AWARDS:legacy,TEST_NOW:String(now)};
 bindLedger(env);

 assert.equal((await call(env,'/board/delete',{person:'Rei',id:boardId})).status,200);
 const ryoJwt=['e30',Buffer.from(JSON.stringify({sub:'101',exp:Math.floor(Date.now()/1000)+86400})).toString('base64url'),'sig'].join('.');
 assert.equal((await call(env,'/tarot',{person:'Ryo',target:'Marvin',action:'remove'},{'X-AniList-Token':ryoJwt})).status,200);
 assert.equal(legacy.counts.delete,0,'delete never burns KV delete quota');
 assert.deepEqual((await call(env,'/board')).body.notes,[],'deleted board note stays gone');
 assert.deepEqual((await call(env,'/tarot')).body.cards,{},'deleted tarot card stays gone');
 assert.equal((await worker.fetch(new Request('https://votes.test/tarot/image?p=Marvin'),env)).status,404);
});

test('GET /source-health uses in-memory cache and performs zero KV operations',async t=>{
 const legacy=countedKv();
 const env={SITE_ORIGIN:origin,AWARDS:legacy,TEST_NOW:String(Date.parse('2026-12-05T12:00:00Z'))};
 const realFetch=globalThis.fetch;
 let probes=0;
 globalThis.fetch=async(url,init)=>{
  if(String(url)==='https://aniworld.to/animes'){probes++;return new Response('<a href="/anime/stream/frieren">Frieren</a>',{status:200});}
  return realFetch(url,init);
 };
 t.after(()=>{globalThis.fetch=realFetch;});

 const r1=await call(env,'/source-health');
 assert.equal(r1.status,200);
 assert.equal(r1.body.aniworld,'up');
 assert.equal(probes,1);

 const r2=await call(env,'/source-health');
 assert.equal(r2.status,200);
 assert.equal(r2.body.aniworld,'up');
 assert.equal(probes,1,'second call hits isolate cache');
 assert.deepEqual(legacy.counts,{get:0,getWithMetadata:0,put:0,delete:0,list:0},'source-health never touches KV');
});

test('DO stays online when legacy KV returns 429 and retries migration once KV recovers; also runs without KV binding',async()=>{
 const now=Date.parse('2026-12-01T18:00:00Z');
 const until=new Date(now+86400000).toISOString();
 const boardId='33333333-3333-4333-8333-333333333333';
 const backing=countedKv({
  ['board:'+boardId]:{value:'1',metadata:{person:'Rei',text:'Aus KV',at:new Date(now-3600000).toISOString(),until}},
  'announcements':JSON.stringify([{id:'a1',title:'Hallo',body:'KV',at:new Date(now-3600000).toISOString()}]),
 });
 let quotaExceeded=true;
 const flakyKv={
  async get(k,o){if(quotaExceeded)throw new Error('KV GET failed: 429 Too Many Requests');return backing.get(k,o);},
  async getWithMetadata(k,o){if(quotaExceeded)throw new Error('KV GET failed: 429 Too Many Requests');return backing.getWithMetadata(k,o);},
  async list(o){if(quotaExceeded)throw new Error('KV LIST failed: 429 Too Many Requests');return backing.list(o);},
  async put(k,v,o){return backing.put(k,v,o);},
  async delete(k){return backing.delete(k);},
 };
 const env={SITE_ORIGIN:origin,AWARDS:flakyKv,TEST_NOW:String(now)};
 bindLedger(env);

 // While KV is returning 429, endpoints still succeed using DO SQLite instead of failing with 500
 assert.equal((await call(env,'/board')).status,200);
 assert.equal((await call(env,'/announcements')).status,200);
 const posted=await call(env,'/board',{person:'Rei',text:'Neu trotz KV-Limit',until:'week'});
 assert.equal(posted.status,200);
 assert.equal((await call(env,'/board')).body.notes.length,1);

 // Once KV resets after midnight UTC, unmigrated legacy records migrate cleanly alongside new DO writes
 quotaExceeded=false;
 const afterBoard=await call(env,'/board');
 assert.equal(afterBoard.status,200);
 assert.equal(afterBoard.body.notes.length,2,'both DO note and newly migrated KV note are present');
 const afterAnn=await call(env,'/announcements');
 assert.equal(afterAnn.body.items[0].id,'a1','legacy announcements migrated once KV recovered');

 // And a Worker with no AWARDS KV binding at all still runs purely on DO SQLite
 const kvFreeEnv={SITE_ORIGIN:origin,TEST_NOW:String(now)};
 bindLedger(kvFreeEnv);
 assert.equal((await call(kvFreeEnv,'/board')).status,200);
 assert.equal((await call(kvFreeEnv,'/board',{person:'Rei',text:'Ganz ohne KV',until:'week'})).status,200);
 assert.equal((await call(kvFreeEnv,'/board')).body.notes.length,1);
});

test('the daily timer copies every ledger record never read since the move, once, and reports it',async()=>{
 const legacy=countedKv({
  'stock:Herbst 2026:Rei':JSON.stringify({person:'Rei',cash:900}),
  'profile:Blue':{value:'1',metadata:{title:'Blau'}},
  'notify:Rei':JSON.stringify({on:true}),
  'vote:Herbst 2026:Rei':'not a ledger record'
 });
 const env={SITE_ORIGIN:origin,AWARDS:legacy,TEST_NOW:String(Date.parse('2026-12-07T21:30:00Z'))};
 const controls=bindLedger(env);
 await worker.scheduled({},env);
 assert.equal(controls.records.get('stock:Herbst 2026:Rei').value,JSON.stringify({person:'Rei',cash:900}));
 assert.deepEqual(controls.records.get('profile:Blue').metadata,{title:'Blau'});
 assert.ok(controls.records.has('notify:Rei'));
 assert.ok(!controls.records.has('vote:Herbst 2026:Rei'),'non-ledger keys stay in KV');
 const status=await call(env,'/health/kv');
 assert.equal(status.body.kv.left,0);
 assert.equal(status.body.kv.imported,3);
 legacy.resetCounts();
 await worker.scheduled({},env);
 assert.equal(legacy.counts.list+legacy.counts.get+legacy.counts.getWithMetadata,0,'a finished sweep never touches KV again');
});
