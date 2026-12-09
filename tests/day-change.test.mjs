import test from 'node:test';
import assert from 'node:assert/strict';
import { bigChange } from '../tools/day-change.mjs';

const day = (...pairs) => pairs.map(([name, at]) => ({ name, at }));
const plan = day(['A', '20:00'], ['B', '20:30'], ['C', '21:00']);

test('the whole evening moved: a ping, with how much', () => {
  assert.equal(bigChange(plan, day(['A', '20:30'], ['B', '21:00'], ['C', '21:30']), '12:00'), 'Heute geht alles 30 Min. später los: ab 20:30');
  assert.equal(bigChange(plan, day(['A', '19:30'], ['B', '20:00'], ['C', '20:30']), '12:00'), 'Heute geht alles 30 Min. früher los: ab 19:30');
  assert.equal(bigChange(plan, day(['A', '20:15'], ['B', '21:00'], ['C', '21:30']), '12:00'), 'Heute geht alles später los: ab 20:15');
});

test('two or more shows dropped: a ping', () => {
  assert.equal(bigChange(plan, day(['A', '20:00']), '12:00'), 'Heute fallen aus: B, C');
});

test('small changes: no ping', () => {
  assert.equal(bigChange(plan, day(['A', '20:00'], ['B', '20:30']), '12:00'), null, 'one show dropped');
  assert.equal(bigChange(plan, day(['A', '20:00'], ['B', '21:00'], ['C', '21:30']), '12:00'), null, 'only the later ones moved');
  assert.equal(bigChange(plan, day(['B', '20:00'], ['A', '20:30'], ['C', '21:00']), '12:00'), null, 'two swapped');
  assert.equal(bigChange(plan, plan, '12:00'), null);
  assert.equal(bigChange([{ name: 'A' }, { name: 'B' }], day(['A', '20:30']), '12:00'), null, 'an old record without times');
});

test('only what is still ahead counts', () => {
  // A is over: B and C moving is the whole rest of the evening
  assert.equal(bigChange(plan, day(['A', '20:00'], ['B', '21:00'], ['C', '21:30']), '20:20'), 'Heute geht alles 30 Min. später los: ab 21:00');
  assert.equal(bigChange(plan, day(['C', '21:00']), '20:40'), null, 'A was already watched: only B dropped');
  assert.equal(bigChange(day(['A', '23:30'], ['B', '00:30']), day(['A', '00:00'], ['B', '01:00']), '22:00'), 'Heute geht alles 30 Min. später los: ab 00:00', 'past midnight');
});
