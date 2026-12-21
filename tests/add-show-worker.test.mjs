import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import votes, { planAddRow } from '../workers/season-votes/index.js';
import delays, { checkedAddedShow } from '../workers/schedule-delays/index.js';
// "Anime hinzufügen": the delays helper checks the editor code, the votes helper writes one Guckplan row

const rows = [[], ['', 'Sort', 'Slot', 'Anime Titel', 'Eng Anime Titel', 'Startdatum', 'Wo', 'Tag', 'Uhrzeit', 'MaRyo', 'Rei ', 'Terra'],
  ['', '', '1', 'Old Show', 'Old Show EN', '02.01.2027', 'C', 'Sa.', '13:30', 'Ja', 'Nein', 'Default'],
  [], ['', '', '', 'Trailer Liste']];
const body = { gid: '20', row: { romaji: 'Der Schatten über Anlegion', english: '', start: '09.01.2027', wo: 'Y', tag: 'Sa.', time: '18:00' }, vote: { person: 'MaRyo', value: 'Ja' } };

test('the new row goes after the last show, everyone Default but the adder', () => {
  const { row, index, inherit } = planAddRow(rows, body);
  assert.equal(index, 3);
  assert.equal(inherit, true);
  assert.deepEqual(row, ['', '', '', 'Der Schatten über Anlegion', 'Der Schatten über Anlegion', '09.01.2027', 'Y', 'Sa.', '18:00', 'Ja', 'Default', 'Default']);
});
test('a show already in the plan, a formula, a bad day or a stranger\'s column is refused', () => {
  assert.throws(() => planAddRow(rows, { ...body, row: { ...body.row, romaji: 'old show' } }), { status: 409 });
  assert.throws(() => planAddRow(rows, { ...body, row: { ...body.row, romaji: 'x', english: 'Old-Show EN' } }), { status: 409 });
  assert.throws(() => planAddRow(rows, { ...body, row: { ...body.row, romaji: '=IMPORTXML(1)' } }), { status: 400 });
  assert.throws(() => planAddRow(rows, { ...body, row: { ...body.row, tag: 'Samstag' } }), { status: 400 });
  assert.throws(() => planAddRow(rows, { ...body, vote: { person: 'Nobody', value: 'Ja' } }), { status: 400 });
  assert.equal(planAddRow(rows, { ...body, vote: { person: 'Rei', value: 'Vielleicht' } }).row[10], 'Vielleicht');
});
test('the shows the Plan keeps: an AniList id, or a schedule of its own', () => {
  assert.deepEqual(checkedAddedShow({ title: 'A', anilist: 5, link: 'x' }), { title: 'A', anilist: 5 });
  assert.deepEqual(checkedAddedShow({ title: 'B', link: 'https://www.youtube.com/@x', start: '2027-01-09', time: '18:00', episodes: 6 }),
    { title: 'B', link: 'https://www.youtube.com/@x', start: '2027-01-09', time: '18:00', episodes: 6 });
  assert.deepEqual(checkedAddedShow({ title: 'D', anilistId: 9, malId: 8, start: '2027-01-09', time: '18:00', episodes: 6 }),
    { title: 'D', anilistId: 9, malId: 8, start: '2027-01-09', time: '18:00', episodes: 6 });
  assert.equal(checkedAddedShow({ title: 'D', anilistId: 'x', start: '2027-01-09', time: '18:00', episodes: 6 }), null);
  for (const bad of [{ title: '', anilist: 1 }, { title: 'C', link: 'javascript:alert(1)', start: '2027-01-09', time: '18:00', episodes: 6 },
    { title: 'C', start: '9.1.2027', time: '18:00', episodes: 6 }, { title: 'C', start: '2027-01-09', time: '18:00', episodes: 0 }])
    assert.equal(checkedAddedShow(bad), null);
});

