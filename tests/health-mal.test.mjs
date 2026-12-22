import test from 'node:test';
import assert from 'node:assert/strict';
import { malHelper } from '../tools/health-check.mjs';
// the daily check of the MyAnimeList helper (was the PC's weekly mal-check): login needed, strangers out, current version
const answer = (status, version = '2') => ({ status, headers: new Headers({ 'X-Helper-Version': version }) });
const helper = (own, stranger) => async (url, { headers }) => (headers.Origin === 'https://example.com' ? stranger : own);
const local = "const HELPER_VERSION = '2';";

test('a healthy MAL helper is ok', async () => {
  const r = await malHelper(helper(answer(401), answer(403)), local);
  assert.equal(r.level, 'ok');
});
test('an old copy, an open door or no login are errors', async () => {
  const r = await malHelper(helper(answer(200, '1'), answer(200)), local);
  assert.equal(r.level, 'error');
  assert.match(r.text, /Anmeldung/); assert.match(r.text, /fremde Seiten/); assert.match(r.text, /Version 1 statt 2/);
});
test('no answer: not checked, no alarm', async () => {
  const r = await malHelper(async () => { throw new TypeError('fetch failed'); }, local);
  assert.equal(r.level, 'ok');
});
