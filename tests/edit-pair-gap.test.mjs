import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openPage, MEDIA, sec } from './harness.mjs';
// Edit, 22 Dec 2026: two picks go "Parallel" or "Nacheinander", "Lücke schließen" on a day heading, and
// "Wiederholen" after an undo. Week Mon 26 Oct 2026, all on Wednesday 28 Oct.
const dragMoves = readFileSync(new URL('../drag-moves.js', import.meta.url), 'utf8'); // the page loads it with Edit
const HEAD = 'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly';
const line = (name, time, a = 'Ja', b = 'Ja') => `Show ${name},${name} EN,C,Mi.,${time},${a},${b}`;
const airing = (id, hour = 10, minute = 0) => ({ airingAt: sec(2026, 9, 28, hour, minute), episode: 4, media: MEDIA[id] });
const open = async (lines, airings = [1, 2, 3].map(id => airing(id)), opts = {}) => {
  const p = await openPage({
    storage: { movesKey: 'k', time: 'watch' },
    airings,
    sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: [HEAD, ...lines].join('\n') } },
    ...opts
  });
  await p.settle(300);
  await p.click(p.$('editSchedule'), 200);
  p.run(dragMoves);
  return p;
};
const saved = p => (p.state.movesSaved?.moves || p.state.movesSaved || []).map(m => [m.show.replace('show', ''), m.time, m.week]).sort();
const pick = (p, name) =>
  p.click([...p.$('list').querySelectorAll('button.move')].find(b => b.dataset.moveName === name + ' EN').closest('.row').querySelector('.bulk-skip-pick'));
const pair = p => p.document.querySelector('[data-pick-pair]');
const gap = p => p.document.querySelector('.day[data-date="2026-10-28"] .close-gap');
const WEEK = '2026-10-26';

test('Parallel: the later show goes into the earlier slot; asks first when someone watches both', async () => {
  const p = await open([line('Alpha', '20:00', 'Ja', 'Nein'), line('Beta', '20:30'), line('Gamma', '21:00')]);
  try {
    await pick(p, 'Alpha');
    assert.equal(pair(p).hidden, true);
    await pick(p, 'Beta');
    assert.equal(pair(p).textContent, 'Parallel');
    await p.click(pair(p), 300);
    assert.equal(p.$('editPreview').open, true);
    assert.match(p.$('editPreviewWarnings').textContent, /überschneiden sich für MaRyo/);
    assert.equal(p.state.movesSaved, undefined, 'nothing saved yet');
    await p.click(p.$('editPreviewSave'), 300);
    assert.deepEqual(saved(p), [['beta', '20:00', WEEK]]);
  } finally { p.close(); }
});

test('Parallel: into the later slot when the later show is not out by the earlier one', async () => {
  const p = await open([line('Alpha', '20:00'), line('Beta', '21:00')], [airing(1), airing(2, 19, 30)]);
  try {
    await pick(p, 'Alpha');
    await pick(p, 'Beta');
    await p.click(pair(p), 300);
    if (p.$('editPreview').open) await p.click(p.$('editPreviewSave'), 300);
    assert.deepEqual(saved(p), [['alpha', '21:00', WEEK]]);
  } finally { p.close(); }
});

test('Nacheinander: the second one gets the next slot, later shows move on', async () => {
  const p = await open([line('Alpha', '20:00', 'Ja', 'Nein'), line('Beta', '20:00', 'Nein', 'Ja'), line('Gamma', '20:30')]);
  try {
    await pick(p, 'Alpha');
    await pick(p, 'Beta');
    assert.equal(pair(p).textContent, 'Nacheinander');
    await p.click(pair(p), 300);
    assert.deepEqual(saved(p), [['beta', '20:30', WEEK], ['gamma', '21:00', WEEK]]);
  } finally { p.close(); }
});

test("Nacheinander: a show riding the other's Guckplan slot goes last, its host stays", async () => {
  const p = await open(
    ['Show Alpha,Alpha EN,C,Mi.,,Ja,Allein', 'Show Beta,Beta EN,C,Mi.,20:00,Show Alpha,Ja'],
    [airing(1), airing(2)]
  );
  try {
    await pick(p, 'Alpha');
    await pick(p, 'Beta');
    assert.equal(pair(p).textContent, 'Nacheinander');
    await p.click(pair(p), 300);
    assert.deepEqual(saved(p), [['alpha', '20:30', WEEK]]);
  } finally { p.close(); }
});

test('Lücke schließen: later shows move up, never before their release; only where there is a gap', async () => {
  const p = await open(
    [line('Alpha', '19:00'), line('Beta', '20:00'), line('Gamma', '21:30')],
    [airing(1), airing(2), airing(3, 19, 30)] // Gamma: out 20:30 Berlin
  );
  try {
    assert.ok(gap(p));
    await p.click(gap(p), 300);
    assert.deepEqual(saved(p), [['beta', '19:30', WEEK], ['gamma', '20:30', WEEK]]);
    assert.match(p.$('noticeText').textContent, /2 Serien rücken vor/);
    await p.settle(300);
    assert.equal(gap(p), null, 'nothing left to close, so no button');
  } finally { p.close(); }
});

test('Lücke schließen: no button without a gap, with "Zeiten beibehalten" or for Dauerhaft', async () => {
  const full = await open([line('Alpha', '20:00'), line('Beta', '20:30')], [airing(1), airing(2)]);
  try {
    assert.equal(gap(full), null);
  } finally { full.close(); }
  const p = await open([line('Alpha', '19:00'), line('Beta', '20:00')], [airing(1), airing(2)]);
  try {
    assert.ok(gap(p));
    await p.click(p.document.querySelector('[data-edit-scope="always"]'), 100);
    assert.equal(gap(p), null);
    await p.click(p.document.querySelector('[data-edit-scope="week"]'), 100);
    assert.ok(gap(p));
    await p.click(p.document.querySelector('[data-pause-shift="2026-10-28"]'), 400);
    assert.equal(gap(p), null);
  } finally { p.close(); }
});

test('Wiederholen after Rückgängig brings the edit back, and it can be undone again', async () => {
  const p = await open([line('Alpha', '19:00'), line('Beta', '20:00')], [airing(1), airing(2)]);
  try {
    await p.click(gap(p), 300);
    const done = saved(p);
    assert.equal(done.length, 1);
    await p.click(p.$('noticeUndo'), 300);
    assert.deepEqual(saved(p), []);
    assert.equal(p.$('noticeUndo').textContent, 'Wiederholen');
    assert.equal(p.$('scheduleUndoHistory').hidden, true, 'a redo is not in the history');
    await p.click(p.$('noticeUndo'), 300);
    assert.deepEqual(saved(p), done);
    assert.equal(p.$('noticeUndo').textContent, 'Rückgängig');
    assert.match(p.$('scheduleUndoHistory').textContent, /\(1\)/);
    await p.click(p.$('scheduleUndoHistory'), 300);
    assert.deepEqual(saved(p), []);
  } finally { p.close(); }
});

test('a past week says so in the Edit bar', async () => {
  const p = await open([line('Alpha', '19:00')], [airing(1)]);
  try {
    const hint = () => p.document.querySelector('.edit-bar-hint').textContent;
    assert.match(hint(), /Auf eine Serie ziehen/);
    await p.click(p.$('prev'), 400);
    assert.match(hint(), /^Vergangene Woche, 19\. Okt\. bis 25\. Okt\.$/);
    await p.click(p.$('next'), 400);
    assert.match(hint(), /Auf eine Serie ziehen/);
  } finally { p.close(); }
});
