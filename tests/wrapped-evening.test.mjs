import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Wrapped for watching together: hidden answers, titles, and a year's numbers
const csv = rows => ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly,Rei,Maria', ...rows].join('\n');
const sheets = {
  tabs: [['Guckplan Herbst 2026', 111], ['Guckplan Sommer 2026', 112]],
  csv: {
    111: csv(['Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja,Ja,Default', 'Beta,Beta EN,C,Mi.,20:30,Ja,Ja,Nein,Default', 'Gamma,Gamma EN,C,Fr.,23:00,Nein,Nein,Ja,Default']),
    112: csv(['Delta,Delta EN,C,Mi.,20:00,Ja,Vielleicht,Nein,Default', 'Epsilon,Epsilon EN,C,Mi.,21:00,Ja,Nein,Nein,Default'])
  }
};
const settle = () => new Promise(r => setTimeout(r, 120));
const open = async season => {
  const p = await openPage({ wrapped: true, sheets });
  await settle();
  p.$('season').value = season;
  p.$('season').dispatchEvent(new p.window.Event('change'));
  await settle();
  return p;
};
const at = (p, kicker) => p.run(`wrappedShow(wrappedCards.findIndex(c=>c.kicker===${JSON.stringify(kicker)}))`);
const shown = p => p.$('stories').querySelector('.story:not([hidden])');

test('hidden answers open one by one, the last place first, then comes the next card', async () => {
  const p = await open('111');
  at(p, 'Hier kamen viele zusammen');
  const opened = () => [...shown(p).querySelectorAll('.secret.open')].map(x => x.textContent);
  assert.equal(p.$('next').textContent, 'Auflösen');
  assert.deepEqual(opened(), []);
  p.$('next').click();
  assert.deepEqual(opened(), ['Beta EN']);
  shown(p).querySelector('h2').click();
  assert.deepEqual(opened(), ['Alpha EN', 'Beta EN']);
  assert.equal(p.$('next').textContent, '→');
  // data that arrives later redraws the cards: same card, still open
  p.run('wrappedDraw([...wrappedCards])');
  assert.equal(opened().length, 2);
  const card = shown(p);
  p.$('next').click();
  assert.notEqual(shown(p), card);
  p.close();
});
test('titles: one each, none twice, nobody without a show', async () => {
  const p = await open('111');
  const given = JSON.parse(p.run("JSON.stringify(WrappedStats.titles(wrappedRecords,wrappedPlan.people,wrappedVotes))"));
  assert.deepEqual(given.map(g => g.person).sort(), ['Belly', 'MaRyo', 'Rei']);
  assert.equal(new Set(given.map(g => g.title)).size, 3);
  assert.doesNotMatch(p.$('stories').textContent, /Maria/);
  p.close();
});
test('a year: weeks are averaged over its seasons, the look back comes last', async () => {
  const p = await open('year:2026');
  const stats = JSON.parse(p.run('JSON.stringify(WrappedStats.plan(wrappedRecords,wrappedPlan.people))'));
  assert.equal(stats.shows, 5);
  assert.deepEqual(stats.busiest, ['Mi.', 2], 'two slots in each season, not four');
  assert.equal(stats.minutes, 75, 'five slots of 30 minutes over two seasons');
  assert.equal([...p.$('stories').children].at(-1).querySelector('h2').textContent, 'Das war 2026.');
  p.close();
});
test('a year adds up trading profits', async () => {
  const p = await open('111');
  const sum = JSON.parse(p.run("JSON.stringify(wrappedYearStocks([{over:true,ranking:[{person:'Rei',value:1100},{person:'Ryo',value:1000,profit:20}]},null,{over:false,ranking:[{person:'Ryo',value:9,profit:150}]}]))"));
  assert.deepEqual(sum, { over: false, ranking: [{ person: 'Ryo', profit: 170 }, { person: 'Rei', profit: 100 }] });
  p.close();
});
