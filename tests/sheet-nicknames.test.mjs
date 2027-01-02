import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// A nickname saved on the page (nicknames.json) also names its show in a Guckplan cell.
test('a saved nickname in a vote cell is that show, not a yes for the row it stands in', async () => {
  const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mo.,20:00,Ja,Goat Hands!',
    'Show Beta,Beta EN,C,,,Nein,Ja', 'Show Gamma,Gamma EN,C,,,Nein,Nein'].join('\n');
  const p = await openPage({ now: Date.UTC(2027, 0, 2, 18),
    sheets: { tabs: [['Guckplan Winter 2027', 333], ['Winter 2027', 444]], csv: { 333: csv, 444: csv } } });
  const mine = async names => JSON.parse(await p.run(`(async () => {
    setSheetNicks(${JSON.stringify(names)}, { 7: { titles: ['Show Beta', 'Beta EN'] }, 8: { titles: ['Not in the plan'] } });
    return JSON.stringify([...picks(await sheetFor(tabs[0]), 'Belly')].map(([s, slot]) => [s.english, slot.tag, slot.time]));
  })()`));
  try {
    assert.deepEqual((await mine({ 7: 'Goat Hands' }))[0], ['Beta EN', 'Mo.', '20:00'], 'by AniList ID');
    assert.deepEqual((await mine({ 't:show beta': 'Goat Hands' })).length, 1, 'by title');
    // a nickname of a show that is not in this plan, or with nothing to compare, changes nothing
    for (const names of [{}, { 8: 'Goat Hands' }, { 7: '***' }])
      assert.deepEqual((await mine(names)).map(x => x[0]), ['Alpha EN', 'Beta EN']);
    // a real title wins over someone's nickname for another show
    assert.equal(await p.run(`setSheetNicks({ 7: 'Gamma EN' }, { 7: { titles: ['Show Beta'] } }),
      sheetFor(tabs[0]).then(s => resolveName(s, 'Gamma EN').romaji)`), 'Show Gamma');
  } finally { p.close(); }
});
