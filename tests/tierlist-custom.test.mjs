import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const js=readFileSync(new URL('../tierlist.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../tierlist.html',import.meta.url),'utf8');
const section=js.slice(js.indexOf('function normalizedTiers('),js.indexOf('function loadTiers()'));
assert.ok(section.includes('function prepareTierState('));
const {normalizedTiers,prepareTierState,removeTierFromRanking}=new Function(
  'const DEFAULT_TIERS=["S","A","B","C","D"].map(id=>({id,name:id}));'+
  'const MAX_TIERS=12,POOL="pool",keyOf=show=>show.romaji||show.english;'+
  section+'\nreturn {normalizedTiers,prepareTierState,removeTierFromRanking};')();

const shows=[{romaji:'Show 1'},{romaji:'Show 2'},{romaji:'Show 3'},{romaji:'Show 4'}];

test('old S–D tiers remain the default and layout validates custom names',()=>{
  assert.deepEqual(normalizedTiers(null).map(x=>x.id),['S','A','B','C','D']);
  const custom=normalizedTiers([{id:'S',name:'Legendary'},{id:'extra1',name:'Fun'}]);
  assert.deepEqual(custom,[{id:'S',name:'Legendary'},{id:'extra1',name:'Fun'}]);
  assert.equal(normalizedTiers([{id:'pool',name:'overwrite'}]).length,5);
  assert.equal(normalizedTiers([{id:'S',name:'duplicate'},{id:'S',name:'duplicate'}]).length,5);
  assert.equal(normalizedTiers([]).length,5);
});

test('removed tier safely returns its anime to unranked pool, preserving other rankings',()=>{
  const existing={S:['Show 1'],extra1:['Show 2','Show 3'],pool:['Show 4']};
  const after=removeTierFromRanking(existing,'extra1');
  assert.deepEqual(after.S,['Show 1']);
  assert.deepEqual(after.pool,['Show 4','Show 2','Show 3']);
  assert.ok(!('extra1' in after));
  assert.deepEqual(existing.extra1,['Show 2','Show 3'],'does not mutate saved input');
});

test('hidden anime remain ranked when showing only one member’s shows',()=>{
  const existing={S:['Show 1','Show 2'],A:['Show 3'],pool:['Show 4']};
  const prepared=prepareTierState(existing,['S','A'],shows);
  assert.deepEqual(prepared.S,['Show 1','Show 2']);
  assert.deepEqual(prepared.A,['Show 3']);
  assert.deepEqual(prepared.pool,['Show 4']);
  const hiddenFromUI=new Set(['Show 1','Show 3']);
  assert.deepEqual(prepared.S.filter(k=>hiddenFromUI.has(k)),['Show 1']);
  assert.deepEqual(prepared.S,['Show 1','Show 2'],'filtering display must not change saved assignment');
});

test('unrecognized previous tier rows recover into the pool without dropping anime',()=>{
  const prepared=prepareTierState({S:['Show 1'],removed:['Show 2'],pool:['Show 3']},['S'],shows);
  assert.deepEqual(prepared.S,['Show 1']);
  assert.deepEqual(prepared.pool,['Show 3','Show 2','Show 4']);
});

test('tier editor is compact; the Discord picture uses custom tier labels, and reset preserves row layout',()=>{
  assert.match(html,/id="tierEditor"/);
  assert.match(html,/id="tierAdd"/);
  assert.match(html,/id="tierEditorRows"/);
  assert.match(js,/\$\('tierCopy'\)\.onclick/);
  assert.match(js,/name: t\.name, color: TIER_COLORS\[i\]/);
  assert.match(js,/await copyPicture\(picture, heading\)/);
  assert.match(js,/localStorage\.removeItem\(storeKey\(\)\)/);
  assert.doesNotMatch(js,/localStorage\.removeItem\(layoutKey\(\)\)/);
  assert.match(js,/tiers\.length\s*<=\s*1/);
});

