import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import delays from '../workers/schedule-delays/index.js';
import mal from '../workers/mal-helper/index.js';

const origin = 'https://ryotsushigawa.github.io';
function oversized(url, bytes, headers = {}) {
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(bytes)); },
    cancel() { cancelled = true; }
  });
  const request = new Request(url, { method: 'POST', headers: { Origin: origin, ...headers }, body, duplex: 'half' });
  return { request, cancelled: () => cancelled };
}

test('schedule requests stop reading oversized streamed bodies before authentication or GitHub writes', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('must not fetch'); });
  const input = oversized('https://delays.test/', 70000);
  const response = await delays.fetch(input.request, {}, {});
  assert.equal(response.status, 413);
  assert.equal(input.cancelled(), true);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
});

test('the MAL exchange stops oversized streamed bodies before touching sessions', async () => {
  const input = oversized('https://mal.test/auth/exchange', 9000);
  const env = { MAL_CLIENT_ID: 'test', MAL_CLIENT_SECRET: 'test', SESSIONS: { get() { throw new Error('must not read sessions'); } } };
  const response = await mal.fetch(input.request, env);
  assert.equal(response.status, 413);
  assert.equal(input.cancelled(), true);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const malformed = new Request('https://mal.test/auth/exchange', { method: 'POST', headers: { Origin: origin }, body: '{' });
  assert.equal((await mal.fetch(malformed, env)).status, 400);
});

test('announcement anchors only use non-executable HTTPS URLs, even from cached data', () => {
  const source = readFileSync(new URL('../announcements.js', import.meta.url), 'utf8');
  const snippet = source.slice(source.indexOf('  const esc ='), source.indexOf('  const seen ='));
  const anchor = vm.runInNewContext(snippet + '\nannouncementLink;', { URL, location: { href: origin + '/anime-schedule/' } });
  assert.match(anchor('index.html#plan', 'Plan'), /href="https:\/\/ryotsushigawa\.github\.io\/anime-schedule\/index\.html#plan"/);
  assert.match(anchor('https://example.org/a?x=1&y=2', 'External'), /x=1&amp;y=2/);
  for (const url of ['javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,test', 'http://example.org/', 'https://name:password@example.org/', '']) {
    assert.equal(anchor(url, 'Link'), '');
  }
  assert.equal((source.match(/announcementLink\(a\.link,/g) || []).length, 2, 'both announcement render paths use the guard');
});
