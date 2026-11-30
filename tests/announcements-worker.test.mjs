import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
// Ankündigungen: Ryo curates them; everyone with the group code reads what is on today.
const origin = 'https://ryotsushigawa.github.io', code = 'test-group-code-123456';
function environment(now = '2026-12-01T10:00:00Z') {
  const data = new Map();
  return { data, SITE_ORIGIN: origin, GROUP_ACCESS_CODE: code, TEST_NOW: String(Date.parse(now)), AWARDS: {
    get: async k => data.get(k) ?? null, put: async (k, v) => { data.set(k, v); }, delete: async k => { data.delete(k); },
    list: async ({ prefix }) => ({ keys: [...data.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) } };
}
async function call(env, path, body, token = 'tok-RyoTsushigawa', groupCode = code) {
  const r = await worker.fetch(new Request('https://votes.test' + path, { method: body ? 'POST' : 'GET',
    headers: { Origin: origin, 'X-Group-Code': groupCode, ...(token && { 'X-AniList-Token': token }), ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }) }), env);
  return { status: r.status, ...await r.json() };
}
const draft = { title: 'Anime Draft ist offen', text: 'Jede Woche ein Pick.', from: '2026-12-01', until: '2026-12-29', link: 'season-club.html#draft' };
test('only Ryo writes; everyone reads what is on today; the owner also sees what comes later', async () => {
  const e = environment();
  assert.equal((await call(e, '/announcements', { person: 'Marvin', action: 'save', item: draft }, 'tok-MilkyWay95')).status, 403);
  const saved = await call(e, '/announcements', { person: 'Ryo', action: 'save', item: draft });
  assert.equal(saved.status, 200);
  await call(e, '/announcements', { person: 'Ryo', action: 'save', item: { title: 'Season-Wechsel', from: '2026-12-18', link: 'boerse.html' } });
  await call(e, '/announcements', { person: 'Ryo', action: 'save', item: { title: 'Guckplan Winter 2027 anlegen', until: '2026-12-18', audience: 'editors' } });
  const all = await call(e, '/announcements', null, '');
  assert.deepEqual(all.items.map(a => a.title), ['Guckplan Winter 2027 anlegen', 'Anime Draft ist offen'], 'not before its start day');
  assert.equal(all.items[0].audience, 'editors');
  const mine = await call(e, '/announcements?person=Ryo', null);
  assert.equal(mine.items.length, 3, 'Ryo sees everything');
  assert.equal((await call(e, '/announcements', null, '', 'wrong')).status, 401);
  // edit, delete, and the end day
  const id = mine.items.find(a => a.title === 'Anime Draft ist offen').id;
  const edited = await call(e, '/announcements', { person: 'Ryo', action: 'save', id, item: { ...draft, title: 'Anime Draft läuft' } });
  assert.ok(edited.items.some(a => a.id === id && a.title === 'Anime Draft läuft'));
  const later = environment('2026-12-30T10:00:00Z'); later.data = e.data; later.AWARDS = e.AWARDS;
  assert.deepEqual((await call(later, '/announcements', null, '')).items.map(a => a.title), ['Season-Wechsel']);
  const gone = await call(e, '/announcements', { person: 'Ryo', action: 'delete', id });
  assert.equal(gone.items.some(a => a.id === id), false);
});
test('only links on the site, sane dates and sizes', async () => {
  const e = environment();
  const save = item => call(e, '/announcements', { person: 'Ryo', action: 'save', item });
  assert.equal((await save({ title: 'x', link: 'https://evil.example/' })).status, 400);
  assert.equal((await save({ title: 'x', link: 'javascript:alert(1)' })).status, 400);
  assert.equal((await save({ title: 'x', from: '2026-12-10', until: '2026-12-01' })).status, 400);
  assert.equal((await save({ title: '' })).status, 400);
  assert.equal((await save({ title: '<b>x</b>' })).status, 400);
  assert.equal((await save({ title: 'ok', link: './?view=week' })).status, 200);
});
test('notification settings: per person, only known switches, the same on every device', async () => {
  const e = environment();
  assert.equal((await call(e, '/notify-prefs?person=Ryo', null)).prefs, null);
  const saved = await call(e, '/notify-prefs', { person: 'Ryo', prefs: { on: { 'dl.draft': true, gaps: false, nonsense: true }, timing: { 'dl.draft': 'both', 'dl.jar': 'never', gaps: 'day' } } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.prefs, { version: 1, on: { 'dl.draft': true, gaps: false }, timing: { 'dl.draft': 'both' } });
  assert.deepEqual((await call(e, '/notify-prefs?person=Ryo', null)).prefs, saved.prefs);
  assert.equal((await call(e, '/notify-prefs', { person: 'Ryo', prefs: { on: {} } }, 'tok-MilkyWay95')).status, 403, 'only for yourself');
});
test('announcements have a kind: news or a new feature', async () => {
  const e = environment();
  const r = await call(e, '/announcements', { person: 'Ryo', action: 'save', item: { title: 'Profile', kind: 'feature' } });
  assert.equal(r.items[0].kind, 'feature');
  assert.equal((await call(e, '/announcements', { person: 'Ryo', action: 'save', item: { title: 'x', kind: 'spam' } })).status, 400);
});
