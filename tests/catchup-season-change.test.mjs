import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec, MEDIA } from './harness.mjs';
// The week of the change to Winter 2027 (Mon 28 Dec - Sun 3 Jan): Alpha's finale from the autumn plan airs
// Wed 30 Dec and is watched Sat 2 Jan 20:00. From 1 Jan the Winter plan is current; Catch-up still knows
// Alpha's autumn slot, also when it is opened without the week view (lastWeekRender cleared).
const plan = row => ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', row].join('\n');
const herbst = plan('Show Alpha,Alpha EN,C,Sa.,20:00,Ja,Ja'), winter = plan('Show Delta,Delta EN,C,Mo.,20:00,Ja,Ja');
const inCatchup = async hours => {
  const p = await openPage({
    now: Date.UTC(2027, 0, 1, 11), // Fri 1 Jan 12:00
    sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444], ['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]],
      csv: { 333: winter, 444: winter, 111: herbst, 222: herbst } },
    storage: { soloPerson: 'MaRyo' },
    list: { 1: { status: 'CURRENT', progress: 11 } }, listNext: { 1: null },
    media: { 1: { status: 'FINISHED', episodes: 12 } },
    airings: [{ airingAt: sec(2026, 11, 30, 14), episode: 12, media: { ...MEDIA[1], status: 'FINISHED' } }],
    streams: { generated: new Date(Date.UTC(2027, 0, 1, 11)).toISOString(), byAnilist: {}, release: {},
      status: { 1: { titles: ['Show Alpha', 'Alpha EN'], next: null, airings: [{ episode: 12, at: sec(2026, 11, 30, 14) }] } } }
  });
  try {
    p.advance(hours * 3600000);
    await p.click(p.$('viewWeek'));
    p.run('lastWeekRender = null');
    await p.click(p.$('viewCatchup'));
    return p.$('list').textContent.includes('Alpha EN');
  } finally { p.close(); }
};
test('after the season change, last season\'s finale still waits for its slot', async () => {
  assert.equal(await inCatchup(0), false); // Fri 1 Jan 12:00, slot Sat 20:00
});
test('and is in Catch-up once that slot has passed', async () => {
  assert.equal(await inCatchup(34), true); // Sat 2 Jan 22:00
});
