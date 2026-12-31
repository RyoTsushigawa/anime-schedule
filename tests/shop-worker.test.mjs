import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EPITAPH, ITEMS, LETTER } from '../shop-core.mjs';
import { SOUND_SECONDS, base64, wavOf } from '../shop-sound.mjs';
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
test('the Tresor of a closed season can be spent, earned Taler never count twice, the Börse account stays', async () => {
  const e = environment('2027-01-09T12:00:00Z');
  const put = (season, a) => e.data.set(`market:${season}:Ryo`, { value: JSON.stringify({ person: 'Ryo', ...a }) });
  // 2600 cash, 1000 went along: 1600 Tresor, 300 of it earned (already in the shop); the Sammlerstück is no money
  put('Herbst 2026', { cash: 2600, earned: 300, closed: { carried: 1000, collectibles: [{ title: 'Witch', count: 2, price: 100 }] } });
  // less Tresor (50) than earned (80): nothing on top, never negative; a running season gives no Tresor
  put('Sommer 2026', { cash: 1050, earned: 80, closed: { carried: 1000 } });
  put('Winter 2027', { cash: 9000, earned: 20 });
  const r = await call(e, '/shop?person=Ryo', null, '');
  assert.deepEqual([r.earned, r.vault, r.balance], [400, 1300, 1700]);
  const before = e.data.get('market:Herbst 2026:Ryo').value;
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'gradient' })).balance, 200);
  assert.equal(e.data.get('market:Herbst 2026:Ryo').value, before);
  // the gradient took the 400 earned first and 1100 of the Tresor: 200 left there, too little for a Tresor item
  const poor = await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'sticker-safe' });
  assert.deepEqual([poor.status, poor.error], [409, 'Nicht genug Geld im Tresor: 200 von 1000.']);
});
test('Tresor items take only Tresor money, never earned Taler', async () => {
  const e = environment('2027-01-09T12:00:00Z');
  e.data.set('market:Herbst 2026:Ryo', { value: JSON.stringify({ person: 'Ryo', cash: 5200, earned: 3000, closed: { carried: 1000 } }) });
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'sticker-bars' })).status, 409, '1200 in the Tresor, 3000 earned');
  const r = await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'sticker-safe' });
  assert.deepEqual([r.balance, r.vaultLeft, r.spent, r.wearing.sticker], [3200, 200, 1000, 'sticker-safe']);
  const again = await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'title' });
  assert.deepEqual([again.balance, again.vaultLeft], [2200, 200], 'the rest stays earned first');
  assert.equal((await call(e, '/shop', { person: 'Ryo', action: 'gift', item: 'sticker-safe', to: 'Marvin' })).status, 409, 'a gift too');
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
    else if (!['title', 'gradient', 'buzzer'].includes(id)) assert.ok(css.includes('.' + id), id);
  }
});

