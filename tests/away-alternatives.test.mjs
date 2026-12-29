import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// C5: Gamma falls away on Wednesday 28 Oct; Delta plays Thursday 20:00, so Thursday 20:30 is free and everyone is
// there. The suggestion is behind a switch, off unless the cancelled episode is a finale.
const profiles = { MaRyo: [{ provider: 'anilist', name: 'ryo' }, { provider: 'anilist', name: 'marvin' }], Belly: [{ provider: 'anilist', name: 'belly' }], Rei: [{ provider: 'anilist', name: 'rei' }] };
const NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta'];
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly,Rei', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja,Ja',
  'Show Beta,Beta EN,C,Mi.,20:00,Ja,Ja,Nein', 'Show Gamma,Gamma EN,C,Mi.,20:30,Ja,Ja,Ja', 'Show Delta,Delta EN,C,Do.,20:00,Ja,Ja,Ja'].join('\n');
const streams = { generated: new Date(Date.UTC(2026, 9, 28, 11)).toISOString(), byAnilist: {}, release: {},
  status: Object.fromEntries(NAMES.map((n, i) => [i + 1, { titles: ['Show ' + n, n + ' EN'] }])) };
async function open(media = MEDIA) {
  const airings = [1, 2, 3, 4].map(id => ({ airingAt: sec(2026, 9, 28, 10), episode: 4 + id, media: media[id] }));
  const p = await openPage({ streams, profiles, airings, media, movesFile: { moves: [] }, storage: { time: 'watch', movesKey: 'k' },
    sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } } });
  await p.settle(400);
  p.run(`openAway('2026-10-28')`);
  await p.settle(200);
  await p.click(p.document.querySelector('#awayMode [data-mode="shows"]'), 200);
  for (const who of ['MaRyo', 'Rei']) await p.click(p.$('awayPeople').querySelector(`[data-away="${who}"]`), 200);
  await p.click(p.document.querySelector('#awayShows [data-away-show="showgamma"]'), 300);
  return p;
}
const alt = p => p.document.querySelector('#awayPreview li.alt');
test('the switch is off by default; on, it offers Thursday after the last slot and opens the move dialog there', async () => {
  const p = await open();
  try {
    const toggle = p.document.querySelector('[data-away-alt-toggle]');
    assert.ok(toggle && !toggle.checked);
    assert.equal(alt(p).hidden, true);
    toggle.checked = true;
    toggle.dispatchEvent(new p.window.Event('change', { bubbles: true }));
    await p.settle(200);
    assert.equal(alt(p).hidden, false);
    const b = alt(p).querySelector('[data-away-alt]');
    assert.equal(alt(p).textContent.trim(), 'Ausweichen, alle da: Do 20:30');
    await p.click(b, 200);
    assert.equal(p.$('moveDlg').open, true);
    assert.equal(p.$('moveTag').value, 'Do.');
    assert.equal(p.$('moveTime').value, '20:30');
  } finally { p.close(); }
});
test('a finale turns the suggestions on by itself', async () => {
  const p = await open({ ...MEDIA, 3: { ...MEDIA[3], episodes: 7 } });
  try {
    assert.equal(p.document.querySelector('[data-away-alt-toggle]').checked, true);
    assert.equal(alt(p).hidden, false);
  } finally { p.close(); }
});