const KEY = 'k'.repeat(32);
const response = v => new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } });
test('votes helper: only a signed request writes, into a Guckplan tab only', async t => {
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) return response({ access_token: 't' });
    if (u.includes('fields=sheets')) return response({ sheets: [{ properties: { sheetId: 20, title: 'Guckplan Winter 2027' } }, { properties: { sheetId: 21, title: 'Winter 2027' } }] });
    if (u.includes(':batchUpdate')) { writes.push(JSON.parse(init.body)); return response({}); }
    if (init.method === 'PUT') { writes.push(JSON.parse(init.body)); return response({ updatedCells: 12 }); }
    if (u.includes('/values/')) return response({ values: rows });
    throw Error('unexpected ' + u);
  });
  const env = { DISCORD_LINK_KEY: KEY, SHEET_ID: 's', GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 'c', GOOGLE_REFRESH_TOKEN: 'r' };
  const send = (b, key = KEY) => {
    const text = JSON.stringify(b), time = String(Date.now());
    return votes.fetch(new Request('https://votes.internal/plan/add', { method: 'POST', body: text,
      headers: { 'X-Link-Time': time, 'X-Link-Signature': createHmac('sha256', key).update(`${time}.${text}`).digest('hex') } }), env);
  };
  assert.equal((await send(body, 'x'.repeat(32))).status, 403);
  assert.equal((await send({ ...body, gid: '21' })).status, 403);
  assert.equal(writes.length, 0);
  const res = await send(body);
  assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
  assert.equal(writes[0].requests[0].insertDimension.range.startIndex, 3);
  assert.equal(writes[1].range, "'Guckplan Winter 2027'!A4:L4");
  assert.equal(writes[1].values[0][3], 'Der Schatten über Anlegion');
});

test('delays helper: needs an editor code or the owner\'s key, then saves the show in moves.json', async t => {
  const code = 'a-valid-editor-code-for-adding';
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const file = { moves: [], editors: [{ name: 'Edi', hash }] };
  let put = null, passed = null;
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    if (String(url) === 'https://api.github.com/repos/RyoTsushigawa/anime-schedule') return response({ permissions: { push: o.headers.Authorization === 'Bearer owner-key' } });
    if (o.method === 'PUT') { put = JSON.parse(Buffer.from(JSON.parse(o.body).content, 'base64').toString()); return response({}); }
    return response({ sha: 's', content: Buffer.from(JSON.stringify(file)).toString('base64') });
  });
  const env = { GITHUB_TOKEN: 'x', DISCORD_LINK_KEY: KEY, VOTES: { fetch: async (u, o) => { passed = JSON.parse(o.body); return response({ ok: true, row: 4 }); } } };
  const added = { title: 'Der Schatten über Anlegion', link: 'https://www.youtube.com/@sparkasse', start: '2027-01-09', time: '18:00', episodes: 6 };
  const post = (op, headers = {}) => delays.fetch(new Request('https://delays.test/', { method: 'POST',
    headers: { Origin: 'https://ryotsushigawa.github.io', 'CF-Connecting-IP': String(Math.random()), ...headers }, body: JSON.stringify(op) }), env, { waitUntil() {} });
  assert.equal((await post({ addShow: { ...body, added }, editor: 'not-a-valid-editor-code-xyz' })).status, 403);
  assert.equal((await post({ addShow: { ...body, added } }, { 'X-Owner-Key': 'someone-else' })).status, 403);
  assert.equal(passed, null);
  assert.equal((await post({ addShow: { ...body, added }, editor: code })).status, 200);
  assert.deepEqual(passed, body);
  assert.deepEqual(put.addedShows.map(s => [s.title, s.episodes, s.by]), [['Der Schatten über Anlegion', 6, 'Edi']]);
  assert.equal((await post({ addShow: { ...body, added: { title: 'X', anilist: 7 } } }, { 'X-Owner-Key': 'owner-key' })).status, 200);
  assert.equal(put.addedShows.at(-1).by, 'Ryo');
});
