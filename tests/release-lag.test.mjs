import test from 'node:test';
import assert from 'node:assert/strict';
import { derivedLag } from '../tools/release-lag.mjs';

// Welsh & Shedar, December 2026: LiveChart lists only the YouTube release (episode 8, Thursday 19:00 UTC),
// AniList the Japanese one (episode 12, the finale, Friday 12:25 UTC).
test('a later release LiveChart numbers on its own gives lag and offset', () => {
  assert.deepEqual(derivedLag({ episode: 8, at: 1797534000 }, { episode: 12, airingAt: 1797596700 }), { lag: 4, offset: -62700 });
});

test('same numbers, the same time or far apart: no lag', () => {
  const at = 1797596700;
  assert.equal(derivedLag({ episode: 12, at: at - 62700 }, { episode: 12, airingAt: at }), null);
  assert.equal(derivedLag({ episode: 3, at: at + 600 }, { episode: 15, airingAt: at }), null); // second cour counted from 1
  assert.equal(derivedLag({ episode: 8, at: at + 4 * 86400 }, { episode: 12, airingAt: at }), null);
  assert.equal(derivedLag({ episode: 1, at }, { episode: 20, airingAt: at - 7200 }), null);
  assert.equal(derivedLag(null, { episode: 12, airingAt: at }), null);
});
