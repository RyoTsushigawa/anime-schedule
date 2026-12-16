import test from 'node:test';
import assert from 'node:assert/strict';
import { providersDue } from '../tools/season-window.mjs';
// the daily PC task also runs when the next season's services have not been read this week (from mid-month)
const at = iso => new Date(iso);
const cat = (...dates) => ({ seasons: { 'winter-2027': dates.map(d => ({ woChecked: d })) } });
test('next season services: weekly from the 15th of the last month, by the newest check', () => {
  assert.equal(providersDue(cat('2026-12-12T10:00:00Z', '2026-12-12T10:00:00Z', '2026-12-01T10:00:00Z'), 6, at('2026-12-16T05:00:00Z')), false, 'most read 4 days ago');
  assert.equal(providersDue(cat('2026-12-12T10:00:00Z', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z'), 6, at('2026-12-16T05:00:00Z')), true, 'one fresh, most old');
  assert.equal(providersDue(cat('2026-12-01T10:00:00Z'), 6, at('2026-12-16T05:00:00Z')), true, '15 days old');
  assert.equal(providersDue(cat('', ''), 6, at('2026-12-16T05:00:00Z')), true, 'never read');
  assert.equal(providersDue(cat('2026-11-01T10:00:00Z'), 6, at('2026-12-14T05:00:00Z')), false, 'before the 15th: the 6-day stream rule only');
  assert.equal(providersDue(cat('2026-11-01T10:00:00Z'), 6, at('2026-11-20T05:00:00Z')), false, 'not the last month');
  assert.equal(providersDue({}, 6, at('2026-12-16T05:00:00Z')), true, 'not in the catalog yet');
});
