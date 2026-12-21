import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../workers/schedule-delays/index.js';
// The delays helper (workers/schedule-delays): its timer's signals and its default reasons

const list = (file, name) => Function(`return ${readFileSync(new URL(file, import.meta.url), 'utf8').match(new RegExp(`const ${name} = (\\[[\\s\\S]*?\\]);`))[1]}`)();

test('the default reasons are the same as the site\'s', () => {
  assert.deepEqual(list('../workers/schedule-delays/index.js', 'REASONS'), list('../app-absence.js', 'DELAY_REASONS'));
});

test('timer: 08:50 starts the post, other hours a rehearsal of its own, 15:30 UTC the LiveChart status', async t => {
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; });
  const fire = async (cron, at) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at) });
    let job;
    await worker.scheduled({ cron }, { GITHUB_TOKEN: 'x' }, { waitUntil: p => (job = p) });
    await job;
    t.mock.timers.reset();
  };
  await fire('50 6,7 * * *', '2026-12-09T07:50:00Z');
  await fire('50 6,7 * * *', '2026-12-09T06:50:00Z');
  await fire('30 15 * * *', '2026-12-09T15:30:00Z');
  assert.deepEqual(sent, [
    { event_type: 'discord-daily', client_payload: { dry_run: false } },
    { event_type: 'discord-daily-rehearsal', client_payload: { dry_run: true } },
    { event_type: 'livechart-status', client_payload: { dry_run: false } },
  ]);
});

test('the workflows listen to the signals the helper sends', () => {
  const on = file => readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');
  assert.match(on('discord-daily.yml'), /types: \[discord-daily, discord-daily-rehearsal\]/);
  assert.match(on('daily-status.yml'), /types: \[livechart-status\]/);
  assert.match(on('morning.yml'), /types: \[discord-daily\]/);
});

test('the Discord line says only how many minutes, no show or time', () => {
  const src = readFileSync(new URL('../workers/schedule-delays/index.js', import.meta.url), 'utf8');
  const a = src.indexOf('const berlinDay = ()'), b = src.indexOf('// Posts one line');
  const line = Function(src.slice(a, b) + '\nreturn discordLine;')();
  assert.equal(line({ day: '2020-01-01', at: '20:30', minutes: 30, title: 'Heavy Knight' }, false, null).replace(/ \(.*?\)/, ''),
    '⏰ Verspätung: **30 Minuten**. Wir bitten um Entschuldigung.');
  assert.equal(line(null, false, { day: '2020-01-01', title: 'Heavy Knight' }).replace(/ \(.*?\)/, ''), '✅ Verspätung aufgehoben.');
});

test('a Verspätung from the page needs a sign-in the votes helper confirms, or a valid editor code', async t => {
  const origin = 'https://ryotsushigawa.github.io', checks = [];
  const file = { moves: [], editors: [{ name: 'Edi', hash: await (async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join(''))('a-valid-editor-code-123') }] };
  let puts = 0;
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    if (o.method === 'PUT') { puts++; return new Response('{}', { status: 200 }); }
    return new Response(JSON.stringify({ sha: 's', content: Buffer.from(JSON.stringify(file)).toString('base64') }), { status: 200 });
  });
  const env = { GITHUB_TOKEN: 'x', VOTES: { fetch: async (url, o) => {
    checks.push({ url, person: JSON.parse(o.body).person, pin: o.headers['X-Person-Pin'] });
    return o.headers['X-Person-Pin'] === '1234' ? new Response('{"ok":true}') : new Response('{"error":"Falsche PIN."}', { status: 403 });
  } } };
  const post = (headers, body = { remove: 'x1' }) => worker.fetch(new Request('https://delays.test/', { method: 'POST',
    headers: { Origin: origin, 'CF-Connecting-IP': String(Math.random()), ...headers }, body: JSON.stringify(body) }), env, { waitUntil() {} });
  assert.equal((await post({})).status, 401);
  assert.equal((await post({ 'X-Person': 'Ryo', 'X-Person-Pin': '9999' }, { remove: 'x1', by: 'Ryo' })).status, 403);
  assert.equal(puts, 0);
  assert.equal((await post({ 'X-Person': 'Ryo', 'X-Person-Pin': '1234' }, { remove: 'x1', by: 'Ryo' })).status, 200);
  assert.deepEqual(checks.at(-1), { url: 'https://votes.internal/identity/check', person: 'Ryo', pin: '1234' });
  assert.equal((await post({ 'X-Editor-Code': 'not-a-valid-editor-code' })).status, 403);
  assert.equal((await post({ 'X-Editor-Code': 'a-valid-editor-code-123' })).status, 200);
  assert.equal(puts, 2);
  const pre = await worker.fetch(new Request('https://delays.test/', { method: 'OPTIONS', headers: { Origin: origin } }), env);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /X-Person-Pin.*|X-Editor-Code/);
});

