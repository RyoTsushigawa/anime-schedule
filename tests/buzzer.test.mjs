import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../workers/season-votes/index.js';
import { BuzzerRoom, reaction } from '../workers/season-votes/buzzer.js';

globalThis.WebSocketRequestResponsePair ??= class {};
const later = ms => new Promise(r => setTimeout(r, ms));
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

function room() {
  const sockets = [], saved = new Map();
  const state = {
    setWebSocketAutoResponse() {}, getWebSockets: () => sockets, waitUntil: p => p,
    blockConcurrencyWhile: fn => fn(),
    storage: { get: async k => saved.get(k), put: async (k, v) => { saved.set(k, structuredClone(v)); },
      list: async ({ prefix }) => new Map([...saved].filter(([k]) => k.startsWith(prefix))), delete: async keys => { for (const k of keys) saved.delete(k); } }
  };
  // the ledger's sign-in check: the PIN "good" is right
  const env = { WALLET_LEDGER: { idFromName: n => n, get: () => ({ fetch: async r =>
    r.headers.get('X-Person-Pin') === 'good' ? Response.json({ ok: true, person: (await r.json()).person }) : Response.json({ error: 'Falsche PIN.' }, { status: 403 }) }) } };
  const buzzer = new BuzzerRoom(state, env);
  const join = async (role, person, pin = 'good') => {
    let who = null;
    const ws = { readyState: 1, got: [], send(t) { this.got.push(JSON.parse(t)); }, close(code) { this.readyState = 3; this.code = code; },
      serializeAttachment(v) { who = structuredClone(v); }, deserializeAttachment: () => who, get last() { return this.got.at(-1); } };
    sockets.push(ws);
    ws.say = m => buzzer.webSocketMessage(ws, JSON.stringify(m));
    await ws.say(role === 'light' ? { t: 'watch' } : { t: 'hello', role, person, headers: { 'X-Person-Pin': pin } });
    return ws;
  };
  return { buzzer, join, saved };
}

test('the fastest reaction wins, not the first message; a wrong answer leaves the others', async () => {
  const { join } = room();
  const [host, a, b] = [await join('host', 'Ryo'), await join('player', 'Marvin'), await join('player', 'Terra')];
  assert.deepEqual(host.last.people, ['Marvin', 'Terra']);
  await a.say({ t: 'buzz', round: 0, ms: 1 });
  await a.say({ t: 'open' });
  assert.equal(a.last.phase, 'closed', 'neither an early press nor a player frees it');
  await host.say({ t: 'open', out: [] });
  const { round } = a.last;
  await later(120);
  await a.say({ t: 'buzz', round, ms: 100 });
  await a.say({ t: 'buzz', round, ms: 1 });
  await later(60);
  await b.say({ t: 'buzz', round, ms: 40 });
  assert.deepEqual(host.last.order, [], 'nothing is told before it is decided');
  await later(450);
  assert.equal(host.last.phase, 'taken');
  assert.deepEqual(host.last.order.map(o => o.person), ['Terra', 'Marvin']);
  await host.say({ t: 'open', out: ['Terra'] });
  await b.say({ t: 'buzz', round: b.last.round, ms: 5 });
  await a.say({ t: 'buzz', round, ms: 5 });
  await later(450);
  assert.equal(host.last.phase, 'open', 'out, or a press from the round before: ignored');
  await a.say({ t: 'buzz', round: a.last.round, ms: 5 });
  await host.say({ t: 'close' });
  await later(450);
  assert.equal(host.last.phase, 'closed', 'closed in the meantime: the press is gone');
});

test('a claimed reaction stays believable', () => {
  assert.equal(reaction(300, 420), 300);
  assert.equal(reaction(900, 420), 420);
  assert.equal(reaction(-50, 420), 0);
  assert.equal(reaction(0, 3000), 2000);
  assert.equal(reaction(undefined, 420), 420);
  assert.equal(reaction('x', 420), 420);
});

test('only members get in; a new host replaces the old one', async () => {
  const { buzzer, join } = room();
  const stranger = await join('player', 'Terra', 'bad');
  assert.deepEqual([stranger.last.t, stranger.last.error, stranger.code], ['denied', 'Falsche PIN.', 4003]);
  const first = await join('host', 'Ryo'), second = await join('host', 'Marvin');
  assert.equal(first.code, 4001);
  assert.equal(second.last.host, true);
  const broken = await join('player', 'Lea');
  await buzzer.webSocketMessage(broken, 'no json');
  assert.equal(broken.code, 1008);
});

