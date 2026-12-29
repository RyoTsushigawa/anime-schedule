import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// Tauschen in the Edit bar: pick two shows (or two whole slots), they trade places in one save (this week or
// for good, as the bar says); one "Rückgängig" undoes it.
// Test week Mon 26 Oct 2026: Alpha Wed 20:00, Beta Sat 19:00.
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja', 'Show Beta,Beta EN,C,Sa.,19:00,Ja,Nein'].join('\n');
const sheets = { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } };
const moveButton = (p, name) => [...p.$('list').querySelectorAll('button.move')].find(b => b.dataset.moveName === name);
const saved = p => p.state.movesSaved?.moves || p.state.movesSaved;

const pick = (p, name) => p.click(moveButton(p, name).closest('.row').querySelector('.bulk-skip-pick'));
const edit = p => p.click(p.$('editSchedule'));
const swap = p => p.document.querySelector('[data-pick-swap]');

test('this week: Alpha and Beta swap their slots in one save', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    await edit(p);
    await pick(p, 'Alpha EN');
    assert.equal(swap(p).hidden, true, 'one pick: nothing to swap with');
    await pick(p, 'Beta EN');
    assert.equal(swap(p).hidden, false);
    await p.click(swap(p), 300);
    const list = saved(p);
    assert.ok(Array.isArray(list), 'moves were saved without a dialog');
    const by = key => list.find(m => m.show.includes(key));
    assert.deepEqual([by('alpha').tag, by('alpha').time, by('alpha').week], ['Sa.', '19:00', '2026-10-26']);
    assert.deepEqual([by('beta').tag, by('beta').time, by('beta').week], ['Mi.', '20:00', '2026-10-26']);
    assert.match(p.$('noticeText').textContent, /getauscht \(diese Woche\)/);
    assert.equal(p.$('noticeUndo').hidden, false, 'one Rückgängig for both');
    assert.equal(p.document.querySelectorAll('.bulk-skip-pick[aria-pressed="true"]').length, 0, 'the picks are cleared');
  } finally { p.close(); }
});

test('Dauerhaft: the usual slots are swapped, without a week', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    await edit(p);
    await p.click(p.document.querySelector('[data-edit-scope="always"]'));
    await pick(p, 'Beta EN');
    await pick(p, 'Alpha EN');
    await p.click(swap(p), 300);
    const list = saved(p);
    assert.deepEqual(list.map(m => [m.show.includes('beta') ? 'beta' : 'alpha', m.tag, m.time, m.week]).sort(),
      [['alpha', 'Sa.', '19:00', ''], ['beta', 'Mi.', '20:00', '']]);
  } finally { p.close(); }
});

test('Rückgängig takes back both at once', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    await edit(p);
    await pick(p, 'Alpha EN');
    await pick(p, 'Beta EN');
    await p.click(swap(p), 300);
    assert.equal(saved(p).length, 2);
    await p.click(p.$('noticeUndo'), 300);
    assert.deepEqual(saved(p), []);
  } finally { p.close(); }
});

test('a long episode keeps its flag when swapped', async () => {
 const p = await openPage({storage:{movesKey:'k'},sheets,movesFile:{moves:[{show:'showalpha',title:'Show Alpha',tag:'Mi.',time:'20:00',week:'2026-10-26',long:true}]}});
 try {
  await edit(p);
  await pick(p,'Alpha EN');
  await pick(p,'Beta EN');
  await p.click(swap(p),300);
  assert.equal(saved(p).find(m=>m.show==='showalpha').long,true);
 } finally { p.close(); }
});

test('one show of a parallel slot swaps alone; picking the whole slot swaps it with parallel shows Solo hides', async () => {
 const delta='Show Delta,Delta EN,C,Mi.,20:00,Ja,Ja';
 const groupSheets={...sheets,csv:{111:CSV+'\n'+delta}};
 const airings=[
  {airingAt:sec(2026,9,28,14),episode:4,media:MEDIA[1]},
  {airingAt:sec(2026,9,30,16),episode:2,media:MEDIA[2]},
  {airingAt:sec(2026,9,28,15),episode:2,media:MEDIA[4]}];
 const p=await openPage({storage:{movesKey:'k'},sheets:groupSheets,streams:{status:{},byAnilist:{},release:{}},airings});
 try {
  await edit(p);
  await pick(p,'Alpha EN');
  await pick(p,'Beta EN');
  await p.click(swap(p),300);
  assert.equal(saved(p).find(m=>m.show==='showalpha').tag,'Sa.');
  assert.equal(saved(p).find(m=>m.show==='showbeta').tag,'Mi.');
  assert.equal(saved(p).find(m=>m.show==='showdelta'),undefined,'Delta stays where it is');
 } finally { p.close(); }
 // Solo hides Delta, but Edit shows the whole group, so its whole slot can be picked
 const q=await openPage({storage:{movesKey:'k',mode:'solo',soloPerson:'MaRyo'},sheets:{...sheets,csv:{111:CSV+'\nShow Delta,Delta EN,C,Mi.,20:00,Nein,Ja'}},streams:{status:{},byAnilist:{},release:{}},airings});
 try {
  assert.equal(moveButton(q,'Delta EN'),undefined);
  await edit(q);
  await pick(q,'Alpha EN');
  await pick(q,'Delta EN');
  await pick(q,'Beta EN');
  await q.click(swap(q),300);
  assert.equal(saved(q).find(m=>m.show==='showdelta').tag,'Sa.');
  assert.equal(saved(q).find(m=>m.show==='showalpha').tag,'Sa.');
  assert.equal(saved(q).find(m=>m.show==='showbeta').tag,'Mi.');
 } finally { q.close(); }
});
