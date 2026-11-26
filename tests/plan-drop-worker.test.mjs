import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{dropTarget,dropCell} from '../workers/season-votes/index.js';
const now=Date.UTC(2026,10,26,12);
const tabs=[{sheetId:17,title:'Guckplan Herbst 2026'},{sheetId:18,title:'Herbst 2026'},{sheetId:19,title:'Guckplan Sommer 2026'},{sheetId:20,title:'Guckplan Winter 2027'}];
const body={gid:'17',title:'Example',expected:'Ja',person:'Rei'};
const rows=[[],['Sort','Slot','Anime Titel','Uhrzeit','MaRyo','Rei ','Terra'],['','1','Example','20:00','Ja','Ja','Ja'],['','1','Parallel','20:00','Nein','Ja','Nein']];
test('only current Berlin-season Guckplan accepted; rejects other tabs and ambiguity',()=>{
 assert.equal(dropTarget(tabs,body,'Rei',now).tab.sheetId,17);
 for(const gid of ['18','19','20'])assert.throws(()=>dropTarget(tabs,{...body,gid},'Rei',now),{status:403});
 assert.throws(()=>dropTarget([...tabs,{sheetId:21,title:'Guckplan Fall 2026'}],body,'Rei',now),{status:403});
});
test('shared column requires explicit confirmation',()=>{
 assert.throws(()=>dropTarget(tabs,body,'Ryo',now),{status:409});
 assert.equal(dropTarget(tabs,{...body,confirmShared:true},'Marvin',now).column,'MaRyo');
});
test('exact cell only; parallel slots, duplicate titles, alternate selections and stale edits',()=>{
 assert.deepEqual(dropCell(rows,body,'Rei'),{address:'F3',previous:'Ja'});
 assert.deepEqual(dropCell(rows,{...body,title:'Parallel'},'Rei'),{address:'F4',previous:'Ja'});
 assert.throws(()=>dropCell([...rows,rows[2]],body,'Rei'),{status:409});
 assert.throws(()=>dropCell(rows,{...body,title:'Exam'},'Rei'),{status:409});
 assert.throws(()=>dropCell(rows,{...body,expected:'Alternate anime'},'Rei'),{status:400});
 assert.throws(()=>dropCell(rows,{...body,expected:'Vielleicht'},'Rei'),{status:409});
 assert.throws(()=>dropCell(rows,body,'Unknown'),{status:409});
 assert.deepEqual(rows[2],['','1','Example','20:00','Ja','Ja','Ja']);
});
test('already dropped cell is idempotent',()=>{
 const copy=structuredClone(rows);copy[2][5]='Nein';
 assert.deepEqual(dropCell(copy,body,'Rei'),{address:'F3',previous:'Nein'});
});
test('route cannot write unless explicitly enabled and requires tracker identity',async()=>{
 const req=()=>new Request('https://example.workers.dev/plan/drop',{method:'POST',headers:{Origin:'https://ryotsushigawa.github.io','Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await worker.fetch(req(),{})).status,503);
 assert.equal((await worker.fetch(req(),{ENABLE_PLAN_DROP:'1'})).status,401);
});

const response=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
async function mockDrop(run,{raw='Ja',stored='Ja',readback='Nein',updatedCells=1,actor='ReiTest',visibility='visible'}={}){
 const original=globalThis.fetch, writes=[];
 const env={ENABLE_PLAN_DROP:'1',SHEET_ID:'test-sheet',GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',GOOGLE_REFRESH_TOKEN:'test',TEST_NOW:now};
 globalThis.fetch=async(url,init={})=>{
  const u=String(url);
  if(u.includes('wrapped-profiles.json'))return response({Rei:[{provider:'anilist',name:'ReiTest'}],Terra:[{provider:'anilist',name:'TerraTest'}]});
  if(u==='https://graphql.anilist.co')return response({data:{Viewer:{name:actor}}});
  if(u.includes('oauth2.googleapis.com/token'))return response({access_token:'test-token'});
  if(u.includes('ranges=')&&u.includes('rowMetadata'))return response(visibility==='missing'?{}:{sheets:[{properties:{sheetId:17,hidden:visibility==='sheet'},data:[{startRow:2,startColumn:5,rowMetadata:[{hiddenByUser:visibility==='row',hiddenByFilter:visibility==='filter'}],columnMetadata:[{hiddenByUser:visibility==='column'}]}]}]});
  if(u.includes('fields=sheets'))return response({sheets:tabs.map(properties=>({properties}))});
  if(u.includes('A1%3AAZ2000')){
   const copy=structuredClone(rows);copy[2][5]=stored;
   return response({values:copy});
  }
  if(u.includes('/values/')&&init.method==='PUT'){
   writes.push({url:u,body:JSON.parse(init.body)});
   return response({updatedCells});
  }
  if(u.includes('valueRenderOption=FORMULA'))return response({values:[[raw]]});
  if(u.includes('/values/'))return response({values:[[readback]]});
  throw Error('Unexpected test fetch: '+u);
 };
 const send=(overrides={},undo=false)=>worker.fetch(new Request('https://example.workers.dev/plan/drop'+(undo?'/undo':''),{method:'POST',headers:{Origin:'https://ryotsushigawa.github.io','Content-Type':'application/json','X-AniList-Token':'test-'+actor},body:JSON.stringify({...body,...overrides})}),env);
 try{await run(send,writes);}finally{globalThis.fetch=original;}
}
test('authenticated route writes exactly one participant cell and confirms the value',async()=>{
 await mockDrop(async(send,writes)=>{
  const res=await send();assert.equal(res.status,200,JSON.stringify(await res.clone().json()));
  assert.equal(writes.length,1);
  assert.equal(writes[0].body.range,"'Guckplan Herbst 2026'!F3");
  assert.deepEqual(writes[0].body.values,[['Nein']]);
  assert.equal((await res.json()).previous,'Ja');
 });
});
test('formula or concurrent cell edit blocks the write',async()=>{
 for(const raw of ['=A1','Vielleicht']){
  await mockDrop(async(send,writes)=>{assert.equal((await send()).status,409);assert.equal(writes.length,0);},{raw});
 }
});
test('identity mismatch and historical target cannot write',async()=>{
 await mockDrop(async(send,writes)=>{assert.equal((await send({person:'Terra'})).status,403);assert.equal(writes.length,0);});
 await mockDrop(async(send,writes)=>{assert.equal((await send({gid:'19'})).status,403);assert.equal(writes.length,0);});
});
test('unconfirmed write is never reported as successful',async()=>{
 await mockDrop(async(send,writes)=>{assert.equal((await send()).status,502);assert.equal(writes.length,1);},{updatedCells:0});
 await mockDrop(async(send,writes)=>{assert.equal((await send()).status,409);assert.equal(writes.length,1);},{readback:'Ja'});
});
test('retry on an already dropped cell does not write again',async()=>{
 await mockDrop(async(send,writes)=>{const res=await send();assert.equal(res.status,200);assert.equal((await res.json()).unchanged,true);assert.equal(writes.length,0);},{stored:'Nein',raw:'Nein'});
});

test('alternative selection writes source row, never the alternative title row or parallel slot',()=>{
 const sample=structuredClone(rows);sample[2][5]='Parallel';sample[3][5]='Nein';
 const alt={...body,title:'Parallel',sourceTitle:'Example',expected:'Parallel'};
 assert.deepEqual(dropCell(sample,alt,'Rei'),{address:'F3',previous:'Parallel'});
 assert.throws(()=>dropCell(sample,{...alt,expected:'Wrong'},'Rei'),{status:409});
 const duplicate=structuredClone(sample);duplicate[3][5]='Ja';
 assert.throws(()=>dropCell(duplicate,alt,'Rei'),{status:409});
 assert.throws(()=>dropCell(sample,{...alt,sourceTitle:'Parallel'},'Rei'),{status:400});
 assert.deepEqual(sample[3],['','1','Parallel','20:00','Nein','Nein','Nein']);
});
test('alternative English alias is checked against the actual plan row',()=>{
 const sample=[['Anime Titel','Eng Anime Titel','Uhrzeit','Rei'],['Original','Original','20:00','English alternative'],['Alternative','English alternative','20:00','Nein']];
 assert.deepEqual(dropCell(sample,{title:'Alternative',sourceTitle:'Original',expected:'English alternative'},'Rei'),{address:'D2',previous:'English alternative'});
});

test('signed undo restores the original value and refuses modified receipts',async()=>{
 let receipt;
 await mockDrop(async(send)=>{const res=await send();assert.equal(res.status,200);receipt=(await res.json()).undoReceipt;assert.ok(receipt.signature);});
 await mockDrop(async(send,writes)=>{
  const res=await send({receipt},true);assert.equal(res.status,200,JSON.stringify(await res.clone().json()));
  assert.deepEqual(writes[0].body.values,[['Ja']]);
 },{stored:'Nein',raw:'Nein',readback:'Ja'});
 await mockDrop(async(send,writes)=>{
  const tampered={...receipt,data:receipt.data.replace('"expected":"Ja"','"expected":"Vielleicht"')};
  assert.equal((await send({receipt:tampered},true)).status,403);
  assert.equal(writes.length,0);
 },{stored:'Nein',raw:'Nein'});
 await mockDrop(async(send,writes)=>{
  assert.equal((await send({receipt},true)).status,409);assert.equal(writes.length,0);
 },{stored:'Vielleicht',raw:'Vielleicht'});
 await mockDrop(async(send,writes)=>{
  const res=await send({receipt},true);assert.equal(res.status,200);assert.equal((await res.json()).unchanged,true);assert.equal(writes.length,0);
 });
});

test('hidden or unverifiable cells cannot be changed',async()=>{
 for(const visibility of ['sheet','row','filter','column','missing']){
  await mockDrop(async(send,writes)=>{
   assert.equal((await send()).status,visibility==='missing'?503:409);
   assert.equal(writes.length,0);
  },{visibility});
 }
});
test('status endpoint advertises only configured rollout',async()=>{
 const req=()=>new Request('https://example.workers.dev/plan/drop/status',{headers:{Origin:'https://ryotsushigawa.github.io'}});
 for(const [env,enabled] of [[{},false],[{ENABLE_PLAN_DROP:'1'},false],[{ENABLE_PLAN_DROP:'1',SHEET_ID:'test',GOOGLE_CLIENT_SECRET:'test'},true]]){
  const res=await worker.fetch(req(),env);
  assert.equal(res.status,200);assert.deepEqual(await res.json(),{enabled});
 }
});