test('lamps see that someone pressed, never who, and can do nothing', async () => {
  const { join } = room();
  const [host, a, light] = [await join('host', 'Ryo'), await join('player', 'Marvin'), await join('light')];
  assert.deepEqual(light.last, { t: 'state', phase: 'closed', round: 0 });
  await light.say({ t: 'open' });
  assert.equal(host.last.phase, 'closed');
  await host.say({ t: 'open', out: [] });
  await light.say({ t: 'buzz', round: 1, ms: 1 });
  await a.say({ t: 'buzz', round: 1, ms: 5 });
  await later(450);
  assert.deepEqual(host.last.order.map(o => o.person), ['Marvin']);
  assert.deepEqual(host.last.people, ['Marvin']);
  assert.deepEqual(light.last, { t: 'state', phase: 'taken', round: 1 });
  assert.ok(light.got.every(m => Object.keys(m).join() === 't,phase,round'));
});

test('the helper takes the buzzer only from the site and as a WebSocket; the page may open it', async () => {
  const env = { BUZZER: { idFromName: n => n, get: () => ({ fetch: () => new Response('in') }) } };
  const call = headers => worker.fetch(new Request('https://votes.test/buzzer', { headers }), env).then(r => r.status);
  assert.equal(await call({ Origin: 'https://elsewhere.test' }), 403);
  assert.equal(await call({ Origin: 'https://ryotsushigawa.github.io' }), 426);
  const [, host] = read('common.js').match(/VOTES_URL = 'https:\/\/([^']+)'/);
  assert.ok(read('jeopardy.html').match(/connect-src[^;]*/)[0].includes(`wss://${host}`));
});

test('Final Jeopardy: stakes and answers stay secret until the host closes it', async () => {
  const { join } = room();
  const [host, a, b, light] = [await join('host', 'Ryo'), await join('player', 'Marvin'), await join('player', 'Terra'), await join('light')];
  const final = step => host.say({ t: 'final', key: 'k1', step, category: 'Magie', q: step === 'wager' ? '' : 'Wer?', players: [{ name: 'marvin ', max: 500 }] });
  await a.say({ t: 'final', key: 'x', step: 'done' });
  assert.equal(host.last.phase, 'closed', 'only the host starts it');
  await final('wager');
  assert.deepEqual([a.last.final.max, a.last.final.category, a.last.final.q, b.last.final.max], [500, 'Magie', '', null]);
  assert.equal(light.last.phase, 'closed');
  await a.say({ t: 'answer', text: 'zu früh' });
  await b.say({ t: 'bet', wager: 5 });
  await a.say({ t: 'bet', wager: 9999 });
  assert.deepEqual(host.last.final, { key: 'k1', step: 'wager', bet: ['Marvin'], answered: [] });
  assert.deepEqual([a.last.final.mine, b.last.final.mine], [{ wager: 500 }, {}]);
  await final('answer');
  await a.say({ t: 'bet', wager: 0 });
  await a.say({ t: 'answer', text: 'Fern' });
  assert.equal(a.last.final.q, 'Wer?');
  assert.doesNotMatch(JSON.stringify([host.got, b.got, light.got]), /Fern|"wager":\d/);
  await host.say({ t: 'close' });
  await final('answer');
  assert.deepEqual(host.last.final.answered, ['Marvin'], 'the clue closed and opened again: nothing is lost');
  await final('done');
  await a.say({ t: 'answer', text: 'Stark' });
  assert.deepEqual(host.last.final.entries, { Marvin: { wager: 500, answer: 'Fern' } });
  assert.doesNotMatch(JSON.stringify(b.got), /Fern/);
  await host.say({ t: 'final', key: 'k2', step: 'wager', players: [] });
  assert.deepEqual(host.last.final.bet, [], 'another game starts empty');
  await host.say({ t: 'final', key: 'g1', step: 'answer', guess: true, q: 'Wie viele?', players: [{ name: 'Marvin', own: true }, { name: 'Terra' }] });
  await a.say({ t: 'answer', text: '24' });
  await b.say({ t: 'answer', text: '20' });
  assert.deepEqual(host.last.final.answered, ['Terra'], 'whoever sent an estimation question has no estimate');
  assert.deepEqual([a.last.final.own, b.last.final.own], [true, false]);
});

