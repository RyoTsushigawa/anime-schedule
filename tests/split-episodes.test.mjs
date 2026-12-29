import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openPage, MEDIA, sec } from './harness.mjs';
// "Folgen aufteilen": episodes released at once, spread over several evenings (22 Dec 2026)
const id = 2;
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Beta,Beta EN,C,Mi.,20:00,Ja,Ja', 'Show Gamma,Gamma EN,C,Mi.,20:30,Ja,Ja'].join('\n');
const sheets = { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } };
const airings = [
  ...Array.from({ length: 7 }, (_, i) => ({ airingAt: sec(2026, 9, 28, 10), episode: i + 1, media: { ...MEDIA[2], episodes: 18 } })),
  { airingAt: sec(2026, 9, 28, 11), episode: 4, media: MEDIA[3] },
];
const block = (first, last, day, extra = {}) => ({ show: `extra:${id}:${first}`, title: 'Beta EN', extra: true, media: MEDIA[2], first, last, out: 7, from: '2026-10-28', day, time: '', week: '2026-10-26', ...extra });
const open = async (moves = []) => {
  const p = await openPage({ airings, sheets, movesFile: { moves }, storage: { movesKey: 'fixture-only', mode: 'solo', soloPerson: 'MaRyo', time: 'both' } });
  await p.settle(500);
  return p;
};
const row = (p, day, name) => [...p.document.querySelectorAll(`#list .day[data-date="${day}"] .row`)].find(r => r.textContent.includes(name));

test('seven episodes at once keep seven slots free and are not called a double premiere', async t => {
  const p = await open();
  t.after(() => p.close());
  const beta = row(p, '2026-10-28', 'Beta EN');
  assert.match(beta.textContent, /1–7/);
  assert.doesNotMatch(beta.textContent, /Doppel/);
  assert.equal(beta.dataset.len, '7');
  assert.match(row(p, '2026-10-28', 'Gamma EN').textContent, /23:30/);
});

test('blocks take their own evenings and slots, the release evening is free', async t => {
  const p = await open([block(1, 3, '2026-10-29'), block(4, 7, '2026-10-30')]);
  t.after(() => p.close());
  assert.equal(row(p, '2026-10-28', 'Beta EN'), undefined);
  const first = row(p, '2026-10-29', 'Beta EN'), second = row(p, '2026-10-30', 'Beta EN');
  assert.match(first.textContent, /1–3/);
  assert.match(first.textContent, /Teil 1 von 2/);
  assert.doesNotMatch(first.textContent, /Nachholen/);
  assert.equal(first.dataset.len, '3');
  assert.match(second.textContent, /4–7/);
  assert.equal(second.dataset.len, '4');
});

test('blocks in the next week: due on their evening, not on the release day', async t => {
  const p = await open([block(1, 3, '2026-11-03', { week: '2026-11-02' }), block(4, 7, '2026-11-04', { week: '2026-11-02' })]);
  t.after(() => p.close());
  assert.equal(p.$('list').textContent.includes('Beta EN'), false);
  const due = p.run(`catchupWeekTiming(null).watch.get('2:4')`);
  assert.equal(new Date(due * 1000).getDate(), 4);
});

test('the dialog: 3 + 4 by default, saved with week and episodes, refuses the same evening twice, undone again', async t => {
  const p = await open();
  t.after(() => p.close());
  p.run(`document.body.classList.contains('editing') || $('editSchedule').click()`);
  await p.settle(300);
  await p.click(row(p, '2026-10-28', 'Beta EN').querySelector('.move'));
  assert.equal(p.$('moveSplit').hidden, false);
  await p.click(p.$('moveSplit'));
  assert.equal(p.$('splitDlg').open, true);
  const pick = (i, part, value) => {
    const el = p.document.querySelector(`#splitBlocks [data-block="${i}"] [data-part="${part}"]`);
    el.value = value;
    el.dispatchEvent(new p.window.Event('change', { bubbles: true }));
  };
  pick(0, 'day', '2026-11-03');
  pick(1, 'day', '2026-11-03');
  await p.click(p.$('splitSave'));
  assert.match(p.$('splitMsg').textContent, /nacheinander/);
  assert.equal(p.$('splitDlg').open, true);
  pick(1, 'day', '2026-11-04');
  pick(1, 'time', '2030');
  await p.click(p.$('splitSave'), 600);
  const saved = p.run(`JSON.stringify(moves.filter(isBlock).map(({ show, first, last, day, time, week }) => ({ show, first, last, day, time, week })))`);
  assert.deepEqual(JSON.parse(saved), [
    { show: 'extra:2:1', first: 1, last: 3, day: '2026-11-03', time: '', week: '2026-11-02' },
    { show: 'extra:2:4', first: 4, last: 7, day: '2026-11-04', time: '20:30', week: '2026-11-02' },
  ]);
  // open it again from a block, a third evening, and back to one release
  p.run(`openSplit(moves.find(isBlock))`);
  await p.click(p.$('splitAdd'));
  assert.deepEqual(JSON.parse(p.run(`JSON.stringify(split.blocks.map(b => b.last))`)), [3, 6, 7]);
  await p.click(p.$('splitRemove'), 600);
  assert.equal(p.run(`moves.filter(isBlock).length`), 0);
});

test('Discord message: the real number of episodes, for the whole release and for each part', async t => {
  const message = (p, day) => p.run(`discordMessage(discordDay('${day}'))`);
  const whole = await open();
  t.after(() => whole.close());
  assert.match(message(whole, '2026-10-28'), /Beta EN \(x7\)/);
  const parts = await open([block(1, 3, '2026-10-29'), block(4, 7, '2026-10-30')]);
  t.after(() => parts.close());
  assert.match(message(parts, '2026-10-29'), /Beta EN \(x3\)/);
  assert.match(message(parts, '2026-10-30'), /Beta EN \(x4\)/);
});

test('a show moved into a block\'s slot pushes the block on instead of lying over it', async t => {
  const p = await open([block(1, 3, '2026-10-28', { time: '20:00' }), block(4, 7, '2026-10-30')]);
  t.after(() => p.close());
  await p.click(p.$('editSchedule'), 200);
  p.run(readFileSync(new URL('../drag-moves.js', import.meta.url), 'utf8')); // the page loads it with Edit
  const gamma = row(p, '2026-10-28', 'Gamma EN');
  await p.click(gamma.querySelector('.bulk-skip-pick'));
  assert.equal(p.run("placePicks('Mi.', '20:00')"), '');
  await p.settle(400);
  const list = (p.state.movesSaved?.moves || p.state.movesSaved).map(m => [m.show, m.day || m.tag, m.time]);
  assert.deepEqual(list.find(([show]) => show === `extra:${id}:1`), [`extra:${id}:1`, '2026-10-28', '20:30']);
  assert.deepEqual(list.find(([show]) => show === `extra:${id}:4`), [`extra:${id}:4`, '2026-10-30', '']);
  assert.deepEqual(list.find(([show]) => show === 'showgamma'), ['showgamma', 'Mi.', '20:00']);
});
