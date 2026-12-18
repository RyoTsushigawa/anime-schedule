import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// A show that rides another show's Guckplan slot (its name in the host's row, no time of its own, like
// Apothecary Diaries in Tougen's row) moves with the host, and goes back to the Guckplan with it.
// Week Mon 26 Oct 2026: Alpha Wed 20:00 for Belly; MaRyo watches Delta in Alpha's slot.
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mi.,20:00,Show Delta,Ja', 'Show Delta,Delta EN,C,Mi.,,Ja,Allein', 'Show Beta,Beta EN,C,Sa.,19:00,Ja,Nein'].join('\n');
const sheets = { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } };
const saved = p => JSON.parse(JSON.stringify(p.state.movesSaved?.moves || []));
const mv = (show, tag, time, week = '') => ({ show, title: show, tag, time, week });
const short = list => list.map(m => [m.show.replace('show', ''), m.tag, m.time, m.week]).sort();

async function save(p, before, next) {
  p.run(`moves = ${JSON.stringify(before)}`);
  await p.run(`saveMoves(${JSON.stringify(next)})`);
  await p.settle(300);
  return short(saved(p));
}

test('host moved this week: the rider comes along', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    assert.deepEqual(await save(p, [], [mv('showalpha', 'Mi.', '21:00', '2026-10-26')]),
      [['alpha', 'Mi.', '21:00', '2026-10-26'], ['delta', 'Mi.', '21:00', '2026-10-26']]);
  } finally { p.close(); }
});

test('host back on the Guckplan: the rider\'s matching "Immer" goes too, its own week move stays', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    const before = [mv('showalpha', 'Mi.', '21:00'), mv('showdelta', 'Mi.', '21:00'), mv('showdelta', 'Mi.', '19:00', '2026-10-26')];
    assert.deepEqual(await save(p, before, before.filter(m => m.show !== 'showalpha')), [['delta', 'Mi.', '19:00', '2026-10-26']]);
  } finally { p.close(); }
});

test('a rider already somewhere else, or moved in the same save, or a skip: left alone', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    assert.deepEqual(await save(p, [mv('showdelta', 'Do.', '19:00')], [mv('showdelta', 'Do.', '19:00'), mv('showalpha', 'Mi.', '21:00')]),
      [['alpha', 'Mi.', '21:00', ''], ['delta', 'Do.', '19:00', '']]);
    assert.deepEqual(await save(p, [], [mv('showalpha', 'Mi.', '21:00'), mv('showdelta', 'Fr.', '20:00')]),
      [['alpha', 'Mi.', '21:00', ''], ['delta', 'Fr.', '20:00', '']]);
    assert.deepEqual(await save(p, [], [{ ...mv('showalpha', '', '', '2026-10-26'), skip: true }]), [['alpha', '', '', '2026-10-26']]);
  } finally { p.close(); }
});

test('Beta has no rider: its moves are saved as they are', async () => {
  const p = await openPage({ storage: { movesKey: 'k' }, sheets });
  try {
    assert.deepEqual(await save(p, [], [mv('showbeta', 'So.', '19:00')]), [['beta', 'So.', '19:00', '']]);
  } finally { p.close(); }
});
