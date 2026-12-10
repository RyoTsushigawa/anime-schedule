import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// A planned catch-up ("Nachholen") is one person's: it shows in their plan, not in everyone's (10 Dec 2026).
const profiles = { MaRyo: [{ provider: 'anilist', name: 'ryo' }], Belly: [{ provider: 'anilist', name: 'belly' }] };
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Beta,Beta EN,C,Mi.,20:30,Ja,Ja'].join('\n');
const airings = [{ airingAt: sec(2026, 9, 28, 10), episode: 4, media: MEDIA[2] }];
const extra = person => ({ show: 'extra:4', title: 'Delta EN', extra: true, media: MEDIA[4], first: 3, last: 3, out: 3, day: '2026-10-28', time: '21:00', week: '2026-10-26', ...(person && { person }) });
const planned = async (moves, soloPerson) => {
  const p = await openPage({ profiles, airings, movesFile: { moves }, sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } }, storage: { mode: 'solo', soloPerson } });
  await p.settle(400);
  try { return [...p.$('list').querySelectorAll('.day[data-date="2026-10-28"] .row.catchup-planned')].length; } finally { p.close(); }
};
test('a catch-up shows only in the plan of the person who planned it', async () => {
  assert.equal(await planned([extra('MaRyo')], 'MaRyo'), 1);
  assert.equal(await planned([extra('MaRyo')], 'Belly'), 0);
  assert.equal(await planned([extra()], 'Belly'), 0, 'older entries without a person: not in personal plans');
});
