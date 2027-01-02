const API = 'https://graphql.anilist.co';
const SHEET =
  'https://docs.google.com/spreadsheets/d/' +
  ((new URLSearchParams(location.search).get('sheet') || '').match(/^[\w-]{20,}$/)?.[0] ||
    '1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ');
const FALLBACK_TAB = { name: 'Guckplan Herbst 2026', gid: '488548700' };
const SEASON_MONTH = {
  winter: 0,
  frühling: 3,
  fruehling: 3,
  frühjahr: 3,
  sommer: 6,
  herbst: 9,
  spring: 3,
  summer: 6,
  fall: 9,
  autumn: 9
};
// Guckplan tabs are named in German or English ("Guckplan Summer 2026"); the season everywhere else (Börse, Awards,
// Club, Wrapped) is the German name. The tab's own name stays for the Sheets API.
const SEASON_GERMAN = {
  winter: 'Winter',
  frühling: 'Frühling',
  fruehling: 'Frühling',
  frühjahr: 'Frühling',
  spring: 'Frühling',
  sommer: 'Sommer',
  summer: 'Sommer',
  herbst: 'Herbst',
  fall: 'Herbst',
  autumn: 'Herbst'
};
function tabSeason(tab) {
  const name = String(tab?.name || '')
      .replace(/^(?:Guckplan|Aniplan)\s+/i, '')
      .trim(),
    m = name.match(/^(\S+)\s+(\d{4})\b/);
  return m && SEASON_GERMAN[m[1].toLowerCase()] ? SEASON_GERMAN[m[1].toLowerCase()] + ' ' + m[2] : name;
}
const DEFAULT_PERSON = 'MaRyo';
// the Sheet's tab list (names and gids): one request shared by everything that asks within a minute
let sheetIndexCache = null;
function sheetIndex() {
  if (!sheetIndexCache || Date.now() - sheetIndexCache.at > 60000)
    sheetIndexCache = {
      at: Date.now(),
      text: fetch(SHEET + '/htmlview', { cache: 'no-cache' })
        .then(r => {
          if (!r.ok) throw new Error('Google Sheet antwortet ' + r.status);
          return r.text();
        })
        .catch(e => {
          sheetIndexCache = null;
          throw e;
        })
    };
  return sheetIndexCache.text;
}
const $ = id => document.getElementById(id);
function parseCsv(text) {
  const rows = [[]];
  let field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      rows[rows.length - 1].push(field);
      field = '';
    } else if (c === '\n') {
      rows[rows.length - 1].push(field.replace(/\r$/, ''));
      field = '';
      rows.push([]);
    } else field += c;
  }
  rows[rows.length - 1].push(field);
  return rows;
}
function savedOrFresh(key, download, onChange, onFresh = () => {}) {
  let saved = null;
  try {
    saved = localStorage.getItem(key);
  } catch {}
  const fresh = download().then(value => {
    const json = JSON.stringify(value);
    try {
      localStorage.setItem(key, json);
    } catch {}
    if (saved) onFresh(null);
    if (saved && json !== saved) onChange(value);
    return value;
  });
  if (!saved) return fresh;
  fresh.catch(e => {
    console.warn(`${key}: kept the saved copy,`, e);
    onFresh(e);
  });
  return Promise.resolve(JSON.parse(saved));
}
const PLAN_CACHE_EARLY_MS = 15 * 60000;
const PLAN_CACHE_SETTLED_MS = 4 * 3600000;
const PLAN_CACHE_PAST_MS = 7 * 86400000;
const PLAN_SUB_ACTIVE_MS = 24 * 3600000;
const PLAN_SUB_EARLY_CATALOG_MS = 6 * 3600000;
const PLAN_SUB_PAST_MS = 30 * 86400000;
const TABS_CACHE_TRANSITION_MS = 3600000;
const TABS_CACHE_SETTLED_MS = 12 * 3600000;
const QUIET_CHECK_MIN_MS = 2 * 60000;
const planMemCache = new Map();
const quietCheckInFlight = new Map();
function textSig(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${text.length}:${(h >>> 0).toString(36)}`;
}
function cacheRead(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {}
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null');
  } catch {}
  return null;
}
function cacheWrite(key, value) {
  const json = JSON.stringify(value);
  try {
    localStorage.setItem(key, json);
    return;
  } catch {}
  try {
    sessionStorage.setItem(key, json);
  } catch {}
}
function seasonStartOf(tab) {
  if (Number.isFinite(tab?.start)) return tab.start;
  const m = String(tab?.name || '').match(/^Guckplan\s+(\S+)\s+(\d{4})/i);
  const month = m && SEASON_MONTH[m[1].toLowerCase()];
  return month !== undefined && month !== null ? new Date(Number(m[2]), month, 1).getTime() : null;
}
function planCacheMs(tab, now = Date.now()) {
  const start = seasonStartOf(tab);
  if (!Number.isFinite(start)) return PLAN_CACHE_EARLY_MS;
  const daysIn = (now - start) / 86400000;
  // Past season (finished + grace window): rarely changes
  if (daysIn > 110) return PLAN_CACHE_PAST_MS;
  // Mid/late season (after the 3-episode rule): slots and picks are mostly settled
  if (daysIn >= 24) return PLAN_CACHE_SETTLED_MS;
  // Early season or upcoming next season: votes and slots still move often
  return PLAN_CACHE_EARLY_MS;
}
function tabsCacheMs(now = Date.now()) {
  const d = new Date(now),
    year = d.getFullYear();
  const starts = [0, 3, 6, 9].flatMap(m => [
    new Date(year - 1, m, 1).getTime(),
    new Date(year, m, 1).getTime(),
    new Date(year + 1, m, 1).getTime()
  ]);
  const nearBoundary = starts.some(s => now >= s - 21 * 86400000 && now <= s + 14 * 86400000);
  return nearBoundary ? TABS_CACHE_TRANSITION_MS : TABS_CACHE_SETTLED_MS;
}
function planCacheKey(tab) {
  return `planCache:v1:${SHEET_ID}:${tab?.gid || ''}`;
}
function cachedPlanInfo(tab, requireHiddenMetadata = false, options = {}, now = Date.now()) {
  if (!tab?.gid || options.fresh) return null;
  const entry = cacheRead(planCacheKey(tab));
  if (!entry || !entry.plan || !Number.isFinite(entry.at)) return null;
  if (now - entry.at >= planCacheMs(tab, now)) return null;
  if (requireHiddenMetadata && !entry.hasHidden) return null;
  if (!options.skipCatalog && tab.catalogGid && !entry.hasCatalog) return null;
  if (!options.skipColors && !entry.hasColors) return null;
  return entry;
}
function invalidatePlanCache(gid = null) {
  if (gid == null) {
    planMemCache.clear();
    quietCheckInFlight.clear();
    sheetIndexCache = null;
    try {
      localStorage.removeItem('guckplanTabs:v2:' + SHEET_ID);
    } catch {}
    try {
      sessionStorage.removeItem('guckplanTabs:' + SHEET_ID);
    } catch {}
  } else {
    for (const k of [...planMemCache.keys()]) if (k.startsWith(gid + ':')) planMemCache.delete(k);
    quietCheckInFlight.delete(String(gid));
  }
  const prefixes =
    gid == null
      ? [`planCache:v1:${SHEET_ID}:`, `planColors:v1:${SHEET_ID}:`, `planCatalog:v1:${SHEET_ID}:`]
      : [`planCache:v1:${SHEET_ID}:${gid}`];
  for (const store of [() => localStorage, () => sessionStorage]) {
    try {
      const s = store();
      for (let i = s.length - 1; i >= 0; i--) {
        const k = s.key(i);
        if (k && prefixes.some(p => (gid == null ? k.startsWith(p) : k === p))) s.removeItem(k);
      }
    } catch {}
  }
}
// every tab of the Sheet (name as the tab list writes it → gid); the morning's copy when Google does not answer
async function sheetTabs() {
  try {
    const html = await sheetIndex();
    // Google writes umlauts in there as \u00fc ("Guckplan Fr\u00fchling 2027")
    const all = new Map(
      [...html.matchAll(/\{name: "((?:[^"\\]|\\.)*)", pageUrl: "[^"]*gid=(\d+)/g)].map(([, name, gid]) => [
        JSON.parse(`"${name}"`).trim(),
        gid
      ])
    );
    return { all, fromBackup: false };
  } catch (e) {
    const index = await sheetBackup().catch(() => null);
    if (!index?.tabs?.length) throw e;
    // like Google's list: without the hidden tabs
    return {
      all: new Map(index.tabs.filter(t => !t.hidden).map(t => [t.name.trim(), String(t.gid)])),
      fromBackup: true
    };
  }
}
// one tab as CSV, from the morning's copy when Google does not answer
async function sheetCsvOrBackup(gid) {
  try {
    return await sheetCsv(gid);
  } catch (e) {
    const entry = await backupTab({ gid });
    if (!entry) throw e;
    const res = await fetch('backup/sheet/' + encodeURIComponent(entry.file), { cache: 'no-cache' });
    if (!res.ok) throw e;
    return res.text();
  }
}
// every: the tabs to look for the season lists in, when it knows more than all
function planTabsOf(all, every = all) {
  const tabs = [];
  for (const [name, gid] of all) {
    // Winter 2026 was still called "Aniplan"
    const m = name.match(/^(?:Guckplan|Aniplan(?=\s+Winter\s+2026$))\s+(\S+)\s+(\d{4})/i);
    const month = m && SEASON_MONTH[m[1].toLowerCase()];
    if (month === undefined || month === null) continue;
    const list = name.replace(/^(?:Guckplan|Aniplan)\s+/i, ''),
      catalogGid = all.get(list) || every.get(list);
    tabs.push({ name, gid, start: new Date(Number(m[2]), month, 1).getTime(), ...(catalogGid && { catalogGid }) });
  }
  return tabs;
}
// all tabs in the morning's copy, the hidden ones too; null when it can't be read
const savedTabs = () =>
  sheetBackup().then(
    index => new Map((index?.tabs || []).map(t => [t.name.trim(), String(t.gid)])),
    () => null
  );
// Every season's Guckplan. Google's tab list leaves out tabs someone hid in the Sheet, usually once a season is over;
// the morning's copy knows them and their content loads like any other tab's, so no old season has to stay visible.
// A hidden one that hasn't started yet stays out.
async function guckplanTabs(options = {}) {
  const cacheKey = 'guckplanTabs:v2:' + SHEET_ID;
  if (!options.fresh && !sheetIndexCache) {
    const saved = cacheRead(cacheKey);
    if (
      saved &&
      Number.isFinite(saved.at) &&
      Date.now() - saved.at < tabsCacheMs() &&
      Array.isArray(saved.tabs) &&
      saved.tabs.length
    )
      return saved.tabs;
  }
  if (options.fresh) sheetIndexCache = null;
  const { all, fromBackup } = await sheetTabs();
  const saved = await savedTabs();
  const tabs = planTabsOf(all, saved || all);
  for (const t of planTabsOf(saved || new Map()))
    if (t.start <= Date.now() && !tabs.some(o => o.start === t.start)) tabs.push(t);
  tabs.sort((a, b) => b.start - a.start);
  if (tabs.length && !fromBackup && saved) cacheWrite(cacheKey, { at: Date.now(), tabs });
  return tabs;
}
// season picker options: the tabs, then "Jahr 2026" with its seasons in yearTabs
function withYears(tabs, requestedSeason) {
  const byYear = new Map();
  for (const tab of tabs) {
    const m = tab.name.match(/\b(20\d{2})\b/);
    if (m) (byYear.get(m[1]) || (byYear.set(m[1], []), byYear.get(m[1]))).push(tab);
  }
  const out = [...tabs];
  const years = [...byYear.entries()].sort((a, b) => Number(b[0]) - Number(a[0]));
  for (const [year, list] of years) {
    if (list.length >= 2 || requestedSeason === 'Jahr ' + year) {
      out.push({ gid: 'year:' + year, name: 'Jahr ' + year, yearTabs: list });
    }
  }
  return out;
}
// the copy of the Sheet the morning job saves (tools/sheet-backup.mjs): hidden rows 1-based, columns 1-based
let sheetBackupIndex = null;
const sheetBackup = () =>
  (sheetBackupIndex ??= fetch('backup/sheet/index.json', { cache: 'no-cache' })
    .then(r => {
      if (!r.ok) throw new Error('Sicherung antwortet ' + r.status);
      return r.json();
    })
    .catch(e => {
      sheetBackupIndex = null;
      throw e;
    }));
const backupSeenKey = tab => 'sheetBackupSeen:' + tab?.gid;
const showWhen = s => [norm(s.romaji), s.tag + ' ' + s.time];
// shows added or moved in the Sheet since the backup was on screen; asked once, then forgotten
function sinceBackup(tab, plan) {
  let seen;
  try {
    seen = JSON.parse(localStorage.getItem(backupSeenKey(tab)) || 'null');
    localStorage.removeItem(backupSeenKey(tab));
  } catch {}
  if (!Array.isArray(seen)) return null;
  const before = new Map(seen);
  let added = 0,
    changed = 0;
  for (const [title, when] of plan.shows.map(showWhen)) {
    if (!before.has(title)) added++;
    else if (before.get(title) !== when) changed++;
  }
  return added || changed ? { added, changed } : null;
}
const backupTab = async tab =>
  (await sheetBackup().catch(() => null))?.tabs?.find(t => String(t.gid) === String(tab?.gid)) || null;
async function backupPlanSource(tab) {
  const entry = await backupTab(tab);
  if (!entry) throw new Error('keine Sicherung für ' + tab?.name);
  const res = await fetch('backup/sheet/' + encodeURIComponent(entry.file), { cache: 'no-cache' });
  if (!res.ok) throw new Error('Sicherung antwortet ' + res.status);
  return {
    csvText: await res.text(),
    at: await backupTime(),
    hidden: { rows: new Set(entry.hiddenRows || []), cols: new Set((entry.hiddenColumns || []).map(c => c - 1)) },
    colors: entry.colors || {}
  };
}
// when the copy was saved: Pages' Last-Modified is the last deploy, so ask GitHub once (only while Google is down)
let backupTimePromise = null;
const backupTime = () =>
  (backupTimePromise ??= fetch(
    'https://api.github.com/repos/RyoTsushigawa/anime-schedule/commits?path=backup/sheet&per_page=1'
  )
    .then(r => (r.ok ? r.json() : []))
    .then(list => Date.parse(list?.[0]?.commit?.committer?.date) || 0)
    .catch(() => 0));
// Season pickers on the tool pages (Awards, Börse, Season Club, Wrapped, Tier-Liste): the season last
// chosen on any of them comes back for 12 hours, by name; a ?season= link still wins
const SEASON_PICK_MS = 12 * 3600 * 1000;
function pickSeason(select, now = Date.now()) {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('seasonPick'));
  } catch {}
  const hit = saved && now - saved.at < SEASON_PICK_MS && [...select.options].find(o => o.textContent === saved.name);
  if (hit && !new URLSearchParams(location.search).has('season')) select.value = hit.value;
  if (select.dataset.pickSeason) return;
  select.dataset.pickSeason = '1';
  select.addEventListener('change', () => {
    try {
      localStorage.setItem(
        'seasonPick',
        JSON.stringify({ name: select.selectedOptions[0]?.textContent || '', at: Date.now() })
      );
    } catch {}
  });
}
// Covers from the site's own season lists (a weekly job), for when AniList doesn't answer: [{ id, names, cover }],
// the cover as AniList's "medium" picture
async function savedCovers() {
  const lists = await fetch('seasons.json')
    .then(r => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return Object.values(lists.seasons || {})
    .flat()
    .flatMap(e => {
      const id = e.cover?.match(/^https:\/\/s4\.anilist\.co\/.*\/small\/[a-z]*(\d+)/)?.[1];
      return id ? [{ id, names: [e.romaji, e.english].filter(Boolean), cover: e.cover }] : [];
    });
}
function tabFor(tabs, date) {
  return tabs.find(t => t.start <= date) || tabs[tabs.length - 1] || FALLBACK_TAB;
}
// a season's Awards stay open for a week after the next one starts (awardClosesAt in the votes helper); until then
// Awards, Tier-Liste and Wrapped open on it and the Plan still points there
const AFTER_SEASON_MS = 7 * 86400000;
const closingTab = (tabs, now = Date.now()) => tabFor(tabs, now - AFTER_SEASON_MS);
function activeTabs(tabs, date) {
  const tab = tabFor(tabs, date);
  const i = tabs.indexOf(tab);
  // the season before counts for shows running on, until about two months after its end
  const before = tabs[i + 1]?.start < date - 150 * 86400000 ? null : tabs[i + 1];
  return i < 0 ? [tab] : [tab, tabs[i - 1], before].filter(Boolean);
}
async function cachedCatalog(tab, options = {}) {
  if (!tab?.catalogGid) return null;
  const key = `planCatalog:v1:${SHEET_ID}:${tab.catalogGid}`;
  const start = seasonStartOf(tab),
    daysIn = Number.isFinite(start) ? (Date.now() - start) / 86400000 : 0;
  const ttl = daysIn > 110 ? PLAN_SUB_PAST_MS : daysIn >= 24 ? PLAN_SUB_ACTIVE_MS : PLAN_SUB_EARLY_CATALOG_MS;
  if (!options.fresh) {
    const saved = cacheRead(key);
    if (saved && Number.isFinite(saved.at) && Date.now() - saved.at < ttl && Array.isArray(saved.shows))
      return saved.shows;
  }
  const sheet = await loadSheet(tab.catalogGid);
  const shows = (sheet?.shows || []).map(({ romaji, english, wo, tag }) => ({ romaji, english, wo, tag, time: '' }));
  cacheWrite(key, { at: Date.now(), shows });
  return shows;
}
async function loadPlan(tab, requireHiddenMetadata = false, options = {}) {
  const hit = cachedPlanInfo(tab, requireHiddenMetadata, options);
  if (hit) return hit.plan;
  const needCatalog = !options.skipCatalog && !!tab?.catalogGid;
  const needColors = !options.skipColors;
  const memKey = `${tab?.gid || ''}:${requireHiddenMetadata ? 1 : 0}:${needCatalog ? 1 : 0}:${needColors ? 1 : 0}`;
  if (!options.fresh && planMemCache.has(memKey)) return planMemCache.get(memKey);
  const pending = (async () => {
    const csv = sheetCsv(tab.gid);
    // Google does not answer: the morning's copy in backup/sheet stands in (never cached, the next load asks Google again)
    let colorsFromBackup = false;
    const backup = csv.then(
      () => null,
      e => backupPlanSource(tab).catch(() => Promise.reject(e))
    );
    backup.catch(() => {});
    const [hidden, catalog, colors] = await Promise.all([
      hiddenRows(tab).catch(async e => {
        if (await backup.catch(() => null)) return null;
        if (requireHiddenMetadata)
          throw new Error('Ausgeblendete Serien und Personen konnten nicht geprüft werden: ' + e.message);
        console.warn('Hidden rows unknown, all rows count:', e.message);
        // hidden people from the morning's copy (columns rarely change; rows might, so all rows count)
        const cols = (await backupTab(tab))?.hiddenColumns;
        return cols?.length ? { rows: new Set(), cols: new Set(cols.map(c => c - 1)), partial: true } : null;
      }),
      needCatalog ? cachedCatalog(tab, options).catch(() => null) : null,
      needColors
        ? headerColors(tab, options).catch(async () => {
            const colors = (await backupTab(tab))?.colors;
            colorsFromBackup = !!colors;
            return colors || {};
          })
        : {}
    ]);
    const copy = await backup;
    if (copy) {
      const plan = sheetFromRows(parseCsv(copy.csvText), copy.hidden);
      plan.catalog = Array.isArray(catalog) ? catalog : [];
      plan.colors = colors && Object.keys(colors).length ? colors : copy.colors;
      plan.backup = { at: copy.at };
      // what the backup showed, to say once what is new when Google answers again
      try {
        localStorage.setItem(backupSeenKey(tab), JSON.stringify(plan.shows.map(showWhen)));
      } catch {}
      return plan;
    }
    const csvText = await csv;
    const plan = sheetFromRows(parseCsv(csvText), hidden);
    plan.catalog = Array.isArray(catalog) ? catalog : [];
    plan.colors = colors || {};
    plan.sinceBackup = sinceBackup(tab, plan);
    // colors from the morning's copy are not cached as Sheet colors: the next load asks the Sheets API again
    const hasColors = needColors && !colorsFromBackup && Object.keys(plan.colors).length > 0;
    const hasCatalog = needCatalog && Array.isArray(catalog);
    if (tab?.gid) {
      // Do not downgrade an existing richer cache entry if this call skipped catalog or colors
      const prev = cacheRead(planCacheKey(tab));
      const at = Date.now();
      const keepCatalog = !needCatalog && prev?.hasCatalog && Array.isArray(prev?.plan?.catalog);
      const keepColors =
        !needColors && prev?.hasColors && prev?.plan?.colors && Object.keys(prev.plan.colors).length > 0;
      const stored = {
        ...plan,
        sinceBackup: undefined,
        ...(keepCatalog ? { catalog: prev.plan.catalog } : {}),
        ...(keepColors ? { colors: prev.plan.colors } : {})
      };
      cacheWrite(planCacheKey(tab), {
        at,
        csvSig: textSig(csvText),
        hasHidden: !!hidden && !hidden.partial,
        hasCatalog: hasCatalog || keepCatalog,
        hasColors: hasColors || keepColors,
        plan: stored
      });
    }
    return plan;
  })();
  if (!options.fresh) {
    planMemCache.set(memKey, pending);
    // (then with both handlers: .finally would pass a failed load on as a second, unhandled rejection)
    const forget = () => {
      if (planMemCache.get(memKey) === pending) planMemCache.delete(memKey);
    };
    pending.then(forget, forget);
  }
  return pending;
}
// Quiet background check for manual Google Sheet edits on active seasons:
// fetches only the lightweight public CSV (0 Sheets API calls). If unchanged, bumps cache timestamp with zero UI flicker;
// if changed, rebuilds the plan reusing cached colors/catalog and returns the updated plan.
async function quietCheckPlan(tab, options = {}) {
  if (!tab?.gid || navigator.onLine === false || navigator.connection?.saveData) return { checked: false, plan: null };
  const start = seasonStartOf(tab);
  const now = options.now ?? Date.now();
  if (Number.isFinite(start) && (now - start) / 86400000 > 110) return { checked: false, plan: null };
  const entry = cacheRead(planCacheKey(tab));
  if (!entry || !entry.plan || !Number.isFinite(entry.at)) return { checked: false, plan: null };
  if (now - entry.at < QUIET_CHECK_MIN_MS) return { checked: false, plan: null };
  const gid = String(tab.gid);
  if (quietCheckInFlight.has(gid)) return quietCheckInFlight.get(gid);
  const pending = (async () => {
    const csvText = await sheetCsv(tab.gid);
    const sig = textSig(csvText);
    if (entry.csvSig && sig === entry.csvSig) {
      cacheWrite(planCacheKey(tab), { ...entry, at: Date.now() });
      return { checked: true, plan: null };
    }
    const needCatalog = !options.skipCatalog && !!tab.catalogGid;
    const needColors = !options.skipColors;
    const [hidden, catalog, colors] = await Promise.all([
      hiddenRows(tab).catch(() => null),
      needCatalog ? cachedCatalog(tab).catch(() => entry.plan.catalog || []) : entry.plan.catalog || [],
      needColors ? headerColors(tab).catch(() => entry.plan.colors || {}) : entry.plan.colors || {}
    ]);
    const plan = sheetFromRows(parseCsv(csvText), hidden);
    plan.catalog = Array.isArray(catalog) ? catalog : [];
    plan.colors = colors || {};
    cacheWrite(planCacheKey(tab), {
      at: Date.now(),
      csvSig: sig,
      hasHidden: !!hidden,
      hasCatalog: (needCatalog && Array.isArray(catalog)) || !!entry.hasCatalog,
      hasColors: (needColors && Object.keys(plan.colors).length > 0) || !!entry.hasColors,
      plan
    });
    return { checked: true, plan };
  })().finally(() => {
    quietCheckInFlight.delete(gid);
  });
  quietCheckInFlight.set(gid, pending);
  return pending;
}
async function headerColors(tab, options = {}) {
  const key = tab?.gid ? `planColors:v1:${SHEET_ID}:${tab.gid}` : '';
  const start = seasonStartOf(tab),
    daysIn = Number.isFinite(start) ? (Date.now() - start) / 86400000 : 0;
  const ttl = daysIn > 110 ? PLAN_SUB_PAST_MS : PLAN_SUB_ACTIVE_MS;
  if (key && !options.fresh) {
    const saved = cacheRead(key);
    if (
      saved &&
      Number.isFinite(saved.at) &&
      Date.now() - saved.at < ttl &&
      saved.colors &&
      Object.keys(saved.colors).length
    )
      return saved.colors;
  }
  const { sheetsKey } = await config();
  if (!sheetsKey) return {};
  const range = encodeURIComponent(`'${tab.name.replace(/'/g, "''")}'!A1:AZ6`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?ranges=${range}` +
      `&fields=sheets(data(rowData(values(formattedValue,effectiveFormat(backgroundColor)))))&key=${encodeURIComponent(sheetsKey)}`
  );
  if (!res.ok) throw new Error('Sheets-API antwortet ' + res.status);
  const rows = (await res.json()).sheets?.[0]?.data?.[0]?.rowData || [];
  const header = rows.find(r => (r.values || []).some(v => v.formattedValue?.trim() === 'Anime Titel'))?.values || [];
  const hex = c =>
    '#' +
    ['red', 'green', 'blue']
      .map(k =>
        Math.round((c[k] || 0) * 255)
          .toString(16)
          .padStart(2, '0')
      )
      .join('');
  const colors = Object.fromEntries(
    header.flatMap(v =>
      v.formattedValue?.trim() && v.effectiveFormat?.backgroundColor
        ? [[v.formattedValue.trim(), hex(v.effectiveFormat.backgroundColor)]]
        : []
    )
  );
  if (key && Object.keys(colors).length) cacheWrite(key, { at: Date.now(), colors });
  return colors;
}
function accentText(r, g, b) {
  const lin = v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const l = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return (l + 0.05) / 0.0556 > 1.05 / (l + 0.05) ? '#111' : '#fff';
}
const personColor = new Map();
const rememberColors = plans => {
  for (const plan of plans) for (const [name, c] of Object.entries(plan?.colors || {})) personColor.set(name, c);
};
// a person's name that leads to their profile card (MaRyo: the profile page asks which of the two)
const profileLink = p => `<a class="who-link" href="profil.html?p=${encodeURIComponent(p)}" data-return>${esc(p)}</a>`;
function personStyle(name) {
  const c = personColor.get(name);
  if (!/^#[0-9a-f]{6}$/.test(c || '')) return '';
  const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const text = accentText(r, g, b);
  return `--person:${c};--person-text:${text}`;
}
const SHEET_ID = SHEET.split('/d/')[1];
let configPromise = null;
// The votes helper's address is fixed: a config.json without it (an older copy uploaded from the PC on 15 Nov)
// must not switch off the Season Preview, Awards, Börse, Advent and the Wordle-Solver
const VOTES_URL = 'https://anime-season-preview-votes.shigeruhagano.workers.dev';
const config = () =>
  (configPromise ??= fetch('config.json', { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then(c => ({ ...c, previewVotesUrl: c.previewVotesUrl || VOTES_URL })));
// Bearbeitungsrechte (v30): the Plan's owner. Changes to the site's files and GitHub runs go through the delays helper,
// which holds the GitHub key and checks the account sign-in (Discord, AniList or MyAnimeList) on every call: no key in
// a browser. githubCall(url, init) takes the GitHub address and fetch options as before and answers like GitHub.
const PLAN_OWNER = 'Ryo';
const GITHUB_REPO_API = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/';
// a hint for showing the owner's tools (the helper decides)
const ownerHere = () => {
  try {
    return Identity.myPeople().includes(PLAN_OWNER);
  } catch {
    return false;
  }
};
async function githubCall(url, init = {}, who = PLAN_OWNER) {
  const { delaysUrl } = await config();
  if (!delaysUrl) throw new Error('der Speicher-Dienst ist nicht eingerichtet');
  const accept = new Headers(init.headers || {}).get('Accept') || '';
  return fetch(delaysUrl, {
    method: 'POST',
    headers: headersAs(who, { 'Content-Type': 'application/json' }),
    cache: 'no-store',
    body: JSON.stringify({
      gh: {
        method: init.method || 'GET',
        path: String(url).replace(GITHUB_REPO_API, ''),
        ...(init.body && { body: JSON.parse(init.body) }),
        ...(accept.includes('raw') && { raw: true })
      }
    })
  });
}
// a refusal from the helper in the page's words
const githubRefused = (status, fallback) =>
  status === 401
    ? 'bitte mit Discord, AniList oder MyAnimeList anmelden'
    : status === 403
      ? 'das darf nur ' + PLAN_OWNER
      : fallback || 'GitHub antwortet ' + status;
async function hiddenRows(tab) {
  const { sheetsKey } = await config();
  if (!sheetsKey) throw new Error('kein Sheets-API-Schlüssel');
  const range = encodeURIComponent(`'${tab.name.replace(/'/g, "''")}'!A1:AZ300`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?ranges=${range}` +
      `&fields=sheets(data(rowMetadata(hiddenByUser),columnMetadata(hiddenByUser)))&key=${encodeURIComponent(sheetsKey)}`
  );
  if (!res.ok) throw new Error('Sheets-API antwortet ' + res.status);
  const data = (await res.json()).sheets?.[0]?.data?.[0] || {};
  return {
    rows: new Set((data.rowMetadata || []).flatMap((r, i) => (r.hiddenByUser ? [i + 1] : []))),
    cols: new Set((data.columnMetadata || []).flatMap((c, i) => (c.hiddenByUser ? [i] : [])))
  };
}
async function sheetCsv(gid) {
  const res = await fetch(`${SHEET}/export?format=csv&gid=${gid}`);
  if (!res.ok) throw new Error('Google Sheet antwortet ' + res.status);
  return res.text();
}
async function sheetRows(gid) {
  return parseCsv(await sheetCsv(gid));
}
async function loadSheet(gid, hidden = null) {
  return sheetFromRows(await sheetRows(gid), hidden);
}
// The planner's word in "Slot" for a visible row outside the weekly plan (one viewer, one-off); treated like a hidden row
const OFF_PLAN = /^(solo|special)$/i;
function sheetFromRows(rows, hidden = null) {
  const headerIndex = rows.findIndex(r => r.some(c => c.trim() === 'Anime Titel'));
  const header = rows[headerIndex]?.map(c => c.trim()) || [];
  const col = name => header.indexOf(name);
  for (const name of ['Anime Titel', 'Tag', 'Uhrzeit'])
    if (col(name) < 0) throw new Error(`die Tabelle hat keine Spalte „${name}“ mehr`);
  const columns = header.flatMap((name, i) =>
    i > col('Uhrzeit') && name ? [{ name, hidden: !!hidden?.cols.has(i) }] : []
  );
  const people = columns.filter(c => !c.hidden).map(c => c.name);
  const shows = [];
  for (const [i, r] of rows.entries()) {
    if (i <= headerIndex) continue;
    const english = (r[col('Eng Anime Titel')] || '').trim();
    const romaji = (r[col('Anime Titel')] || '').trim() || english; // Winter 2026 has rows with only the English title
    if (!romaji) break;
    const votes = {};
    for (const { name: p } of columns) votes[p] = (r[header.indexOf(p)] || '').trim().replace(/,$/, '');
    const show = {
      romaji,
      english,
      wo: (r[col('Wo')] || '').trim().toUpperCase(),
      tag: (r[col('Tag')] || '').trim(),
      time: (r[col('Uhrzeit')] || '').trim(),
      votes,
      start: (r[col('Startdatum')] || '').trim(),
      sort: (r[col('Sort')] || '').trim(),
      slot: (r[col('Slot')] || '').trim(),
      hiddenInSheet: !!hidden?.rows.has(i + 1)
    };
    show.hidden = show.hiddenInSheet || OFF_PLAN.test(show.slot);
    const twin = shows.findIndex(s => norm(s.romaji) === norm(romaji));
    if (twin < 0) shows.push(show);
    else if (shows[twin].hidden && !show.hidden) shows[twin] = show;
  }
  return { people, columns, shows };
}
// Personal, untimed entries are opt-in; group planning and Discord keep using picks().
function alonePicks(sheet, person) {
  return new Map(
    sheet.shows
      .filter(show => !show.hidden && /^allein$/i.test(String(show.votes?.[person] || '').trim()))
      .map(show => [show, { tag: show.tag, time: '', alone: true }])
  );
}
// Answers that mean watching the row's own show, never another show's name: "Demons" is there but busy with something
// else (not "Welcome to Demon School!"), "Okinawa 3" watches it in their own round (as in tools/chronicle.mjs)
const WATCHES_ROW = /^(ja|vielleicht|demons?|okinawa ?3)$|^wenn belly/i;
// namedOnly (Catch-up): a cell naming something that can't be found ("Little Yaoi") is no yes for the row it stands in
function picks(sheet, person, namedOnly = false) {
  const result = new Map();
  const add = (show, slot) => {
    if (!result.get(show)?.time) result.set(show, slot);
  };
  for (const show of sheet.shows) {
    if (show.hidden) continue;
    const v = show.votes[person] || '';
    if (WATCHES_ROW.test(v)) add(show, { tag: show.tag, time: show.time, slot: show.slot });
    else if (v && !/^(nein|default|allein)$/i.test(v)) {
      const named = resolveName(sheet, v);
      if (named) add(named, { tag: show.tag || named.tag, time: show.time, slot: show.slot });
      else if (!namedOnly) add(show, { tag: show.tag, time: show.time, slot: show.slot });
    }
  }
  return result;
}
// Read-only provenance for drop synchronization. Do not change picks() or
// the displayed schedule: ambiguous or fuzzy selections stay tracker-only.
function planDropSource(sheet, target, person) {
  if (!sheet.people.includes(person) || !target?.romaji) return null;
  const same = (a, b) =>
    String(a || '')
      .trim()
      .toLowerCase() ===
    String(b || '')
      .trim()
      .toLowerCase();
  const candidates = [];
  for (const source of sheet.shows) {
    if (source.hidden) continue;
    const expected = source.votes?.[person] || '';
    if (!expected || /^(nein|default)$/i.test(expected)) continue;
    const direct = /^(ja|vielleicht|allein|wenn belly dabei ist)$/i.test(expected);
    const selected = direct ? source : resolveName(sheet, expected) || source;
    if (!same(selected.romaji, target.romaji)) continue;
    candidates.push({ source, expected, direct });
  }
  if (candidates.length !== 1) return null;
  const { source, expected, direct } = candidates[0];
  if (direct && !['Ja', 'Vielleicht', 'Allein', 'Wenn Belly dabei ist'].includes(expected)) return null;
  if (!direct && ![target.romaji, target.english].some(t => t && same(t, expected))) return null;
  if (!direct && source.romaji === target.romaji) return null;
  return { title: target.romaji, expected, ...(!direct && { sourceTitle: source.romaji }) };
}
// The nicknames from nicknames.json (Mehr › Spitznamen einrichten) also count in the Sheet's cells: [[nickname, titles]].
// A page sets them once it has the file and streams-de.json's status (AniList ID → titles).
let sheetNicks = [];
function setSheetNicks(names, status) {
  sheetNicks = Object.entries(names || {}).flatMap(([key, nick]) => {
    const titles = key.startsWith('t:') ? [key.slice(2)] : status?.[key]?.titles;
    return titles && norm(nick) ? [[norm(nick), titles]] : [];
  });
}
function resolveName(sheet, value) {
  const short = norm(value);
  const contains = list =>
    short.length >= 4 && list.find(s => [s.romaji, s.english].some(t => norm(t).includes(short)));
  const inPlan = titles => sheet.shows.find(s => titleMatches([s.romaji, s.english], titles));
  const direct = inPlan([value]);
  if (direct) return direct;
  for (const [nick, titles] of sheetNicks) if (nick === short && inPlan(titles)) return inPlan(titles);
  const catalog = sheet.catalog || [];
  const entry = catalog.find(s => titleMatches([s.romaji, s.english], [value])) || contains(catalog);
  if (entry) return inPlan([entry.romaji, entry.english]) || entry;
  return contains(sheet.shows) || byInitials(sheet.shows, value);
}
// "OPM S3 Part 2": capitals are the first letters of the title's first words, the rest follows as written.
// Only when exactly one show fits.
function byInitials(shows, value) {
  const [, initials, rest] = /^([A-Z]{3,})(?![A-Za-z])(.*)$/.exec(String(value).trim()) || [];
  if (!initials) return null;
  const tail = norm(rest.replace(/\bS(\d+)\b/gi, 'season $1'));
  const fits = title => {
    const words = String(title || '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    const first = words.slice(0, initials.length).map(w => w[0].toUpperCase());
    return first.join('') === initials && norm(words.slice(initials.length).join(' ')).startsWith(tail);
  };
  const found = shows.filter(s => fits(s.romaji) || fits(s.english));
  return found.length === 1 ? found[0] : null;
}
const normalized = new Map();
const norm = s => {
  const text = String(s || '');
  let out = normalized.get(text);
  if (out === undefined) {
    out = text
      .normalize('NFKD')
      .toLowerCase()
      .replace(/½/g, '12')
      .replace(/\b(\d+)(st|nd|rd|th) season\b/g, 'season $1')
      .replace(/\b(\d+)(st|nd|rd|th) cour\b|\bcour (\d+)\b/g, (m, a, b, c) => `part ${a || c}`)
      .replace(/[^a-z0-9]/g, '');
    normalized.set(text, out);
  }
  return out;
};
function titleScore(a, b) {
  let best = 0;
  for (const s of a) {
    const x = norm(s);
    if (!x) continue;
    for (const t of b) {
      const y = norm(t);
      if (x === y) return 2;
      if (y.length >= 8 && x.length >= 8 && (x.startsWith(y) || y.startsWith(x))) best = 1;
    }
  }
  return best;
}
const titleMatches = (a, b) => titleScore(a, b) > 0;
const mediaTitles = m => [m.title.romaji, m.title.english, ...(m.synonyms || [])];
const RETRY_WAITS = [4000, 12000, 30000];
// AniList charges each top-level Page/aliased Page independently, not just each HTTP call.
// Keep a conservative rolling budget even before the first response header arrives.
const aniLimit = { limit: 30, remaining: Infinity, sent: [], count: 0, until: 0 };
let onAniListPause = null;
function aniMinuteEnd() {
  const now = Date.now();
  aniLimit.sent = aniLimit.sent.filter(item => now - item.at < 60000);
  return (aniLimit.sent[0]?.at || now) + 60000;
}
function aniQueryCost(query) {
  // Aliases don't reduce the quota. Standard requests without Page cost at least one unit.
  return Math.max(1, [...String(query).matchAll(/\bPage\s*\(/g)].length);
}
function aniRetryUntil(res) {
  const now = Date.now();
  const retry = Number(res?.headers?.get?.('retry-after'));
  const reset = Number(res?.headers?.get?.('x-ratelimit-reset'));
  return Math.max(
    Number.isFinite(retry) && retry > 0 ? now + retry * 1000 : 0,
    Number.isFinite(reset) && reset > 0 ? reset * 1000 : 0,
    aniMinuteEnd()
  );
}
const TITLE_FIXES = {
  209872: 'Ranma ½ (2024) Season 3',
  216557: 'Keroro Gunsou☆',
  209032: 'Magical Sisters Lulutto Lilly Part 2',
  160803: 'Magical Girl Raising Project: Restart',
  179876: 'Dark Machine: The Animation',
  199426: 'Hotel Inhumans Season 2',
  203473: 'Horror Collector',
  209499: 'Tank Chair',
  204650: 'Tougen Anki: Nikko Kegon Falls Arc',
  199594: 'Tetsuryo! Meet with Railroad Girls',
  187990: 'Battle Spirits [Re]: Zekkai no Kuu',
  187316: 'Suikoden: The Anime',
  207191: 'Hello, I Am a Witch and My Crush Wants Me to Make a Love Potion!',
  172192: "A Returner's Magic Should Be Special Season 2",
  213658: 'Ace of Diamond Act II Season 2 Part 2',
  198727: 'Chitose Is in the Ramune Bottle Part 2'
};
let titleSource = null;
const SMALL_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'nor',
  'but',
  'of',
  'in',
  'on',
  'to',
  'with',
  'for',
  'at',
  'by',
  'from',
  'as',
  'is',
  'vs',
  'via',
  'under',
  'into',
  'over',
  'no',
  'wa',
  'ga',
  'ni',
  'wo',
  'de',
  'mo',
  'ka',
  'na',
  'e',
  'to'
]);
function titleFlaws(title) {
  let flaws = 0;
  for (const word of String(title).split(/\s+/)) {
    if (/^\d/.test(word)) continue;
    const letters = word.replace(/[^\p{L}]/gu, '');
    if (letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) flaws += 10;
    else if (letters.length >= 2 && /^\p{Ll}/u.test(letters) && !SMALL_WORDS.has(letters)) flaws += 1;
    if (/\p{Ll}{3}\p{Lu}/u.test(word)) flaws += 1;
  }
  return flaws;
}
const looseTitle = t =>
  String(t)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
function betterTitle(title, candidates) {
  if (!title) return null;
  const flaws = titleFlaws(title);
  return (
    (candidates || [])
      .filter(c => c && c !== title && looseTitle(c) === looseTitle(title) && titleFlaws(c) < flaws)
      .sort((a, b) => titleFlaws(a) - titleFlaws(b))[0] || null
  );
}
function fixTitles(data) {
  const seen = new Set();
  const walk = v => {
    if (!v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    const fix =
      v.title &&
      typeof v.title === 'object' &&
      (TITLE_FIXES[v.id] || (titleSource && betterTitle(v.title.english, titleSource(v.id))));
    if (fix && v.title.english !== fix) {
      if (v.title.english) v.synonyms = [...(v.synonyms || []), v.title.english];
      v.title.english = fix;
    }
    for (const k in v) walk(v[k]);
  };
  walk(data);
  return data;
}
async function anilist(query, variables = {}, token, options = {}) {
  const cost = aniQueryCost(query);
  for (let attempt = 0; ; attempt++) {
    // Recheck after every pause. Several aliased searches can consume more than
    // one quota unit; a single expired request may not free enough budget.
    for (;;) {
      aniMinuteEnd();
      const budget = Math.min(30, aniLimit.limit || 30);
      const used = aniLimit.sent.reduce((total, item) => total + item.cost, 0);
      if (used + cost <= budget && aniLimit.remaining >= cost && aniLimit.until <= Date.now()) break;
      const waitUntil = Math.max(
        aniLimit.until,
        aniLimit.sent.length && used + cost > budget ? aniLimit.sent[0].at + 60000 : 0,
        aniLimit.remaining < cost ? aniMinuteEnd() : 0
      );
      onAniListPause?.(waitUntil);
      options.onPhase?.('limit');
      await new Promise(r => setTimeout(r, Math.max(50, waitUntil - Date.now())));
      if (waitUntil <= Date.now()) {
        // The server's remaining counter resets on a new rate-limit window.
        aniLimit.remaining = Infinity;
        if (aniLimit.until <= Date.now()) aniLimit.until = 0;
      }
    }
    aniLimit.sent.push({ at: Date.now(), cost });
    if (Number.isFinite(aniLimit.remaining)) aniLimit.remaining = Math.max(0, aniLimit.remaining - cost);
    aniLimit.count++;
    options.onPhase?.('saving');
    let res = null;
    try {
      res = await fetch(API, {
        signal: AbortSignal.timeout(options.timeout || 12000),
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token && { Authorization: 'Bearer ' + token })
        },
        body: JSON.stringify({ query, variables })
      });
    } catch {}
    const left = res?.headers?.get?.('x-ratelimit-remaining');
    if (left != null && left !== '') {
      aniLimit.remaining = Number(left);
      aniLimit.limit = Number(res.headers.get('x-ratelimit-limit')) || aniLimit.limit;
      if (aniLimit.remaining <= 0) aniLimit.until = aniMinuteEnd();
    }
    if (res && res.status !== 429 && res.status < 500) {
      if (res.status === 401)
        throw Object.assign(new Error('AniList-Anmeldung abgelaufen, bitte neu verbinden'), { status: 401 });
      if (res.status === 403)
        throw Object.assign(
          new Error('AniList hat den Zugriff verweigert (z. B. privat, blockiert oder vorübergehend eingeschränkt).'),
          { status: 403 }
        );
      const json = await res.json().catch(() => ({}));
      if (json.errors?.length) throw Object.assign(new Error(json.errors[0].message), { status: res.status });
      return fixTitles(json.data);
    }
    if (attempt >= (options.retries ?? RETRY_WAITS.length) || (!res && navigator.onLine === false))
      throw new Error(
        'AniList antwortet gerade nicht (es begrenzt, wie oft man fragen darf). Versuch es in einer Minute nochmal'
      );
    if (res?.status === 429 || (!res && aniLimit.remaining <= cost)) {
      aniLimit.until = Math.max(aniLimit.until, res?.status === 429 ? aniRetryUntil(res) : aniMinuteEnd());
      continue;
    }
    const status = document.querySelector('#list .status');
    if (status) status.textContent = 'AniList ist beschäftigt, neuer Versuch…';
    options.onPhase?.('retry');
    await new Promise(r => setTimeout(r, RETRY_WAITS[attempt]));
  }
}
const WEEKDAYS = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
const NIGHT_UNTIL = 6;
const parseTime = time =>
  (time || '')
    .match(/^(\d{1,2})[:.](\d{2})/)
    ?.slice(1)
    .map(Number);
// the votes helper's address (config.json previewVotesUrl); '' when it isn't set up
const votesApi = async () => {
  const url = (await config().catch(() => ({}))).previewVotesUrl;
  return typeof url === 'string' && /^https:\/\//.test(url) ? url.replace(/\/$/, '') : '';
};
// This browser's storage: private windows or blocked storage throw, and then nothing is kept
// A message for something that failed ("Nicht gespeichert", "Das Quiz konnte nicht geladen werden"): a passing
// problem (no connection, the service busy or down, saved at the same moment) says to try again in a minute;
// anything else keeps its own explanation. notSaved is the same for saves.
const passing = e =>
  e?.name === 'TypeError' ||
  e?.name === 'TimeoutError' ||
  e?.name === 'AbortError' ||
  /failed to fetch|networkerror|load failed|antwortet (gerade nicht|5\d\d|429)|gleichzeitig gespeichert|nicht erreichbar/i.test(
    e?.message || ''
  );
// a passing problem: "try again in a minute" (with the adblocker hint when the service couldn't be reached at all)
const failText = (e, what) =>
  passing(e)
    ? `${what}. Versuchs in einer Minute nochmal.${/Adblocker/.test(e?.message || '') ? ' Klappt es dann immer noch nicht, blockt vielleicht ein Adblocker den Speicherdienst.' : ''}`
    : `${what}: ${String(e?.message || e).replace(/\.$/, '')}.`;
const notSaved = (e, what = 'Nicht gespeichert') => failText(e, what);
const stash = {
  get: key => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  // a saved JSON value; broken or missing data gives the fallback
  json: (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) || fallback;
    } catch {
      return fallback;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
  drop: key => {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
};
// The old group code of the votes helper, if one is still saved here: it still goes along (the helper keeps it for
// the GitHub jobs), but nothing asks for it any more. Members sign in with their list login or PIN (memberHeaders).
const savedGroupCode = () => {
  try {
    return sessionStorage.getItem('previewGroupCode') || localStorage.getItem('previewGroupCode') || '';
  } catch {
    return '';
  }
};
// Who this browser is for the votes helper: its list login (AniList first, as Identity does), else its Discord
// login, else the person who saved a PIN here (identity.js, personPin:<name>). The helper lets any member read; acting for one person adds
// Identity.headers(person), which then decides.
// the Discord login (identity.js): the votes helper's own token for this browser's person
const discordLogin = () => {
  try {
    const d = JSON.parse(localStorage.getItem('discordLogin'));
    return d?.token && d.person && d.expires > Date.now() ? d : null;
  } catch {
    return null;
  }
};
const memberLogin = () => {
  // an account nobody in "Wer ist wer" has goes along only when there is no other sign-in here
  let unlisted = null;
  for (const key of ['anilistAccounts', 'malAccounts'])
    try {
      for (const a of JSON.parse(localStorage.getItem(key)) || []) {
        if (!a?.token || !a.name || (a.expires && a.expires <= Date.now())) continue;
        const login = { [a.provider === 'mal' ? 'X-MAL-Token' : 'X-AniList-Token']: a.token };
        if (typeof Identity === 'undefined' || !Identity.unknown?.(a)) return login;
        unlisted ||= login;
      }
    } catch {}
  const discord = discordLogin();
  if (discord) return { 'X-Discord-Token': discord.token };
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('personPin:') && localStorage.getItem(k));
    if (key) return { 'X-Person': key.slice(10), 'X-Person-Pin': localStorage.getItem(key) };
  } catch {}
  return unlisted;
};
const memberHeaders = (own = {}) => {
  const code = savedGroupCode(),
    signed = ['X-AniList-Token', 'X-MAL-Token', 'X-Discord-Token', 'X-Person-Pin'].some(h => own[h]);
  return { ...(code && { 'X-Group-Code': code }), ...(!signed && memberLogin()), ...own };
};
// the same as one person: with several logins in this browser the first one may be someone else's
const headersAs = (person, own = {}) =>
  memberHeaders({ ...own, ...(typeof Identity !== 'undefined' && person && Identity.headers(person)) });
// signed in, or (still) holding the group code: the helper will answer
const isMember = () => !!(savedGroupCode() || memberLogin());
// Release times the group noted itself (moves.json "releases"): they count instead of LiveChart's. streams-de.json
// stays as the jobs write it; its dates move by the difference, so they still fit the show's offset to Japan.
function withOwnReleases(streams, releases) {
  if (!streams || !releases?.length) return streams;
  const release = { ...streams.release },
    status = { ...streams.status };
  for (const { id, offset, service } of releases) {
    const by = offset - (release[id]?.offset || 0),
      moved = a => a && { ...a, at: a.at + by },
      s = status[id];
    release[id] = { ...release[id], offset, service };
    if (s)
      status[id] = {
        ...s,
        ...(s.next && { next: moved(s.next) }),
        ...(s.airings && { airings: s.airings.map(moved) })
      };
  }
  return { ...streams, release, status };
}
const goodReleases = list =>
  (Array.isArray(list) ? list : []).filter(r => Number.isSafeInteger(r?.id) && Number.isSafeInteger(r.offset));
// "19:30" in the browser's locale; one formatter for all (toLocaleTimeString builds a new one on every call)
const clockHM = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// C3: the shared date formats, one formatter each: "18. Dez." and the Berlin day as "2026-12-18"
const GERMAN_DATE = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });
const germanDate = date => GERMAN_DATE.format(date);
const BERLIN_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
const berlinIso = (d = new Date()) => BERLIN_DAY.format(d);
const esc = s =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// C12: html`<b>${name}</b>` escapes every value with esc(); an html`` result, or a list of them, goes in as it is
const SAFE_HTML = Symbol('safe html');
function html(strings, ...values) {
  const part = v => (v?.[SAFE_HTML] ? String(v) : Array.isArray(v) ? v.map(part).join('') : esc(v));
  return Object.assign(new String(strings.reduce((out, s, i) => out + part(values[i - 1]) + s)), { [SAFE_HTML]: true });
}
const safeUrl = u => esc(/^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? u : '#');
// S7: the season (quarter) a date falls in, Berlin time, e.g. "2026-4"; awards ballots and Jar seals note it here
const seasonQuarter = (now = new Date()) => {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: 'numeric' })
    .format(now)
    .split('-')
    .map(Number);
  return `${y}-${Math.ceil(m / 3)}`;
};
const closingQuarter = (now = new Date()) => seasonQuarter(new Date(now - AFTER_SEASON_MS));
const markSeasonDone = (what, quarter = seasonQuarter()) => stash.set(what + 'Done', quarter);
// the Season Preview list of the season after `now`'s, e.g. "Winter 2027" during Herbst 2026 (Plan and Season Preview)
const nextSeasonName = (now = new Date()) => {
  const [y, q] = seasonQuarter(now).split('-').map(Number);
  return ['Winter', 'Frühling', 'Sommer', 'Herbst'][q % 4] + ' ' + (q === 4 ? y + 1 : y);
};
function isSeasonFinalWeek(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(now)
      .filter(p => p.type !== 'literal')
      .map(p => [p.type, Number(p.value)])
  );
  const last = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate();
  return parts.month % 3 === 0 && parts.day > last - 7;
}

// Shared, site-wide list-account associations. These are user-selected preferences, NOT identity proof.
// Only account names are stored; OAuth tokens remain in their existing browser-specific storage.
const AccountLinks = (() => {
  const STORAGE = 'siteAccountLinks:v1';
  const valid = name => typeof name === 'string' && /^[-\w]{1,50}$/.test(name);
  const key = (provider, name) =>
    (provider === 'mal' ? 'mal' : 'anilist') +
    ':' +
    String(name || '')
      .trim()
      .toLowerCase();
  const read = () => {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  };
  const get = (provider, name) => {
    if (!valid(name)) return null;
    const value = read()[key(provider, name)];
    return value &&
      valid(value.name) &&
      ['mal', 'anilist'].includes(value.provider) &&
      value.provider !== (provider === 'mal' ? 'mal' : 'anilist')
      ? { provider: value.provider, name: value.name }
      : null;
  };
  const associate = (provider, name, otherProvider, otherName) => {
    if (
      !['mal', 'anilist'].includes(provider) ||
      !['mal', 'anilist'].includes(otherProvider) ||
      provider === otherProvider ||
      !valid(name) ||
      !valid(otherName)
    )
      return false;
    const entries = read(),
      first = key(provider, name),
      second = key(otherProvider, otherName);
    // One-to-one associations: replacing either end clears its old reverse relationship.
    for (const k of [first, second]) {
      const previous = entries[k];
      if (previous?.provider && previous?.name) delete entries[key(previous.provider, previous.name)];
    }
    entries[first] = { provider: otherProvider, name: otherName };
    entries[second] = { provider, name };
    try {
      localStorage.setItem(STORAGE, JSON.stringify(entries));
    } catch {
      return false;
    }
    dispatchEvent(new CustomEvent('site-account-links-changed'));
    return true;
  };
  const unlink = (provider, name) => {
    const entries = read(),
      first = key(provider, name),
      previous = entries[first];
    if (!previous) return;
    delete entries[first];
    if (previous?.provider && previous?.name) delete entries[key(previous.provider, previous.name)];
    try {
      localStorage.setItem(STORAGE, JSON.stringify(entries));
    } catch {}
    dispatchEvent(new CustomEvent('site-account-links-changed'));
  };
  return { get, associate, unlink };
})();
// a cover that does not load (AniList slow, an ad blocker): a quiet placeholder tile instead of the browser's
// broken-image sign, on every page (the picture keeps its place and size; the title stays in its tooltip;
// no document when tests load this file in Node)
globalThis.document?.addEventListener?.(
  'error',
  e => {
    const img = e.target;
    if (img?.tagName !== 'IMG' || img.dataset.coverFallback) return;
    img.dataset.coverFallback = '1';
    img.title ||= img.alt || img.closest('.row, li, figure, a')?.querySelector('.title')?.textContent.trim() || '';
    img.alt = '';
    img.src = new URL('cover-fallback.svg', document.baseURI).href;
  },
  true
);
// A yes/no question in the site's own dialog (light/dark, accent, main action first) instead of the browser's
// confirm() (cancel false: a plain notice with one button, like alert()): resolves true when the main action is pressed, false for Abbrechen, Esc or a click beside it.
function askConfirm(text, okLabel = 'OK', cancel = true) {
  if (typeof document === 'undefined' || typeof HTMLDialogElement?.prototype.showModal !== 'function')
    return Promise.resolve(confirm(text));
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg ask-dlg';
  dlg.innerHTML =
    '<form method="dialog"><p class="ask-text"></p><div class="dlg-row dlg-foot"><button value="ok" class="pill primary"></button><button value="cancel" class="pill">Abbrechen</button></div></form>';
  dlg.querySelector('.ask-text').textContent = text;
  dlg.querySelector('[value=ok]').textContent = okLabel;
  if (!cancel) dlg.querySelector('[value=cancel]').remove();
  document.body.append(dlg);
  return new Promise(resolve => {
    dlg.addEventListener('click', e => e.target === dlg && dlg.close('cancel'));
    dlg.addEventListener('close', () => (resolve(dlg.returnValue === 'ok'), dlg.remove()), { once: true });
    dlg.returnValue = 'cancel';
    dlg.showModal();
    dlg.querySelector('[value=ok]').focus();
  });
}
// C13: whether a key press goes into a text field (shortcuts then stay out of the way), the same test everywhere
const TYPING_FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
const typingIn = e => !!e.target?.closest?.(TYPING_FIELDS);
// C10: a call to the votes helper as the tool pages make it. A read gives up after 15 seconds; a write is left
// alone (one that timed out may still have been saved). Signed out (401 "Nicht angemeldet"), signedOut() runs,
// and a text it returns becomes the error. Returns the answer's JSON, else throws with the helper's own error.
async function helperCall(base, path, body, headers = {}, signedOut) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    ...(!body && { signal: AbortSignal.timeout(15000) }),
    headers: memberHeaders({ ...headers, ...(body && { 'Content-Type': 'application/json' }) }),
    ...(body && { body: JSON.stringify(body) })
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && /Nicht angemeldet/.test(data.error || '') && signedOut) {
    const text = signedOut();
    if (typeof text === 'string') throw new Error(text);
  }
  if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
  return data;
}
// Q20/Q21: the person a tool page starts with: your sign-in first, else the person you use in the Plan
// (a shared column like MaRyo stays out, it is two people)
function ownPersonIn(people) {
  const mine = typeof Identity !== 'undefined' ? Identity.myPeople() : [];
  return [...mine, stash.get('ownPerson'), stash.get('soloPerson')].find(p => p && people.includes(p)) || '';
}
// Q42: a copy button says "Kopiert ✓" for a moment, the same on every page
function flashCopied(button) {
  if (!button) return;
  clearTimeout(button.copiedTimer);
  if (button.dataset.copyLabel === undefined) button.dataset.copyLabel = button.innerHTML;
  button.textContent = 'Kopiert ✓';
  button.copiedTimer = setTimeout(() => {
    button.innerHTML = button.dataset.copyLabel;
    delete button.dataset.copyLabel;
  }, 1600);
}
// Ladeplatzhalter (18 Dec): while a part loads, its status box shows grey shapes of what comes instead of
// "Lädt …". The words stay for screen readers; the next text the page writes into the box replaces both.
const LOADING_SHAPES = {
  boerse: '<span class="sk-tiles">' + '<i></i>'.repeat(3) + '</span>' + '<i class="sk-row"></i>'.repeat(5),
  cards:
    '<span class="sk-card"><b class="sk-cover"></b><span><b class="sk-t"></b><b></b><b class="sk-s"></b></span></span>'.repeat(
      3
    ),
  tiles: '<span class="sk-grid">' + '<i></i>'.repeat(6) + '</span>',
  quiz: '<i class="sk-q"></i>' + '<i class="sk-a"></i>'.repeat(4)
};
function showLoading(box, shape, text = 'Lädt …') {
  if (box)
    box.innerHTML = `<span class="sk-label">${esc(text)}</span><span class="sk" aria-hidden="true">${LOADING_SHAPES[shape]}</span>`;
}
// O1: a status box written into the page as data-loading="cards" shows the shapes from the start (common.js runs
// before the page's own script, which then replaces them as usual)
for (const box of globalThis.document?.querySelectorAll?.('[data-loading]') || [])
  showLoading(box, box.dataset.loading, box.textContent.trim());
// Q40: a part of a page that couldn't be reached tries once more by itself after a minute, and offers the button
// at once ("Versuchs in einer Minute nochmal" becomes "Neuer Versuch in einer Minute")
function retrySoon(box, load) {
  if (!box || box.querySelector('.retry-soon')) return;
  for (const node of box.childNodes)
    if (node.nodeType === 3)
      node.textContent = node.textContent.replace(
        'Versuchs in einer Minute nochmal.',
        'Neuer Versuch in einer Minute.'
      );
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pill retry-soon';
  button.textContent = 'Nochmal versuchen';
  const go = () => {
    clearTimeout(timer);
    button.onclick = null;
    button.remove();
    load();
  };
  const timer = setTimeout(go, 60000);
  button.onclick = go;
  box.append(' ', button);
}
// Q41: the last script errors of this browser (page, time, message), for "Fehlerbericht kopieren" in the Plan's help.
// Long token-like strings and anything after token=, code= or key= are cut out before anything is kept.
const ERROR_LOG = 'errorLog';
const cleanError = text =>
  String(text || '')
    .replace(/((?:token|code|key|secret|pin)=)[^&\s]+/gi, '$1…')
    .replace(/[A-Za-z0-9_\-.]{32,}/g, '…')
    .slice(0, 300);
function logError(message) {
  try {
    const list = JSON.parse(localStorage.getItem(ERROR_LOG) || '[]').slice(-19);
    list.push({
      at: new Date().toISOString(),
      page: location.pathname.split('/').pop() || 'index.html',
      message: cleanError(message)
    });
    localStorage.setItem(ERROR_LOG, JSON.stringify(list));
  } catch {}
}
if (typeof addEventListener === 'function') {
  addEventListener(
    'error',
    e => e.message && logError(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`)
  );
  addEventListener('unhandledrejection', e => logError('Promise: ' + (e.reason?.message || e.reason)));
}
function errorReport() {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(ERROR_LOG) || '[]');
  } catch {}
  return [
    `Fehlerbericht · ${new Date().toLocaleString('de-DE')} · ${navigator.userAgent}`,
    ...(list.length ? list.map(x => `${x.at} ${x.page}: ${x.message}`) : ['Keine Fehler gespeichert.'])
  ].join('\n');
}
// V67: the pages' CSP allows no inline styles, so markup carries its dynamic styles (a person's colour, a width) as
// data-css="…" and this sets them through the style object, which the CSP permits. Runs for what the page
// starts with and for everything added later, before the browser draws it.
function applyCss(root) {
  if (root.nodeType !== 1) return;
  for (const el of [root, ...root.querySelectorAll('[data-css]')])
    if (el.hasAttribute?.('data-css')) {
      el.style.cssText = el.getAttribute('data-css');
      el.removeAttribute('data-css');
    }
}
if (typeof document !== 'undefined' && typeof MutationObserver === 'function') {
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'attributes') applyCss(m.target);
      else for (const node of m.addedNodes) applyCss(node);
    }
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-css']
  });
  if (document.documentElement) applyCss(document.documentElement);
}
// S4: on a phone, sharing opens the system's share sheet (Discord and the like); elsewhere it copies.
// Returns 'shared', 'copied' or 'cancelled' (the sheet was closed without picking anything).
async function shareOrCopy(text) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches)
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  await navigator.clipboard.writeText(text);
  return 'copied';
}
const pictureFile = heading =>
  heading
    .replace(/[^\p{L}\p{N}\s.-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-') + '.png';
function savePicture(blob, heading) {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: pictureFile(heading)
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// Puts a picture (a promise of a PNG blob) on the clipboard: 'copied'. Safari only allows it within the tap, so it
// gets the promise; everything else gets the finished picture. Opera reports success but its clipboard stays empty
// (25 December 2026, with either): there the picture is shown to copy with a right click, 'shown'.
async function copyPicture(picture, heading) {
  if (/\bOPR\//.test(navigator.userAgent)) {
    showPicture(await picture, heading);
    return 'shown';
  }
  const png = /^Apple/.test(navigator.vendor) ? picture : await picture;
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  return 'copied';
}
function showPicture(blob, heading) {
  const src = URL.createObjectURL(blob);
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg picture-dlg';
  dlg.setAttribute('aria-labelledby', 'pictureTitle');
  dlg.innerHTML = `<h2 id="pictureTitle">Bild für Discord</h2>
    <p>Rechtsklick auf das Bild, „Bild kopieren“, dann in Discord mit Strg+V einfügen.</p>
    <img src="${esc(src)}" alt="${esc(heading)}">
    <div class="dlg-row dlg-foot"><button type="button" class="pill primary">Herunterladen</button><button type="button" class="pill" value="cancel">Schließen</button></div>`;
  const [save, close] = dlg.querySelectorAll('button');
  save.onclick = () => savePicture(blob, heading);
  close.onclick = () => dlg.close();
  dlg.onclose = () => {
    URL.revokeObjectURL(src);
    dlg.remove();
  };
  document.body.append(dlg);
  dlg.showModal();
}
if (typeof document !== 'undefined' && typeof HTMLDialogElement === 'function') {
  // S6: the back gesture (or button) closes the open dialog instead of leaving the page. Opening one adds a
  // history entry; closing it any other way takes that entry back out, so back works as before afterwards.
  const openDialogs = [];
  let ownBack = 0;
  addEventListener('popstate', () => {
    if (ownBack) return void ownBack--;
    const top = openDialogs.at(-1);
    if (!top) return;
    top.closedByBack = true;
    top.close();
  });
  const showModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () {
    showModal.call(this);
    if (!this.open || openDialogs.includes(this)) return;
    openDialogs.push(this);
    history.pushState({ ...history.state, dialog: openDialogs.length }, '');
    this.addEventListener(
      'close',
      () => {
        openDialogs.splice(openDialogs.indexOf(this), 1);
        if (this.closedByBack) delete this.closedByBack;
        else if (history.state?.dialog) {
          ownBack++;
          history.back();
        }
      },
      { once: true }
    );
  };
  // S17: "Zum Inhalt springen" as the first stop for the keyboard, visible only while it has focus
  const addSkipLink = () => {
    const main = document.querySelector('main');
    if (!main || document.querySelector('.skip-link')) return;
    if (!main.id) main.id = 'inhalt';
    main.tabIndex = -1;
    const link = Object.assign(document.createElement('a'), {
      className: 'skip-link',
      href: '#' + main.id,
      textContent: 'Zum Inhalt springen'
    });
    link.addEventListener('click', e => {
      e.preventDefault();
      main.focus();
    });
    document.body.prepend(link);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addSkipLink);
  else addSkipLink();
}

// H14: with a mouse, a button's title shows as a short hint in the page's style instead of the browser's late,
// small box. The title moves to data-tip while shown (so the browser's own doesn't appear too) and comes back after.
if (typeof document !== 'undefined' && globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches) {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  let tipFor = null,
    tipTimer = 0;
  const hideTip = () => {
    clearTimeout(tipTimer);
    tip.remove();
    if (tipFor) {
      if (!tipFor.hasAttribute('title')) tipFor.title = tipFor.dataset.tip;
      delete tipFor.dataset.tip;
      tipFor = null;
    }
  };
  document.addEventListener('mouseover', e => {
    const el = e.target.closest?.('[title], [data-tip]');
    if (el === tipFor) return;
    hideTip();
    if (!el?.title.trim() || el.matches('svg *, iframe, img')) return;
    tipFor = el;
    el.dataset.tip = el.title;
    if (!el.hasAttribute('aria-label') && !el.textContent.trim()) el.setAttribute('aria-label', el.title);
    el.removeAttribute('title');
    tipTimer = setTimeout(() => {
      if (tipFor !== el || !el.isConnected) return;
      tip.textContent = el.dataset.tip;
      (el.closest('dialog[open], [popover]') || document.body).append(tip);
      const r = el.getBoundingClientRect(),
        t = tip.getBoundingClientRect();
      const below = r.bottom + 6 + t.height <= innerHeight;
      tip.style.top = (below ? r.bottom + 6 : r.top - 6 - t.height) + 'px';
      tip.style.left = Math.max(6, Math.min(innerWidth - t.width - 6, r.left + r.width / 2 - t.width / 2)) + 'px';
    }, 350);
  });
  document.addEventListener('mouseout', e => tipFor && !tipFor.contains(e.relatedTarget) && hideTip());
  for (const type of ['mousedown', 'keydown', 'scroll', 'blur']) addEventListener(type, hideTip, true);
}
