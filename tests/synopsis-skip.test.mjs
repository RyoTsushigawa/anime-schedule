import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyPuzzle } from '../synopsis-core.mjs';
// a show without a description on AniList yet: the next one in the day's order, the same for everyone
test('the next show of the day when one has no description yet; the first stays as it was', () => {
  const ids = Array.from({ length: 20 }, (_, i) => i + 1);
  const first = dailyPuzzle(ids, '2026-11-30'), next = dailyPuzzle(ids, '2026-11-30', 1);
  assert.deepEqual(dailyPuzzle(ids, '2026-11-30', 0), first);
  assert.notEqual(next.target, first.target);
  assert.ok(next.options.includes(next.target) && next.options.length === 4);
  assert.deepEqual(dailyPuzzle(ids, '2026-11-30', 1), next, 'the same for everyone');
  assert.equal(dailyPuzzle(ids, '2026-11-30', 20), null);
});
