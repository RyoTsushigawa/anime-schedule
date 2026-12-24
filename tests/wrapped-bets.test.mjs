import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../workers/season-votes/index.js';
import { BetRoom } from '../workers/season-votes/bets.js';
import { openPage } from './harness.mjs';

globalThis.WebSocketRequestResponsePair ??= class {};
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

function room() {
  const sockets = [],
    saved = new Map();
  const state = {
    setWebSocketAutoResponse() {},
    getWebSockets: () => sockets,
    blockConcurrencyWhile: fn => fn(),
    storage: { get: async k => saved.get(k), put: async (k, v) => void saved.set(k, structuredClone(v)) }
  };
  const fetch = async r =>
    r.headers.get('X-Person-Pin') === 'good'
      ? Response.json({ ok: true, person: (await r.json()).person })
      : Response.json({ error: 'Falsche PIN.' }, { status: 403 });
  const bets = new BetRoom(state, { WALLET_LEDGER: { idFromName: n => n, get: () => ({ fetch }) } });
  const join = async (role, person, pin = 'good') => {
    let who = null;
    const ws = {
      readyState: 1,
      send(t) {
        this.last = JSON.parse(t);
      },
      close(code) {
        this.readyState = 3;
        this.code = code;
      },
      serializeAttachment: v => void (who = structuredClone(v)),
      deserializeAttachment: () => who
    };
    sockets.push(ws);
    ws.say = m => bets.webSocketMessage(ws, JSON.stringify(m));
    await ws.say({ t: 'hello', role, person, headers: { 'X-Person-Pin': pin } });
    return ws;
  };
  return { bets, join };
}
const ask = (id, options = ['Rei', 'Blue', 'Terra']) => ({ t: 'ask', id, q: 'Wer?', options });

test('a bet: secret until it is answered, locked in time, one point for being right', async () => {
  const { join } = room();
  const [host, a, b] = [await join('host', 'Ryo'), await join('player', 'Belly'), await join('player', 'Rei')];
  await a.say(ask('x'));
  assert.equal(a.last.phase, 'idle', 'a player asks nothing');
  await host.say(ask('x'));
  await a.say({ t: 'pick', id: 'x', choice: 0 });
  await a.say({ t: 'pick', id: 'x', choice: 1 });
  await b.say({ t: 'pick', id: 'x', choice: 2 });
  await b.say({ t: 'pick', id: 'x', choice: 7 });
  assert.deepEqual([a.last.mine, b.last.mine], [1, 2]);
  assert.deepEqual(b.last.picked, ['Belly', 'Rei']);
  for (const ws of [host, b]) assert.ok(!JSON.stringify(ws.last).includes('"picks"'));
  assert.equal(host.last.mine, undefined);
  await host.say(ask('x'));
  assert.equal(a.last.mine, 1, 'asked again after a reload: the tap stays');
  await host.say({ t: 'lock' });
  await b.say({ t: 'pick', id: 'x', choice: 1 });
  assert.equal(b.last.mine, 2, 'too late');
  await host.say({ t: 'answer', id: 'other', right: 1 });
  assert.equal(host.last.phase, 'locked');
  await host.say({ t: 'answer', id: 'x', right: 1 });
  assert.deepEqual(b.last.last, { answer: 'Blue', right: ['Belly'], guessed: ['Belly', 'Rei'] });
  assert.deepEqual([a.last.points, b.last.points], [1, 0]);
  assert.equal(a.last.score, undefined, 'the ranking is only for the end');
  assert.deepEqual(host.last.score, [
    { person: 'Belly', points: 1 },
    { person: 'Rei', points: 0 }
  ]);
  await host.say(ask('x'));
  assert.equal(host.last.phase, 'idle', 'a question everyone knows by now is not asked again');
});
test('after hours the next host starts from zero, a reload does not', async () => {
  const { bets, join } = room();
  const [host, a] = [await join('host', 'Ryo'), await join('player', 'Belly')];
  await host.say(ask('x'));
  await a.say({ t: 'pick', id: 'x', choice: 0 });
  await host.say({ t: 'answer', id: 'x', right: 0 });
  const again = await join('host', 'Ryo');
  assert.equal(host.code, 4001);
  assert.equal(again.last.score[0].points, 1);
  bets.room.at -= 7 * 3600000;
  assert.deepEqual((await join('host', 'Ryo')).last.score, []);
  const stranger = await join('player', 'Terra', 'bad');
  assert.deepEqual([stranger.last.t, stranger.code], ['denied', 4003]);
});
test('the helper opens the room only for the site; the page may connect', async () => {
  const env = { BETS: { idFromName: n => n, get: () => ({ fetch: () => new Response('in') }) } };
  const call = headers => worker.fetch(new Request('https://votes.test/bets', { headers }), env).then(r => r.status);
  assert.equal(await call({ Origin: 'https://elsewhere.test' }), 403);
  assert.equal(await call({ Origin: 'https://ryotsushigawa.github.io' }), 426);
  const [, host] = read('common.js').match(/VOTES_URL = 'https:\/\/([^']+)'/);
  assert.ok(
    read('wrapped.html')
      .match(/connect-src[^;]*/)[0]
      .includes(`wss://${host}`)
  );
  assert.match(read('workers/season-votes/wrangler.toml'), /new_sqlite_classes = \["BetRoom"\]/);
});

