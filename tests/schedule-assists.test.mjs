import test from 'node:test';
import assert from 'node:assert/strict';
import {openPage} from './harness.mjs';

test('shifted time explains the old and new slot, without another schedule edit',async()=>{
 const p=await openPage({movesFile:{moves:[],delays:[{day:'2026-10-28',show:'@20:00',minutes:30,reason:'Test'}]}});
 try{
  const button=p.document.querySelector('[data-shift-time]');
  assert.ok(button);
  await p.click(button);
  assert.equal(p.$('shiftInfo').open,true);
  assert.match(p.$('shiftInfoTimes').textContent,/20:00 → 20:30/);
  assert.match(p.$('shiftInfoReasons').textContent,/30 Min. Verspätung/);
 }finally{p.close();}
});
const login={anilistAccounts:JSON.stringify([{name:'Tester',token:'fixture-only'}]),anilistActive:'Tester',anilistUser:'Tester'};
test('a marked show appears early in own Catch-up, after release, and an isolated episode never expands the backlog',async()=>{
 const p=await openPage({storage:login,list:{1:{status:'CURRENT',progress:3}}});
 try{
  const checks=p.run(`(()=>{
   const media=lastWeekRender[0].find(item=>item.media.id===1).media;
   const item={media:slimMedia(media),episode:4,at:Date.now()+60000};
   const read=owner=>catchupRows([{media:item.media,progress:3}],[],null,soloPerson,owner);
   stash.set(soloLaterKey(),JSON.stringify({'1:4':item}));
   const future=read(true).rows.length;
   item.at=Date.now()-1;stash.set(soloLaterKey(),JSON.stringify({'1:4':item}));
   const eligible=read(true).rows[0]?.out;
   const other=read(false).rows.length;
   item.episode=100;stash.set(soloLaterKey(),JSON.stringify({'1:100':item}));
   const backlog=read(true);
   return JSON.stringify([future,eligible,other,backlog.rows.length,backlog.soloQueue[0]?.episode]);
  })()`);
  assert.deepEqual(JSON.parse(checks),[0,4,0,0,100]);
 }finally{p.close();}
});
test('"Allein nachholen" on the cards is off by default (a switch in Verhalten)',async()=>{
 const p=await openPage({storage:login,list:{1:{status:'CURRENT',progress:3}}});
 try{
  assert.equal(p.document.querySelector('[data-solo-later]'),null);
  assert.equal(p.$('soloLaterButtons').checked,false);
 }finally{p.close();}
});
const withButtons={...login,soloLaterButtons:'1'};
test('the group card can add and remove a personal episode without saving the group plan',async()=>{
 const p=await openPage({storage:withButtons,list:{1:{status:'CURRENT',progress:3}}});
 try{
  const button=()=>p.document.querySelector('.row:has(.watch[data-media="1"]) [data-solo-later]');
  await p.click(button());
  assert.equal(button().getAttribute('aria-pressed'),'true');
  assert.equal(p.state.movesSaved,undefined);
  await p.click(button());
  assert.equal(button().getAttribute('aria-pressed'),'false');
 }finally{p.close();}
});

test('a released personal episode is shown in Catch-up before the shared slot',async()=>{
 const p=await openPage({storage:withButtons,list:{1:{status:'CURRENT',progress:3}},
  listNext:{1:{episode:5,airingAt:Date.UTC(2026,10,4,14)/1000}}});
 try{
  const source=p.document.querySelector('.row:has(.watch[data-media="1"]) [data-solo-later]');
  await p.click(source);p.advance(5*3600000);
  await p.click(p.$('viewCatchup'),350);
  const tag=[...p.document.querySelectorAll('#list .catchup-tag')].find(el=>el.textContent==='Allein nachholen');
  assert.ok(tag);assert.match(tag.closest('.info').textContent,/Alpha EN/);
  assert.equal(p.state.movesSaved,undefined);
 }finally{p.close();}
});
test('Catch-up keeps an aired episode when the saved "next episode" is out of date',async()=>{
 const p=await openPage({storage:login,list:{1:{status:'CURRENT',progress:3}}});
 try{
  const out=p.run(`(()=>{
   const media={...lastWeekRender[0].find(item=>item.media.id===1).media,id:999,status:'RELEASING',episodes:12,startDate:{year:2026,month:10,day:1}};
   media.nextAiringEpisode={episode:4,airingAt:Math.floor(Date.now()/1000)-3*86400};
   return catchupRows([{media,progress:3}],[],null,'',false).rows[0]?.out;
  })()`);
  assert.equal(out,4);
 }finally{p.close();}
});