test('the Discord picture: phones share it, a copied one can still be downloaded', async () => {
  const run = async ({ phone, share }) => {
    const seen = { shared: 0, copied: 0, downloads: [] }, els = {};
    const $ = id => els[id] ||= { value: 'Rei', selectedOptions: [{ textContent: 'Herbst 2026' }], hidden: false };
    const code = js.slice(js.indexOf('let noticeTimer'), js.indexOf('const keyOf')) + js.slice(js.indexOf("$('tierCopy').onclick"), js.indexOf('let resetArmed'));
    new Function('$', 'navigator', 'matchMedia', 'copyPicture', 'savePicture', 'pictureFile', 'setTimeout', 'clearTimeout',
      'state', 'tiers', 'TIER_COLORS', 'allTierShows', 'keyOf', 'titleOf', 'tierPicture', code)(
      $, { canShare: () => true, share: async () => { seen.shared++; if (share) throw Object.assign(Error(share), { name: share }); } },
      () => ({ matches: phone }), async () => { seen.copied++; }, (blob, heading) => seen.downloads.push(heading), h => h,
      () => 0, () => {},
      { S: ['a'] }, [{ id: 'S', name: 'S' }], ['#fff'], () => ['a'], k => k, k => k, async () => new Blob(['x']));
    await $('tierCopy').onclick();
    return { ...seen, $ };
  };
  const pc = await run({ phone: false });
  assert.deepEqual([pc.shared, pc.copied, pc.$('noticeSave').hidden], [0, 1, false]);
  pc.$('noticeSave').onclick();
  assert.deepEqual(pc.downloads, ['Tier-Liste Herbst 2026 · Rei']);
  const phone = await run({ phone: true });
  assert.deepEqual([phone.shared, phone.copied, phone.$('notice').hidden], [1, 0, true]);
  assert.equal((await run({ phone: true, share: 'AbortError' })).copied, 0, 'closing the share sheet copies nothing');
  assert.equal((await run({ phone: true, share: 'NotAllowedError' })).copied, 1, 'sharing refused: copied as before');
});

test('copying a picture: Safari gets the promise within the tap, everything else the finished picture, Opera shows it', async () => {
  const code = common.match(/async function copyPicture[\s\S]*?\n}\n/)[0];
  for (const [vendor, userAgent, given] of [['Apple Computer, Inc.', 'Safari/605', 'promise'], ['Google Inc.', 'Chrome/144', 'png'],
    ['', 'Firefox/145', 'png'], ['Google Inc.', 'Chrome/144 Safari/537.36 OPR/128.0', 'shown']]) {
    let got;
    const nav = { vendor, userAgent, clipboard: { write: async ([item]) => { got = item.png instanceof Promise ? 'promise' : item.png; } } };
    const result = await new Function('navigator', 'ClipboardItem', 'showPicture', code + 'return copyPicture;')(
      nav, class { constructor(d) { this.png = d['image/png']; } }, () => { got = 'shown'; })(Promise.resolve('png'), 'x');
    assert.equal(got, given, userAgent);
    assert.equal(result, given === 'shown' ? 'shown' : 'copied');
  }
});

test('shown covers are plain images; the Discord picture loads its own CORS copy', () => {
  // a crossorigin <img> breaks when the browser already holds the cover without CORS headers (e.g. from the Plan)
  assert.doesNotMatch(js, /<img src="\$\{esc\(cover\)\}"[^>]*crossorigin/);
  assert.match(js, /img\.crossOrigin = 'anonymous'[\s\S]{0,400}'cors'/);
});

// the cover and year helpers with common.js' own title matching
const common=readFileSync(new URL('../common.js',import.meta.url),'utf8');
const cut=(text,from,to)=>text.slice(text.indexOf(from),text.indexOf(to,text.indexOf(from)));
const matching=cut(common,'const normalized = new Map();','const RETRY_WAITS');
const helpers=cut(js,'const keyOf =','const titleOf')+cut(js,'function seasonInfo(','function seasonalAniMedia(')+cut(js,'const watchedShow =','function mergeSeasonalShows(');
const coverCode=cut(js,'const COVERS_KEEP_MS','function shownShows(');
const setup=({streams=null,catalog={},anilist,kept=null})=>{
  const covers=new Map(),saved={};
  const picks=(plan,person)=>new Map(plan.shows.filter(s=>!s.hidden&&/^ja$/i.test(s.votes?.[person]||'')).map(s=>[s,{}]));
  const run=new Function('streams','covers','anilist','fetch','load','save','draw','tabSeason','picks',
    'let dragged=null,sheet=null;const aniOwnKeys=new Set();'+matching+helpers+coverCode+'\nreturn {loadCovers,yearPlan,ownKeys:(plan,person)=>{sheet=plan;return ownKeys(person);}};')(
    streams,covers,anilist||(async()=>{throw Error('down');}),async()=>({ok:true,json:async()=>catalog}),()=>kept,(k,v)=>{saved[k]=v;},()=>{},t=>t.name,picks);
  return {...run,covers,saved};
};
const HERBST={name:'Herbst 2026',gid:'1'},WINTER={name:'Winter 2026',gid:'2'};

