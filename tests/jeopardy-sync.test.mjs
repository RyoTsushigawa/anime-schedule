import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import { bindLedger } from './wallet-ledger-stub.mjs';
import { BoardBox, keepVersions } from '../workers/season-votes/boards.js';
import { boardSync } from '../jeopardy-sync.mjs';
import { normalizeGame } from '../jeopardy-core.mjs';

const origin = 'https://ryotsushigawa.github.io', RYO = 'RyoTsushigawa', MARVIN = 'MilkyWay95';
const pic = text => 'data:image/webp;base64,' + btoa(text);
const board = (title, q = 'Frage', qImg = '') => normalizeGame({ id: 'b1', title, updated: 1, categories: [{ name: 'A', clues: [{ value: 100, q, a: 'geheim', qImg }] }] });

function helper() {
  const boxes = new Map(), pictures = [];
  const env = { SITE_ORIGIN: origin, GROUP_ACCESS_CODE: 'group-code-1234567890', AWARDS: { get: async () => null, getWithMetadata: async () => ({ value: null }),
    put: async () => assert.fail('no KV write'), list: async () => ({ keys: [], list_complete: true }) } };
  bindLedger(env);
  env.BOARDS = { idFromName: n => n, get: name => {
    if (!boxes.has(name)) {
      const saved = new Map();
      boxes.set(name, Object.assign(new BoardBox({ storage: { get: async k => saved.get(k), put: async (k, v) => { saved.set(k, structuredClone(v)); },
        delete: async keys => { assert.ok(keys.length <= 128); for (const k of keys) saved.delete(k); },
        list: async ({ prefix }) => new Map([...saved].filter(([k]) => k.startsWith(prefix)).sort()) } }), { saved }));
    }
    return boxes.get(name);
  } };
  const ask = (path, account, init = {}) => worker.fetch(new Request('https://votes.test/jeopardy/boards' + path, { ...init,
    headers: { Origin: origin, ...(account && { 'X-AniList-Token': 'tok-' + account }), ...(init.body && { 'Content-Length': String(init.body.length) }), ...init.headers } }), env);
  // a browser: its own boards, running games and notes
  const device = (account = RYO, person = 'Ryo') => {
    const games = new Map(), plays = new Map(), told = [], said = [];
    let meta = {};
    const ok = async res => { if (!res.ok) throw Object.assign(new Error((await res.json()).error), { status: res.status }); return res; };
    const sync = boardSync({ wait: 1e6, who: () => person, told: (id, problem) => told.push(problem),
      store: { getGame: async id => games.has(id) ? normalizeGame(structuredClone(games.get(id))) : null, putGame: async g => { games.set(g.id, structuredClone(g)); }, deleteGame: async id => { games.delete(id); },
        ids: async () => [...games.keys()], getPlay: id => structuredClone(plays.get(id) ?? null), setPlay: (id, p) => { if (p) plays.set(id, structuredClone(p)); else plays.delete(id); },
        meta: () => structuredClone(meta), setMeta: m => { meta = structuredClone(m); } },
      call: async (q, body) => (await ok(await ask(q, account, body && { method: 'POST', body: JSON.stringify(body) }))).json(),
      sendPicture: async (hash, body) => { pictures.push(hash); await ok(await ask('/picture?hash=' + hash, account, { method: 'POST', body })); },
      loadPicture: async hash => new Uint8Array(await (await ok(await ask('/picture?hash=' + hash, account))).arrayBuffer()) });
    const titles = () => [...games.values()].map(g => g.title).sort();
    return { games, plays, told, said, sync, titles, settle: token => sync.settle(token, (t, passing) => passing || said.push(t)),
      edit(more, id = 'b1') { games.set(id, { ...games.get(id), ...more, updated: games.get(id).updated + 1 }); },
      play(more, id = 'b1') { plays.set(id, { gameId: id, ...plays.get(id), ...more, at: (plays.get(id)?.at || 0) + 5 }); } };
  };
  return { device, ask, boxes, pictures };
}

