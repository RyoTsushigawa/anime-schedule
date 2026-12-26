import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { partsFor, checkPart, pack } from '../tools/awards-data.mjs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('only in the last month of a season and the week after it, once a week; earlier seasons keep their file', () => {
  const parts = (day, force) => partsFor(Date.parse(day), force)?.map(p => (p.fresh ? '*' : '') + p.name);
  const year = ['FALL2025', 'WINTER2026', 'SPRING2026', 'SUMMER2026'];
  assert.deepEqual(parts('2026-12-29'), [...year, '*FALL2026', '*films2026']);
  assert.deepEqual(parts('2026-12-26'), [...year, 'FALL2026', 'films2026'], 'between two weekly runs only what is missing');
  assert.deepEqual(parts('2026-12-26', true), [...year, '*FALL2026', '*films2026']);
  assert.deepEqual(parts('2027-01-01'), [...year, '*FALL2026', '*films2026'], 'the old year until the vote ends');
  assert.deepEqual(parts('2027-01-07T20:00Z'), [...year, 'FALL2026', 'films2026']);
  for (const day of ['2027-01-08', '2027-02-28', '2026-11-30']) assert.equal(parts(day), undefined, day);
  assert.deepEqual(parts('2027-03-01'), ['FALL2026', '*WINTER2027', '*films2027']);
});
test('half a list or none is not saved; the file keeps its order', () => {
  assert.throws(() => checkPart('FALL2026', [], null));
  assert.throws(() => checkPart('FALL2026', Array(40).fill({}), Array(90).fill({})), /nur 40 statt 90/);
  checkPart('FALL2026', Array(80).fill({}), Array(90).fill({}));
  assert.equal(pack([{ id: 2 }, { id: 1 }]), '[\n{"id":1},\n{"id":2}\n]\n');
});
test('further characters: page after page until there are no more', async () => {
  const asked = [];
  const core = vm.runInNewContext(read('awards-core.js') + '\n;({ askChars })', {
    anilist: async q => {
      asked.push(q.match(/page: \d/g).join());
      return { m1: { characters: { pageInfo: { hasNextPage: asked.length < 2 }, edges: [{ role: 'SUPPORTING', node: { name: { full: 'N' + asked.length } } }] } } };
    }
  });
  const show = { id: 1, chars: [], next: 2 };
  await core.askChars([show]);
  assert.deepEqual(asked, ['page: 2', 'page: 3']);
  assert.deepEqual(show.chars.map(c => c[0]), ['N1', 'N2']);
  assert.equal(show.next, 0);
});
test("the page takes the Morgenlauf's files: no request to AniList or AnimeThemes, films with characters and songs", async t => {
  const { window } = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  t.after(() => window.close());
  const songs = id => [{ type: 'OP', slug: 'OP1', song: 'Lied ' + id, artists: '', audio: `https://a.animethemes.moe/${id}.ogg` }];
  const show = (id, name, more) => ({ id, names: [name], genres: ['Action'], prequel: false, episodes: 12, start: { year: 2026, month: 1 }, cover: '', film: false, chars: [['Figur ' + id, 'MAIN', 'Female']], next: 0, songs: songs(id), ...more });
  const files = {
    WINTER2026: [show(1, 'Oshi no Ko Season 3'), show(2, 'Cosmic Princess Kaguya!', { film: true })], SPRING2026: [], SUMMER2026: [], FALL2026: [show(5, 'Nicht im Plan')],
    films2026: [show(2, 'Cosmic Princess Kaguya!', { film: true }), show(3, 'Madoka: Walpurgis', { film: true, chars: [['Madoka Kaname', 'MAIN', 'Female']] })],
    FALL2025: [show(4, 'Nur im Vorjahr')], more: [show(6, 'Kleine Serie'), show(7, 'Fremde Serie')]
  };
  const outside = [];
  window.fetch = async url => {
    const u = new URL(url, 'https://schedule.example/'), name = u.pathname.match(/awards\/(\w+)\.json/)?.[1];
    if (u.host !== 'schedule.example') outside.push(u.host);
    const data = name ? files[name] : u.pathname.endsWith('streams-de.json') ? { status: {} } : null;
    return { ok: !!data, status: data ? 200 : 404, json: async () => data };
  };
  window.asked = outside;
  window.eval(`
    const $ = id => document.getElementById(id);
    const ownPersonIn = () => '', retrySoon = () => {}, showLoading = () => {}, savedCovers = async () => [], pickSeason = () => {};
    const SHEET_ID = 'test-sheet';
    const norm = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
    const anilist = async () => { asked.push('anilist'); throw Error('429'); };
    const guckplanTabs = async () => ['Herbst', 'Sommer', 'Frühling', 'Winter'].map((s, i) => ({ gid: String(i + 1), name: 'Guckplan ' + s + ' 2026' }));
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0];
    const tabSeason = t => t.name.replace('Guckplan ', '');
    const loadPlan = async tab => ({ people: ['Ryo'], shows: tab.name.includes('Winter') ? [{ romaji: 'Oshi no Ko Season 3' }, { romaji: 'Kleine Serie' }] : [] });
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  const tick = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r)); };
  await tick();
  const season = window.document.getElementById('awardsSeason');
  season.value = 'year:2026'; season.dispatchEvent(new window.Event('change')); await tick();
  const values = id => [...window.document.querySelector(`[data-category="${id}"] .awards-place select`).options].map(o => o.value).filter(Boolean).sort();
  assert.deepEqual(outside, []);
  assert.deepEqual(values('best'), ['Cosmic Princess Kaguya!', 'Kleine Serie', 'Madoka: Walpurgis', 'Nicht im Plan', 'Oshi no Ko Season 3']);
  assert.ok(values('waifu').includes('Madoka Kaname (Madoka: Walpurgis)'));
  assert.ok(values('opening').includes('Madoka: Walpurgis – OP1 „Lied 3“') && values('opening').includes('Oshi no Ko Season 3 – OP1 „Lied 1“'));
  assert.deepEqual([...window.document.querySelectorAll('#awardsTracks b')].map(b => b.textContent), ['Kleine Serie · OP1', 'Oshi no Ko Season 3 · OP1', 'Cosmic Princess Kaguya! · OP1', 'Madoka: Walpurgis · OP1']);
  assert.equal(window.document.getElementById('awardsStatus').textContent, '');
});
