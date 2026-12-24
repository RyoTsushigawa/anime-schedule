import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import votes from '../workers/season-votes/index.js';
import delays from '../workers/schedule-delays/index.js';
import './votes-identity-stub.mjs';
import { bindLedger } from './wallet-ledger-stub.mjs';

// The real way of both sides: the site to the votes helper, the bot through schedule-delays, into one list in the ledger
const origin = 'https://ryotsushigawa.github.io', RYO = '255387990136848385';
const setup = () => {
  const kv = new Map();
  const env = { SITE_ORIGIN: origin, GROUP_ACCESS_CODE: 'group-code-1234567890', DISCORD_LINK_KEY: 'link-key-1234567890', TEST_NOW: String(Date.parse('2026-12-31T23:30:00Z')),
    AWARDS: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); }, list: async () => ({ keys: [], list_complete: true }) } };
  bindLedger(env);
  const botEnv = { BOT_KEY: 'bot-key-1234567890', DISCORD_LINK_KEY: env.DISCORD_LINK_KEY, VOTES: { fetch: (url, o) => votes.fetch(new Request(url, o), env) } };
  let tick = 0;
  const bot = async op => {
    const body = JSON.stringify(op), time = String(Date.now() + tick++);
    const r = await delays.fetch(new Request('https://delays.test/', { method: 'POST', body, headers: { 'X-Bot-Time': time, 'X-Bot-Signature': createHmac('sha256', botEnv.BOT_KEY).update(`${time}.${body}`).digest('hex') } }), botEnv, { waitUntil() {} });
    return { status: r.status, ...await r.json() };
  };
  const site = async (body, headers = { 'X-AniList-Token': 'tok-RyoTsushigawa' }) => {
    const r = await votes.fetch(new Request('https://votes.test/strichliste', { method: body ? 'POST' : 'GET', headers: { Origin: origin, ...headers }, ...(body && { body: JSON.stringify(body) }) }), env);
    return { status: r.status, ...await r.json() };
  };
  return { env, bot, site };
};
const counts = r => r.items.map(x => [x.name, x.strokes.map(s => s.by).join()]);
const by = (user, name, admin = false) => ({ user, name, admin });

test('one list for site and bot: everyone adds, own strokes back, only Ryo removes and brings back', async () => {
  const { bot, site } = setup();
  assert.equal((await site(null, {})).status, 401);
  assert.equal((await site({ op: 'add', person: 'Ryo', was: 'x' }, {})).status, 401);
  await bot({ discordPeople: { 11111: 'Terra', 33333: 'MaRyo' } });
  let r = await bot({ tally: { op: 'add', was: ' Kumiko  sagt GEH ', id: '900001', by: by('11111', 'terra_x') } });
  assert.equal(r.status, 200);
  assert.equal(r.items[0].strokes[0].day, '2027-01-01', 'the German day');
  r = await bot({ tally: { op: 'add', was: 'Kumiko sagt GEH', id: '900001', by: by('11111', 'terra_x') } });
  assert.deepEqual(counts(r), [['Kumiko sagt GEH', 'Terra']], 'sent twice counts once');
  const mine = await site({ op: 'add', person: 'Ryo', was: 'kumiko sagt geh' });
  // someone without a linked name: shown by name only, never by ID; the name "Ryo" gives no rights
  r = await bot({ tally: { op: 'add', was: 'Kumiko sagt GEH', id: '900002', by: by('99999', 'Ryo') } });
  assert.deepEqual(counts(r), [['Kumiko sagt GEH', 'Terra,Ryo,Ryo']]);
  assert.doesNotMatch(JSON.stringify(r), /99999/);
  assert.equal((await bot({ tally: { op: 'undo', id: mine.id, by: by('99999', 'Ryo') } })).status, 409);
  assert.equal((await bot({ tally: { op: 'remove', was: 'Kumiko sagt GEH', by: by('99999', 'Ryo', true) } })).status, 409);
  assert.equal((await bot({ tally: { op: 'undo', id: '900002', by: by('99999', 'Ryo') } })).status, 200);
  // a stroke made in Discord goes back on the site, by the same person
  assert.equal((await site({ op: 'undo', person: 'Marvin', id: '900001' }, { 'X-AniList-Token': 'tok-MilkyWay95' })).status, 409);
  assert.equal((await site({ op: 'undo', person: 'Terra', id: '900001' }, { 'X-AniList-Token': 'tok-TerraAni' })).status, 200);
  assert.equal((await site({ op: 'add', person: 'Terra', was: 'x' })).status, 403, 'only as yourself');
  assert.equal((await site({ op: 'add', person: 'Ryo', was: 'https://example.com' })).status, 400);

  assert.equal((await site({ op: 'remove', person: 'Terra', was: 'Kumiko sagt GEH' }, { 'X-AniList-Token': 'tok-TerraAni' })).status, 409);
  assert.deepEqual((await site({ op: 'remove', person: 'Ryo', was: 'Kumiko sagt GEH' })).items, []);
  assert.match((await bot({ tally: { op: 'add', was: 'Kumiko sagt GEH', id: '900003', by: by('11111', 't') } })).error, /Ryo von der Strichliste/);
  r = await bot({ tally: { op: 'add', was: 'Kumiko sagt GEH', id: '900004', by: by(RYO, 'x') } });
  assert.deepEqual(counts(r), [['Kumiko sagt GEH', 'Ryo,Ryo']]);

  // the last stroke taken back: a typo leaves the list
  const typo = await site({ op: 'add', person: 'Ryo', was: 'Tipfehler' });
  assert.deepEqual(counts(await site({ op: 'undo', person: 'Ryo', id: typo.id })), [['Kumiko sagt GEH', 'Ryo,Ryo']]);
  assert.deepEqual(counts(await site()), counts(await bot({ tally: { op: 'list' } })));
});

test("the bot's old list: joined with what is there, sent again nothing counts twice; only the bot may", async () => {
  const { env, bot, site } = setup();
  await site({ op: 'add', person: 'Ryo', was: 'Kumiko sagt GEH' });
  const list = [
    { name: 'kumiko sagt geh', strokes: [{ id: '900001', by: RYO, day: '2026-12-24' }, { id: '900002', by: '99999', day: '2026-12-24' }] },
    { name: 'Weg', off: true, strokes: [{ id: '900003', by: '99999', day: '2026-12-24' }] }
  ];
  for (let i = 0; i < 2; i++) assert.deepEqual(counts(await bot({ tally: { op: 'import', list } })), [['Kumiko sagt GEH', 'Ryo,Ryo,Discord']]);
  assert.equal((await bot({ tally: { op: 'undo', id: '900002', by: by('99999', 'x') } })).status, 200);
  const r = await votes.fetch(new Request('https://votes.test/strichliste/bot', { method: 'POST', headers: { Origin: origin }, body: '{"op":"list"}' }), env);
  assert.equal(r.status, 403);
});