test('an empty device takes the boards and the running game and never empties what lies online', async () => {
  const { device, pictures } = helper(), pc = device(), laptop = device();
  await laptop.settle();
  pc.games.set('b1', board('Jahr', 'Frage', pic('bild')));
  pc.plays.set('b1', { gameId: 'b1', extra: [{ q: 'x' }] }); // from before there was a time in it
  await pc.settle();
  assert.deepEqual(pc.sync.online().map(b => b.title), ['Jahr']);
  await laptop.settle();
  assert.deepEqual(laptop.games.get('b1'), pc.games.get('b1'));
  assert.deepEqual(laptop.plays.get('b1'), pc.plays.get('b1'));
  // a browser that lost its data gets it back
  laptop.games.clear();
  await laptop.settle();
  await pc.settle();
  assert.deepEqual([laptop.titles(), pc.titles()], [['Jahr'], ['Jahr']]);
  pc.edit({ title: 'Jahr 2026' });
  await pc.sync.push('b1');
  assert.equal(pictures.length, 1, 'a changed title does not send the pictures again');
  await laptop.settle();
  assert.deepEqual(laptop.titles(), ['Jahr 2026']);
  // on with the game on the laptop, and back
  laptop.play({ used: { '0-0': true } });
  await laptop.sync.push('b1');
  assert.equal(await pc.sync.behind('b1'), true);
  await pc.settle();
  assert.deepEqual(pc.plays.get('b1').used, { '0-0': true });
  assert.deepEqual([pc.said, laptop.said, pc.titles()], [[], [], ['Jahr 2026']]);
});

