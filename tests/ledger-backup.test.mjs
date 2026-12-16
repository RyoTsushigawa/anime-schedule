import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import {bindLedger} from './wallet-ledger-stub.mjs';
// The ledger (wallets, drafts, ballots, Pinnwand, PINs) had no copy: the owner can export it, and each Sunday's
// timer keeps one in KV (the newest 4)
const origin='https://ryotsushigawa.github.io';
function env(now){
 const data=new Map();
 return {data,SITE_ORIGIN:origin,TEST_NOW:String(Date.parse(now)),AWARDS:{get:async k=>data.get(k)??null,put:async (k,v)=>{data.set(k,v);},delete:async k=>{data.delete(k);},
  list:async ({prefix})=>({keys:[...data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})}};
}
const exportIt=(e,headers={})=>worker.fetch(new Request('https://votes.test/ledger/export',{headers:{Origin:origin,...headers}}),e);

test('owner export: only with the GitHub key; every record, images as base64', async()=>{
 const e=env('2026-12-16T09:00:00Z');
 const ledger=bindLedger(e);
 ledger.records.set('board:1','{"text":"Hallo"}');
 ledger.records.set('tarot:Mia',{__kv:1,value:new Uint8Array([1,2,3]).buffer,metadata:null,expiration:null});
 assert.equal((await exportIt(e)).status,401);
 assert.equal((await exportIt(e,{'X-Owner-Key':'nope'})).status,403);
 const r=await exportIt(e,{'X-Owner-Key':'owner-key'});
 assert.equal(r.status,200);
 const body=await r.json();
 assert.equal(body.records['board:1'],'{"text":"Hallo"}');
 assert.deepEqual(body.records['tarot:Mia'].value,{b64:'AQID'});
});

test('Sunday timer: a copy in KV, the newest 4 kept; other days none', async()=>{
 const e=env('2026-12-19T21:30:00Z');
 const ledger=bindLedger(e);
 ledger.records.set('pin:Mia','{"salt":"s","hash":"h"}');
 await worker.scheduled({},e);
 assert.deepEqual([...e.data.keys()].filter(k=>k.startsWith('ledger-backup:')),[],'Saturday');
 for(const day of ['2026-11-22','2026-11-29','2026-12-06','2026-12-13'])e.data.set('ledger-backup:'+day,'{}');
 e.TEST_NOW=String(Date.parse('2026-12-20T21:30:00Z'));
 await worker.scheduled({},e);
 assert.deepEqual([...e.data.keys()].filter(k=>k.startsWith('ledger-backup:')).sort(),
  ['ledger-backup:2026-11-29','ledger-backup:2026-12-06','ledger-backup:2026-12-13','ledger-backup:2026-12-20']);
 assert.equal(JSON.parse(e.data.get('ledger-backup:2026-12-20')).records['pin:Mia'],'{"salt":"s","hash":"h"}');
});

test('restore: owner only; a weekly copy replaces the ledger, the state before is kept to undo it', async()=>{
 const e=env('2026-12-20T21:30:00Z');
 const ledger=bindLedger(e);
 ledger.records.set('board:1','{"text":"alt"}');
 ledger.records.set('tarot:Mia',{__kv:1,value:new Uint8Array([1,2,3]).buffer,metadata:null,expiration:null});
 await worker.scheduled({},e);
 ledger.records.delete('board:1');
 ledger.records.set('board:2','{"text":"neu"}');
 const restore=(body,headers={'X-Owner-Key':'owner-key'})=>worker.fetch(new Request('https://votes.test/ledger/restore',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)}),e);
 assert.equal((await restore({day:'2026-12-20'},{})).status,401);
 assert.equal((await restore({day:'2026-12-13'})).status,404);
 assert.equal((await restore({day:'../x'})).status,400);
 const r=await restore({day:'2026-12-20'});
 const body=await r.json();
 assert.deepEqual([body.ok,body.day,body.records],[true,'2026-12-20',ledger.records.size]);
 assert.ok(ledger.records.has('board:1')&&!ledger.records.has('board:2'));
 assert.deepEqual([...new Uint8Array(ledger.records.get('tarot:Mia').value)],[1,2,3],'images come back as bytes');
 await restore({day:'before-restore'});
 assert.ok(ledger.records.has('board:2')&&!ledger.records.has('board:1')&&ledger.records.has('tarot:Mia'),'undone');
});
