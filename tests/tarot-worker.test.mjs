import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';

// Tarot cards on the votes helper: Ryo gives someone a card with its own picture; pictures are public.
const origin = 'https://ryotsushigawa.github.io', code = 'test-group-code-123456';
function environment(now = '2026-11-26T12:00:00Z') {
  const data = new Map();
  const live = k => { const e = data.get(k); return e && (!e.expiration || e.expiration * 1000 > Number(env.TEST_NOW)) ? e : null; };
  const env = { data, SITE_ORIGIN: origin, GROUP_ACCESS_CODE: code, TEST_NOW: String(Date.parse(now)), AWARDS: {
    get: async k => live(k)?.value ?? null,
    getWithMetadata: async k => { const e = live(k); return { value: e?.value ?? null, metadata: e?.metadata ?? null }; },
    put: async (k, value, opts = {}) => { data.set(k, { value, metadata: opts.metadata, expiration: opts.expiration }); },
    delete: async k => { data.delete(k); },
    list: async ({ prefix }) => ({ keys: [...data.keys()].filter(k => k.startsWith(prefix) && live(k)).map(name => ({ name, metadata: data.get(name).metadata })), list_complete: true }),
  } };
  return env;
}
async function call(env, path, body, token = 'tok-RyoTsushigawa', extra = {}) {
  const r = await worker.fetch(new Request('https://votes.test' + path, { method: body ? 'POST' : 'GET',
    headers: { Origin: origin, 'X-Group-Code': code, ...(token && { 'X-AniList-Token': token }), ...(body && { 'Content-Type': 'application/json' }), ...extra },
    ...(body && { body: JSON.stringify(body) }) }), env);
  return { status: r.status, ...await r.json() };
}

const png = 'data:image/png;base64,' + Buffer.from('fake-png-bytes').toString('base64');
test('Ryo gives a card with a picture; everyone with the code sees the list, the picture is public', async () => {
  const e = environment();
  const r = await call(e, '/tarot', { person: 'Ryo', target: 'Marvin', card: 'moon', credit: 'Art: Matcha', link: 'https://example.org/x', image: png });
  assert.equal(r.status, 200);
  assert.equal(r.card.card, 'moon');
  const list = await call(e, '/tarot', null, '');
  assert.deepEqual(Object.keys(list.cards), ['Marvin']);
  assert.equal(list.cards.Marvin.credit, 'Art: Matcha');
  const img = await worker.fetch(new Request('https://votes.test/tarot/image?p=Marvin'), e);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('Content-Type'), 'image/png');
  assert.equal(Buffer.from(await img.arrayBuffer()).toString(), 'fake-png-bytes');
  // changing the card keeps the picture
  assert.equal((await call(e, '/tarot', { person: 'Ryo', target: 'Marvin', card: 'star' })).status, 200);
  assert.equal(Buffer.from(await (await worker.fetch(new Request('https://votes.test/tarot/image?p=Marvin'), e)).arrayBuffer()).toString(), 'fake-png-bytes');
  assert.equal((await call(e, '/tarot', { person: 'Ryo', target: 'Marvin', action: 'remove' })).status, 200);
  assert.equal((await worker.fetch(new Request('https://votes.test/tarot/image?p=Marvin'), e)).status, 404);
});
test('only Ryo, a known card, a real picture', async () => {
  const e = environment();
  assert.equal((await call(e, '/tarot', { person: 'Marvin', target: 'Marvin', card: 'moon', image: png }, 'tok-MilkyWay95')).status, 403);
  assert.equal((await call(e, '/tarot', { person: 'Ryo', target: 'Marvin', card: 'joker', image: png })).status, 400);
  assert.equal((await call(e, '/tarot', { person: 'Ryo', target: 'Marvin', card: 'moon' })).status, 400, 'a new card needs a picture');
  assert.equal((await call(e, '/tarot', { person: 'Ryo', target: 'Marvin', card: 'moon', image: 'data:text/html;base64,PGI+' })).status, 400);
  assert.equal((await call(e, '/tarot', { person: 'Ryo', target: 'Marvin', card: 'moon', image: png, link: 'javascript:alert(1)' })).status, 400);
  const r = await worker.fetch(new Request('https://votes.test/tarot', { headers: { Origin: origin } }), e);
  assert.equal(r.status, 200, 'guests may see which cards there are');
});
