import test from 'node:test';
import assert from 'node:assert/strict';
import { fairValue, troddlEffect } from '../boerse-core.mjs';
import { onlyTimeChanged, troddlRatings, updateSeason, watchedUsers } from '../tools/boerse-prices.mjs';
// Börse × Troddl: the group's reviews nudge the fair value, at most ±5 %, from the first review on
test('the Troddlrating\'s effect: 70 neutral, ±1 % per 4 points, at most ±5 %; none without a rating', () => {
  assert.equal(troddlEffect(70), 0);
  assert.equal(troddlEffect(80), 0.025);
  assert.equal(troddlEffect(90), 0.05);
  assert.equal(troddlEffect(100), 0.05);
  assert.equal(troddlEffect(50), -0.05);
  assert.equal(troddlEffect(null), 0);
  assert.equal(Math.round(fairValue({ community: 70, troddl: 90 }) * 100) / 100, 105);
  assert.equal(fairValue({ community: 70 }), 100);
});
test('reviews → average per show title, from the first review on and only the season\'s shows', () => {
  const byId = new Map([[1, 'Blue Box'], [2, 'Ranma'], [3, 'Ohne']]);
  const r = troddlRatings([{ mediaId: 1, score: 90 }, { mediaId: 1, score: 80 }, { mediaId: 2, score: 40 }, { mediaId: 9, score: 10 }, { mediaId: 9, score: 20 }], byId);
  assert.deepEqual([...r], [['Blue Box', 85], ['Ranma', 40]]);
});
test('the same show closes higher with a good Troddlrating and lower with a bad one, all else equal', async () => {
  const shows = [{ title: 'A' }], media = new Map([['A', { averageScore: 70 }]]);
  const close = async troddl => {
    let season = await updateSeason(undefined, shows, '2026-11-20', { media, ratings: new Map() });
    season = await updateSeason(season, shows, '2026-11-21', { media, ratings: new Map(), troddl });
    return season.shows.A;
  };
  const good = await close(new Map([['A', 90]])), none = await close(new Map()), bad = await close(new Map([['A', 50]]));
  assert.ok(good.closes[1] > none.closes[1] && none.closes[1] > bad.closes[1], [good.closes[1], none.closes[1], bad.closes[1]].join(' > '));
  assert.equal(good.troddl, 90);
  assert.equal(none.troddl, null);
});
test('who watched a show: 3 episodes, finished, rewatching or dropped; one episode is not enough', () => {
  const ids = new Map([['A', 1], ['B', 2]]);
  const ratings = new Map([
    ['A', [{ user: 'Ryo', status: 'CURRENT', progress: 3 }, { user: 'Belly', status: 'CURRENT', progress: 1 }, { user: 'Terra', status: 'DROPPED', progress: 1 }]],
    ['B', [{ user: 'Ryo', status: 'COMPLETED', progress: 1 }, { user: 'Belly', status: 'PLANNING', progress: 0 }]],
  ]);
  assert.deepEqual(watchedUsers(ratings, ids), { ryo: [1, 2], terra: [1] });
});

test('a show that goes on from the season before starts at its last close, not at the listing price', async () => {
  const shows = [{ title: 'Witch' }, { title: 'New' }];
  const season = await updateSeason(undefined, shows, '2026-12-18', { media: new Map(), ratings: new Map(), carry: new Map([['Witch', 132.5]]) });
  assert.equal(season.shows.Witch.closes[0], 132.5);
  assert.equal(season.shows.New.closes[0], 100);
});

test('a run that only has a new time writes nothing, so it makes no commit', () => {
  const old = { seasons: { a: 1 }, updated: '2026-12-01T00:00:00Z' };
  assert.equal(onlyTimeChanged(old, { seasons: { a: 1 }, updated: '2026-12-02T00:00:00Z' }), true);
  assert.equal(onlyTimeChanged(old, { seasons: { a: 2 }, updated: '2026-12-02T00:00:00Z' }), false);
  assert.equal(onlyTimeChanged(undefined, { seasons: {}, updated: 'x' }), false);
});
