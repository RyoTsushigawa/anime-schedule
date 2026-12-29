import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// C1: before saving, the absence dialog shows the evening it leaves (Wednesday 28 Oct): Alpha and Beta share 20:00,
// Gamma 20:30, Delta 21:00. MaRyo counts two, so MaRyo and Rei away leaves Belly alone and her shows pause.
const profiles = { MaRyo: [{ provider: 'anilist', name: 'ryo' }, { provider: 'anilist', name: 'marvin' }], Belly: [{ provider: 'anilist', name: 'belly' }], Rei: [{ provider: 'anilist', name: 'rei' }] };
const NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta'];
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly,Rei', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja,Ja',
  'Show Beta,Beta EN,C,Mi.,20:00,Ja,Ja,Nein', 'Show Gamma,Gamma EN,C,Mi.,20:30,Ja,Ja,Ja', 'Show Delta,Delta EN,C,Mi.,21:00,Ja,Ja,Ja'].join('\n');
const airings = [1, 2, 3, 4].map(id => ({ airingAt: sec(2026, 9, 28, 10), episode: 4 + id, media: MEDIA[id] }));
const streams = { generated: new Date(Date.UTC(2026, 9, 28, 11)).toISOString(), byAnilist: {}, release: {},
  status: Object.fromEntries(NAMES.map((n, i) => [i + 1, { titles: ['Show ' + n, n + ' EN'] }])) };
async function open(mode, people) {
  const p = await openPage({ streams, profiles, airings, movesFile: { moves: [] }, storage: { time: 'watch', movesKey: 'k' },
    sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } } });
  await p.settle(400);
  p.run(`openAway('2026-10-28')`);
  await p.settle(200);
  await p.click(p.document.querySelector(`#awayMode [data-mode="${mode}"]`), 200);
  for (const who of people) await p.click(p.$('awayPeople').querySelector(`[data-away="${who}"]`), 200);
  return p;
}
const lines = p => [...p.document.querySelectorAll('#awayPreview li:not([hidden])')].map(li =>
  [li.className, ...[...li.children].map(c => c.textContent.trim())].filter(Boolean).join(' | '));
test('"Nur Folgen": time in front in the evening\'s order; the preview shows who is left and what moves up', async () => {
  const p = await open('shows', ['MaRyo', 'Rei']);
  try {
    assert.equal(p.document.querySelector('#awayShows p').textContent, 'Bei welchen Folgen nicht dabei?');
    assert.deepEqual([...p.document.querySelectorAll('#awayShows [data-away-show]')].map(b => b.textContent),
      ['20:00 Alpha EN', '20:00 Beta EN', '20:30 Gamma EN', '21:00 Delta EN']);
    await p.click(p.document.querySelector('#awayShows [data-away-show="showgamma"]'), 300);
    assert.deepEqual(lines(p), [
      '20:00 | Alpha EN · Folge 5 / Beta EN · Folge 6',
      'moved | 20:30 | Delta EN · Folge 8 | statt 21:00',
      'gone | 20:30 | Gamma EN · Folge 7 | fällt aus · nur Belly übrig'
    ]);
    assert.equal(p.$('awayAffected').textContent, '');
    // "Zeiten beibehalten" in the preview: Delta stays at 21:00, the day's own setting is unchanged
    const keep = p.document.querySelector('[data-preview-keep="2026-10-28"]');
    keep.checked = true;
    keep.dispatchEvent(new p.window.Event('change', { bubbles: true }));
    await p.settle(200);
    assert.ok(lines(p).includes('21:00 | Delta EN · Folge 8'));
    assert.equal(p.run('pauseShiftEnabled("2026-10-28")'), true);
  } finally { p.close(); }
});
test('"Früher weg" ab 20:15: the later shows pause; nobody chosen: no preview', async () => {
  const p = await open('from', []);
  try {
    assert.equal(p.$('awayPreview').hidden, true);
    p.$('awayClock').value = '20:15';
    for (const who of ['MaRyo', 'Rei']) await p.click(p.$('awayPeople').querySelector(`[data-away="${who}"]`), 200);
    p.$('awayClock').dispatchEvent(new p.window.Event('input'));
    await p.settle(200);
    assert.deepEqual(lines(p).map(l => l.split(' | ')[0]), ['20:00', 'gone', 'gone']);
  } finally { p.close(); }
});
test('Belly away: two are left, nothing changes and the preview says so', async () => {
  const p = await open('day', ['Belly']);
  try {
    assert.match(p.$('awayPreview').textContent, /ändert sich nichts/);
  } finally { p.close(); }
});
