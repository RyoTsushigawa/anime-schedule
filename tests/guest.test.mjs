import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
// Gastansicht: without the group code the community pages can be looked at, not taken part in.
const origin = 'https://ryotsushigawa.github.io';
const kv = () => { const data = new Map(); return { get: async k => data.get(k) ?? null, put: async (k, v) => { data.set(k, v); }, delete: async k => { data.delete(k); },
  list: async ({ prefix }) => ({ keys: [...data.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; };
const env = () => ({ SITE_ORIGIN: origin, AWARDS: kv(), GROUP_ACCESS_CODE: 'TEST-ONLY-MEMBER-CODE-934257' });
const get = (e, path, headers = {}) => worker.fetch(new Request('https://votes.test' + path, { headers: { Origin: origin, ...headers } }), e).then(r => r.status);

test('the helper: guests read what the pages show; the Pinnwand, settings and every write need the code', async () => {
  const e = env();
  for (const path of ['/announcements', '/profiles', '/tarot', '/troddl', '/troddl/market', '/awards?season=Herbst%202040']) assert.equal(await get(e, path), 200, path);
  for (const path of ['/board', '/notify-prefs?person=Ryo', '/hub-preferences?person=Ryo', '/reports']) assert.ok([401, 403].includes(await get(e, path)), path);
  assert.equal(await get(e, '/announcements', { 'X-Group-Code': 'WRONG-CODE-WRONG-CODE-1' }), 401, 'a wrong code is no guest');
  const post = await worker.fetch(new Request('https://votes.test/board', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ person: 'Ryo', text: 'hi' }) }), e);
  assert.equal(post.status, 401);
});

test('the page: without a code a hint with a field for it, and html.is-guest; with a code nothing changes', async () => {
  for (const code of ['', 'x'.repeat(20)]) {
    const dom = new JSDOM('<!doctype html><body><header></header><main><p>Kurse</p></main></body>', { url: 'https://example.test/boerse.html', runScripts: 'outside-only' });
    if (code) dom.window.localStorage.setItem('previewGroupCode', code);
    dom.window.eval(readFileSync(new URL('../guest.js', import.meta.url), 'utf8'));
    const doc = dom.window.document;
    await new Promise(r => setTimeout(r, 20));
    assert.equal(doc.documentElement.classList.contains('is-guest'), !code);
    assert.equal(!!doc.querySelector('main > .guest-hint:first-child'), !code);
    if (!code) {
      doc.querySelector('.guest-hint button').click();
      const input = doc.querySelector('.guest-hint input[type=password]');
      assert.ok(input, 'Code eingeben opens a field');
      input.value = 'short';
      doc.querySelector('.guest-hint .primary').click();
      assert.match(doc.querySelector('.guest-hint span').textContent, /16 Zeichen/);
      assert.equal(dom.window.localStorage.getItem('previewGroupCode'), null);
    }
    dom.window.close();
  }
});
