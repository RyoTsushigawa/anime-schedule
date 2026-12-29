import test from 'node:test';
import assert from 'node:assert/strict';
import { helperShapes } from '../tools/health-check.mjs';
// the helpers' answers keep the shape the site reads, and their guards hold
const local = "const HELPER_VERSION = '27';";
const res = (status, body, version) => ({ status, headers: { get: () => version ?? null }, json: async () => body });
const fine = (url, { headers }) => Promise.resolve(
  url.endsWith('/health') ? res(200, { ok: true, pcRun: null })
  : url.endsWith('/source-health') ? res(200, { checked: '2026-12-16T07:51:13Z', aniworld: 'unknown' })
  : url.endsWith('/plan/drop/status') ? res(200, { enabled: false })
  : url.endsWith('/board') ? (headers.Origin === 'https://example.com' ? res(403, { error: 'Origin nicht zugelassen.' }) : res(401, { error: 'Nicht angemeldet' }))
  : res(405, { error: 'nur POST' }, '27'));
test('all as expected: ok', async () => {
  assert.equal((await helperShapes(fine, local)).level, 'ok');
});
test('a changed answer, an open guard or an old deploy: error, saying which', async () => {
  const broken = (url, o) => url.endsWith('/board') ? Promise.resolve(res(200, [])) : url.endsWith('/health') ? Promise.resolve(res(200, { ok: true })) : fine(url, o);
  const r = await helperShapes(broken, local);
  assert.equal(r.level, 'error');
  assert.match(r.text, /pcRun/);
  assert.match(r.text, /Pinnwand ohne Anmeldung offen \(200\)/);
  assert.match(r.text, /fremde Seiten/);
  assert.match((await helperShapes(fine, "const HELPER_VERSION = '28';")).text, /Version 27 statt 28/);
});
test('no connection: not checked, no alarm (the helper line says when they are down)', async () => {
  assert.equal((await helperShapes(() => Promise.reject(new Error('x')), local)).level, 'ok');
});
