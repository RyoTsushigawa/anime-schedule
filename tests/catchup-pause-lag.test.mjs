import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec } from './harness.mjs';
// Catch-up for shows without an AniList date for the next episode, and for a saved date that has passed.
// The clock starts Wed 28 Oct 12:00; Alpha's slot is Wednesday 20:00. LiveChart's dates (streams-de.json)
// are German release times under Japanese episode numbers.
const open = async ({ status = 'RELEASING', episodes = 12, progress = 2, next = null, lag = 0, airings, liveNext = null }, hours) => {
  const p = await openPage({
    storage: { soloPerson: 'MaRyo' },
    list: { 1: { status: 'CURRENT', progress } },
    listNext: { 1: next },
    media: { 1: { status, episodes } },
    streams: {
      generated: new Date().toISOString(), byAnilist: {}, release: lag ? { 1: { lag, offset: 3600 } } : {},
      status: { 1: { titles: ['Show Alpha', 'Alpha EN'], next: liveNext, airings } }
    }
  });
  try {
    p.advance(hours * 3600000);
    await p.click(p.$('viewWeek'));
    await p.click(p.$('viewCatchup'));
    const row = [...p.$('list').querySelectorAll('*')].find(e => /Alpha EN/.test(e.textContent) && /\d+ offen/.test(e.textContent));
    return row ? Number(row.textContent.match(/(\d+) offen/)[1]) : 0;
  } finally { p.close(); }
};
const twoAired = [{ episode: 3, at: sec(2026, 9, 21, 14) }, { episode: 4, at: sec(2026, 9, 28, 14) }];

test('a finale before AniList says FINISHED (no next date) still counts, from its watch slot on', async () => {
  assert.equal(await open({ episodes: 4, airings: twoAired }, 4), 1); // 16:00: episode 4 aired, slot at 20:00
  assert.equal(await open({ episodes: 4, airings: twoAired }, 10), 2); // 22:00
});
test('a show on a break with no date announced keeps its aired episodes', async () => {
  assert.equal(await open({ status: 'HIATUS', airings: twoAired }, 10), 2);
});
test('after the Japanese finale a show 4 weeks behind counts only what came out in Germany', async () => {
  // German episode 8 (JP 12) came out last Wednesday, episode 9 (JP 13) today at 16:00, 10-12 in the coming weeks
  const behind = { status: 'FINISHED', progress: 7, lag: 4,
    airings: [{ episode: 12, at: sec(2026, 9, 21, 15) }], liveNext: { episode: 13, at: sec(2026, 9, 28, 15) } };
  assert.equal(await open(behind, 0), 1);
  assert.equal(await open(behind, 10), 2);
});
test('a saved next date that passed during a break does not count the postponed episode', async () => {
  // episode 5 was due 21 Oct (saved), LiveChart now has it on 11 Nov
  const paused = { progress: 4, next: { episode: 5, airingAt: sec(2026, 9, 21, 14) },
    airings: twoAired, liveNext: { episode: 5, at: sec(2026, 10, 11, 14) } };
  assert.equal(await open(paused, 10), 0);
});
