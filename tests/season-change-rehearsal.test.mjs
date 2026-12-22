import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec, MEDIA } from './harness.mjs';
// One season change from end to end with a small autumn and winter plan (winter from Fri 1 Jan 2027):
// Alpha ends in the change week, Beta runs on without being in the new plan, Gamma stands in both plans with another
// slot, Delta starts with two episodes and is watched after midnight. The same week with the real data:
// node tools/season-rehearsal.mjs
const plan = rows => ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', ...rows].join('\n');
const herbst = plan(['Show Alpha,Alpha EN,C,Mo.,20:00,Ja,Ja', 'Show Beta,Beta EN,C,Mi.,20:00,Ja,Ja', 'Show Gamma,Gamma EN,C,Do.,20:00,Ja,Ja']);
const winter = plan(['Show Gamma,Gamma EN,C,Fr.,21:00,Ja,Ja', 'Show Delta,Delta EN,C,Sa.,0:30,Ja,Ja']);
const show = (id, episodes, status) => ({ ...MEDIA[id], episodes, status });
const alpha = show(1, 12, 'RELEASING'), beta = show(2, 24, 'RELEASING'), gamma = show(3, 24, 'RELEASING'), delta = show(4, 12, 'RELEASING');
const airings = [
  { airingAt: sec(2026, 11, 28, 10), episode: 12, media: alpha }, // Mon
  ...[[11, 30], [12, 6], [12, 13]].map(([m, d], i) => ({ airingAt: sec(2026, m, d, 10), episode: 12 + i, media: beta })), // Wed
  ...[[11, 31], [12, 7], [12, 14]].map(([m, d], i) => ({ airingAt: sec(2026, m, d, 10), episode: 12 + i, media: gamma })), // Thu
  { airingAt: sec(2026, 12, 2, 10), episode: 1, media: delta }, { airingAt: sec(2026, 12, 2, 10) + 1440, episode: 2, media: delta }, // Sat
  { airingAt: sec(2026, 12, 9, 10), episode: 3, media: delta }
];
// { "2026-12-28": "20:00 …", … }: every day of the week as it goes to Discord and the bot
const week = async now => {
  const p = await openPage({ now, airings, storage: { soloPerson: 'MaRyo' },
    streams: { generated: new Date(now).toISOString(), byAnilist: {}, release: {}, status: {} },
    sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444], ['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 333: winter, 444: winter, 111: herbst, 222: herbst } } });
  try {
    await p.settle(300);
    return JSON.parse(p.run(`(() => { const out = {}; for (let i = 0; i < 7; i++) { const d = new Date(lastWeekRender[1]); d.setDate(d.getDate() + i);
      const day = discordDay(isoDay(d)); if (day) out[isoDay(d)] = discordMessage(day).split('\\n').filter(l => /\\d:\\d\\d/.test(l)).join(' | '); } return JSON.stringify(out); })()`));
  } finally { p.close(); }
};
const CHANGE_WEEK = {
  '2026-12-28': '20:00 Alpha EN (Finale)', '2026-12-29': '', '2026-12-30': '20:00 Beta EN', '2026-12-31': '20:00 Gamma EN',
  '2027-01-01': '', '2027-01-02': '00:30 Delta EN (x2)', '2027-01-03': ''
};
test('the change week reads the same before and after New Year, each show once', async () => {
  assert.deepEqual(await week(Date.UTC(2026, 11, 30, 11)), CHANGE_WEEK);
  assert.deepEqual(await week(Date.UTC(2026, 11, 31, 23, 10)), CHANGE_WEEK); // 1 Jan 00:10
});
test('the week after follows the new plan, and a running show of the old one keeps its slot', async () => {
  assert.deepEqual(await week(Date.UTC(2027, 0, 4, 11)), {
    '2027-01-04': '', '2027-01-05': '', '2027-01-06': '20:00 Beta EN', '2027-01-07': '',
    '2027-01-08': '21:00 Gamma EN', '2027-01-09': '00:30 Delta EN', '2027-01-10': ''
  });
});
