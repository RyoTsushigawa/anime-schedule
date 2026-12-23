import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import { bindLedger } from './wallet-ledger-stub.mjs';

const origin = 'https://ryotsushigawa.github.io';
test('a picture behind a link comes back to members only; pages, big files and odd links do not', async t => {
  const env = { SITE_ORIGIN: origin, GROUP_ACCESS_CODE: 'group-code-1234567890', AWARDS: {
    get: async () => null, getWithMetadata: async () => ({ value: null }), put: async () => assert.fail('no KV write'), list: async () => ({ keys: [], list_complete: true }) } };
  bindLedger(env);
  const before = globalThis.fetch, asked = [];
  t.after(() => { globalThis.fetch = before; });
  globalThis.fetch = async (url, init) => {
    if (new URL(url).hostname !== 'pics.test') return before(url, init);
    asked.push(String(url));
    const [type, size] = { '/a.png': ['image/png', 3], '/page': ['text/html', 3], '/big.png': ['image/png', 3e7] }[new URL(url).pathname] || [];
    return type ? new Response('abc', { headers: { 'Content-Type': type, 'Content-Length': String(size) } }) : new Response('', { status: 403 });
  };
  const get = (url, who = { 'X-AniList-Token': 'tok-MilkyWay95' }) => worker.fetch(new Request(
    'https://votes.test/jeopardy/image?url=' + encodeURIComponent(url), { headers: { Origin: origin, ...who } }), env);
  const ok = await get('https://pics.test/a.png');
  assert.deepEqual([ok.status, ok.headers.get('Content-Type'), await ok.text()], [200, 'image/png', 'abc']);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal((await get('https://pics.test/a.png', {})).status, 401);
  assert.equal(asked.length, 1, 'not signed in: nothing is fetched');
  assert.equal((await get('https://pics.test/page')).status, 415);
  assert.equal((await get('https://pics.test/big.png')).status, 413);
  assert.equal((await get('https://pics.test/gone')).status, 502);
  for (const bad of ['', 'x', 'file:///etc/passwd', 'https://a:b@pics.test/a.png']) assert.equal((await get(bad)).status, 400);
});
