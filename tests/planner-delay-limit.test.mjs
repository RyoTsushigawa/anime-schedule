import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const core=readFileSync(new URL('../planner-core.js',import.meta.url),'utf8');
const env={
 setTimeout,clock:String,bits:mask=>{let n=0;for(;mask;mask&=mask-1)n++;return n;},
 minutesOf:s=>s?1140:null,planStarts:{standard:'19:00',days:[]},planBusy:[],planUnavailable:{},planUntil:{},planFixed:[],planBreaks:{},planMoves:'rarely',planMaxDelayDays:3,
};
const solver=runInNewContext(core+'\n({planContext,planCost,startPlan,changePlan,polishPlan,releaseDayAllowed,seedFromNow})', env);
const show=(title,day,mask=1)=>({title,sheetTitle:title,release:{day,min:1140},mask,people:['A']});
const ctx=shows=>({shows,people:['A','B'],active:shows.map((_,i)=>i),fixed:shows.map(()=>null),breakWeight:[1,1],maxDelayDays:3,moveCost:0,
 times:Array.from({length:7},()=>Array.from({length:24},(_,k)=>1140+30*k)),busy:Array.from({length:7},()=>Array(24).fill(0))});
const singleton=day=>Array.from({length:7},(_,d)=>d===day?[[0]]:[]);

test('default three-day cap wraps the week correctly, and the selected limit is a hard constraint',()=>{
 const s=show('Friday',4),c=ctx([s]);
 assert.equal(solver.releaseDayAllowed(s,0,c),true,'Friday → Monday is exactly 3 days');
 assert.equal(solver.releaseDayAllowed(s,1,c),false);
 assert.equal(solver.releaseDayAllowed(s,3,c),false,'Thursday is six days after Friday');
 assert.equal(solver.planCost(singleton(0),c,true).problems.length,0);
 assert.match(solver.planCost(singleton(1),c,true).problems.join(' '),/4 Tage nach Release · maximal 3 erlaubt/);
 assert.ok(solver.planCost(singleton(1),c)>=10000000);
 c.maxDelayDays=4;
 assert.equal(solver.planCost(singleton(1),c,true).problems.length,0);
 c.keepReleaseDay=true;
 assert.match(solver.planCost(singleton(0),c,true).problems.join(' '),/Nie verschieben/);
 assert.equal(solver.releaseDayAllowed({title:'No release'},1,c),true);
 assert.equal(solver.releaseDayAllowed({...s,episodes:1},0,{maxDelayDays:6}),false);
});

test('optimizer start, random moves, polishing and current-plan seed cannot bypass the cap',async()=>{
 const shows=[show('Friday',4),show('Wednesday',2,2),show('Tuesday',1,1)],c=ctx(shows);
 c.fixed[0]={day:3,slot:null}; // Thursday = six days after Friday; conflicting pin must not override cap
 const valid=plan=>plan.every((day,d)=>day.every(slot=>slot.every(i=>solver.releaseDayAllowed(shows[i],d,c))));
 let plan=solver.startPlan(c,false);
 assert.ok(valid(plan));
 assert.match(solver.planCost(plan,c,true).problems.join(' '),/außerhalb der erlaubten Release-Tage/);
 for(let n=0;n<1000;n++){
  const next=solver.changePlan(plan,c);
  if(next){assert.ok(valid(next));plan=next;}
 }
 assert.ok(valid(await solver.polishPlan(plan,c)));
 shows.forEach((s,i)=>s.current={day:i===0?3:s.release.day,min:1140,slot:1});
 assert.equal(solver.seedFromNow(c),null,'legacy arrangement with six-day delay cannot become a starting plan');
});

test('an incompatible untimed fixed show stays untimed on its release day and reports the pin conflict',()=>{
 env.planFixed=[{show:'Friday',day:3,slot:'none'}];
 const c=solver.planContext({shows:[show('Friday',4)],people:['A']});
 assert.equal(c.maxDelayDays,3);
 assert.equal(c.active.length,0);
 assert.equal(c.dayOnly[4][0],0);
 assert.equal(c.dayOnly[3].length,0);
 assert.match(solver.planCost(Array.from({length:7},()=>[]),c,true).problems.join(' '),/Festgelegter Tag außerhalb/);
 env.planFixed=[];
});
