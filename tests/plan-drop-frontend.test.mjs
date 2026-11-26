import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../app-progress.js',import.meta.url),'utf8');
const segment=source.slice(source.indexOf('// Drop Sync is opt-out'),source.indexOf('function remember(records'));
function fixture({enabled=true,query='',available=true,status='DROPPED',provider='anilist'}={}){
 const account={name:'Tester',token:'test-only',provider};
 const show={romaji:'Example'},sheet={shows:[show],catalog:[]};
 const tab={gid:'17',start:new Date(2026,9,1).getTime()};
 const requests=[];
 const state={account,status,available,enabled};
 const build=new Function('state','show','sheet','tab','requests','query', 'const stash={get:()=>state.enabled?"1":"0"},location={search:query},tabs=[tab],VOTES_URL="https://official.invalid",savedGroupCode=()=>"",planDropSource=()=>({title:"Example",expected:"Ja"});let auth=state.account;const entryForAccount=async()=>({status:state.status});const fetch=async(url,opts)=>{requests.push({url,opts});return {ok:true,json:async()=>url.endsWith("/status")?{enabled:state.available}:{ok:true,undoReceipt:{data:"receipt"}}}};'+segment+'return {planDropContext,attachPlanDrop,setAuth:a=>auth=a};');
 const api=build(state,show,sheet,tab,requests,query);
 return {api,account,show,sheet,requests,state,context:()=>api.planDropContext(show,new Map([['17',sheet]]),'Rei',account,new Date('2026-11-26T12:00:00Z'))};
}
test('current official plan context is opt-out and historical/custom sheets are excluded',()=>{
 const f=fixture();
 assert.deepEqual(f.context(),{title:'Example',expected:'Ja',gid:'17',person:'Rei',shared:false});
 assert.equal(fixture({enabled:false}).context(),null);
 assert.equal(fixture({query:'?sheet=custom'}).context(),null);
 assert.equal(f.api.planDropContext(f.show,new Map([['17',f.sheet]]),'Rei',f.account,new Date('2027-01-01T00:00:00Z')),null);
});
test('retry when capability unavailable sends no write and retains recovery',async()=>{
 const f=fixture({available:false});const r={mediaId:1};
 f.api.attachPlanDrop(r,f.context(),f.account);
 await assert.rejects(r.retryPlanDrop(),/nicht verfügbar/);
 assert.equal(r.planDrop.attempted,false);
 assert.equal(f.requests.length,1);
 f.state.available=true;
 await r.retryPlanDrop();
 assert.equal(r.planDrop.pending,false);
 assert.deepEqual(r.planDrop.receipt,{data:'receipt'});
 assert.equal(f.requests.at(-1).opts.headers['X-AniList-Token'],'test-only');
 assert.equal(r.retryPlanDrop,undefined);
});
test('retry refuses changed tracker status, account, or opt-out',async()=>{
 for(const mode of ['status','account','optout']){
  const f=fixture();const r={mediaId:1};f.api.attachPlanDrop(r,f.context(),f.account);
  if(mode==='status')f.state.status='CURRENT';
  if(mode==='account')f.api.setAuth({name:'Other'});
  if(mode==='optout')f.state.enabled=false;
  await assert.rejects(r.retryPlanDrop());
  assert.equal(f.requests.some(x=>x.opts.method==='POST'),false);
 }
});
test('MAL credentials use only the official endpoint and correct header',async()=>{
 const f=fixture({provider:'mal'});const r={mediaId:1};f.api.attachPlanDrop(r,f.context(),f.account);await r.retryPlanDrop();
 const request=f.requests.at(-1);assert.equal(request.url,'https://official.invalid/plan/drop');
 assert.equal(request.opts.headers['X-MAL-Token'],'test-only');assert.equal(request.opts.headers['X-AniList-Token'],undefined);
});
