import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPairs, isRight, shareText } from '../score-duel-core.mjs';
const media = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, averageScore: 50 + i, title: { english: 'Show ' + (i + 1) }, coverImage: { large: 'https://s4.anilist.co/c/' + i + '.jpg' } }));

test('ten pairs, same for everyone on a day, no show twice, at least 3 points apart, gaps shrink', () => {
  const pairs = buildPairs(media, '2026-12-14');
  assert.equal(pairs.length, 10);
  assert.deepEqual(buildPairs([...media].reverse(), '2026-12-14'), pairs, 'order of the AniList answer does not matter');
  assert.notDeepEqual(buildPairs(media, '2026-12-15'), pairs, 'another day, other pairs');
  const ids = pairs.flat().map(x => x.id);
  assert.equal(new Set(ids).size, 20);
  const gaps = pairs.map(([a, b]) => Math.abs(a.score - b.score));
  assert.ok(gaps.every(g => g >= 3));
  assert.deepEqual(gaps, [...gaps].sort((a, b) => b - a));
});
test('shows without a score or cover are left out', () => {
  const pairs = buildPairs([...media, { id: 99, averageScore: null, title: { english: 'New' }, coverImage: { large: 'https://x/y.jpg' } }], '2026-12-14');
  assert.ok(!pairs.flat().some(x => x.id === 99));
});
test('right answer and the Discord line', () => {
  const pair = [{ id: 1, score: 70 }, { id: 2, score: 80 }];
  assert.equal(isRight(pair, 2), true);
  assert.equal(isRight(pair, 1), false);
  assert.equal(shareText([pair, pair], [2, 1], '2026-12-14'), 'Score-Duell 14.12.2026: 1/2\n🟩🟥');
});

test('four different popularity pages a day, the same for everyone', async () => {
  const { dayPages, PAGES } = await import('../score-duel-core.mjs');
  const pages = dayPages('2026-12-14');
  assert.deepEqual(pages, dayPages('2026-12-14'));
  assert.equal(new Set(pages).size, 4);
  assert.ok(pages.every(p => p >= 1 && p <= PAGES));
  assert.notDeepEqual(pages, dayPages('2026-12-15'));
});
