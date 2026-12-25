import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openPage } from './harness.mjs';
// Wrapped for watching together: hidden answers, titles, and a year's numbers
const csv = rows => ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly,Rei,Maria', ...rows].join('\n');
const sheets = {
  tabs: [
    ['Guckplan Herbst 2026', 111],
    ['Guckplan Sommer 2026', 112]
  ],
  csv: {
    111: csv([
      'Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja,Ja,Default',
      'Beta,Beta EN,C,Mi.,20:30,Ja,Ja,Nein,Default',
      'Gamma,Gamma EN,C,Fr.,23:00,Nein,Nein,Ja,Default'
    ]),
    112: csv([
      'Delta,Delta EN,C,Mi.,20:00,Ja,Vielleicht,Nein,Default',
      'Epsilon,Epsilon EN,C,Mi.,21:00,Ja,Nein,Nein,Default'
    ])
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
test('the Urkunde is offered on one’s own title card only', async () => {
  const p = await open('111');
  at(p, 'Die Verleihung');
  assert.equal(shown(p).querySelector('[data-certificate]'), null);
  p.$('person').value = 'Rei';
  p.$('person').dispatchEvent(new p.window.Event('change'));
  await settle();
  at(p, 'Dein Titel');
  assert.ok(shown(p).querySelector('[data-certificate]'));
  const award = JSON.parse(p.run('JSON.stringify(wrappedCards[wrappedIndex].award)'));
  assert.equal(award.person, 'Rei');
  assert.equal(award.title, shown(p).querySelector('h2').textContent);
  assert.match(award.season, /Herbst 2026/);
  p.close();
});
test('with sound: a drum roll first, another click skips it, leaving the card stops it', async () => {
  const p = await open('111');
  const played = (p.window.played = []);
  p.run("wrappedSounds={soundsOn:()=>true,playSound:n=>{window.played.push(n);return()=>window.played.push('stop')}}");
  at(p, 'Hier kamen viele zusammen');
  const opened = () => shown(p).querySelectorAll('.secret.open').length;
  p.$('next').click();
  assert.equal(opened(), 0);
  p.$('next').click();
  assert.equal(opened(), 1);
  assert.deepEqual([...played], ['roll', 'stop', 'hit']);
  p.$('next').click();
  p.$('previous').click();
  await new Promise(r => setTimeout(r, 900));
  assert.deepEqual([...played].slice(3), ['roll', 'stop']);
  at(p, 'Hier kamen viele zusammen');
  p.$('next').click();
  await new Promise(r => setTimeout(r, 900));
  assert.equal(opened(), 2);
  p.close();
});
test('titles: one each, none twice, nobody without a show', async () => {
  const p = await open('111');
  const given = JSON.parse(
    p.run('JSON.stringify(WrappedStats.titles(wrappedRecords,wrappedPlan.people,wrappedVotes))')
  );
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
  const sum = JSON.parse(
    p.run(
      "JSON.stringify(wrappedYearStocks([{over:true,ranking:[{person:'Rei',value:1100},{person:'Ryo',value:1000,profit:20}]},null,{over:false,ranking:[{person:'Ryo',value:9,profit:150}]}]))"
    )
  );
  assert.deepEqual(sum, {
    over: false,
    ranking: [
      { person: 'Ryo', profit: 170 },
      { person: 'Rei', profit: 100 }
    ]
  });
  p.close();
});
test('just for fun: one invented title among real ones, everyone in the cast once, the same for all', async () => {
  const p = await open('111');
  const json = code => JSON.parse(p.run(`JSON.stringify(${code})`));
  const real = Array.from({ length: 9 }, (_, i) => 'A Real Title That Is Long Enough for the Quiz, Part ' + i);
  for (const season of ['Winter 2026', 'Herbst 2026', 'Jahr 2026']) {
    const [card] = json(`wrappedLieCard('${season}',${JSON.stringify(real)})`);
    assert.equal(card.html.match(/Echt/g).length, 3);
    assert.equal(card.html.match(/Erfunden!/g).length, 1);
    assert.equal(real.filter(t => card.html.includes('>' + t + '<')).length, 3, 'three different real ones');
  }
  assert.deepEqual(json("wrappedLieCard('Herbst 2026',['Short'])"), []);
  const people = ['Belly', 'Blue', 'Ceddl', 'MaRyo', 'Marius', 'Quecks', 'Rei', 'Terra'];
  const [cast] = json(`wrappedCastCard('Jahr 2026',${JSON.stringify(people)},199,'')`);
  const roles = [...cast.html.matchAll(/<strong>(.*?)<\/strong>.*?class="wrap-person"[^>]*>(.*?)</g)].map(m => [
    m[2],
    m[1]
  ]);
  assert.deepEqual(roles.map(r => r[0]).sort(), [...people].sort());
  assert.equal(new Set(roles.map(r => r[1])).size, people.length);
  assert.equal(new Map(roles).get('MaRyo'), 'Die Fusion');
  assert.equal(
    json(`wrappedCastCard('Jahr 2026',${JSON.stringify(people)},199,'Rei')`)[0].title,
    new Map(roles).get('Rei')
  );
  const oracle = (season, who) => json(`wrappedOracleCard('${season}',${JSON.stringify(people)},'${who}')`)[0];
  assert.equal(oracle('Herbst 2026', '').title, 'Die Vorhersage für Winter 2027.');
  assert.equal(oracle('Sommer 2026', '').title, 'Die Vorhersage für Herbst 2026.');
  assert.equal(oracle('Jahr 2026', '').title, 'Die Vorhersage für 2027.');
  assert.equal(oracle('Jahr 2026', '').html.match(/wrap-person/g).length, people.length, 'nobody is left out');
  assert.match(oracle('Jahr 2026', 'Rei').html, /Rei /);
  p.close();
});
test('every scene a card names is drawn and has its colours', async () => {
  const [js, css] = await Promise.all(['wrapped.js', 'wrapped.css'].map(f => readFile(new URL('../' + f, import.meta.url), 'utf8')));
  const scenes = new Set([...js.matchAll(/scene:'(\w+)'/g)].map(m => m[1]));
  assert.ok(scenes.size > 20);
  assert.equal(js.match(/kicker:(?!wrappedYearText)/g).length, js.match(/scene:'/g).length);
  for (const scene of scenes) {
    assert.match(await readFile(new URL(`../wrapped-scenes/${scene}.svg`, import.meta.url), 'utf8'), /^<svg /);
    assert.match(css, new RegExp(`\\.scene-${scene} \\{[^}]*--card: .*--ink: `));
  }
});
