import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
// Guckplan tabs are named in German or English; the season name everywhere else is German.
const ctx = vm.createContext({ URLSearchParams, location: { search: '' }, fetch: async () => ({}) });
vm.runInContext(readFileSync(new URL('../common.js', import.meta.url), 'utf8') + ';globalThis.out={tabSeason,SEASON_MONTH};', ctx);
test('English and German tab names give the German season', () => {
  const { tabSeason, SEASON_MONTH } = ctx.out;
  assert.equal(tabSeason({ name: 'Guckplan Summer 2026' }), 'Sommer 2026');
  assert.equal(tabSeason({ name: 'Aniplan Winter 2026' }), 'Winter 2026');
  assert.equal(tabSeason({ name: 'Guckplan Spring 2026' }), 'Frühling 2026');
  assert.equal(tabSeason({ name: 'Guckplan Herbst 2026' }), 'Herbst 2026');
  assert.equal(tabSeason({ name: 'Guckplan Frühjahr 2025' }), 'Frühling 2025');
  assert.equal(tabSeason({ name: 'Guckplan Fall 2026' }), 'Herbst 2026');
  assert.equal(SEASON_MONTH.summer, 6, 'English tabs are no longer skipped');
});
