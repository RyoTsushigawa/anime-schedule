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

test('ledger records come only from the Durable Object: an old KV copy is never read again',async()=>{
 const old=countedKv({'stock:Herbst 2026:Rei':JSON.stringify({person:'Rei',cash:900}),'profile:Blue':{value:'1',metadata:{title:'Blau'}}});
 const env={SITE_ORIGIN:origin,AWARDS:old,TEST_NOW:String(Date.parse('2026-12-07T21:30:00Z'))};
 const ledger=bindLedger(env);
 await worker.scheduled({},env).catch(()=>{});
 old.resetCounts();
 assert.equal((await call(env,'/profiles')).status,200);
 assert.equal(old.counts.get+old.counts.getWithMetadata+old.counts.list,0,'no KV reads for ledger records');
 assert.equal(ledger.records.has('stock:Herbst 2026:Rei'),false,'nothing is copied over any more');
 assert.equal((await call(env,'/health/kv')).status,404);
});