const csv = rows => ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly,Rei,Blue', ...rows].join('\n');
const sheets = {
  tabs: [['Guckplan Herbst 2026', 111]],
  csv: {
    111: csv([
      'Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja,Ja,Ja',
      'Beta,Beta EN,C,Mi.,20:30,Ja,Ja,Ja,Nein',
      'Gamma,Gamma EN,C,Fr.,23:00,Nein,Nein,Ja,Ja',
      'Delta,Delta EN,C,Sa.,18:00,Nein,Ja,Nein,Nein',
      'Epsilon,Epsilon EN,C,So.,19:00,Ja,Ja,Nein,Nein'
    ])
  }
};
test('every bet of the cards has its right answer among the options and matches what opens', async () => {
  const p = await openPage({ wrapped: true, sheets });
  await new Promise(r => setTimeout(r, 150));
  p.$('season').value = '111';
  p.$('season').dispatchEvent(new p.window.Event('change'));
  await new Promise(r => setTimeout(r, 150));
  p.run(
    'window.sent=[];wrappedBet={sync(){},lock(){window.sent.push("lock")},answer(b){window.sent.push(b)},score:()=>[]}'
  );
  const cards = p.run('wrappedCards.map(c=>c.bets?.length||0)');
  let seen = 0;
  for (const [i, n] of [...cards].entries()) {
    if (!n) continue;
    p.run(`wrappedShow(${i})`);
    const story = p.$('stories').children[i];
    while (story.querySelector('.secret:not(.open)')) {
      const bet = p.run('wrappedOpenBet()');
      const before = new Set(story.querySelectorAll('.secret.open'));
      p.window.sent.length = 0;
      p.$('next').click();
      const opened = [...story.querySelectorAll('.secret.open')].filter(x => !before.has(x)).map(x => x.textContent);
      const sent = p.window.sent.find(x => x !== 'lock');
      assert.equal(p.window.sent[0], 'lock');
      if (!sent) continue;
      seen++;
      assert.equal(sent.id, bet.id);
      assert.ok(bet.options.includes(bet.right));
      assert.equal(new Set(bet.options).size, bet.options.length);
      if (bet.from === bet.to) assert.deepEqual(opened, [bet.right]);
      else assert.ok(opened.every(x => bet.right.includes(x)));
    }
  }
  assert.ok(seen >= 6, `${seen} bets`);
  p.close();
});
test('the ranking opens from the last place up, equal points together', async () => {
  const p = await openPage({ wrapped: true, sheets });
  await new Promise(r => setTimeout(r, 150));
  p.run(
    "wrappedBet={sync(){},lock(){},answer(){},score:()=>[{person:'Rei',points:3},{person:'Belly',points:1},{person:'Blue',points:1}]};wrappedDraw(wrappedCards)"
  );
  const i = p.run('wrappedCards.findIndex(c=>c.board)');
  assert.equal(p.run('wrappedCards.at(-1).finale'), true);
  assert.equal(i, p.run('wrappedCards.length') - 2);
  p.run(`wrappedShow(${i})`);
  const open = () => [...p.$('stories').children[i].querySelectorAll('.secret.open')].map(x => x.textContent);
  p.$('next').click();
  assert.deepEqual(open(), ['Belly', 'Blue']);
  p.$('next').click();
  assert.deepEqual(open(), ['Rei', 'Belly', 'Blue']);
  p.run('wrappedBet=null;wrappedDraw(wrappedCards)');
  assert.equal(p.run('wrappedCards.findIndex(c=>c.board)'), -1);
  p.close();
});
const drawn = p => p.$('stories').children[p.run('wrappedIndex')];
test('a season opens nothing in another one, and a reload while the bet is on goes on where it was', async () => {
  const two = {
    tabs: [
      ['Guckplan Herbst 2026', 111],
      ['Guckplan Sommer 2026', 222]
    ],
    csv: { 111: sheets.csv[111], 222: sheets.csv[111] }
  };
  const p = await openPage({ wrapped: true, sheets: two });
  const settle = () => new Promise(r => setTimeout(r, 150));
  const season = async gid => {
    p.$('season').value = gid;
    p.$('season').dispatchEvent(new p.window.Event('change'));
    await settle();
  };
  await settle();
  await season('111');
  p.run("wrappedShow(wrappedCards.findIndex(c=>c.kicker==='Hier kamen viele zusammen'))");
  const open = () => drawn(p).querySelectorAll('.secret.open').length;
  p.$('next').click();
  assert.equal(open(), 1);
  await season('222');
  assert.equal(p.run('wrappedCards[wrappedIndex].kicker'), 'Hier kamen viele zusammen');
  assert.equal(open(), 0, 'the same card of another season stays hidden');
  // the bet is on: what a reload leaves behind
  p.run("sessionStorage.setItem('wrappedBet','on');wrappedBet={sync(){},lock(){},answer(){},score:()=>[]}");
  p.$('next').click();
  p.$('next').click();
  p.run("wrappedPlace={key:'',card:'',open:{}};wrappedCards=[];wrappedIndex=0;$('stories').replaceChildren()");
  p.run('wrappedLoad()');
  assert.equal(p.run('wrappedReady'), false);
  await settle();
  assert.equal(p.run('wrappedReady'), true);
  assert.equal(p.run('wrappedCards[wrappedIndex].kicker'), 'Hier kamen viele zusammen');
  assert.equal(open(), 2);
  p.close();
});
test('the host page: an answer opened without a line is sent again, nothing is asked while cards load', async () => {
  const sent = [];
  let state,
    line = false,
    now;
  const node = () => ({ append() {}, replaceChildren() {}, setAttribute() {} });
  const source = read('wrapped-bets.mjs')
    .replace(/^import .*$/m, '')
    .replace(/^export /gm, '');
  const startHost = new Function('connect', 'document', 'location', source + ';return startHost;')(
    (role, on) => ((state = on.state), { send: m => (line && sent.push(m), line), close() {} }),
    { createElement: node },
    { origin: '', pathname: '' }
  );
  const host = startHost({ box: node(), current: () => now, scored() {}, restart() {} });
  const bet = id => ({ id, q: 'Wer?', options: ['Rei', 'Blue'], right: 'Blue', open: true });
  const room = (phase, id) => ({ phase, id, q: 'Wer?', options: ['Rei', 'Blue'], people: [], picked: [], score: [], done: [] });
  line = true;
  now = undefined;
  state(room('ask', 'a'));
  assert.deepEqual(sent, [], 'loading: the running question stays');
  line = false;
  host.answer(bet('a'));
  now = bet('b');
  host.sync();
  line = true;
  state(room('locked', 'a'));
  assert.deepEqual(
    sent.map(m => [m.t, m.id, m.right]),
    [
      ['answer', 'a', 1],
      ['ask', 'b', undefined]
    ]
  );
  state(room('ask', 'b'));
  assert.equal(sent.length, 2, 'the room has it: sent once');
});