test('changed on two devices: both stay, on both devices', async () => {
  const { device } = helper(), pc = device(), laptop = device();
  pc.games.set('b1', board('Jahr'));
  await pc.settle();
  await laptop.settle();
  pc.sync.open('b1');
  laptop.edit({ title: 'Laptop' });
  await laptop.sync.push('b1');
  pc.edit({ title: 'PC' });
  await pc.sync.push('b1');
  assert.deepEqual(pc.told, ['conflict']);
  assert.deepEqual(pc.titles(), ['PC'], 'nothing changes under an open board');
  await pc.settle();
  await laptop.settle();
  const both = pc.titles();
  assert.deepEqual(laptop.titles(), both);
  assert.match(both.join(), /^Laptop,PC \(anderer Stand, /);
  assert.match(pc.said[0], /Beide Stände/);
  // the same with a running game
  pc.play({ who: 'pc' });
  laptop.play({ who: 'laptop' });
  await pc.settle();
  await laptop.settle();
  const copy = [...laptop.games.values()].find(g => g.title.startsWith('Laptop (anderer Stand'));
  assert.equal(laptop.plays.get('b1').who, 'pc');
  assert.deepEqual([laptop.plays.get(copy.id).who, laptop.plays.get(copy.id).gameId], ['laptop', copy.id]);
  await pc.settle();
  assert.equal(pc.plays.get(copy.id).who, 'laptop');
  // a changed board and a game that went on elsewhere go together
  pc.edit({ title: 'Neu' });
  await pc.settle();
  laptop.play({ who: 'weiter' });
  await laptop.settle();
  await pc.settle();
  assert.deepEqual([laptop.games.get('b1').title, pc.plays.get('b1').who, pc.games.size, laptop.games.size], ['Neu', 'weiter', 3, 3]);
});

test('the board changed on both devices while the game ran only here', async () => {
  const { device } = helper(), pc = device(), laptop = device();
  pc.games.set('b1', board('Jahr'));
  pc.play({ who: 'alt' });
  await pc.settle();
  await laptop.settle();
  laptop.edit({ title: 'Laptop' });
  await laptop.settle();
  pc.edit({ title: 'PC' });
  pc.play({ who: 'neu' });
  await pc.settle();
  const copy = [...pc.games.values()].find(g => g.id !== 'b1');
  assert.deepEqual([pc.games.get('b1').title, pc.plays.get('b1').who, pc.plays.get(copy.id).who], ['Laptop', 'alt', 'neu']);
});

test('deleting reaches the other devices, but not a board that was changed there', async () => {
  const { device } = helper(), pc = device(), laptop = device();
  for (const id of ['b1', 'b2']) pc.games.set(id, { ...board(id), id });
  await pc.settle();
  await laptop.settle();
  laptop.edit({ title: 'b2 neu' }, 'b2');
  for (const id of ['b1', 'b2']) { pc.sync.removed(id); pc.games.delete(id); }
  await pc.settle();
  assert.deepEqual(pc.titles(), []);
  await laptop.settle();
  assert.deepEqual(laptop.titles(), ['b2 neu']);
  assert.match(laptop.said[0], /„b1“ wurde auf einem anderen Gerät gelöscht/);
  await pc.settle();
  assert.deepEqual(pc.titles(), ['b2 neu']);
  // still among the backups
  const old = pc.sync.online().find(b => b.id === 'b1');
  assert.ok(old.deleted);
  await pc.sync.restore('b1', old.versions[0].rev, 'b1');
  await pc.settle();
  assert.deepEqual(pc.titles(), ['b1', 'b2 neu']);
});

test('a board opened meanwhile is left alone, and a second tab does not write over what came in', async () => {
  const { device } = helper(), pc = device(), laptop = device();
  pc.games.set('b1', board('Jahr'));
  await pc.settle();
  await laptop.settle();
  laptop.edit({ title: 'Laptop' });
  await laptop.settle();
  await pc.settle({ off: true });
  assert.deepEqual(pc.titles(), ['Jahr']);
  pc.sync.open('b1');
  await pc.settle();
  pc.edit({ title: 'aus dem alten Tab' });
  await pc.sync.push('b1');
  assert.deepEqual(pc.told, ['conflict']);
});

test('only the own boards, only with an account; another person on the same browser takes nothing along', async () => {
  const { device, ask, boxes } = helper(), pc = device();
  pc.games.set('b1', board('Jahr', 'Frage', pic('bild')));
  await pc.settle();
  assert.equal((await ask('', null)).status, 401);
  assert.equal((await ask('', null, { headers: { 'X-Group-Code': 'group-code-1234567890' } })).status, 401);
  assert.equal((await ask('', null, { headers: { 'X-Person': 'Ryo', 'X-Person-Pin': '1234' } })).ok, false);
  assert.deepEqual(await (await ask('', MARVIN)).json(), { boards: [] });
  assert.equal((await ask('?id=b1', MARVIN)).status, 404);
  const hash = [...boxes.get('Ryo').saved.keys()].find(k => k.startsWith('pic:')).slice(4);
  assert.equal((await ask('/picture?hash=' + hash, MARVIN)).status, 404);
  assert.equal((await ask('/picture?hash=' + hash, RYO)).status, 200);
  assert.equal((await ask('/picture?hash=' + hash, RYO, { method: 'POST', body: 'anderes' })).status, 400);
  assert.deepEqual([...boxes.keys()].sort(), ['Marvin', 'Ryo']);
});

test('earlier versions: the last of each ten minutes, then of each day; pictures nothing shows go', async t => {
  const at = (day, minute) => day * 864e5 + minute * 6e4;
  const list = [];
  for (let day = 20; day > 0; day--) for (let m = 600; m >= 0; m -= 5) list.push({ rev: day * 1000 + m, at: at(day, m) });
  const kept = keepVersions(list);
  assert.equal(kept.length, 17);
  assert.deepEqual(kept.slice(0, 4).map(v => v.rev), [20600, 20595, 20585, 20575]);
  assert.deepEqual(kept.slice(-2).map(v => v.rev), [11600, 10600]);

  const { device, boxes } = helper(), pc = device();
  pc.games.set('b1', board('Jahr', 'Frage', pic('bild')));
  await pc.settle();
  const saved = boxes.get('Ryo').saved, count = p => [...saved.keys()].filter(k => k.startsWith(p)).length;
  pc.sync.removed('b1');
  pc.games.clear();
  await pc.settle();
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 31 * 864e5 });
  pc.games.set('b2', { ...board('Neu'), id: 'b2' });
  await pc.settle();
  assert.deepEqual([count('text:b1'), count('pic:'), count('pic-part:'), count('board:')], [0, 0, 0, 2]);
  assert.deepEqual(pc.titles(), ['Neu']);
});