test('an absence from the page needs a sign-in too; editor moves keep who last changed them', async t => {
  const origin = 'https://ryotsushigawa.github.io', code = 'another-valid-editor-code-1', tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const file = { moves: [{ show: 'Old', tag: 'Mo.', time: '20:00', by: 'Ryo' }], editors: [{ name: 'Edi', hash }] };
  let put = null;
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    if (o.method === 'PUT') { put = JSON.parse(Buffer.from(JSON.parse(o.body).content, 'base64').toString()); return new Response('{}', { status: 200 }); }
    return new Response(JSON.stringify({ sha: 's', content: Buffer.from(JSON.stringify(file)).toString('base64') }), { status: 200 });
  });
  const env = { GITHUB_TOKEN: 'x', VOTES: { fetch: async () => new Response('{"error":"Nicht angemeldet"}', { status: 401 }) } };
  const post = (headers, body) => worker.fetch(new Request('https://delays.test/', { method: 'POST',
    headers: { Origin: origin, 'CF-Connecting-IP': String(Math.random()), ...headers }, body: JSON.stringify(body) }), env, { waitUntil() {} });
  assert.equal((await post({}, { absent: [{ day: tomorrow, people: ['Belly'] }], days: [tomorrow] })).status, 401);
  assert.equal(put, null);
  const moved = [{ show: 'Old', tag: 'Mo.', time: '20:00', by: 'Fake' }, { show: 'New', tag: 'Di.', time: '21:00', by: 'Fake' }];
  assert.equal((await post({}, { editor: code, moves: moved })).status, 200);
  assert.deepEqual(put.moves.map(m => m.by), ['Ryo', 'Edi']);
});

