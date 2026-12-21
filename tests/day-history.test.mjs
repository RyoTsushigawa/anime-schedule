import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// B10: "Änderungen an diesem Tag" (Wednesday 28 Oct) reads moves.json's commits and lists only what concerns that day.
const NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta'];
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly,Rei', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja,Ja',
  'Show Beta,Beta EN,C,Mi.,20:30,Ja,Ja,Ja', 'Show Gamma,Gamma EN,C,Do.,20:00,Ja,Ja,Ja', 'Show Delta,Delta EN,C,Do.,20:30,Ja,Ja,Ja'].join('\n');
const airings = [1, 2, 3, 4].map(id => ({ airingAt: sec(2026, 9, 27, 10), episode: 4 + id, media: MEDIA[id] }));
const streams = { generated: new Date(Date.UTC(2026, 9, 28, 11)).toISOString(), byAnilist: {}, release: {},
  status: Object.fromEntries(NAMES.map((n, i) => [i + 1, { titles: ['Show ' + n, n + ' EN'] }])) };
const v0 = { moves: [] };
const v1 = { moves: [{ show: 'showbeta', title: 'Show Beta', tag: 'Mi.', time: '21:00', week: '2026-10-26' }] };
const v2 = { ...v1, delays: [{ id: 'd1', day: '2026-10-28', show: 'showalpha', at: '20:00', title: 'Show Alpha', minutes: 15, reason: 'Essen' }] };
// Alpha leaves Wednesday (counts), a move on Thursday and an absence on another day: not this day's business
const v3 = { ...v2, moves: [...v2.moves, { show: 'showgamma', title: 'Show Gamma', tag: 'Do.', time: '21:00', week: '' },
  { show: 'showalpha', title: 'Show Alpha', tag: 'Fr.', time: '20:00', week: '' }],
  absent: [{ day: '2026-10-29', people: ['Rei'] }] };
const v4 = { ...v3, moves: v3.moves.filter(m => m.show !== 'showbeta'), absent: [...v3.absent, { day: '2026-10-28', people: ['Rei'], from: '21:00' }] };
const commit = (sha, parent, at, message) => ({ sha, parents: [{ sha: parent }], commit: { message, committer: { date: at } } });
const commits = [commit('c4', 'c3', '2026-10-27T17:05:00Z', 'Abwesend (Rei)'), commit('c3', 'c2', '2026-10-27T16:00:00Z', 'Move shows (Marius)'),
  commit('c2', 'c1', '2026-10-26T21:41:00Z', 'Verspätung'), commit('c1', 'c0', '2026-10-26T21:40:00Z', 'Move shows (Belly)')];
test('the day menu lists who changed what for that day, newest first', async () => {
  const p = await openPage({ streams, airings, movesFile: v4, storage: { time: 'watch', movesKey: 'k' },
    movesHistory: { commits, versions: { c0: v0, c1: v1, c2: v2, c3: v3, c4: v4 } },
    sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } } });
  try {
    await p.settle(400);
    const button = p.document.querySelector('.day[data-date="2026-10-28"] [data-day-history]');
    assert.ok(button, 'menu entry for key holders');
    await p.click(button, 400);
    assert.ok(p.$('historyDlg').open);
    const rows = [...p.document.querySelectorAll('#historyList li')].map(li => [...li.children].slice(1).map(c => c.textContent).join(' | '));
    assert.deepEqual(rows, [
      'Rei | Abwesend: Rei · weg ab 21:00',
      'Rei | Show Beta wieder nach Guckplan · nur diese Woche',
      'Marius | Show Alpha auf Fr. 20:00 · dauerhaft',
      '? | Verspätung +15 Min. ab 20:00 · Grund: Essen',
      'Belly | Show Beta auf 21:00 · nur diese Woche'
    ]);
  } finally {
    p.close();
  }
});
