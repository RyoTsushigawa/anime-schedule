import test from 'node:test';
import assert from 'node:assert/strict';
import {openPage} from './harness.mjs';

const open=options=>openPage({...options,storage:{movesKey:'k',...options?.storage}});
const openMove=p=>p.click(p.document.querySelector('.move[data-move-name="Alpha EN"]'));
function input(p,id,value) {
 p.$(id).value=value;
 p.$(id).dispatchEvent(new p.window.Event('input',{bubbles:true}));
}
test('swap previews both shows and a release warning before saving',async()=>{
 const p=await open();
 try{
  await openMove(p);
  p.$('moveSwapSave').focus();
  await p.click(p.$('moveSwapSave'));
  assert.equal(p.state.movesSaved,undefined);
  assert.match(p.$('editPreviewScope').textContent,/nur diese Woche/);
  assert.match(p.$('editPreviewChanges').textContent,/Alpha EN.*Mi\. 20:00.*Sa\. 19:00/s);
  assert.match(p.$('editPreviewChanges').textContent,/Beta EN.*Sa\. 19:00.*Mi\. 20:00/s);
  assert.match(p.$('editPreviewWarnings').textContent,/Beta EN.*erscheint erst/);
  p.$('editPreview').close();
  assert.equal(p.document.activeElement,p.$('moveSwapSave'));
  assert.equal(p.state.movesSaved,undefined);
 }finally{p.close();}
});
test('a change while the preview is open blocks confirmation',async()=>{
 const p=await open();
 try{
  await openMove(p);input(p,'moveTime','21:30');await p.click(p.$('moveSave'));
  p.run("moves=moves.concat({show:'showbeta',week:'2026-10-26',tag:'Sa.',time:'20:00'})");
  await p.click(p.$('editPreviewSave'));
  assert.equal(p.state.movesSaved,undefined);
  assert.match(p.$('editPreviewStatus').textContent,/Plan hat sich geändert/);
 }finally{p.close();}
});
test('move draft survives reload and is cleared by a confirmed save',async()=>{
 const first=await open();
 await openMove(first);input(first,'moveTime','21:30');
 const storage=first.storage();first.close();
 const p=await open({storage});
 try{
  await openMove(p);
  assert.equal(p.$('moveTime').value,'21:30');
  assert.match(p.$('moveDraft').textContent,/wiederhergestellt/);
  await p.click(p.$('moveSave'));await p.click(p.$('editPreviewSave'),300);
  assert.equal(p.state.movesSaved.moves.find(m=>m.show==='showalpha').time,'21:30');
  assert.equal(Object.keys(p.storage()).some(k=>k.startsWith('editDraft:v1:')),false);
 }finally{p.close();}
});
test('stale drafts need explicit restore',async()=>{
 const p=await open();
 try{
  await openMove(p);input(p,'moveTime','21:30');p.$('moveDlg').close();
  p.run("moves=moves.concat({show:'showalpha',week:'2026-10-26',tag:'Mi.',time:'20:30'});render(...lastWeekRender)");
  await openMove(p);assert.equal(p.$('moveTime').value,'20:30');
  assert.match(p.$('moveDraft').textContent,/Plan hat sich.*geändert/);
  await p.click(p.$('moveDraft').querySelector('button'));
  assert.equal(p.$('moveTime').value,'21:30');assert.equal(p.state.movesSaved,undefined);
 }finally{p.close();}
});
test('day editor restores its draft and preview only saves on confirmation',async()=>{
 const p=await open();
 try{
  const day=()=>p.document.querySelector('.day[data-date="2026-10-28"] [data-day-edit]');
  await p.click(day());input(p,'dayText','21:30 Alpha EN\n');p.$('dayDlg').close();
  await p.click(day());assert.equal(p.$('dayText').value,'21:30 Alpha EN\n');
  await p.click(p.$('daySave'));
  assert.match(p.$('editPreviewChanges').textContent,/Mi\. 20:00.*Mi\. 21:30/s);
  assert.equal(p.state.movesSaved,undefined);
  await p.click(p.$('editPreviewSave'),300);
  assert.equal(p.state.movesSaved.moves.find(m=>m.show==='showalpha').time,'21:30');
 }finally{p.close();}
});

test('typing a new time reuses the same group snapshot until the plan changes',async()=>{
 const p=await open();
 try{
  await openMove(p);
  const first=p.run('editorGroupRows()');
  input(p,'moveTime','19:30');input(p,'moveTime','21:30');
  assert.equal(p.run('editorGroupRows()'),first);
  p.run("moves=moves.concat({show:'showbeta',week:'2026-10-26',tag:'Sa.',time:'20:00'})");
  assert.notEqual(p.run('editorGroupRows()'),first);
 }finally{p.close();}
});
test('day editor lists the whole group plan in a solo view',async()=>{
 const p=await open({storage:{mode:'solo',soloPerson:'Belly'}});
 try{
  assert.equal(p.document.querySelector('.day[data-date="2026-10-31"] .move'),null);
  await p.click(p.document.querySelector('.day[data-date="2026-10-31"] [data-day-edit]'));
  assert.equal(p.$('dayText').value,'Beta EN\n');
 }finally{p.close();}
});
test('day editor: "Alle Zeiten" moves every time one slot, past midnight too',async()=>{
 const p=await open();
 try{
  await p.click(p.document.querySelector('.day[data-date="2026-10-28"] [data-day-edit]'));
  input(p,'dayText','20:00 Alpha EN\n23:30 Gamma EN\nBeta EN\n');
  await p.click(p.document.querySelector('[data-day-shift="1"]'));
  assert.equal(p.$('dayText').value,'20:30 Alpha EN\n00:00 Gamma EN\nBeta EN\n');
  await p.click(p.document.querySelector('[data-day-shift="-1"]'));
  await p.click(p.document.querySelector('[data-day-shift="-1"]'));
  assert.equal(p.$('dayText').value,'19:30 Alpha EN\n23:00 Gamma EN\nBeta EN\n');
 }finally{p.close();}
});