test('time to answer: told after a press; in the final a late answer is refused', async t => {
  const { join } = room();
  const [host, a] = [await join('host', 'Ryo'), await join('player', 'Marvin')];
  await host.say({ t: 'open', out: [], seconds: 7 });
  assert.equal(a.last.seconds, undefined);
  await a.say({ t: 'buzz', round: a.last.round, ms: 1 });
  await later(450);
  assert.deepEqual([a.last.phase, a.last.seconds], ['taken', 7]);

  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const final = (step, key = 'k') => host.say({ t: 'final', key, step, q: 'Wer?', seconds: 30, players: [{ name: 'Marvin', max: 5 }] });
  await final('wager');
  assert.equal(a.last.final.left, undefined, 'no hurry with the stake');
  await final('answer');
  now += 10e3;
  await a.say({ t: 'answer', text: 'eins' });
  await final('answer');
  assert.deepEqual([a.last.final.left, host.last.final.left], [20e3, 20e3], 'told again: the time goes on');
  now += 21e3;
  await a.say({ t: 'answer', text: 'zwei' });
  now += 3e3;
  await a.say({ t: 'answer', text: 'drei' });
  assert.equal(a.last.final.mine.answer, 'zwei', 'a second late is the way here, more is too late');
  await host.say({ t: 'close' });
  await final('answer');
  assert.equal(a.last.final.left, 30e3, 'closed by mistake: starts anew');
});

test("the host's screen goes to the players, also to one who joins later, never to the lamps", async () => {
  const { join } = room();
  const [host, a, light] = [await join('host', 'Ryo'), await join('player', 'Marvin'), await join('light')];
  const view = { title: 'T', clue: { q: 'x'.repeat(9000) } };
  await a.say({ t: 'view', view: { title: 'falsch' } });
  await host.say({ t: 'view', view });
  assert.deepEqual(a.last, { t: 'view', view });
  assert.deepEqual((await join('player', 'Terra')).last, { t: 'view', view });
  assert.ok([...host.got, ...light.got].every(m => m.t === 'state'));
  await a.say({ t: 'answer', text: 'x'.repeat(9000) });
  assert.equal(a.code, 1008, 'only the host may send that much');
});

test('pictures of the game: handed in by members, looked at by address, gone after the evening', async t => {
  const { buzzer, saved } = room();
  const ledger = { fetch: async r => Response.json({}, { status: r.headers.get('X-Person-Pin') === 'good' ? 200 : 401 }) };
  const env = { WALLET_LEDGER: { idFromName: n => n, get: () => ledger }, BUZZER: { idFromName: n => n, get: () => buzzer } };
  const call = (method, query, body, headers) => worker.fetch(new Request('https://votes.test/jeopardy/picture' + query, { method, headers, body }), env);
  const bytes = crypto.getRandomValues(new Uint8Array(65536)), big = new Blob(Array(40).fill(bytes)); // more than one storage value
  const send = (pin, type = 'image/gif', body = big) => call('POST', '', body,
    { Origin: 'https://ryotsushigawa.github.io', 'X-Person-Pin': pin, 'Content-Type': type, 'Content-Length': String(body.size) });
  assert.equal((await send('bad')).status, 401);
  assert.equal((await send('good', 'text/html')).status, 400);
  assert.equal((await send('good', 'image/png', new Blob([new Uint8Array(7e6)]))).status, 413);
  const res = await send('good'), { id } = await res.json();
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://ryotsushigawa.github.io');
  const back = await call('GET', '?id=' + id);
  assert.equal(back.headers.get('Content-Type'), 'image/gif');
  assert.deepEqual(Buffer.from(await back.arrayBuffer()), Buffer.from(await big.arrayBuffer()));
  assert.equal((await call('GET', '?id=x')).status, 404);
  const later = Date.now() + 13 * 3600e3;
  t.mock.method(Date, 'now', () => later);
  await send('good', 'image/png', new Blob(['neu']));
  assert.equal((await call('GET', '?id=' + id)).status, 404);
  assert.equal(saved.size, 2, 'its parts are gone too');
});