test('covers for more than 50 known shows: AniList is asked in pages of 50, so none is left without a cover', async () => {
  const shows = Array.from({ length: 60 }, (_, i) => ({ romaji: `Show number ${i} x` })), asked = [];
  const streams = { status: Object.fromEntries(shows.map((s, i) => [String(1000 + i), { titles: [s.romaji] }])) };
  const { loadCovers, covers } = setup({ streams, anilist: async (query, { ids }) => {
    asked.push(ids.length); return { Page: { media: ids.slice(0, 50).map(id => ({ id, coverImage: { medium: 'c' + id } })) } }; } });
  await loadCovers([{ tab: HERBST, shows }]);
  assert.deepEqual(asked, [50, 10]);
  assert.equal(shows.filter(s => covers.get(s.romaji)).length, 60);
});

test('AniList down: covers come from seasons.json and from what this browser kept', async () => {
  const catalog = { seasons: { 'fall-2026': [{ romaji: 'Alpha Quest', english: '', cover: 'https://x/a' }, { romaji: 'Long Title Two: The Subtitle', cover: 'https://x/b' }] } };
  const kept = { time: Date.now(), covers: { Gamma: 'https://x/g' } };
  const all = [{ romaji: 'Alpha Quest' }, { romaji: 'Long Title Two' }, { romaji: 'Gamma' }];
  const ok = setup({ catalog, kept });
  await ok.loadCovers([{ tab: HERBST, shows: all }]); // nothing open: AniList isn't asked, so nothing fails
  assert.deepEqual([...ok.covers.values()], ['https://x/a', 'https://x/b', 'https://x/g']);
  const partly = setup({ catalog });
  await assert.rejects(partly.loadCovers([{ tab: HERBST, shows: all }]));
  assert.equal(partly.covers.get('Alpha Quest'), 'https://x/a');
  // a title that only starts the same is another season of the show
  const other = setup({ catalog });
  await assert.rejects(other.loadCovers([{ tab: WINTER, shows: [{ romaji: 'Long Title Two' }] }]));
  assert.equal(other.covers.has('Long Title Two'), false);
});

test('a past season: its public list first, only the rest by title, and the found covers are kept', async () => {
  const shows = Array.from({ length: 8 }, (_, i) => ({ romaji: `Old show ${i} x` })), asked = [];
  const { loadCovers, covers, saved } = setup({ anilist: async (query, v) => {
    asked.push(v.season ? [v.season, v.year, v.page].join() : Object.values(v).join());
    return v.season ? { Page: { pageInfo: { hasNextPage: false }, media: shows.slice(0, 7).map(s => ({ title: { romaji: s.romaji }, coverImage: { medium: 'https://x/' + s.romaji } })) } }
      : { s0: { media: [{ coverImage: { medium: 'https://x/search' } }] } }; } });
  await loadCovers([{ tab: WINTER, shows }]);
  assert.deepEqual(asked, ['WINTER,2026,1', 'Old show 7 x']);
  assert.equal(covers.get('Old show 7 x'), 'https://x/search');
  assert.equal(Object.keys(saved.tierCovers.covers).length, 8);
});

test('whole year: a show in two seasons is one tile, and picks count from either season', () => {
  const { yearPlan, ownKeys } = setup({});
  const winter = { people: ['Rei', 'Sophie'], shows: [{ romaji: 'Two Cour', english: 'Two Cour EN', votes: { Rei: 'Nein' } }, { romaji: 'Hidden', hidden: true, votes: { Rei: 'Nein' } }] };
  const spring = { people: ['Rei', 'Terra'], shows: [{ romaji: 'two cour!', english: '', votes: { Rei: 'Ja' } }, { romaji: 'Solo', hidden: true, votes: { Terra: 'Allein' } }] };
  const year = yearPlan([winter, spring]);
  assert.deepEqual(year.shows.map(s => s.rankKey), ['Two Cour', 'Solo']);
  assert.deepEqual(year.people, ['Rei', 'Terra', 'Sophie']);
  assert.deepEqual([...ownKeys(year, 'Rei')], ['Two Cour']);
  assert.deepEqual([...ownKeys(year, 'Terra')], ['Solo']);
  assert.equal(winter.shows[0].rankKey, undefined, 'the cached plans stay untouched');
});
