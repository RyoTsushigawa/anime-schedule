import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';

// Profile choices on the votes helper: title, line, favourite and colour, one record per person.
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

test('a person saves their own card; everyone with the group code reads all cards', async () => {
  const e = environment();
  const saved = await call(e, '/profile', { person: 'Ryo', profile: { title: 'sensei', line: '  Schaut alles   mit Magie. ', fav: 'Frieren', colour: '#5AA9E6' } });
  assert.equal(saved.status, 200);
  assert.deepEqual({ ...saved.profile, at: undefined }, { title: 'sensei', line: 'Schaut alles mit Magie.', fav: 'Frieren', colour: '#5aa9e6', at: undefined });
  await call(e, '/profile', { person: 'Marvin', profile: { colour: '#7cc58a' } }, 'tok-MilkyWay95');
  const all = await call(e, '/profiles', null, '');
  assert.equal(all.status, 200);
  assert.deepEqual(Object.keys(all.profiles).sort(), ['Marvin', 'Ryo']);
  assert.equal(all.profiles.Ryo.title, 'sensei');
  // saving again replaces the choice
  await call(e, '/profile', { person: 'Ryo', profile: { title: 'boss' } });
  assert.deepEqual(Object.keys((await call(e, '/profiles', null, '')).profiles.Ryo).sort(), ['at', 'title']);
});

test('only your own card, with valid values', async () => {
  const e = environment();
  assert.equal((await call(e, '/profile', { person: 'Marvin', profile: { line: 'hi' } })).status, 403);
  assert.equal((await call(e, '/profile', { person: 'Ryo', profile: { line: 'x'.repeat(121) } })).status, 400);
  assert.equal((await call(e, '/profile', { person: 'Ryo', profile: { colour: '#000000' } })).status, 400);
  assert.equal((await call(e, '/profile', { person: 'Ryo', profile: { title: '<b>' } })).status, 400);
  const r = await worker.fetch(new Request('https://votes.test/profiles', { headers: { Origin: origin } }), e);
  assert.equal(r.status, 401);
});

test('Ryo can clear someone else\'s line; others cannot', async () => {
  const e = environment();
  await call(e, '/profile', { person: 'Marvin', profile: { line: 'Unpassend', colour: '#7cc58a' } }, 'tok-MilkyWay95');
  assert.equal((await call(e, '/profile', { person: 'Marvin', action: 'clear-line', target: 'Ryo' }, 'tok-MilkyWay95')).status, 403);
  const cleared = await call(e, '/profile', { person: 'Ryo', action: 'clear-line', target: 'Marvin' });
  assert.equal(cleared.status, 200);
  const all = await call(e, '/profiles', null, '');
  assert.equal(all.profiles.Marvin.line, undefined);
  assert.equal(all.profiles.Marvin.colour, '#7cc58a');
});

test('"Wie du guckst": known types only, no repeats, at most three', async () => {
  const e = environment();
  const saved = await call(e, '/profile', { person: 'Ryo', profile: { types: ['weekly', 'hack', 'weekly', 'manga', 'sub', 'dub'] } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.profile.types, ['weekly', 'manga', 'sub']);
  assert.equal((await call(e, '/profiles', null, '')).profiles.Ryo.types.length, 3);
  const none = await call(e, '/profile', { person: 'Ryo', profile: { types: 'weekly' } });
  assert.equal(none.profile.types, undefined);
});
