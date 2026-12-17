import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Beta comes out Fridays (episode 2 on Fri 30 Oct, 17:00) and is watched Saturdays. Moved for this week to
// Wednesday, before its release: episode 2 stays in the week, on Friday at the new time, and episode 1
// (out last Friday, watched last Saturday) doesn't come back on Wednesday.
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja', 'Show Beta,Beta EN,C,Sa.,19:00,Ja,Nein'].join('\n');
const sheets = { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } };
const open = moves => openPage({ storage: { mode: 'solo', soloPerson: 'MaRyo', range: 'week' }, sheets, movesFile: { moves } });
const beta = p => JSON.parse(JSON.stringify(p.run('render(...lastWeekRender,true)').flatMap(d => d.rows.filter(r => r.show?.english === 'Beta EN')
  .map(r => [d.date.getDate(), [...(r.episodes || [r.episode])].join(), new Date(r.watchAt).toTimeString().slice(0, 5)]))));

test('moved this week to a day before the release: the new episode on its release day', async () => {
  const p = await open([{ show: 'showbeta', week: '2026-10-26', tag: 'Mi.', time: '21:00' }]);
  try { assert.deepEqual(beta(p), [[30, '2', '21:00']]); } finally { p.close(); }
});
test('moved this week to a later day: unchanged', async () => {
  const p = await open([{ show: 'showbeta', week: '2026-10-26', tag: 'So.', time: '21:00' }]);
  try { assert.deepEqual(beta(p), [[1, '2', '21:00']]); } finally { p.close(); }
});
test('moved for good to a day before the release: last week\'s episode, as before', async () => {
  const p = await open([{ show: 'showbeta', week: '', tag: 'Mi.', time: '21:00' }]);
  try { assert.deepEqual(beta(p), [[28, '1', '21:00']]); } finally { p.close(); }
});
test('Catch-up takes the moved episode after its release day slot, not a week later', async () => {
  const shown = async hours => {
    const p = await openPage({ storage: { soloPerson: 'MaRyo' }, sheets, list: { 2: { status: 'CURRENT', progress: 1 } }, listNext: { 2: { episode: 3, airingAt: Date.UTC(2026, 10, 6, 16) / 1000 } },
      movesFile: { moves: [{ show: 'showbeta', week: '2026-10-26', tag: 'Mi.', time: '21:00' }] } });
    try {
      p.advance(hours * 3600000);
      await p.click(p.$('viewWeek'));
      await p.click(p.$('viewCatchup'));
      return p.$('list').textContent.includes('Beta EN');
    } finally { p.close(); }
  };
  assert.equal(await shown(56), false); // Fri 20:00
  assert.equal(await shown(58), true); // Fri 22:00
});
