import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';

// Pinnwand on the votes helper: notes the whole group reads, each its own record that expires at "Gilt bis".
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

test('a verified person pins a note; everyone with the group code reads it, newest first', async () => {
  const e = environment();
  const posted = await call(e, '/board', { person: 'Ryo', text: '  Heute erst ab 21:00 da.  ', until: 'evening' });
  assert.equal(posted.status, 200);
  assert.equal(posted.note.text, 'Heute erst ab 21:00 da.');
  // "heute Abend": 23:59 German time (UTC+1 in November)
  assert.equal(posted.note.until, '2026-11-26T22:59:00.000Z');
  e.TEST_NOW = String(Date.parse('2026-11-26T13:00:00Z'));
  await call(e, '/board', { person: 'Marvin', text: 'Samstag Spieleabend?', until: 'week' }, 'tok-MilkyWay95');
  const board = await call(e, '/board', null, '');
  assert.equal(board.status, 200);
  assert.deepEqual(board.notes.map(n => n.person), ['Marvin', 'Ryo']);
  assert.equal(board.notes[0].until, '2026-12-03T22:59:00.000Z');
  assert.equal(board.owner, 'Ryo');
});

test('without the group code nothing is read or written', async () => {
  const e = environment();
  const r = await worker.fetch(new Request('https://votes.test/board', { headers: { Origin: origin } }), e);
  assert.equal(r.status, 401);
});

test('posting needs your own verified identity, valid text and a known "Gilt bis"', async () => {
  const e = environment();
  assert.equal((await call(e, '/board', { person: 'Marvin', text: 'Ich bin Marvin', until: 'evening' })).status, 403, 'Ryo\'s login cannot post as Marvin');
  assert.equal((await call(e, '/board', { person: 'Ryo', text: '   ', until: 'evening' })).status, 400);
  assert.equal((await call(e, '/board', { person: 'Ryo', text: 'x'.repeat(281), until: 'evening' })).status, 400);
  assert.equal((await call(e, '/board', { person: 'Ryo', text: 'ok', until: 'forever' })).status, 400);
  assert.equal((await call(e, '/board', { person: 'Ryo', text: 'Grüße an alle! 😀🎸 '.repeat(14), until: 'month' })).status, 200, 'ordinary text with umlauts and emoji fits');
  assert.match((await call(e, '/board', { person: 'Ryo', text: '😀'.repeat(280), until: 'month' })).error, /zu lang/, 'only an emoji wall is too big for one record');
});

test('at most five notes per person at a time', async () => {
  const e = environment();
  for (let i = 0; i < 5; i++) assert.equal((await call(e, '/board', { person: 'Ryo', text: 'Notiz ' + i, until: 'tomorrow' })).status, 200);
  assert.equal((await call(e, '/board', { person: 'Ryo', text: 'eine zu viel', until: 'tomorrow' })).status, 409);
});

test('notes disappear after "Gilt bis"', async () => {
  const e = environment();
  await call(e, '/board', { person: 'Ryo', text: 'nur heute', until: 'evening' });
  await call(e, '/board', { person: 'Ryo', text: 'einen Monat', until: 'month' });
  e.TEST_NOW = String(Date.parse('2026-11-27T08:00:00Z'));
  assert.deepEqual((await call(e, '/board', null)).notes.map(n => n.text), ['einen Monat']);
  e.TEST_NOW = String(Date.parse('2026-12-27T08:00:00Z'));
  assert.deepEqual((await call(e, '/board', null)).notes, []);
});

test('the author deletes their own note, Ryo any note, nobody else someone else\'s', async () => {
  const e = environment();
  const mine = (await call(e, '/board', { person: 'Marvin', text: 'von Marvin', until: 'week' }, 'tok-MilkyWay95')).note;
  const ryos = (await call(e, '/board', { person: 'Ryo', text: 'von Ryo', until: 'week' })).note;
  assert.equal((await call(e, '/board/delete', { person: 'Marvin', id: ryos.id }, 'tok-MilkyWay95')).status, 403);
  assert.equal((await call(e, '/board/delete', { person: 'Marvin', id: mine.id }, 'tok-MilkyWay95')).status, 200);
  const again = (await call(e, '/board', { person: 'Marvin', text: 'nochmal', until: 'week' }, 'tok-MilkyWay95')).note;
  assert.equal((await call(e, '/board/delete', { person: 'Ryo', id: again.id })).status, 200, 'the owner removes any note');
  assert.deepEqual((await call(e, '/board', null)).notes.map(n => n.text), ['von Ryo']);
});

test('summer time: "heute Abend" still ends at 23:59 German time', async () => {
  const e = environment('2027-07-10T10:00:00Z');
  const note = (await call(e, '/board', { person: 'Ryo', text: 'Sommer', until: 'evening' })).note;
  assert.equal(note.until, '2027-07-10T21:59:00.000Z');
});
