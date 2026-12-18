import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
// K3: the Awards rules without the page (awards-core.js)
const core = vm.runInNewContext(
  readFileSync(new URL('../awards-core.js', import.meta.url), 'utf8') +
    '\n;({ AWARD_GROUPS, POINTS, voters, picksOf, yearlySeason, awardCategories, revealOrderOf, awardsResults, winnersOf, deadlineText, seededOrder })'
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
  const own = core.awardCategories([{ id: 'x', label: 'Bester Hund', kind: 'show' }], false).at(-1);
  assert.equal(own[0], 'Eigene Kategorien');
  assert.deepEqual(JSON.parse(JSON.stringify(own[1])), [['x', 'Bester Hund', null]]);
});

test('reveal order: the big ones last; seeded order stays the same for the same seed', () => {
  const order = [...core.revealOrderOf([['best'], ['ceddl'], ['a'], ['b']]).map(([id]) => id)];
  assert.deepEqual(order, ['a', 'b', 'ceddl', 'best']);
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