test('only the host hears who leaves the page', async () => {
  const { join } = room();
  const [host, a, b] = [await join('host', 'Ryo'), await join('player', 'Marvin'), await join('player', 'Terra')];
  await a.say({ t: 'away', away: true });
  assert.deepEqual(host.last, { t: 'away', person: 'Marvin', away: true });
  await b.say({ t: 'sabotage', target: 'Marvin' });
  assert.deepEqual(host.last, { t: 'sabotage', person: 'Terra', target: 'Marvin' });
  assert.ok([...a.got, ...b.got].every(m => m.t === 'state'));
});

test('the funniest answer: voted for without names, never for your own', async () => {
  const { join } = room();
  const [host, a, b, c, d] = [await join('host', 'Ryo'), ...await Promise.all(['Marvin', 'Terra', 'Lea', 'Kim'].map(n => join('player', n)))];
  const tell = step => host.say({ t: 'final', key: 'f1', step, funny: true, q: 'Wer?', a: step === 'answer' ? '' : 'Son Goku',
    players: ['Marvin', 'Terra', 'Lea', 'Kim'].map(name => ({ name, own: name === 'Kim' })) });
  await tell('answer');
  await a.say({ t: 'answer', text: 'Ein Brot' }); await b.say({ t: 'answer', text: 'ein brot!' }); await c.say({ t: 'answer', text: 'son goku' });
  await d.say({ t: 'answer', text: 'Meins' });
  assert.ok(!JSON.stringify([host.got, b.got.map(m => m.final?.choices)]).includes('Brot'), 'nothing before the vote');
  await tell('vote');
  assert.deepEqual(host.last.final.choices, ['Ein Brot'], 'same joke once, right answer and the author\'s out');
  assert.deepEqual([a, b, c].map(p => p.last.final.yours), [0, 0, -1]);
  await a.say({ t: 'vote', pick: 0 }); await d.say({ t: 'vote', pick: 0 }); await c.say({ t: 'vote', pick: 7 });
  assert.deepEqual(host.last.final.voted, [], 'not for your own, not the author, not what is not there');
  await c.say({ t: 'vote', pick: 0 });
  assert.deepEqual(host.last.final.voted, ['Lea']);
  assert.ok(![host, a, b, c, d].some(p => JSON.stringify(p.got).includes('"by"')) && !JSON.stringify([a.got, d.got]).includes('Goku'));
  await tell('vote');
  assert.deepEqual(host.last.final.voted, ['Lea'], 'told again: the votes stay');
  await tell('done');
  assert.deepEqual(host.last.final.choices, [{ text: 'Ein Brot', by: ['Marvin', 'Terra'], votes: 1 }]);
  assert.equal(a.last.final.choices, undefined);
});

test('teams: one stake and one answer in the final; no vote for the own team', async () => {
  const { join } = room();
  const [host, a, b, c] = [await join('host', 'Ryo'), await join('player', 'Marvin'), await join('player', 'Terra'), await join('player', 'Lea')];
  const team = (shared, max) => [['Marvin', 'Rot'], ['Terra', 'Rot'], ['Lea', 'Blau']].map(([name, team]) => ({ name, team, shared, max }));
  const final = step => host.say({ t: 'final', key: 'f', step, players: team(true, 500) });
  await final('wager');
  await a.say({ t: 'bet', wager: 300 });
  assert.deepEqual([b.last.final.mine.wager, b.last.final.team, c.last.final.mine.wager], [300, 'Rot', undefined]);
  await b.say({ t: 'bet', wager: 400 });
  await final('answer');
  await b.say({ t: 'answer', text: 'Bocchi' });
  assert.deepEqual([host.last.final.bet, host.last.final.answered, a.last.final.mine], [['Rot'], ['Rot'], { wager: 400, answer: 'Bocchi' }]);
  await final('done');
  assert.deepEqual(host.last.final.entries, { Rot: { wager: 400, answer: 'Bocchi' } });

  const funny = step => host.say({ t: 'final', key: 'w', step, funny: true, a: step === 'answer' ? '' : 'x', players: team(false, 0) });
  await funny('answer');
  await a.say({ t: 'answer', text: 'Brot' }); await c.say({ t: 'answer', text: 'Kaese' });
  await funny('vote');
  const { choices, off } = b.last.final;
  assert.deepEqual(off, [choices.indexOf('Brot')]);
  await b.say({ t: 'vote', pick: choices.indexOf('Brot') });
  assert.deepEqual(host.last.final.voted, []);
  await b.say({ t: 'vote', pick: choices.indexOf('Kaese') });
  assert.deepEqual(host.last.final.voted, ['Terra']);
});
