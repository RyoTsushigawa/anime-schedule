import test from 'node:test';
import assert from 'node:assert/strict';
import { derivedLag, applyConfirmedReleaseLag } from '../tools/release-lag.mjs';

// Welsh & Shedar, December 2026: LiveChart lists only the YouTube release (episode 8, Thursday 19:00 UTC),
// AniList the Japanese one (episode 12, the finale, Friday 12:25 UTC).
test('a later release LiveChart numbers on its own gives lag and offset', () => {
  assert.deepEqual(derivedLag({ episode: 8, at: 1797534000 }, { episode: 12, airingAt: 1797596700 }), { lag: 4, offset: -62700 });
});

// The day after: YouTube's episode 8 is out, LiveChart counts down to 9 (Thursday 24 Dec, 02:35), AniList
// still to the Japanese finale 12 (Friday 18 Dec): a week apart, still 4 behind.
test('a week apart between the two releases: lined up on the same week', () => {
  assert.deepEqual(derivedLag({ episode: 9, at: 1798076100 }, { episode: 12, airingAt: 1797596700 }), { lag: 4, offset: 1798076100 - 1797596700 - 7 * 86400 });
});

test('same numbers, the same time or far apart: no lag', () => {
  const at = 1797596700;
  assert.equal(derivedLag({ episode: 12, at: at - 62700 }, { episode: 12, airingAt: at }), null);
  assert.equal(derivedLag({ episode: 3, at: at + 600 }, { episode: 15, airingAt: at }), null); // second cour counted from 1
  assert.equal(derivedLag({ episode: 8, at: at + 4 * 86400 }, { episode: 12, airingAt: at }), null);
  assert.equal(derivedLag({ episode: 1, at }, { episode: 20, airingAt: at - 7200 }), null);
  assert.equal(derivedLag(null, { episode: 12, airingAt: at }), null);
});

test('Lulutto Lilly keeps the German finale one episode behind Japan across status refreshes', () => {
  const japan = { episode: 12, at: 1797773400 };
  const germany = { episode: 12, at: 1798243200 };
  const status = { next: germany, airings: [{ episode: 11, at: 1797168600 }, germany] };
  const release = applyConfirmedReleaseLag(209032, status);
  assert.deepEqual(release, { offset: 0, service: 'YouTube', lag: 1 });
  assert.equal(japan.episode - release.lag, 11);
  assert.deepEqual(status.next, { episode: 13, at: germany.at });
  assert.equal(status.next.episode - release.lag, 12);
  assert.deepEqual(status.airings, [{ episode: 11, at: 1797168600 }, japan, status.next]);
  assert.deepEqual(applyConfirmedReleaseLag(209032, status), release);
  assert.equal(status.airings.length, 3); // already-normalized history is not shifted twice
  status.next = null;
  assert.deepEqual(applyConfirmedReleaseLag(209032, status), release);
  assert.equal(status.airings.at(-1).episode, 13);
  assert.equal(applyConfirmedReleaseLag(12345, status), null);
});
