import test from 'node:test';
import assert from 'node:assert/strict';
import { endingsFor, drawEnding, coinTaler } from '../coin-core.mjs';

test('Münzwurf endings: the season adds its own, the draw follows the weights', () => {
 const winter = endingsFor('2027-01-10').map(e => e.id), autumn = endingsFor('2026-11-25').map(e => e.id);
 assert.ok(winter.includes('kotatsu') && !winter.includes('festival'));
 assert.ok(autumn.includes('festival') && !autumn.includes('kotatsu'));
 assert.equal(drawEnding('2026-11-25', 0).id, 'isekai');
 assert.equal(drawEnding('2026-11-25', 0.9999).id, 'festival');
 const counts = {};
 for (let i = 0; i < 1000; i++) { const id = drawEnding('2026-11-25', (i + .5) / 1000).id; counts[id] = (counts[id] || 0) + 1; }
 assert.ok(Math.abs(counts.heads - 1000 * 10 / 105) <= 1);
 assert.ok(Math.abs(counts.isekai - 1000 * 20 / 105) <= 1);
 assert.equal(coinTaler('heads', '2026-11-25'), 35);
 assert.equal(coinTaler('kotatsu', '2026-11-25'), null);
});