const spent = (e, name) => JSON.parse(e.data.get('shop:' + name)?.value || '{}').spent || 0;
test('a gift: the giver pays, the other person owns it with the message, only they read it', async () => {
  const e = environment(); wallets(e);
  const gift = { person: 'Ryo', action: 'gift', item: 'sticker-cat', to: 'Marvin', text: 'Frohe  Weihnachten' };
  const r = await call(e, '/shop', gift);
  assert.deepEqual([r.status, r.balance, r.owned], [200, 1450, []]);
  assert.equal((await call(e, '/shop', gift)).status, 409, 'Marvin has it now');
  assert.equal((await call(e, '/shop', { ...gift, to: 'Ryo' })).status, 400, 'not to yourself');
  assert.equal((await call(e, '/shop', { ...gift, to: 'Nobody' })).status, 400);
  assert.equal((await call(e, '/shop', { ...gift, to: 'Terra', item: 'name-gold' })).status, 409, 'too expensive');
  assert.equal(spent(e, 'Ryo'), 150, 'what failed cost nothing');
  const mine = await call(e, '/shop?person=Marvin&own=1', null, 'tok-MilkyWay95');
  assert.deepEqual([mine.owned, mine.spent, mine.wearing.sticker], [['sticker-cat'], 0, null], 'owned, not put on');
  assert.deepEqual(mine.gifts, [{ item: 'sticker-cat', from: 'Ryo', text: 'Frohe Weihnachten', at: '2026-11-26T12:00:00.000Z' }]);
  assert.equal((await call(e, '/shop?person=Marvin&own=1')).gifts, undefined, 'Ryo cannot read it');
  assert.equal((await call(e, '/notify-prefs?person=Marvin', null, 'tok-MilkyWay95')).gifts.length, 1, 'for the bell');
  await call(e, '/shop', { person: 'Marvin', action: 'wear', sticker: 'sticker-cat' }, 'tok-MilkyWay95');
  assert.equal((await call(e, '/shop?person=Marvin&own=1', null, 'tok-MilkyWay95')).gifts.length, 1, 'wearing keeps the gifts');
});
test("the bot's status: one saying a day, from tomorrow on, Ryo can take it out and the Taler come back", async () => {
  const e = environment(); wallets(e);
  const rent = { person: 'Ryo', action: 'rent', day: '2026-11-27', text: 'Heute wird nicht geskippt' };
  for (const bad of [{ day: '2026-11-26' }, { day: '2026-12-11' }, { day: 'x' }, { text: 'x'.repeat(61) }, { text: '@everyone' }, { text: 'www.x' }, { text: '' }])
    assert.equal((await call(e, '/shop', { ...rent, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await call(e, '/shop', { ...rent, person: 'Marvin' }, 'tok-MilkyWay95')).status, 409, 'not enough Taler');
  assert.equal((await call(e, '/shop', rent)).balance, 1300);
  assert.equal((await call(e, '/shop', { ...rent, text: 'Zweiter' })).status, 409, 'the day is taken');
  // the bot asks with the site's Origin only
  const bot = await worker.fetch(new Request('https://votes.test/shop/bocchi', { headers: { Origin: origin } }), e);
  assert.deepEqual(await bot.json(), { days: [{ day: '2026-11-27', text: 'Heute wird nicht geskippt' }] });
  assert.equal((await call(e, '/shop', { person: 'Marvin', action: 'rent-clear', day: '2026-11-27' }, 'tok-MilkyWay95')).status, 403);
  const cleared = await call(e, '/shop', { person: 'Ryo', action: 'rent-clear', day: '2026-11-27' });
  assert.deepEqual([cleared.balance, cleared.rented], [1600, []]);
  await call(e, '/shop', rent);
  e.TEST_NOW = String(Date.parse('2026-11-28T12:00:00Z'));
  assert.deepEqual((await call(e, '/shop?person=Ryo')).rented, [], 'gone once it is over');
});
test('an epitaph: one per grave, it stays; Ryo can remove it', async () => {
  const e = environment(); wallets(e);
  const speech = { person: 'Ryo', action: 'epitaph', grave: 'Herbst 2025|Some Show', text: 'Ruhe sanft' };
  assert.equal((await call(e, '/shop', { ...speech, grave: 'Some Show' })).status, 400);
  assert.equal((await call(e, '/shop', { ...speech, text: 'x'.repeat(121) })).status, 400);
  assert.equal((await call(e, '/shop', speech)).status, 200);
  assert.equal((await call(e, '/shop', { ...speech, text: 'Nochmal' })).status, 409);
  assert.equal(spent(e, 'Ryo'), 200);
  assert.deepEqual((await call(e, '/shop/epitaphs', null, '')).epitaphs, { 'Herbst 2025|Some Show': { person: 'Ryo', text: 'Ruhe sanft' } });
  assert.equal((await call(e, '/shop', { ...speech, action: 'epitaph-clear' })).status, 200);
  assert.equal(spent(e, 'Ryo'), 0);
});
test('an own buzzer sound: bought first, only a small WAV, everyone can hear it', async () => {
  const e = environment(); wallets(e);
  const wav = base64(wavOf(Float32Array.from({ length: 22050 * SOUND_SECONDS }, (_, i) => Math.sin(i / 9) * 0.02)));
  const send = (body, token) => call(e, '/shop/sound', { person: 'Ryo', ...body }, token);
  assert.equal((await send({ wav })).status, 403, 'not bought');
  await call(e, '/shop', { person: 'Ryo', action: 'buy', item: 'buzzer' });
  for (const bad of ['', 'AAAA', '%%%', base64(new Uint8Array(1000))]) assert.equal((await send({ wav: bad })).status, 400);
  assert.equal((await send({ wav }, 'tok-MilkyWay95')).status, 403, 'only your own');
  assert.ok((await send({ wav })).sound);
  const get = () => worker.fetch(new Request('https://votes.test/shop/sound?person=Ryo', { headers: { Origin: origin, 'X-Group-Code': code } }), e);
  const heard = await get();
  assert.equal(heard.headers.get('Content-Type'), 'audio/wav');
  assert.equal(base64(new Uint8Array(await heard.arrayBuffer())), wav);
  assert.equal((await send({ wav: null })).sound, '');
  assert.equal((await get()).status, 404);
});
test('a sound is brought to one loudness, never clips and ends silent', () => {
  const pcm = level => new Int16Array(wavOf(Float32Array.from({ length: 22050 }, (_, i) => Math.sin(i / 9) * level)).buffer, 44);
  const loud = list => Math.max(...list.map(Math.abs));
  assert.ok(Math.abs(loud(pcm(0.02)) - loud(pcm(0.9))) < 50);
  assert.ok(loud(wavPeak()) <= 32767);
  assert.ok(Math.abs(pcm(0.5).at(-1)) < 50);
  assert.throws(() => wavOf(new Float32Array(100)), /nichts zu hören/);
  function wavPeak() { const s = new Float32Array(22050); s[500] = 1; return new Int16Array(wavOf(s).buffer, 44); }
});
test('the Museum names the same price and length for an epitaph as the shop', () => {
  const src = readFileSync(new URL('../museum.js', import.meta.url), 'utf8');
  assert.ok(src.includes(`EPITAPH_PRICE=${EPITAPH.price},EPITAPH_MAX=${EPITAPH.max};`));
});
test('an Amtliches Schreiben: paid by the sender, private until an objection, then a third person decides once', async () => {
  const e = environment(); wallets(e);
  const act = (person, token, body) => call(e, '/shop', { person, ...body }, token);
  const ryo = b => act('Ryo', 'tok-RyoTsushigawa', b), marvin = b => act('Marvin', 'tok-MilkyWay95', b);
  const letter = { action: 'letter', to: 'Marvin', kind: 'mahnung', why: 'Hat beim  Finale geschlafen' };
  for (const bad of [{ to: 'Ryo' }, { to: 'Nobody' }, { kind: 'x' }, { why: '' }, { why: '<b>' }, { why: 'x'.repeat(81) }])
    assert.equal((await ryo({ ...letter, ...bad })).status, 400, JSON.stringify(bad));
  const sent = await ryo(letter), { id } = sent.letters[0];
  assert.deepEqual([sent.balance, sent.letters[0].why, sent.letters[0].status], [1550, 'Hat beim Finale geschlafen', 'sent']);
  assert.equal((await ryo(letter)).status, 409, 'one unopened letter at a time');
  assert.equal(spent(e, 'Ryo'), LETTER.price, 'what failed cost nothing');
  assert.deepEqual((await call(e, '/shop?person=Marvin')).letters, [], 'nobody else reads it');
  assert.equal((await call(e, '/shop?person=Marvin&own=1', null, 'tok-MilkyWay95')).letters.length, 1);
  assert.equal((await call(e, '/notify-prefs?person=Marvin', null, 'tok-MilkyWay95')).letters.length, 1, 'for the bell');
  assert.equal((await ryo({ action: 'letter-accept', id })).status, 403, 'only the recipient answers');
  assert.equal((await marvin({ action: 'letter-appeal', id })).letters[0].status, 'appeal');
  assert.equal((await marvin({ action: 'letter-accept', id })).status, 409, 'answered once');
  assert.equal((await call(e, '/shop?person=Terra')).letters.length, 1, 'public after the objection');
  for (const party of [ryo, marvin]) assert.equal((await party({ action: 'letter-judge', id, lift: true })).status, 403);
  // somebody else decides: the same case between two others, so Ryo may
  const stored = JSON.parse(e.data.get('letters').value);
  e.data.set('letters', { value: JSON.stringify([{ ...stored[0], by: 'Terra' }]) });
  const verdict = await ryo({ action: 'letter-judge', id, lift: true });
  assert.deepEqual([verdict.letters[0].status, verdict.letters[0].judge], ['lifted', 'Ryo']);
  assert.equal((await ryo({ action: 'letter-judge', id, lift: false })).status, 409, 'the first verdict stays');
  assert.equal((await marvin({ action: 'letter-clear', id })).status, 403);
  await marvin({ ...letter, to: 'Ryo' });
  const own = JSON.parse(e.data.get('letters').value)[0].id;
  assert.equal(spent(e, 'Marvin'), 50);
  assert.equal((await ryo({ action: 'letter-clear', id: own })).status, 200);
  assert.equal(spent(e, 'Marvin'), 0, 'the Taler come back');
});
