import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
// Workers KV free plan: list operations are scarce. Reading the same page again within 2 minutes lists nothing new;
// a write through the helper forgets the lists it touches.
const origin = 'https://ryotsushigawa.github.io';
test('lists are kept 2 minutes and forgotten on a write', async () => {
  const data = new Map(); let lists = 0;
  const kv = { get: async k => data.get(k) ?? null, getWithMetadata: async k => ({ value: data.get(k) ?? null, metadata: null }), put: async (k, v) => { data.set(k, v); }, delete: async k => { data.delete(k); },
    list: async ({ prefix }) => { lists++; return { keys: [...data.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; } };
  const env = { SITE_ORIGIN: origin, AWARDS: kv };
  const get = path => worker.fetch(new Request('https://votes.test' + path, { headers: { Origin: origin } }), env).then(r => r.json());
  await get('/tarot');
  const once = lists;
  assert.ok(once > 0);
  await get('/tarot'); await get('/tarot');
  assert.equal(lists, once, 'the second and third look list nothing');
  data.set('tarot:Rei', 'x');
  await env.AWARDS.put('unrelated:key', '1');
  await get('/tarot');
  assert.equal(lists, once, 'a write elsewhere keeps the tarot list');
});
