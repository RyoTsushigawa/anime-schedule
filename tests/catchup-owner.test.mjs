import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// A planned catch-up ("Nachholen") moves the show for those who watch it in the Guckplan, not for everyone (10 Dec 2026).
const profiles = { MaRyo: [{ provider: 'anilist', name: 'ryo' }], Belly: [{ provider: 'anilist', name: 'belly' }] };
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Beta,Beta EN,C,Mi.,20:30,Ja,Ja', 'Show Gamma,Gamma EN,C,Do.,20:00,Ja,'].join('\n');
const airings = [{ airingAt: sec(2026, 9, 28, 10), episode: 4, media: MEDIA[2] }];
const extra = (person, id = 4) => ({ show: 'extra:' + id, title: 'x', extra: true, media: MEDIA[id], first: 3, last: 3, out: 3, day: '2026-10-28', time: '21:00', week: '2026-10-26', ...(person && { person }) });
const planned = async (moves, soloPerson) => {
  const p = await openPage({ profiles, airings, movesFile: { moves }, sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } }, storage: { mode: 'solo', soloPerson } });
  await p.settle(400);
  try { return [...p.$('list').querySelectorAll('.day[data-date="2026-10-28"] .row.catchup-planned')].length; } finally { p.close(); }
};
test('a catch-up shows in the plans of those who watch the show', async () => {
  // Gamma: only MaRyo watches it, whoever planned the catch-up
  assert.equal(await planned([extra('Belly', 3)], 'MaRyo'), 1);
  assert.equal(await planned([extra('MaRyo', 3)], 'Belly'), 0);
  // Beta: both watch it
  assert.equal(await planned([extra('MaRyo', 2)], 'Belly'), 1);
  // a show not in the Guckplan: the person who planned it; older entries without one stay out of personal plans
  assert.equal(await planned([extra('MaRyo')], 'MaRyo'), 1);
  assert.equal(await planned([extra('MaRyo')], 'Belly'), 0);
  assert.equal(await planned([extra()], 'Belly'), 0);
});
