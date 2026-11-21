import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

test('refreshing the shared collection cannot replace an edit made while the request was pending',async()=>{
 const source=readFileSync(new URL('../masterset/shared-collection.js',import.meta.url),'utf8');
 const Client=vm.runInNewContext(source+'\nCollectionSharing.Client');
 let state={owned:{},added:[]}, finish;
 const client=new Client({getState:()=>state,setCollection:next=>{state=next;},status:()=>{},
  storage:{getItem:()=>null},fetcher:()=>new Promise(resolve=>{finish=resolve;})});
 client.ready=true;
 const pending=client.refresh();
 state={owned:{piplup:true},added:[]};
 finish({ok:true,json:async()=>({updated:'2026-11-21T18:00:00Z',owned:{other:true},added:[]})});
 await pending;
 assert.deepEqual(state.owned,{piplup:true});
});
