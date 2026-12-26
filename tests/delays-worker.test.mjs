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

test('a Verspätung from the page needs a sign-in the votes helper confirms', async t => {
  const origin = 'https://ryotsushigawa.github.io', checks = [];
  const file = { moves: [] };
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
  // an old editor link's header opens nothing any more
  assert.equal((await post({ 'X-Editor-Code': 'a-valid-editor-code-123' })).status, 401);
  assert.equal(puts, 1);
  const pre = await worker.fetch(new Request('https://delays.test/', { method: 'OPTIONS', headers: { Origin: origin } }), env);
  assert.doesNotMatch(pre.headers.get('Access-Control-Allow-Headers'), /X-Editor-Code/);
});

test('Bearbeitungsrechte: moves need an account sign-in of the owner or an editor; only the owner changes editors and reasons', async t => {
  const origin = 'https://ryotsushigawa.github.io', tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  let file = { moves: [{ show: 'Old', tag: 'Mo.', time: '20:00', by: 'Ryo' }], editors: [{ name: 'Alt', hash: 'h' }, { person: 'Marius', at: '2026-12-14T10:00:00.000Z' }] };
  let put = null;
  const logins = [];
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    if (o.method === 'PUT') { put = file = JSON.parse(Buffer.from(JSON.parse(o.body).content, 'base64').toString()); return new Response('{}', { status: 200 }); }
    return new Response(JSON.stringify({ sha: 's', content: Buffer.from(JSON.stringify(file)).toString('base64') }), { status: 200 });
  });
  // Discord token "d-<Name>" signs in as <Name>; a PIN never reaches the votes helper for this
  const env = { GITHUB_TOKEN: 'x', VOTES: { fetch: async (url, o) => {
    const body = JSON.parse(o.body), token = o.headers['X-Discord-Token'];
    logins.push({ login: body.login, pin: o.headers['X-Person-Pin'] });
    return token ? new Response(JSON.stringify({ ok: true, person: token.slice(2) })) : new Response('{"error":"Nicht angemeldet"}', { status: 401 });
  } } };
  const post = (who, body, extra = {}) => worker.fetch(new Request('https://delays.test/', { method: 'POST',
    headers: { Origin: origin, 'CF-Connecting-IP': String(Math.random()), ...(who && { 'X-Discord-Token': 'd-' + who }), ...extra }, body: JSON.stringify(body) }), env, { waitUntil() {} });
  const moved = [{ show: 'Old', tag: 'Mo.', time: '20:00', by: 'Fake' }, { show: 'New', tag: 'Di.', time: '21:00', by: 'Fake' }];
  assert.equal((await post(null, { absent: [{ day: tomorrow, people: ['Belly'] }], days: [tomorrow] })).status, 401);
  assert.equal((await post(null, { moves: moved }, { 'X-Person': 'Marius', 'X-Person-Pin': '1234' })).status, 401);
  assert.equal(logins.length, 0);
  assert.equal((await post(null, { editor: 'old-code-123456789012345', moves: moved })).status, 401);
  assert.equal((await post('Belly', { moves: moved })).status, 403);
  assert.equal(put, null);
  assert.equal((await post('Marius', { moves: moved })).status, 200);
  assert.deepEqual(put.moves.map(m => m.by), ['Ryo', 'Marius']);
  // the old hash entry goes, Marius stays
  assert.deepEqual(put.editors, [{ person: 'Marius', at: '2026-12-14T10:00:00.000Z' }]);
  assert.equal((await post('Marius', { editors: ['Marius', 'Belly'] })).status, 403);
  assert.equal((await post('Marius', { reasons: ['Kaffee'] })).status, 403);
  assert.equal((await post('Ryo', { editors: ['Belly', 'Ryo'] })).status, 400);
  assert.equal((await post('Ryo', { editors: ['Belly'] })).status, 200);
  assert.deepEqual(put.editors.map(e => e.person), ['Belly']);
  // taken away: Marius can't save any more
  assert.equal((await post('Marius', { moves: [] })).status, 403);
  assert.equal((await post('Ryo', { reasons: ['Kaffee', 'https://x.de'] })).status, 400);
  assert.equal((await post('Ryo', { reasons: ['Kaffee', 'Tee'] })).status, 200);
  assert.deepEqual(put.reasons, ['Kaffee', 'Tee']);
  assert.equal((await post('Ryo', { editors: [] })).status, 200);
  assert.equal(put.editors, undefined);
  assert.ok(logins.every(l => l.login === true && !l.pin));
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

