import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec } from './harness.mjs';
// Alpha's finale (episode 4 of 4) airs Wed 28 Oct 15:00 and AniList already says FINISHED. The group watches it
// at 20:00: like any other episode it belongs in Catch-up only once that slot has passed, not as soon as it aired.
const run = async hours => {
  const p = await openPage({
    storage: { soloPerson: 'MaRyo' },
    list: { 1: { status: 'CURRENT', progress: 3 } },
    listNext: { 1: null },
    media: { 1: { status: 'FINISHED', episodes: 4 } },
    streams: {
      generated: new Date().toISOString(), byAnilist: {}, release: {},
      status: { 1: { titles: ['Show Alpha', 'Alpha EN'], next: null, airings: [{ episode: 4, at: sec(2026, 9, 28, 14) }] } }
    }
  });
  try {
    p.advance(hours * 3600000);
    await p.click(p.$('viewWeek'));
    await p.click(p.$('viewCatchup'));
    return p.$('list').textContent.includes('Alpha EN');
  } finally { p.close(); }
};
test('a finished show whose finale the plan has not reached yet stays out of Catch-up', async () => {
  assert.equal(await run(5), false); // 16:00: aired, before the 20:00 slot
});
test('after its watch slot the finale is in Catch-up', async () => {
  assert.equal(await run(11), true); // 22:00
});