test('the bot\'s backup German run: saved only when the PC\'s data is over a week old', async t => {
  const { createHmac } = await import('node:crypto');
  const KEY = 'k'.repeat(32), DAY = 86400000, now = Date.now();
  const iso = ago => new Date(now - ago).toISOString();
  const streams = n => ({ generated: iso(0), byAnilist: Object.fromEntries([...Array(n)].map((_, i) => [i, [{ name: 'Crunchyroll' }]])), release: {}, status: {} });
  const seasons = { generated: iso(0), seasons: { 'winter-2027': [{ romaji: 'X' }] } };
  const signed = op => {
    const body = JSON.stringify(op), time = String(Date.now());
    return new Request('https://helper.test/', { method: 'POST', body,
      headers: { 'X-Bot-Time': time, 'X-Bot-Signature': createHmac('sha256', KEY).update(`${time}.${body}`).digest('hex') } });
  };
  const github = (onGithub, puts) => async (url, o) => {
    if (o?.method === 'PUT') { puts.push([String(url).split('/contents/')[1], JSON.parse(o.body).message]); return { ok: true, status: 200 }; }
    const name = String(url).split('/contents/')[1].split('?')[0];
    return { ok: true, json: async () => ({ sha: 's', content: Buffer.from(JSON.stringify(onGithub[name])).toString('base64') }) };
  };
  const env = { GITHUB_TOKEN: 'x', BOT_KEY: KEY };
  const send = async (onGithub, data) => {
    const puts = [];
    t.mock.method(globalThis, 'fetch', github(onGithub, puts));
    const res = await worker.fetch(signed({ germanData: data }), env, {});
    t.mock.restoreAll();
    return { status: res.status, body: await res.json(), puts };
  };
  const old = { 'streams-de.json': { ...streams(10), generated: iso(9 * DAY) }, 'seasons.json': seasons };
  const ok = await send(old, { 'streams-de.json': streams(10), 'seasons.json': seasons });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.puts.map(p => p[0]), ['streams-de.json', 'seasons.json']);
  // the PC ran this week: nothing is replaced
  const fresh = await send({ ...old, 'streams-de.json': { ...streams(10), generated: iso(2 * DAY) } }, { 'streams-de.json': streams(10), 'seasons.json': seasons });
  assert.equal(fresh.status, 409);
  assert.equal(fresh.puts.length, 0);
  // much thinner than before (LiveChart changed its pages): refused
  assert.equal((await send(old, { 'streams-de.json': streams(3), 'seasons.json': seasons })).status, 400);
  // old or malformed data: refused
  assert.equal((await send(old, { 'streams-de.json': { ...streams(10), generated: iso(3 * DAY) }, 'seasons.json': seasons })).status, 400);
  assert.equal((await send(old, { 'streams-de.json': streams(10) })).status, 400);
  // not from the bot: refused before GitHub is asked
  const res = await worker.fetch(new Request('https://helper.test/', { method: 'POST', body: JSON.stringify({ germanData: {} }), headers: { Origin: 'https://ryotsushigawa.github.io' } }), env, {});
  assert.equal(res.status, 403);
});

test('G8: one move from the bot goes on top of the current file, with who; not from the page', async t => {
  const KEY2 = 'k'.repeat(32), { createHmac } = await import('node:crypto');
  const file = { moves: [{ show: 'other', title: 'Other', tag: 'Mo.', time: '20:00', week: '' },
    { show: 'kaiju', title: 'Kaiju', tag: 'Fr.', time: '21:00', week: '' }, { show: 'kaiju', title: 'Kaiju', tag: 'Sa.', time: '19:00', week: '2026-12-21' }] };
  const puts = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    if (o?.method === 'PUT') { puts.push(JSON.parse(o.body)); return { ok: true, status: 200 }; }
    return { ok: true, json: async () => ({ sha: 's', content: Buffer.from(JSON.stringify(file)).toString('base64') }) };
  });
  const signed = op => {
    const body = JSON.stringify(op), time = String(Date.now());
    return new Request('https://helper.test/', { method: 'POST', body,
      headers: { 'X-Bot-Time': time, 'X-Bot-Signature': createHmac('sha256', KEY2).update(`${time}.${body}`).digest('hex') } });
  };
  const env = { GITHUB_TOKEN: 'x', BOT_KEY: KEY2 };
  // "Immer": the old always-move and this week's one both go
  const res = await worker.fetch(signed({ by: 'Belly', botMove: { show: 'kaiju', week: '', clearWeek: '2026-12-21',
    entry: { show: 'kaiju', title: 'Kaiju', tag: 'Do.', time: '20:30', week: '' } } }), env, {});
  assert.equal(res.status, 200);
  assert.equal(puts[0].message, 'Move shows (Belly)');
  const saved = JSON.parse(Buffer.from(puts[0].content, 'base64').toString());
  assert.deepEqual(saved.moves.map(m => [m.show, m.tag, m.week, m.by]), [['other', 'Mo.', '', undefined], ['kaiju', 'Do.', '', 'Belly']]);
  // an entry for another show is refused; so is the page
  assert.equal((await worker.fetch(signed({ botMove: { show: 'kaiju', week: '', entry: { show: 'x', week: '' } } }), env, {})).status, 400);
  const page = await worker.fetch(new Request('https://helper.test/', { method: 'POST', body: JSON.stringify({ botMove: { show: 'kaiju' } }), headers: { Origin: 'https://ryotsushigawa.github.io' } }), env, {});
  assert.equal(page.status, 403);
});
