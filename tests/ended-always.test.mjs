import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec } from './harness.mjs';
// A save drops the "Immer" entries of last season's shows once they are over; everything else stays
const plan = (...rows) => ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', ...rows].join('\n');
const alpha = 'Show Alpha,Alpha EN,C,Sa.,20:00,Ja,Ja', delta = 'Show Delta,Delta EN,C,Mo.,20:00,Ja,Ja';
const always = { show: 'showalpha', title: 'Show Alpha', tag: 'Fr.', time: '21:00', week: '' };
const added = { show: 'showdelta', title: 'Show Delta', tag: 'Di.', time: '21:00', week: '' };
const NOW = Date.UTC(2027, 1, 5, 11);
async function saved({ now = NOW, winter = plan(delta), status = 'FINISHED', next = null, last = sec(2026, 11, 26, 14), known = true } = {}) {
  const p = await openPage({
    now,
    sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444], ['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]],
      csv: { 333: winter, 444: winter, 111: plan(alpha), 222: plan(alpha) } },
    storage: { movesKey: 'k' }, movesFile: { moves: [always] }, githubFile: { moves: [always] },
    streams: { generated: new Date(now).toISOString(), byAnilist: {}, release: {},
      status: known ? { 1: { titles: ['Show Alpha', 'Alpha EN'], next, airings: [{ episode: 12, at: last }], airingStatus: { status, episodes: 12 } } } : {} }
  });
  try {
    await p.run(`saveMoves([...moves, ${JSON.stringify(added)}])`);
    await p.settle();
    return p.state.movesSaved.moves.map(m => m.show).sort().join();
  } finally { p.close(); }
}
test('over for more than four weeks: its "Immer" entry goes with the next save', async () => {
  assert.equal(await saved(), 'showdelta');
});
test('it stays while the show may still matter', async () => {
  const both = 'showalpha,showdelta';
  assert.equal(await saved({ winter: plan(delta, alpha) }), both, 'in the new plan too');
  assert.equal(await saved({ status: 'RELEASING' }), both, 'not finished');
  assert.equal(await saved({ next: { episode: 13, at: sec(2027, 1, 8, 14) } }), both, 'an episode is still coming');
  assert.equal(await saved({ last: sec(2027, 0, 15, 14) }), both, 'a finale three weeks ago');
  assert.equal(await saved({ known: false }), both, 'nothing known about it');
  assert.equal(await saved({ now: Date.UTC(2026, 11, 20, 11), last: sec(2026, 10, 1, 14) }), both, 'its own season still runs');
});
