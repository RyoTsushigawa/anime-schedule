import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const commonSource = fs.readFileSync(new URL('../common.js', import.meta.url), 'utf8');
const appSource = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');

function makeStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: i => [...map.keys()][i] ?? null,
    getItem: k => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

function loadCommon(fetchImpl) {
  const localStorage = makeStorage();
  const sessionStorage = makeStorage();
  const ctx = {
    console,
    Date,
    URL,
    URLSearchParams,
    Map,
    Set,
    Promise,
    AbortSignal,
    localStorage,
    sessionStorage,
    location: { search: '' },
    document: { getElementById: () => null, querySelector: () => null },
    navigator: { onLine: true },
    dispatchEvent: () => {},
    CustomEvent: class CustomEvent { constructor(t) { this.type = t; } },
    fetch: fetchImpl,
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${commonSource}\nthis.__exports = { planCacheMs, tabsCacheMs, cachedPlanInfo, invalidatePlanCache, guckplanTabs, allPlanTabs, savedCovers, loadPlan, quietCheckPlan, headerColors, seasonStartOf, tabFor };`,
    ctx
  );
  return { ...ctx.__exports, localStorage, sessionStorage };
}

test('planCacheMs adapts to early season, settled mid/late season, and finished past seasons', () => {
  const { planCacheMs } = loadCommon(async () => { throw new Error('unexpected fetch'); });
  const fall2026 = { name: 'Guckplan Herbst 2026', gid: '488548700', start: new Date(2026, 9, 1).getTime() };

  // Before season starts and week 1–3: short 15 min cache
  assert.equal(planCacheMs(fall2026, new Date(2026, 8, 25).getTime()), 15 * 60000);
  assert.equal(planCacheMs(fall2026, new Date(2026, 9, 15).getTime()), 15 * 60000);

  // Mid/late season (after 3-episode rule, day 24–110): 4 hour cache
  assert.equal(planCacheMs(fall2026, new Date(2026, 9, 26).getTime()), 4 * 3600000);
  assert.equal(planCacheMs(fall2026, new Date(2026, 11, 10).getTime()), 4 * 3600000);

  // Finished past season (>110 days after start): 7 day cache
  assert.equal(planCacheMs(fall2026, new Date(2027, 1, 1).getTime()), 7 * 86400000);
});

test('tabsCacheMs uses 1h near season transitions and 12h mid-season', () => {
  const { tabsCacheMs } = loadCommon(async () => { throw new Error('unexpected fetch'); });
  // Mid-November (middle of fall season): 12h
  assert.equal(tabsCacheMs(new Date(2026, 10, 15).getTime()), 12 * 3600000);
  // Late September (2 weeks before Oct 1 fall season): 1h
  assert.equal(tabsCacheMs(new Date(2026, 8, 20).getTime()), 3600000);
  // Early October (1 week after Oct 1): 1h
  assert.equal(tabsCacheMs(new Date(2026, 9, 7).getTime()), 3600000);
});

test('loadPlan caches full results, serves lightweight callers with 0 fetches, upgrades lightweight caches, and invalidates cleanly', async () => {
  const calls = [];
  const csvMain = 'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,Ryo,Rei\nAlpha,Alpha EN,C,Mo,20:00,Ja,Ja\n';
  const csvCatalog = 'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit\nAlpha,Alpha EN,C,Mo,\nBeta,Beta EN,N,Di,\n';
  const fetchMock = async url => {
    const s = String(url);
    calls.push(s);
    if (s.includes('config.json')) return { ok: true, json: async () => ({ sheetsKey: 'test-key' }) };
    if (s.includes('gid=100')) return { ok: true, text: async () => csvMain };
    if (s.includes('gid=101')) return { ok: true, text: async () => csvCatalog };
    if (s.includes('rowMetadata')) return { ok: true, json: async () => ({ sheets: [{ data: [{ rowMetadata: [], columnMetadata: [] }] }] }) };
    if (s.includes('backgroundColor')) {
      return {
        ok: true,
        json: async () => ({
          sheets: [{
            data: [{
              rowData: [{
                values: [
                  { formattedValue: 'Anime Titel' },
                  { formattedValue: 'Ryo', effectiveFormat: { backgroundColor: { red: 0.2, green: 0.4, blue: 0.8 } } },
                ],
              }],
            }],
          }],
        }),
      };
    }
    throw new Error('unexpected url: ' + s);
  };

  const { loadPlan, cachedPlanInfo, invalidatePlanCache } = loadCommon(fetchMock);
  const tab = { name: 'Guckplan Herbst 2026', gid: '100', catalogGid: '101', start: Date.now() - 40 * 86400000 };

  // 1) Lightweight call (e.g. Awards) fetches CSV + hiddenRows only (no catalog, no colors)
  const light = await loadPlan(tab, false, { skipCatalog: true, skipColors: true });
  assert.equal(light.shows.length, 1);
  assert.equal(light.catalog.length, 0);
  assert.equal(Object.keys(light.colors).length, 0);
  const afterLight = calls.length;

  // 2) Second lightweight call hits cache with zero extra requests
  const light2 = await loadPlan(tab, false, { skipCatalog: true, skipColors: true });
  assert.equal(calls.length, afterLight);
  assert.equal(light2.shows[0].romaji, 'Alpha');

  // 3) Full call (e.g. main schedule) sees missing catalog/colors and upgrades the cache
  assert.equal(cachedPlanInfo(tab, false, {}), null);
  const full = await loadPlan(tab, false, {});
  assert.equal(full.catalog.length, 2);
  assert.equal(full.colors.Ryo, '#3366cc');
  const afterFull = calls.length;

  // 4) Subsequent full AND lightweight calls both hit cache with 0 network requests
  assert.ok(cachedPlanInfo(tab, false, {}));
  await loadPlan(tab, false, {});
  await loadPlan(tab, false, { skipCatalog: true, skipColors: true });
  assert.equal(calls.length, afterFull);

  // 5) Fresh bypass fetches live CSV + hiddenRows, while still reusing cached colors/catalog unless fresh
  // With fresh:true, all sub-caches are also refreshed
  await loadPlan(tab, false, { fresh: true });
  assert.ok(calls.length > afterFull);

  // 6) invalidatePlanCache clears the cache so next call fetches again
  const beforeInv = calls.length;
  invalidatePlanCache('100');
  assert.equal(cachedPlanInfo(tab, false, {}), null);
  await loadPlan(tab, false, { skipCatalog: true, skipColors: true });
  assert.ok(calls.length > beforeInv);
});

test('guckplanTabs caches tab list in localStorage and bypasses on fresh:true', async () => {
  let fetches = 0;
  const html = '{name: "Guckplan Herbst 2026", pageUrl: "https://example/gid=488548700"} {name: "Herbst 2026", pageUrl: "https://example/gid=999"}';
  const { guckplanTabs } = loadCommon(async url => {
    if (String(url).includes('backup/sheet')) return { ok: true, json: async () => ({ tabs: [] }) };
    fetches++;
    return { ok: true, text: async () => html };
  });

  const first = await guckplanTabs();
  assert.equal(fetches, 1);
  assert.equal(first.length, 1);
  assert.equal(first[0].catalogGid, '999');

  // Calling again does not hit network
  const second = await guckplanTabs();
  assert.equal(fetches, 1);
  assert.equal(second[0].gid, '488548700');

  // Calling with fresh:true refetches
  await guckplanTabs({ fresh: true });
  assert.equal(fetches, 2);
});

// The clock stands on 5 January 2027: Winter runs, the autumn tab was hidden in the Sheet, its Awards are still open
const januaryTabs = async (html, saved) => {
  const { guckplanTabs, localStorage } = loadCommon(async url => String(url).includes('backup/sheet')
    ? saved ? { ok: true, json: async () => ({ tabs: saved }) } : { ok: false, status: 404 }
    : { ok: true, text: async () => html });
  const now = Date.now;
  Date.now = () => new Date(2027, 0, 5).getTime();
  try { return { tabs: [...await guckplanTabs()], kept: !!localStorage.getItem('guckplanTabs:v1:1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ') }; }
  finally { Date.now = now; }
};
test('guckplanTabs keeps an autumn tab hidden after its season, but no older, unstarted or replaced one', async () => {
  const html = '{name: "Guckplan Winter 2027", pageUrl: "https://example/gid=5"}';
  const saved = [
    { name: 'Guckplan Summer 2026', gid: '1' }, { name: 'Guckplan Herbst 2026', gid: '2' }, { name: 'Herbst 2026', gid: '3' },
    { name: 'Winter 2027', gid: '4' }, { name: 'Guckplan Winter 2027 alt', gid: '6' }, { name: 'Guckplan Frühling 2027', gid: '7' },
  ];
  const { tabs, kept } = await januaryTabs(html, saved);
  assert.deepEqual(tabs.map(t => [t.name, t.gid, t.catalogGid]), [['Guckplan Winter 2027', '5', '4'], ['Guckplan Herbst 2026', '2', '3']]);
  assert.ok(kept);
  const without = await januaryTabs(html, null);
  assert.deepEqual(without.tabs.map(t => t.gid), ['5']);
  assert.equal(without.kept, false, 'a list without the copy is not kept for hours');
});

test('a tab with an umlaut, as Google escapes it, is found', async () => {
  const { tabs } = await januaryTabs('{name: "Guckplan Fr\\u00fchling 2027", pageUrl: "https://example/gid=8"} {name: "Fr\\u00fchling 2027", pageUrl: "https://example/gid=9"}', []);
  assert.deepEqual(tabs.map(t => [t.name, t.catalogGid]), [['Guckplan Frühling 2027', '9']]);
});

test('savedCovers reads AniList ids from the season lists', async () => {
  const list = [{ romaji: 'A', english: '', cover: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/small/bx123-x.jpg' }, { romaji: 'B', cover: 'https://u.livechart.me/anime/1/x.webp/small.jpg' }, { romaji: 'C' }];
  const { savedCovers } = loadCommon(async () => ({ ok: true, json: async () => ({ seasons: { 'fall-2026': list } }) }));
  assert.deepEqual(JSON.parse(JSON.stringify((await savedCovers()).map(c => [c.id, ...c.names]))), [['123', 'A']]);
});

test('allPlanTabs adds the seasons whose tab is hidden in the Sheet, and Winter 2026', async () => {
  const visible = [{ name: 'Guckplan Herbst 2026', gid: '488548700', start: new Date(2026, 9, 1).getTime() }];
  const saved = [
    { name: 'Guckplan Spring 2026', gid: '1397095018', hidden: true },
    { name: 'Guckplan Summer 2026', gid: '1308590072', hidden: true },
    { name: 'Guckplan Herbst 2026', gid: '488548700', hidden: false },
    { name: 'Kopie von Guckplan Summer 2026', gid: '1835786202', hidden: true },
  ];
  const names = async fetchImpl => [...(await loadCommon(fetchImpl).allPlanTabs(visible))].map(t => t.name);
  assert.deepEqual(await names(async () => ({ ok: true, json: async () => ({ tabs: saved }) })), [
    'Guckplan Herbst 2026', 'Guckplan Summer 2026', 'Guckplan Spring 2026', 'Aniplan Winter 2026',
  ]);
  // without the morning's copy: what Google lists, and Winter 2026
  assert.deepEqual(await names(async () => { throw new Error('offline'); }), ['Guckplan Herbst 2026', 'Aniplan Winter 2026']);
});

test('weekCacheMs stretches past weeks to 7d, mid/late season weeks to 3h, and keeps early season at 30m', () => {
  const startIdx = appSource.indexOf('const WEEK_CACHE_MS');
  const endIdx = appSource.indexOf('const fallbackWeeks');
  assert.ok(startIdx >= 0 && endIdx > startIdx, 'weekCacheMs snippet should exist in app.js');
  const snippet = appSource.slice(startIdx, endIdx);
  const fallTab = { name: 'Guckplan Herbst 2026', gid: '488548700', start: new Date(2026, 9, 1).getTime() };
  const fn = new Function('tabs', 'tabFor', 'seasonStartOf', `${snippet}; return { WEEK_CACHE_MS, WEEK_KEEP_MS, weekCacheMs };`);
  const { WEEK_CACHE_MS, WEEK_KEEP_MS, weekCacheMs } = fn([fallTab], () => fallTab, t => t.start);

  // Past week (ended >24h ago): 7 days
  assert.equal(weekCacheMs(new Date(2026, 9, 5), new Date(2026, 9, 20).getTime()), WEEK_KEEP_MS);
  // Early season current week (Oct 12, day 11): 30 min
  assert.equal(weekCacheMs(new Date(2026, 9, 12), new Date(2026, 9, 14).getTime()), WEEK_CACHE_MS);
  // Mid/late season current week (Nov 9, day 39): 3 hours
  assert.equal(weekCacheMs(new Date(2026, 10, 9), new Date(2026, 10, 11).getTime()), 3 * 3600000);
});

test('quietCheckPlan skips recent/past tabs, checks CSV only when unchanged, and syncs manual Sheet edits automatically', async () => {
  let csv = 'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,Ryo,Rei\nAlpha,Alpha EN,C,Mo,20:00,Ja,Ja\n';
  const calls = [];
  const fetchMock = async url => {
    const s = String(url);
    calls.push(s);
    if (s.includes('config.json')) return { ok: true, json: async () => ({ sheetsKey: 'test-key' }) };
    if (s.includes('gid=200')) return { ok: true, text: async () => csv };
    if (s.includes('gid=201')) return { ok: true, text: async () => 'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit\nAlpha,Alpha EN,C,Mo,\n' };
    if (s.includes('rowMetadata')) return { ok: true, json: async () => ({ sheets: [{ data: [{ rowMetadata: [], columnMetadata: [] }] }] }) };
    if (s.includes('backgroundColor')) {
      return { ok: true, json: async () => ({ sheets: [{ data: [{ rowData: [{ values: [{ formattedValue: 'Anime Titel' }, { formattedValue: 'Ryo', effectiveFormat: { backgroundColor: { red: 0.1, green: 0.5, blue: 0.9 } } }] }] }] }] }) };
    }
    throw new Error('unexpected url: ' + s);
  };

  const { loadPlan, quietCheckPlan } = loadCommon(fetchMock);
  const activeTab = { name: 'Guckplan Herbst 2026', gid: '200', catalogGid: '201', start: Date.now() - 40 * 86400000 };
  const pastTab = { name: 'Guckplan Winter 2025', gid: '200', start: Date.now() - 300 * 86400000 };

  await loadPlan(activeTab, false, {});
  const afterInitial = calls.length;

  // 1) Checked <2 min ago: skips network completely
  const tooSoon = await quietCheckPlan(activeTab, { now: Date.now() + 30 * 1000 });
  assert.equal(tooSoon.checked, false);
  assert.equal(calls.length, afterInitial);

  // 2) Finished past season: skips network even hours later
  const pastRes = await quietCheckPlan(pastTab, { now: Date.now() + 3600000 });
  assert.equal(pastRes.checked, false);
  assert.equal(calls.length, afterInitial);

  // 3) After 5 min with NO Sheet change: fetches ONLY 1 CSV (0 Sheets API calls), returns plan:null
  const unchanged = await quietCheckPlan(activeTab, { now: Date.now() + 5 * 60000 });
  assert.equal(unchanged.checked, true);
  assert.equal(unchanged.plan, null);
  assert.equal(calls.length, afterInitial + 1);
  assert.match(calls.at(-1), /export\?format=csv&gid=200/);

  // 4) Manual edit directly in Google Sheets (time moved 20:00 -> 21:00): detected & rebuilt reusing cached colors/catalog!
  csv = 'Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,Ryo,Rei\nAlpha,Alpha EN,C,Mo,21:00,Ja,Ja\n';
  const beforeEditCheck = calls.length;
  const updated = await quietCheckPlan(activeTab, { now: Date.now() + 5 * 60000 });
  assert.equal(updated.checked, true);
  assert.equal(updated.plan?.shows[0]?.time, '21:00');
  assert.equal(updated.plan?.colors?.Ryo, '#1a80e6');
  // Should only have fetched CSV + hiddenRows (reusing cached catalog & headerColors!)
  const newCalls = calls.slice(beforeEditCheck);
  assert.equal(newCalls.length, 2);
  assert.ok(newCalls.some(u => u.includes('export?format=csv&gid=200')));
  assert.ok(newCalls.some(u => u.includes('rowMetadata')));
});