test('v35: "Zeiten beibehalten" from the bot, per day: other days and moves stay, bad days are refused', async t => {
  const KEY2 = 'k'.repeat(32), { createHmac } = await import('node:crypto');
  let file = { moves: [{ show: 'kaiju', tag: 'Fr.', time: '21:00', week: '' }, { show: '@pauses', week: '2026-12-21', day: '2026-12-23', by: 'Ryo' }] };
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    if (o?.method === 'PUT') { file = JSON.parse(Buffer.from(JSON.parse(o.body).content, 'base64').toString()); return { ok: true, status: 200 }; }
    return { ok: true, json: async () => ({ sha: 's', content: Buffer.from(JSON.stringify(file)).toString('base64') }) };
  });
  const call = async (botPauses, headers) => {
    const body = JSON.stringify({ botPauses, by: 'Belly' }), time = String(Date.now());
    const signature = createHmac('sha256', KEY2).update(`${time}.${body}`).digest('hex');
    return (await worker.fetch(new Request('https://helper.test/', { method: 'POST', body, headers: headers || { 'X-Bot-Time': time, 'X-Bot-Signature': signature } }), { GITHUB_TOKEN: 'x', BOT_KEY: KEY2 }, {})).status;
  };
  const before = structuredClone(file.moves);
  assert.equal(await call({ days: ['2026-12-27', '2026-12-28'], keep: true }), 200);
  assert.deepEqual(file.moves, [...before, { show: '@pauses', week: '2026-12-21', day: '2026-12-27', by: 'Belly' }, { show: '@pauses', week: '2026-12-28', day: '2026-12-28', by: 'Belly' }]);
  assert.equal(await call({ days: ['2026-12-27', '2026-12-28'], keep: false }), 200);
  assert.deepEqual(file.moves, before);
  for (const bad of [{ days: [], keep: true }, { days: ['heute'], keep: true }, { days: ['2026-13-45'], keep: true }, { days: ['2026-12-27'] }, null]) assert.equal(await call(bad), 400, JSON.stringify(bad));
  assert.equal(await call({ days: ['2026-12-27'], keep: true }, { Origin: 'https://ryotsushigawa.github.io' }), 403);
});

test('the owner\'s GitHub calls through the helper: only listed paths, on main, owner or (history) editors', async t => {
  const origin = 'https://ryotsushigawa.github.io';
  const file = { moves: [], editors: [{ person: 'Marius', at: '2026-12-14T10:00:00.000Z' }] };
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, o = {}) => {
    if (String(url).includes('contents/moves.json?ref=main')) return new Response(JSON.stringify({ sha: 's', content: Buffer.from(JSON.stringify(file)).toString('base64') }));
    sent.push({ url: String(url).replace('https://api.github.com/repos/RyoTsushigawa/anime-schedule/', ''), method: o.method, body: o.body && JSON.parse(o.body), auth: o.headers.Authorization });
    return new Response(o.method === 'POST' ? null : '{"ok":1}', { status: o.method === 'POST' ? 204 : 200 });
  });
  const env = { GITHUB_TOKEN: 'server-key', VOTES: { fetch: async (url, o) => {
    const token = o.headers['X-Discord-Token'];
    return token ? new Response(JSON.stringify({ ok: true, person: token.slice(2) })) : new Response('{"error":"Nicht angemeldet"}', { status: 401 });
  } } };
  const gh = (who, call) => worker.fetch(new Request('https://delays.test/', { method: 'POST',
    headers: { Origin: origin, 'CF-Connecting-IP': String(Math.random()), ...(who && { 'X-Discord-Token': 'd-' + who }) }, body: JSON.stringify({ gh: call }) }), env, { waitUntil() {} });
  const put = { method: 'PUT', path: 'contents/nicknames.json', body: { message: 'Spitznamen', content: 'e30K', sha: 'a'.repeat(40), branch: 'other' } };
  assert.equal((await gh(null, put)).status, 401);
  assert.equal((await gh('Marius', put)).status, 403);
  assert.equal((await gh('Ryo', put)).status, 200);
  assert.deepEqual(sent.at(-1), { url: 'contents/nicknames.json', method: 'PUT', auth: 'Bearer server-key', body: { message: 'Spitznamen', content: 'e30K', branch: 'main', sha: 'a'.repeat(40) } });
  for (const bad of [{ method: 'PUT', path: 'contents/moves.json', body: put.body }, { method: 'PUT', path: 'contents/../x', body: put.body }, { method: 'DELETE', path: 'contents/nicknames.json' },
    { method: 'GET', path: 'contents/config.json?ref=main' }, { method: 'POST', path: 'dispatches', body: { event_type: 'deploy' } }, { method: 'POST', path: 'actions/runs/1/cancel' }])
    assert.equal((await gh('Ryo', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await gh('Ryo', { method: 'POST', path: 'actions/workflows/morning.yml/dispatches', body: { ref: 'evil' } })).status, 200);
  assert.deepEqual(sent.at(-1).body, { ref: 'main' });
  assert.equal((await gh('Ryo', { method: 'POST', path: 'dispatches', body: { event_type: 'discord-daily' } })).status, 200);
  // the day's history: editors too, someone without the right not
  const history = { method: 'GET', path: 'commits?path=moves.json&per_page=100&since=2026-12-01T00:00:00.000Z&until=2026-12-15T00:00:00.000Z' };
  assert.equal((await gh('Marius', history)).status, 200);
  assert.equal((await gh('Belly', history)).status, 403);
  // v32: the newest moves.json before a save, for who may edit
  const newest = { method: 'GET', path: 'contents/moves.json?ref=main&_=1766385000000' };
  assert.equal((await gh('Marius', newest)).status, 200);
  assert.equal((await gh('Belly', newest)).status, 403);
  assert.equal((await gh('Marius', { method: 'GET', path: 'actions/workflows/morning.yml/runs?branch=main' })).status, 403);
});
