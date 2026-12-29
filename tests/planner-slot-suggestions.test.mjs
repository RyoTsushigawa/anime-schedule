import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const source=readFileSync(new URL('../planner-core.js', import.meta.url), 'utf8') + readFileSync(new URL('../planner.js', import.meta.url), 'utf8');
function fixture(){
 const html=readFileSync(new URL('../planner.html',import.meta.url),'utf8');
 const window=new JSDOM(html,{runScripts:'outside-only'}).window;
 const w=window;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const evaluate=code=>w.eval(code);
 evaluate(`const $=id=>document.getElementById(id);
 const MAX_SLOTS=4,MAX_SIDE_BY_SIDE=3,SLOT_LENGTH=30,LATE_FROM=1380;
 const PLAN_DAYS_SHORT=['Mo.','Di.','Mi.','Do.','Fr.','Sa.','So.'];
 const PLAN_COST={slot:1,late:2,hard:10000,delay:5,keep:1,gap:2,gapSquared:2,weekGap:2};
 const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 const esc=String,planHistory=[],planOutcome={};let planView='now', planDrag;
 function showPlan(data,plan){globalThis.applied=plan;}
 const findPlan=async(ctx,progress,active)=>{progress(1);return active()?globalThis.foundPlan:null;};
 ${source.slice(source.indexOf('function planCost('),source.indexOf('function startPlan('))}
 ${source.slice(source.indexOf('const trimBreaks'),source.indexOf('let dragged = null'))}
 const work=[[ [2] ],[[0],[1]],[],[],[],[],[]];
 const ctx={active:[0,1,2],fixed:[null,null,{day:0,slot:0}],
  people:['MaRyo','Belly'],breakWeight:[1,1],moveCost:2,
  shows:[{title:'Alpha',mask:1,people:['MaRyo'],release:{day:0,min:1170}},{title:'Beta',mask:1,people:['MaRyo']},{title:'Gamma',mask:2,people:['Belly']}],
  times:Array.from({length:7},()=>[1140,1170,1200,1230]),
  busy:[[0,1,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]};
 planDrag={plan:work};
 globalThis.run=test=>eval(test);`);
 return w;
}

test('planner suggestions respect release, availability, and pinned slots',()=>{
 const w=fixture();
 try {
  const received=JSON.parse(w.run('JSON.stringify(plannerSlotSuggestions(work,ctx,0))'));
  assert.equal(received.length,3);
  assert.deepEqual(received[0].slot,{d:0,k:2,at:1200});
  assert.ok(received.every(x=>x.warnings.length===0));
  assert.ok(received.every(x=>x.plan[0][0].includes(2)));
  assert.equal(w.run('plannerSlotSuggestions(work,ctx,2).length'),0);
 } finally{w.close();}
});
test('planner lets the user preview an option and applies it with Undo available',()=>{
 const w=fixture();
 try{
  w.run('openPlanSlotSuggestions({},work,ctx,planCost(work,ctx,true))');
  const doc=w.document;
  assert.equal(doc.getElementById('planSlotApply').disabled,true);
  doc.querySelector('#planSlotOptions button').click();
  assert.match(doc.getElementById('planSlotReview').textContent,/Alpha.*Di\. 19:00 → Mo\. 20:00/);
  assert.equal(w.applied,undefined);
  doc.getElementById('planSlotApply').click();
  assert.equal(w.run('planHistory[0]===work'),true);
  assert.equal(w.run('planView'), 'suggestion');
  assert.equal(w.run('planOutcome.plan===applied'),true);
 } finally{w.close();}
});

test('a slot conflict opens suggestions with the affected show selected',()=>{
 const w=fixture();
 try{
  w.run('openPlanSlotSuggestions({},work,ctx,planCost(work,ctx,true),1)');
  assert.equal(w.document.getElementById('planSlotShow').value,'1');
 }finally{w.close();}
});

test('a single-move suggestion reports unresolved existing conflicts and a full search can resolve them',async()=>{
 const w=fixture();
 try{
  w.run(`ctx.busy = Array.from({length:7},(_,d)=>Array(4).fill(d===0?0:1));
   globalThis.foundPlan=[[[2],[0],[1]],[],[],[],[],[],[]];
   openPlanSlotSuggestions({},work,ctx,planCost(work,ctx,true),0)`);
  const doc=w.document;
  const search=[...doc.querySelectorAll('#planSlotOptions button')].find(b=>/Gesamtplan suchen/.test(b.textContent));
  assert.ok(search);
  assert.ok([...doc.querySelectorAll('#planSlotOptions button[aria-pressed]')].every(b=>!b.textContent.includes('Konfliktfrei')));
  await search.onclick();
  const best=doc.querySelector('#planSlotOptions button');
  assert.match(best.textContent,/Gesamtplan neu angeordnet.*Konfliktfrei/);
  best.click();
  assert.match(doc.getElementById('planSlotReview').textContent,/Alpha.*Beta/s);
  doc.getElementById('planSlotApply').click();
  assert.equal(w.run('planCost(globalThis.applied,ctx,true).problems.length'),0);
 }finally{w.close();}
});

test('suitable times never offer a day outside the configured release delay',()=>{
 const w=fixture();
 try{
  const result=JSON.parse(w.run('ctx.maxDelayDays=1;JSON.stringify(plannerSlotSuggestions(work,ctx,0))'));
  assert.ok(result.length);
  assert.ok(result.every(s=>s.slot.d<=1));
 }finally{w.close();}
});
test('C6: slots left out say why; C8: each option counts its conflicts per person',()=>{
 const w=fixture();
 try {
  const left=JSON.parse(w.run('JSON.stringify(plannerSlotSuggestions(work,ctx,0).rejected)'));
  const say=d=>left.filter(r=>r.d===d).map(r=>(r.at==null?'':clock(r.at)+' ')+r.why);
  const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  // Monday: Gamma keeps its fixed first slot, MaRyo can't at 19:30
  assert.deepEqual(say(0),['19:00 würde Gamma aus dem festen Slot schieben','19:30 MaRyo kann 19:30 nicht']);
  // after Thursday Alpha is more than three days late: the whole day, once
  assert.deepEqual(say(4),['4 Tage nach Release · maximal 3 erlaubt']);
  const by=JSON.parse(w.run(`JSON.stringify(conflictsByPerson({conflicts:[
   {show:0,reason:'MaRyo kann 19:00 nicht'},{show:2,reason:'Release erst um 19:30'},{show:1,reason:'MaRyo, Belly schauen in diesem Slot schon eine Serie'}]},ctx))`));
  assert.deepEqual(by,[{person:'MaRyo',count:2},{person:'Belly',count:2}]);
  w.run('openPlanSlotSuggestions({},work,ctx,planCost(work,ctx,true))');
  const doc=w.document;
  assert.equal(doc.getElementById('planSlotWhy').hidden,false);
  assert.match(doc.querySelector('#planSlotWhy summary').textContent,/Warum nicht andere Zeiten\? \(\d+\)/);
  assert.equal(doc.querySelectorAll('#planSlotOptions .plan-slot-who').length,3);
 } finally{w.close();}
});
