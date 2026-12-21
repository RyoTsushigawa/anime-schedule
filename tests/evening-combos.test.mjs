import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// H6: parallel slots, skips, absences and a slot after midnight together on one evening (Wednesday 28 Oct):
// Alpha and Beta share 20:00, Gamma 20:30, Delta 00:30 (the night after). MaRyo is two people (Ryo and Marvin),
// so MaRyo away leaves Belly alone and her shows pause; Belly away leaves two and the evening goes on.
const profiles = { MaRyo: [{ provider: 'anilist', name: 'ryo' }, { provider: 'anilist', name: 'marvin' }], Belly: [{ provider: 'anilist', name: 'belly' }] };
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja',
  'Show Beta,Beta EN,C,Mi.,20:00,Ja,Ja', 'Show Gamma,Gamma EN,C,Mi.,20:30,Ja,Ja', 'Show Delta,Delta EN,C,Mi.,00:30,Ja,Ja'].join('\n');
const NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta'];
const airings = [1, 2, 3, 4].map(id => ({ airingAt: sec(2026, 9, 28, 10), episode: 4, media: MEDIA[id] }));
const streams = { generated: new Date(Date.UTC(2026, 9, 28, 11)).toISOString(), byAnilist: {}, release: {},
  status: Object.fromEntries(NAMES.map((n, i) => [i + 1, { titles: ['Show ' + n, n + ' EN'] }])) };
const skip = name => ({ show: 'show' + name.toLowerCase(), title: 'Show ' + name, tag: 'Mi.', time: '20:00', week: '2026-10-26', skip: true });
const actualTime = row => {
  const time = row.querySelector(':scope > .time')?.cloneNode(true);
  time?.querySelector('.original-watch-time')?.remove();
  return time?.textContent.trim();
};
// a show in a parallel group has no time of its own on its row: "=" marks it
const evening = p => [...p.$('list').querySelectorAll('.day[data-date="2026-10-28"] .row')].map(r =>
  (r.classList.contains('skipped') ? 'skip' : actualTime(r) || '=') + ' ' + r.querySelector('.title').textContent.trim().split(' ')[0]);
async function open(movesFile) {
  const p = await openPage({ streams, profiles, airings, movesFile, storage: { time: 'watch' },
    sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } } });
  await p.settle(400);
  return p;
}
const cases = [
  ['as planned: the parallel pair, Gamma, and Delta on the same evening after midnight', { moves: [] },
    ['= Alpha', '= Beta', '20:30 Gamma', '00:30 Delta']],
  ['one of a parallel pair skipped: the slot stays in use, nothing moves up', { moves: [skip('Alpha')] },
    ['20:00 Beta', '20:30 Gamma', '00:30 Delta', 'skip Alpha']],
  ['both of a parallel pair skipped: the rest moves up by one slot, across midnight too', { moves: [skip('Alpha'), skip('Beta')] },
    ['20:00 Gamma', '00:00 Delta', 'skip Alpha', 'skip Beta']],
  ['"weg ab 23:00": only the show after midnight pauses', { moves: [], absent: [{ day: '2026-10-28', people: ['MaRyo'], from: '23:00' }] },
    ['= Alpha', '= Beta', '20:30 Gamma', 'skip Delta']],
  ['"weg ab 00:15" is the same night: Delta at 00:30 pauses', { moves: [], absent: [{ day: '2026-10-28', people: ['MaRyo'], from: '00:15' }] },
    ['= Alpha', '= Beta', '20:30 Gamma', 'skip Delta']],
  ['"weg ab 20:15": Gamma and Delta pause, the parallel pair stays', { moves: [], absent: [{ day: '2026-10-28', people: ['MaRyo'], from: '20:15' }] },
    ['= Alpha', '= Beta', 'skip Gamma', 'skip Delta']],
  ['Belly away: two people are left, the evening goes on', { moves: [], absent: [{ day: '2026-10-28', people: ['Belly'] }] },
    ['= Alpha', '= Beta', '20:30 Gamma', '00:30 Delta']],
  ['MaRyo away all evening: everything pauses, the slot after midnight too', { moves: [], absent: [{ day: '2026-10-28', people: ['MaRyo'] }] },
    ['skip Alpha', 'skip Beta', 'skip Gamma', 'skip Delta']]
];
for (const [name, movesFile, want] of cases)
  test(name, async () => {
    const p = await open(movesFile);
    try { assert.deepEqual(evening(p), want); } finally { p.close(); }
  });
