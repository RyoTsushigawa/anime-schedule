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
