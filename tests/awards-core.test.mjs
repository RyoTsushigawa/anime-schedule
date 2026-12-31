import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
// K3: the Awards rules without the page (awards-core.js)
const core = vm.runInNewContext(
  readFileSync(new URL('../awards-core.js', import.meta.url), 'utf8') +
    '\n;({ AWARD_GROUPS, POINTS, voters, picksOf, yearlySeason, awardCategories, revealOrderOf, awardsResults, winnersOf, deadlineText, seededOrder, suspenseOrder, matchTitle })',
  { norm: s => String(s || '').toLowerCase().replace(/\b(\d+)(st|nd|rd|th) season\b/g, 'season $1').replace(/[^a-z0-9]/g, '') }
);

test('points 12/10/8; a tie goes to more 12s, then more 10s, then the name', () => {
  const cats = [['best', 'Anime der Season']];
  const ballots = [
    { picks: { best: ['A', 'B', 'C'] } },
    { picks: { best: ['B', 'C', 'A'] } },
    { picks: { best: ['C', 'A', 'B'] } }
  ];
  // all three have 30 points and one of each place: the name decides
  assert.deepEqual(JSON.parse(JSON.stringify(core.awardsResults(ballots, cats)[0].ranked)), [
    ['A', 30],
    ['B', 30],
    ['C', 30]
  ]);
  const r = core.awardsResults([{ picks: { best: ['B', 'A'] } }, { picks: { best: ['A', '', 'B'] } }], cats)[0];
  assert.deepEqual(JSON.parse(JSON.stringify(r.ranked)), [
    ['A', 22],
    ['B', 20]
  ]);
  assert.equal(r.top, 22);
  assert.deepEqual([...core.winnersOf(r)], ['A']);
  assert.deepEqual(JSON.parse(JSON.stringify(core.awardsResults(null, cats)[0].ranked)), []);
});

test('categories: the year renames the main award, own categories come last', () => {
  assert.equal(core.yearlySeason('Jahr 2026'), true);
  assert.equal(core.yearlySeason('Herbst 2026'), false);
  const flat = groups => groups.flatMap(([, list]) => list);
  assert.equal(flat(core.awardCategories([], true)).find(([id]) => id === 'best')[1], 'Anime des Jahres');
  assert.equal(flat(core.awardCategories([], false)).find(([id]) => id === 'best')[1], 'Anime der Season');
  assert.equal(flat(core.awardCategories([], true)).find(([id]) => id === 'worst')[1], 'Schlechtester Anime des Jahres');
  assert.equal(flat(core.awardCategories([], false)).find(([id]) => id === 'worst')[1], 'Schlechtester Anime der Season');
  const own = core.awardCategories([{ id: 'x', label: 'Bester Hund', kind: 'show' }], false).at(-1);
  assert.equal(own[0], 'Eigene Kategorien');
  assert.deepEqual(JSON.parse(JSON.stringify(own[1])), [['x', 'Bester Hund', null]]);
});

test('reveal order: the big ones last; seeded order stays the same for the same seed', () => {
  const order = [...core.revealOrderOf([['best'], ['worst'], ['ceddl'], ['a'], ['b']]).map(([id]) => id)];
  assert.deepEqual(order, ['a', 'b', 'worst', 'ceddl', 'best']);
  const names = ['Rei', 'Blue', 'Marvin', 'Ryo'];
  assert.deepEqual(
    [...core.seededOrder(names, 'Herbst 2026')],
    [...core.seededOrder([...names].reverse(), 'Herbst 2026')]
  );
  assert.deepEqual([...core.voters(['MaRyo', 'Rei'])], ['Marvin', 'Ryo', 'Rei']);
  assert.deepEqual([...core.picksOf('A')], ['A']);
});

test('deadline text: open shows the last day, closed says since when', () => {
  assert.equal(core.deadlineText({}), '');
  assert.equal(core.deadlineText({ closesAt: '2026-12-21T23:00:00Z' }), 'Abstimmen bis Mo., 21. Dez.');
  assert.match(
    core.deadlineText({ closesAt: '2026-12-21T23:00:00Z', closed: true }),
    /^Abstimmung geschlossen seit Di\., 22\. Dez\./
  );
});

test('a Guckplan show finds its AniList entry despite another spelling, never another season', () => {
  const entries = [
    { id: 1, names: ['JUJUTSU KAISEN: Shimetsu Kaiyuu - Zenpen'] },
    { id: 2, names: ['Hell Mode: Yarikomizuki no Gamer'] },
    { id: 3, names: ['Hell Mode: Yarikomizuki no Gamer 2nd Season'] },
    { id: 4, names: ['Liar Game'] }
  ];
  const id = (...names) => core.matchTitle(names, entries)?.id ?? null;
  assert.equal(id('JUJUTSU KAISEN Shimetsu Kaiyu Zenpen'), 1);
  assert.equal(id('Hell'), null, 'too short to be sure');
  assert.equal(id('Hell Mode: Yarikomizuki no Gamer wa Hai Settei'), 2);
  assert.equal(id('Hell Mode: Yarikomizuki no Gamer Season 2'), 3);
  assert.equal(id('Hell Mode: Yarikomizuki no Gamer Season 3'), null);
  assert.equal(id('Something Else Entirely', 'LIAR GAME'), 4);
  assert.equal(id(undefined, ''), null);
});

test('the show reads the ballots so that the winner stands as late as possible, the same everywhere', () => {
  const vote = (person, ...best) => ({ person, picks: { best } });
  // A wins 34 to 30: with Ryo or Mia last, B still leads (or draws) before the last ballot
  const ballots = [vote('Ryo', 'A', 'B'), vote('Mia', 'A', 'C'), vote('Rei', 'B', 'A'), vote('Terra', 'B'), vote('Marvin')];
  const order = core.suspenseOrder(ballots, 'best', 'Herbst 2026:best');
  assert.equal(order.length, 4, 'an empty ballot is not read out');
  const lead = list => core.awardsResults(list, [['best']])[0].ranked[0][0];
  assert.notEqual(lead(order.slice(0, -1)), lead(order));
  assert.deepEqual(core.suspenseOrder([...ballots].reverse(), 'best', 'Herbst 2026:best').map(b => b.person), order.map(b => b.person));
  assert.equal(core.suspenseOrder(undefined, 'best', 'x').length, 0);
});

test('a tie the helper decided: its winners stand first and can share, without ties the alphabet decides as before', () => {
  const ballots = [{ person: 'A', picks: { best: ['Alpha'] } }, { person: 'B', picks: { best: ['Beta'] } }, { person: 'C', picks: { best: ['', 'Gamma'] } }];
  const of = ties => core.awardsResults(ballots, [['best']], ties)[0];
  const plain = x => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(core.winnersOf(of())), ['Alpha']);
  const beta = of({ best: { winners: ['Beta'] } });
  assert.deepEqual(plain([core.winnersOf(beta), beta.ranked]), [['Beta'], [['Beta', 12], ['Alpha', 12], ['Gamma', 10]]]);
  assert.deepEqual(plain(core.winnersOf(of({ best: { winners: ['Alpha', 'Beta'] } }))), ['Alpha', 'Beta']);
});

test('the votes helper takes exactly the categories the page offers', () => {
  const list = readFileSync(new URL('../workers/season-votes/index.js', import.meta.url), 'utf8').match(/const AWARD_CATEGORIES=\[([^\]]*)\]/)[1];
  const helper = [...list.matchAll(/'(\w+)'/g)].map(m => m[1]);
  assert.deepEqual([...core.AWARD_GROUPS.flatMap(([, l]) => l.map(([id]) => id))].sort(), helper.sort());
});
