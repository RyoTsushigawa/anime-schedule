import test from 'node:test';
import assert from 'node:assert/strict';
import { peopleOf, TAROT, RESERVED } from '../tarot-core.mjs';
// The Tarot page and the Taler-Shop: the people (MaRyo is two) and the 22 cards.
test('people: a shared column is its two people', () => {
  assert.deepEqual(peopleOf(['MaRyo', 'Rei'], { Belly: [] }), ['Belly', 'Marvin', 'Rei', 'Ryo']);
});
test('22 cards, numbered 0 to 21, and the fixed ones exist', () => {
  assert.equal(TAROT.length, 22);
  assert.deepEqual(TAROT.map(c => c.no).sort((a, b) => a - b), [...Array(22).keys()]);
  for (const id of Object.values(RESERVED)) assert.ok(TAROT.some(c => c.id === id), id);
});
