import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// "Tauschen mit": two shows trade places in one change (this week, "Bis …" or for good); one "Rückgängig" undoes it.
// Test week Mon 26 Oct 2026: Alpha Wed 20:00, Beta Sat 19:00.
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja', 'Show Beta,Beta EN,C,Sa.,19:00,Ja,Nein'].join('\n');
const sheets = { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } };
const moveButton = (p, name) => [...p.$('list').querySelectorAll('button.move')].find(b => b.dataset.moveName === name);
const saved = p => p.state.movesSaved?.moves || p.state.movesSaved;

test('this week: Alpha and Beta swap their slots in one save', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    await p.click(moveButton(p, 'Alpha EN'));
    assert.equal(p.$('moveSwapRow').hidden, false);
    assert.match(p.$('moveSwap').selectedOptions[0].textContent, /^Sa\. 19:00 · Beta EN$/);
    await p.click(p.$('moveSwapSave'), 300); await p.click(p.$('editPreviewSave'), 300);
    const list = saved(p);
    assert.ok(Array.isArray(list), 'moves were saved');
    const by = key => list.find(m => m.show.includes(key));
    assert.deepEqual([by('alpha').tag, by('alpha').time, by('alpha').week], ['Sa.', '19:00', '2026-10-26']);
    assert.deepEqual([by('beta').tag, by('beta').time, by('beta').week], ['Mi.', '20:00', '2026-10-26']);
    assert.match(p.$('noticeText').textContent, /getauscht \(diese Woche\)/);
    assert.equal(p.$('noticeUndo').hidden, false, 'one Rückgängig for both');
  } finally { p.close(); }
});

test('"Immer": the usual slots are swapped, without a week', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    await p.click(moveButton(p, 'Beta EN'));
    await p.click(p.$('moveAlways'));
    await p.click(p.$('moveSwapSave'), 300); await p.click(p.$('editPreviewSave'), 300);
    const list = saved(p);
    assert.deepEqual(list.map(m => [m.show.includes('beta') ? 'beta' : 'alpha', m.tag, m.time, m.week]).sort(),
      [['alpha', 'Sa.', '19:00', ''], ['beta', 'Mi.', '20:00', '']]);
  } finally { p.close(); }
});

test('Rückgängig takes back both at once', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    await p.click(moveButton(p, 'Alpha EN'));
    await p.click(p.$('moveSwapSave'), 300); await p.click(p.$('editPreviewSave'), 300);
    assert.equal(saved(p).length, 2);
    await p.click(p.$('noticeUndo'), 300);
    assert.deepEqual(saved(p), []);
  } finally { p.close(); }
});

test('Today can swap with another day, preserving a long episode flag', async () => {
 const p = await openPage({storage:{movesKey:'k'},sheets,movesFile:{moves:[{show:'showalpha',title:'Show Alpha',tag:'Mi.',time:'20:00',week:'2026-10-26',long:true}]}});
 try {
  p.run("setRange('today');render(...lastWeekRender)");
  assert.equal(moveButton(p,'Beta EN'),undefined);
  await p.click(moveButton(p,'Alpha EN'));
  assert.match(p.$('moveSwap').textContent,/Beta EN/);
  await p.click(p.$('moveSwapSave'),300); await p.click(p.$('editPreviewSave'), 300);
  assert.equal(saved(p).find(m=>m.show==='showalpha').long,true);
 } finally { p.close(); }
});

test('whole slots include parallel shows omitted from Solo', async () => {
 const delta='Show Delta,Delta EN,C,Mi.,20:00,Nein,Ja';
 const groupSheets={...sheets,csv:{111:CSV+'\n'+delta}};
 const p=await openPage({storage:{movesKey:'k',mode:'solo',soloPerson:'MaRyo'},sheets:groupSheets,
  streams:{status:{},byAnilist:{},release:{}},airings:[
  {airingAt:sec(2026,9,28,14),episode:4,media:MEDIA[1]},
  {airingAt:sec(2026,9,30,16),episode:2,media:MEDIA[2]},
  {airingAt:sec(2026,9,28,15),episode:2,media:MEDIA[4]}]});
 try {
  assert.equal(moveButton(p,'Delta EN'),undefined);
  await p.click(moveButton(p,'Alpha EN'));
  assert.equal(p.$('moveBoth').hidden,false);
  await p.click(p.$('moveSwapWhole'),300);
  assert.match(p.$('editPreviewChanges').textContent,/Delta EN/);
  assert.ok([...p.$('editPreviewChanges').querySelectorAll('li')].some(row=>row.textContent.includes('Alpha EN')&&row.textContent.includes('Delta EN')));
  assert.match(p.$('editPreviewScope').textContent,/nur diese Woche/);
  assert.equal(saved(p),undefined);
  await p.click(p.$('editPreviewSave'), 300);
  assert.equal(saved(p).find(m=>m.show==='showdelta').tag,'Sa.');
  assert.equal(saved(p).find(m=>m.show==='showalpha').tag,'Sa.');
  assert.equal(saved(p).find(m=>m.show==='showbeta').tag,'Mi.');
 } finally { p.close(); }
});
