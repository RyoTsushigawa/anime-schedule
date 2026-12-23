import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ITEMS } from '../shop-core.mjs';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';

// Taler-Shop on the votes helper: its own balance (earned over all seasons minus purchases), buying and wearing.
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

const wallets = e => {
  e.data.set('market:Herbst 2026:Ryo', { value: JSON.stringify({ person: 'Ryo', cash: 300, earned: 900 }) });
  e.data.set('market:Sommer 2026:Ryo', { value: JSON.stringify({ person: 'Ryo', cash: 5000, earned: 700 }) });
  e.data.set('market:Herbst 2026:Marvin', { value: JSON.stringify({ person: 'Marvin', cash: 1000, earned: 50 }) });
};
test('the balance is what was earned over all seasons, not the Börse cash', async () => {
  const e = environment(); wallets(e);
  const r = await call(e, '/shop?person=Ryo', null, '');
  assert.equal(r.status, 200);
  assert.deepEqual([r.earned, r.spent, r.balance], [1600, 0, 1600]);
});
test('buying takes from the shop balance only, wearing needs ownership', async () => {
  const e = environment(); wallets(e);
  const gold = await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'frame-gold' });
  assert.equal(gold.status, 200);
  assert.equal(gold.balance, 1200);
  assert.equal(gold.wearing.frame, 'frame-gold', 'a bought frame is worn at once');
  assert.equal(JSON.parse(e.data.get('market:Herbst 2026:Ryo').value).cash, 300, 'the Börse wallet is untouched');
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'frame-gold' })).status, 409, 'not twice');
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'title' })).balance, 200);
  const poor = await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'gradient' });
  assert.equal(poor.status, 409);
  assert.match(poor.error, /200 von 1500/);
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'wear', title: 'Isekai-Truck-Fahrer' })).wearing.title, 'Isekai-Truck-Fahrer');
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'wear', title: 'x'.repeat(25) })).status, 400);
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'wear', frame: 'frame-neon' })).status, 403, 'not bought');
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'wear', frame: null })).wearing.frame, null, 'back to the standard frame');
  assert.equal((await call(e, '/shop', { person: 'Marvin', action: 'wear', title: 'Hi' }, 'tok-MilkyWay95')).status, 403, 'a title has to be bought');
  assert.equal((await call(e, '/shop', { person: 'Marvin', action: 'buy', item: 'frame-gold' })).status, 403, 'only as yourself');
});
test('everyone sees what is worn with the profiles; Ryo can remove a title', async () => {
  const e = environment(); wallets(e);
  await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'title' });
  await call(e, '/shop', { person: 'Ryo', action: 'wear', title: 'Final Boss' });
  const all = await call(e, '/profiles', null, '');
  assert.equal(all.shop.Ryo.title, 'Final Boss');
  assert.equal((await call(e, '/shop', { person: 'Marvin', action: 'clear-title', target: 'Ryo' }, 'tok-MilkyWay95')).status, 403);
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'clear-title', target: 'Ryo' })).status, 200);
  assert.equal((await call(e, '/profiles', null, '')).shop.Ryo.title, null);
});
test('backgrounds, stickers and name styles: one per kind, bought before worn; the old gradient still counts', async () => {
  const e = environment(); wallets(e);
  e.data.set('shop:Ryo', { value: JSON.stringify({ owned: ['gradient'], spent: 100, wish: { gradient: true } }) });
  const cat = await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'sticker-cat' });
  assert.deepEqual([cat.balance, cat.wearing.sticker, cat.wearing.name], [1350, 'sticker-cat', 'gradient']);
  const manga = await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'name-manga' });
  assert.equal(manga.wearing.name, 'name-manga', 'a new name style replaces the gradient');
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'wear', name: 'gradient' })).wearing.name, 'gradient');
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'wear', name: null })).wearing.name, null);
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'wear', bg: 'bg-stars' })).status, 403, 'not bought');
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'wear', bg: 'sticker-cat' })).status, 403, 'wrong kind');
  assert.equal((await call(e, '/profiles', null, '')).shop.Ryo.sticker, 'sticker-cat');
});
test('every item has its look: a style for frames, names and backgrounds, a picture for stickers', () => {
  const css = readFileSync(new URL('../profil.css', import.meta.url), 'utf8'), svg = readFileSync(new URL('../shop-stickers.svg', import.meta.url), 'utf8');
  assert.equal(new Set(ITEMS.map(i => i.id)).size, ITEMS.length);
  for (const { id, kind } of ITEMS) {
    if (kind === 'sticker') assert.ok(svg.includes(`id="${id}"`), id);
    else if (id !== 'title' && id !== 'gradient') assert.ok(css.includes('.' + id), id);
  }
});
