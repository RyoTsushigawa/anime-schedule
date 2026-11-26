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
