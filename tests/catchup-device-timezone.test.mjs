import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec } from './harness.mjs';
// A device set to New York time (6 hours behind Germany): Alpha's finale airs Wed 28 Oct 15:00 German time and the
// group watches it at 20:00 German time. Catch-up compares with German time, not with 20:00 in New York.
process.env.TZ = 'America/New_York';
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
test('on a device in another time zone the finale waits for the German watch slot', async () => {
  assert.equal(await run(5), false); // 17:00 in Germany
});
test('and is in Catch-up once the German slot has passed', async () => {
  assert.equal(await run(9), true); // 21:00 in Germany, 15:00 in New York
});
test('the Discord text says "Heute" for the German day', async () => {
  const p = await openPage({ storage: { soloPerson: 'MaRyo' } });
  try {
    p.advance(12.5 * 3600000); // Thu 29 Oct 00:30 in Germany, still Wednesday in New York
    const today = p.run('new Date(berlinWallNow())');
    const thu = new p.window.Date(today.getFullYear(), today.getMonth(), today.getDate());
    assert.match(p.run('discordMessage')({ date: thu, groups: [] }), /^Heute/);
  } finally { p.close(); }
});
