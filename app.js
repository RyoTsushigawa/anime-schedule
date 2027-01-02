// Main page, part 1 of 10 (index.html loads app.js, then app-*.js in order; they share one global scope; app-season.js is part 1b):
// state, accounts and list sync settings, loading the week (AniList, LiveChart, covers), streaming links,
// search, watch times and delays, and drawing the schedule (render).
// icons used in more than one place
// kept by reference: the Edit bar carries it inside the week line, which every render rebuilds
const editScopeBox = $('editScope');
const MOVE_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>';
const AWAY_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="10" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 21c0-3.9 3.1-7 7-7 1.4 0 2.7.4 3.8 1.1M16 17l5 5M21 17l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const returningVisitor = (() => {
  try {
    return Object.keys(localStorage).some(k => k === 'tabs' || k.startsWith('sheet:') || k.startsWith('week:'));
  } catch {
    return false;
  }
})();
const QUERY = `query ($page: Int, $from: Int, $to: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
      airingAt episode
      media {
        id idMal isAdult siteUrl episodes duration
        title { romaji english }
        synonyms
        coverImage { medium }
        externalLinks { site url }
      }
    }
  }
}`;
const cache = new Map();
let weekOffset = 0;
let mode = 'solo';
let soloPerson = DEFAULT_PERSON;
const selectedPeople = new Set([DEFAULT_PERSON]);
try {
  mode = localStorage.getItem('mode') === 'group' ? 'group' : 'solo';
  soloPerson = localStorage.getItem('soloPerson') || DEFAULT_PERSON;
  const saved = JSON.parse(localStorage.getItem('people'));
  if (Array.isArray(saved)) {
    selectedPeople.clear();
    saved.filter(p => typeof p === 'string').forEach(p => selectedPeople.add(p));
  }
} catch {}
// a first visitor is nobody yet: until they pick a name they see the whole group, and no one's progress or Catch-up
// (not for the automatic runs: the daily post and the site check read the default person's plan)
let guest = false;
try {
  guest =
    !navigator.webdriver &&
    !localStorage.getItem('soloPerson') &&
    (localStorage.getItem('guest') === '1' || !returningVisitor);
  if (guest) {
    localStorage.setItem('guest', '1');
    mode = 'group';
    selectedPeople.clear();
  }
} catch {}
// a guest only looks: no Abwesend or Verspätung to enter (plan.css body.guest)
document.body.classList.toggle('guest', guest);
const malLoginCode = new URLSearchParams(location.hash.slice(1)).get('mal_login');
if (malLoginCode) history.replaceState(null, '', location.pathname + location.search);
const listService = () => (auth?.provider === 'mal' ? 'MyAnimeList' : 'AniList');
// The Guckplan person of the connected account, from the "Wer ist wer" list (wrapped-profiles.json, as in
// Wrapped and the friend lists); RyoTsushigawa is MaRyo. null when the account isn't listed there.
let profileList = {};
// U: what each AniList account in "Wer ist wer" has watched of this week's shows (read-only, public lists):
// an episode that everyone who watches it has already ticked before its slot is skipped like a "Skip".
// Per account: mediaId → [progress, AniList's updatedAt in seconds], so a tick during the slot is told from one before.
let groupSeen = new Map(),
  groupSeenFor = '',
  groupSeenAt = 0;
const GROUP_SEEN_KEY = 'groupSeen:v2',
  GROUP_SEEN_MS = 10 * 60000;
async function refreshGroupSeen(ids) {
  const accounts = [
    ...new Set(
      Object.values(profileList || {})
        .flat()
        .filter(a => a?.provider === 'anilist' && a.name)
        .map(a => a.name)
    )
  ];
  const key = [...new Set(ids)].sort().join(',');
  if (!accounts.length || !key || (key === groupSeenFor && Date.now() - groupSeenAt < GROUP_SEEN_MS)) return false;
  const acctKey = accounts.join(',');
  const stamp = m => JSON.stringify([...m].map(([k, v]) => [k, [...v]]).sort());
  try {
    const saved = JSON.parse(sessionStorage.getItem(GROUP_SEEN_KEY) || 'null');
    if (
      saved &&
      saved.key === key &&
      saved.accounts === acctKey &&
      Number.isFinite(saved.at) &&
      Date.now() - saved.at < GROUP_SEEN_MS &&
      Array.isArray(saved.data)
    ) {
      const restored = new Map(saved.data.map(([u, entries]) => [u, new Map(entries)]));
      const changed = stamp(restored) !== stamp(groupSeen);
      groupSeen = restored;
      groupSeenFor = key;
      groupSeenAt = saved.at;
      return changed;
    }
  } catch {}
  groupSeenFor = key;
  groupSeenAt = Date.now();
  const next = new Map();
  await Promise.all(
    accounts.map(async user => {
      try {
        const d = await anilist(
          'query ($user: String, $ids: [Int]) { Page(perPage: 50) { mediaList(userName: $user, mediaId_in: $ids, type: ANIME) { mediaId progress updatedAt } } }',
          { user, ids: key.split(',').map(Number) }
        );
        next.set(
          user.toLowerCase(),
          new Map((d.Page?.mediaList || []).map(e => [e.mediaId, [e.progress || 0, e.updatedAt || 0]]))
        );
      } catch {}
    })
  );
  const changed = stamp(next) !== stamp(groupSeen);
  groupSeen = next;
  try {
    sessionStorage.setItem(
      GROUP_SEEN_KEY,
      JSON.stringify({ at: groupSeenAt, key, accounts: acctKey, data: [...next].map(([u, m]) => [u, [...m]]) })
    );
  } catch {}
  return changed;
}
// everyone who watches it has an AniList account in "Wer ist wer" and is at this episode or further
// (MaRyo: both accounts), ticked before at (the slot's start); one person without a readable list and it stays in
// the plan. A tick during the evening never turns that show into a skip, and one before stays a skip after the slot.
function seenByAll(who, mediaId, episode, at) {
  if (!who?.length || !mediaId || !groupSeen.size || at == null) return false;
  return who.every(p => {
    const accounts = (profileList?.[p] || []).filter(a => a?.provider === 'anilist' && a.name);
    return (
      accounts.length &&
      accounts.every(a => {
        const [progress = 0, updated = 0] = groupSeen.get(a.name.toLowerCase())?.get(mediaId) || [];
        // no update time known: only before the slot, as before
        return progress >= episode && (updated ? updated * 1000 < at : at > Date.now());
      })
    );
  });
}
function accountPerson() {
  if (!auth?.name) return null;
  const provider = auth.provider === 'mal' ? 'mal' : 'anilist',
    name = auth.name.toLowerCase();
  for (const [person, list] of Object.entries(profileList))
    if (
      (Array.isArray(list) ? list : []).some(
        a => (a?.provider || 'anilist') === provider && String(a?.name || '').toLowerCase() === name
      )
    )
      return person;
  return name === DEFAULT_ANILIST.toLowerCase() ? DEFAULT_PERSON : null;
}
function ownPerson() {
  const listed = accountPerson();
  if (listed) return listed;
  let person = stash.get('ownPerson');
  if (person || !auth?.name) return person || soloPerson;
  person = auth.name.toLowerCase() === DEFAULT_ANILIST.toLowerCase() ? DEFAULT_PERSON : soloPerson;
  stash.set('ownPerson', person);
  return person;
}
// ✓ and Droppen write to the connected list: only for shows its person watches in the Guckplan, or that are on
// that list already (in the group view or another person's Solo plan you also see shows you don't watch).
// An account not in "Wer ist wer": ✓ only in the Solo view (and for shows on its list).
// one name per show on screen (cards, Verspätung, day editor): AniList's, the Guckplan's only without it.
// Saved moves and the Discord text keep the Guckplan's name.
const cardTitle = (show, m) => m?.title?.english || m?.title?.romaji || show?.english || show?.romaji || '';
const ownShow = (id, who) => {
  // a show of its own ("Anime hinzufügen" without AniList) is on no list: no check mark, drop or score
  if (!(Number(id) > 0)) return false;
  if (!who?.length || myProgress.has(Number(id)) || knownEntries.has(Number(id))) return true;
  const person = accountPerson();
  return person ? who.includes(person) : mode === 'solo' && who.includes(soloPerson);
};
// while editing, every show of the group is on screen: a move changes the group's slots, hidden ones included
const editingAll = () => !!$('moveButtons')?.checked && typeof canMove === 'function' && canMove();
const activePeople = () => (mode === 'solo' ? [soloPerson].filter(Boolean) : [...selectedPeople]);
const ANILIST_CLIENT_ID = 54702;
let accounts = [];
let auth = null;
try {
  accounts = JSON.parse(localStorage.getItem('anilistAccounts')) || [];
  const single = JSON.parse(localStorage.getItem('anilistAuth'));
  if (single && !accounts.length) accounts = [single];
  stash.drop('anilistAuth');
} catch {}
try {
  accounts.push(...(JSON.parse(localStorage.getItem('malAccounts')) || []).filter(a => a.provider === 'mal'));
} catch {}
{
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.get('access_token')) {
    auth = { token: params.get('access_token'), expires: Date.now() + Number(params.get('expires_in') || 0) * 1000 };
    accounts.push(auth);
    history.replaceState(null, '', location.pathname + location.search);
    let back = null;
    try {
      back = sessionStorage.getItem('anilistReturn');
      sessionStorage.removeItem('anilistReturn');
    } catch {}
    if (back && back.startsWith(location.origin + '/')) {
      stash.set('anilistAccounts', JSON.stringify(accounts.filter(a => a.provider !== 'mal')));
      location.replace(back);
    }
  }
}
accounts = accounts.filter(a => !a.expires || a.expires > Date.now());
if (!auth) {
  let active = null;
  let provider = 'anilist';
  try {
    provider = localStorage.getItem('listProvider') || 'anilist';
    active = localStorage.getItem(provider === 'mal' ? 'malActive' : 'anilistActive');
  } catch {}
  auth = accounts.find(a => a.name === active && (a.provider || 'anilist') === provider) || accounts[0] || null;
}
function saveAccounts() {
  try {
    localStorage.setItem('anilistAccounts', JSON.stringify(accounts.filter(a => a.provider !== 'mal')));
    localStorage.setItem('malAccounts', JSON.stringify(accounts.filter(a => a.provider === 'mal')));
    localStorage.setItem('listProvider', auth?.provider || 'anilist');
    try {
      if (auth) localStorage.setItem(auth.provider === 'mal' ? 'malActive' : 'anilistActive', auth.name || '');
    } catch {}
  } catch {}
}
saveAccounts();
const accountKey = account => `${account?.provider || 'anilist'}:${account?.name || ''}`;
let syncPairs = stash.json('listSyncPairs', {});
function syncTargetFor(account) {
  const pair = syncPairs[accountKey(account)];
  return pair?.enabled
    ? accounts.find(
        a => accountKey(a) === pair.target && (a.provider || 'anilist') !== (account?.provider || 'anilist')
      )
    : null;
}
function updateSyncControls() {
  const candidates = auth ? accounts.filter(a => (a.provider || 'anilist') !== (auth.provider || 'anilist')) : [];
  $('listSyncSection').hidden = !candidates.length;
  const pair = syncPairs[accountKey(auth)];
  $('syncTarget').replaceChildren(
    new Option('Konto wählen', ''),
    ...candidates.map(a => new Option(`${a.provider === 'mal' ? 'MAL' : 'AniList'} · ${a.name}`, accountKey(a)))
  );
  $('syncTarget').value = pair?.target || '';
  $('syncBoth').checked = !!syncTargetFor(auth);
  $('syncBoth').disabled = !$('syncTarget').value;
}
const myProgress = new Map();
let accountLoading = false;
const DEFAULT_ANILIST = 'RyoTsushigawa';
let view = 'week';
$('anilistUser').value = DEFAULT_ANILIST;
try {
  view = ['catchup', 'pace', 'score'].includes(localStorage.getItem('view')) ? localStorage.getItem('view') : 'week';
  $('anilistUser').value = localStorage.getItem('anilistUser') ?? DEFAULT_ANILIST;
} catch {}
// Explicit navigation (Season Preview, ?view= links) overrides the last saved view.
// Unknown query values must not change the user's saved selection.
const requestedView = new URLSearchParams(location.search).get('view');
if (['week', 'catchup', 'pace', 'score'].includes(requestedView)) view = requestedView;
let streamsDe = null;
// streams-de.json as loaded, and the release times the group noted itself (streamsDe is both together)
let streamsFile = null,
  ownReleases = [];
const applyOwnReleases = () => {
  streamsDe = withOwnReleases(streamsFile, ownReleases);
};
titleSource = id => streamsDe?.status?.[id]?.titles;
let fallbackLinks = { byAnilist: {} };
// N55: link fixes taken over from reports (link-fixes.json), applied on top of the generated links
let linkFixes = [];
let sourceHealth = null;
(() => {
  const SH_KEY = 'sourceHealth.cache',
    SH_TTL = 30 * 60000;
  try {
    const cached = JSON.parse(localStorage.getItem(SH_KEY) || 'null');
    if (cached && typeof cached.aniworld === 'string' && Date.now() - Date.parse(cached.checked) < SH_TTL) {
      sourceHealth = cached;
      return;
    }
  } catch {}
  (typeof VOTES_URL === 'string'
    ? fetch(VOTES_URL + '/source-health', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
    : Promise.resolve(null)
  )
    .then(
      data =>
        data ||
        fetch('source-health.json', { cache: 'no-cache' })
          .then(r => (r.ok ? r.json() : null))
          .catch(() => null)
    )
    .then(data => {
      sourceHealth = data;
      if (data && typeof data.aniworld === 'string') {
        stash.set(SH_KEY, JSON.stringify(data));
      }
      if (aniWorldDown()) safeLoad(true);
    })
    .catch(() => {});
})();
function aniWorldDown() {
  const age = Date.now() - Date.parse(sourceHealth?.checked);
  return sourceHealth?.aniworld === 'down' && age >= 0 && age < 90 * 60000;
}
const fallbackSources = new Map();
try {
  for (const [person, value] of Object.entries(JSON.parse(localStorage.getItem('fallbackSources') || '{}')))
    if (['aniworld', 'torrent'].includes(value)) fallbackSources.set(person, value);
} catch {}
const fallbackChoice = person =>
  fallbackSources.get(person) || (person.toLowerCase() === 'rei' ? 'torrent' : 'aniworld');
function updateFallbackControls() {
  const people = activePeople();
  const selected = new Set(people.map(fallbackChoice));
  const mixed = selected.size > 1;
  for (const b of document.querySelectorAll('[data-fallback-source]')) {
    b.setAttribute('aria-pressed', String(!mixed && selected.has(b.dataset.fallbackSource)));
    b.disabled = !people.length;
  }
  const group = document.querySelector('[data-fallback-group]');
  if (group) group.dataset.mixed = String(mixed);
  const note = document.getElementById('fallbackMixed');
  if (note) note.hidden = !mixed;
  updatePrimeControls();
}
for (const b of document.querySelectorAll('[data-fallback-source]'))
  b.onclick = () => {
    for (const person of activePeople()) fallbackSources.set(person, b.dataset.fallbackSource);
    stash.set('fallbackSources', JSON.stringify(Object.fromEntries(fallbackSources)));
    updateFallbackControls();
    redraw();
  };
const primeChoices = new Map();
try {
  for (const [person, value] of Object.entries(JSON.parse(localStorage.getItem('primeChoices') || '{}')))
    if (value === 'torrent') primeChoices.set(person, value);
} catch {}
const primeChoice = person => primeChoices.get(person) || 'prime';
function updatePrimeControls() {
  const people = activePeople();
  const selected = new Set(people.map(primeChoice));
  const mixed = selected.size > 1;
  for (const b of document.querySelectorAll('[data-prime-choice]')) {
    b.setAttribute('aria-pressed', String(!mixed && selected.has(b.dataset.primeChoice)));
    b.disabled = !people.length;
  }
  const group = document.querySelector('[data-prime-group]');
  if (group) group.dataset.mixed = String(mixed);
  const note = document.getElementById('primeMixed');
  if (note) note.hidden = !mixed;
}
for (const b of document.querySelectorAll('[data-prime-choice]'))
  b.onclick = () => {
    for (const person of activePeople()) {
      if (b.dataset.primeChoice === 'torrent') primeChoices.set(person, 'torrent');
      else primeChoices.delete(person);
    }
    stash.set('primeChoices', JSON.stringify(Object.fromEntries(primeChoices)));
    updatePrimeControls();
    redraw();
  };
async function loadLinkFixes() {
  try {
    const response = await fetch('link-fixes.json', { cache: 'no-cache' });
    const data = response.ok ? await response.json() : null;
    linkFixes = Array.isArray(data?.fixes)
      ? data.fixes.filter(
          f => Number.isSafeInteger(f?.anilistId) && /^https:\/\//.test(f.to || '') && (f.from || f.service)
        )
      : [];
  } catch {}
}
// the reported link (same address, else the same service) gets the fixed address
function fixLinks(links, id) {
  for (const fix of linkFixes) {
    if (fix.anilistId !== id) continue;
    const link = links.find(l => l.url === fix.from) || links.find(l => l.label === fix.service);
    if (link) link.url = fix.to;
  }
  return links;
}
async function loadFallbackLinks() {
  try {
    const response = await fetch('fallback-links.json');
    if (!response.ok) return;
    const data = await response.json();
    if (data?.byAnilist && typeof data.byAnilist === 'object') {
      fallbackLinks = data;
      MAL.seed(data);
    }
  } catch {}
}
let tabs = [];
const SERVICES = [
  {
    match: /crunchyroll/i,
    label: 'Crunchyroll',
    color: '#ff5e00',
    wo: 'C',
    main: true,
    search: 'https://www.crunchyroll.com/search?q='
  },
  {
    match: /netflix/i,
    label: 'Netflix',
    color: '#e50914',
    wo: 'N',
    main: true,
    search: 'https://www.netflix.com/search?q='
  },
  {
    match: /amazon|prime video|^prime$/i,
    label: 'Prime',
    color: '#0578ff',
    wo: 'AM',
    main: true,
    search: 'https://www.primevideo.com/search/?phrase='
  },
  { match: /youtube/i, label: 'YouTube', color: '#ff0000', wo: 'Y', main: true },
  {
    match: /disney/i,
    label: 'Disney+',
    color: 'var(--disney)',
    wo: 'D+',
    main: true,
    search: 'https://www.disneyplus.com/search?q='
  },
  { match: /hidive/i, label: 'HIDIVE', color: '#00aeef', wo: 'H' },
  { match: /^adn$|animation digital network/i, label: 'ADN', color: '#0095ff', wo: 'ADN' }
];
const dataNotes = new Map();
const dataStamps = new Map(); // N39: when this page last got fresh data
function setNote(source, text) {
  if ((dataNotes.get(source) || null) === (text || null)) return false;
  text ? dataNotes.set(source, text) : dataNotes.delete(source);
  return true;
}
const unreachable = name => (navigator.onLine === false ? 'Du bist offline' : `${name} antwortet nicht`);
const DAY_NAMES = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const dayName = date => DAY_NAMES[date.getDay()];
const DISCORD_PINGS = { sophie: '<@&1554739610628923452>' };
const shortDayName = date => dayName(date).slice(0, 2);
const shortDayDate = date => `${shortDayName(date)}, ${germanDate(date)}`;
const savedAt = time => `${shortDayName(new Date(time))} ${clockHM.format(new Date(time))}`;
function notesHtml(scoped = []) {
  // notes starting with "~" are only information (e.g. the LiveChart stand-in): one quiet line, no warning box
  const all = [...new Set([...dataNotes].filter(([k]) => !k.includes(':') || scoped.includes(k)).map(([, t]) => t))];
  const loud = all.filter(t => !t.startsWith('~')),
    quiet = all.filter(t => t.startsWith('~')).map(t => t.slice(1));
  return (
    (loud.length ? `<div class="datanote" role="status">${loud.map(t => `<div>${esc(t)}</div>`).join('')}</div>` : '') +
    (quiet.length ? `<p class="datanote-quiet" role="status">${quiet.map(esc).join(' · ')}</p>` : '')
  );
}
const failed = text =>
  html`<div class="status">${text}<br /><button class="pill retry">Nochmal versuchen</button></div>`;
let syncFeedbackCount = 0,
  syncFeedbackTimer = null;
function setSyncFeedback(active, label = 'Guckplan wird abgeglichen …') {
  const el = $('refreshFeedback');
  if (!el) return;
  syncFeedbackCount = Math.max(0, syncFeedbackCount + (active ? 1 : -1));
  if (syncFeedbackCount > 0) {
    if ($('refreshFeedbackText') && active) $('refreshFeedbackText').textContent = label;
    if (el.hidden && !syncFeedbackTimer) {
      syncFeedbackTimer = setTimeout(() => {
        syncFeedbackTimer = null;
        if (syncFeedbackCount > 0) el.hidden = false;
      }, 140);
    }
  } else {
    clearTimeout(syncFeedbackTimer);
    syncFeedbackTimer = null;
    el.hidden = true;
  }
}
const safeLoad = (refresh = false) => (typeof load === 'function' ? load(refresh) : Promise.resolve());
const sheets = new Map();
const sheetFor = tab => {
  const key = tab.gid + ':' + (tab.catalogGid || '');
  if (!sheets.has(key)) {
    const cached = typeof cachedPlanInfo === 'function' ? cachedPlanInfo(tab, false, {}) : null;
    if (cached) {
      dataStamps.set('sheet', Math.max(dataStamps.get('sheet') || 0, cached.at));
      sheets.set(key, Promise.resolve(cached.plan));
      if (typeof quietCheckPlan === 'function') {
        setSyncFeedback(true, 'Guckplan wird abgeglichen …');
        quietCheckPlan(tab)
          .then(
            result => {
              if (result?.checked) dataStamps.set('sheet', Date.now());
              if (!result?.plan) return;
              stash.set('sheet:' + key, JSON.stringify(result.plan));
              sheets.set(key, Promise.resolve(result.plan));
              safeLoad(true);
            },
            () => {}
          )
          .finally(() => setSyncFeedback(false));
      }
      return sheets.get(key);
    }
    const onChange = fresh => {
      sheets.set(key, Promise.resolve(fresh));
      safeLoad(true);
    };
    const onFresh = e => {
      if (
        setNote(
          'sheet ' + tab.gid,
          e && `${unreachable('Google Sheets')}: „${tab.name}“ wie zuletzt in diesem Browser gespeichert.`
        )
      )
        safeLoad(true);
    };
    sheets.set(
      key,
      savedOrFresh(
        'sheet:' + key,
        () =>
          loadPlan(tab).then(v => {
            dataStamps.set('sheet', Date.now());
            return v;
          }),
        onChange,
        onFresh
      ).catch(e => {
        sheets.delete(key);
        throw e;
      })
    );
  }
  return sheets.get(key);
};
async function forceRefreshSchedule(which = 'all') {
  setSyncFeedback(true, which === 'anilist' ? 'AniList wird aktualisiert …' : 'Guckplan wird aktualisiert …');
  try {
    if (which === 'all' || which === 'sheet') {
      if (typeof invalidatePlanCache === 'function') invalidatePlanCache();
      sheets.clear();
      try {
        const list = await guckplanTabs({ fresh: true });
        if (list?.length) {
          tabs = list;
          stash.set('tabs', JSON.stringify(list));
        }
      } catch {}
    }
    if (which === 'all' || which === 'anilist') {
      groupSeenFor = '';
      groupSeenAt = 0;
      try {
        sessionStorage.removeItem(GROUP_SEEN_KEY);
      } catch {}
      const start = weekStart(weekOffset);
      const lastWeek = new Date(start);
      lastWeek.setDate(lastWeek.getDate() - 7);
      for (const w of [lastWeek, start]) {
        forgetWeek(w);
        stash.drop('week:' + w.getTime());
      }
      await refreshSiteData();
    }
    return await safeLoad(true);
  } finally {
    setSyncFeedback(false);
  }
}
const berlinWatchClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23'
});
function watchEvening(at = new Date()) {
  const civil = Object.fromEntries(berlinWatchClock.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return new Date(civil.year, civil.month - 1, civil.day - (civil.hour < NIGHT_UNTIL ? 1 : 0));
}
function weekStart(offset) {
  const d = watchEvening();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
  return d;
}
const WEEK_CACHE_MS = 30 * 60 * 1000;
const WEEK_KEEP_MS = 7 * 86400 * 1000;
function weekCacheMs(start, now = Date.now()) {
  const weekEnd = start.getTime() + 7 * 86400000;
  // Past weeks already aired and won't change
  if (now > weekEnd + 86400000) return WEEK_KEEP_MS;
  // Mid/late season (week 4+, after the 3-episode rule): airtimes are settled
  const tab = tabs.length ? tabFor(tabs, start) : null;
  const tabStart = typeof seasonStartOf === 'function' ? seasonStartOf(tab) : tab?.start;
  if (Number.isFinite(tabStart)) {
    const daysIn = (now - tabStart) / 86400000;
    if (daysIn >= 24 && daysIn <= 110) return 3 * 3600000;
  }
  return WEEK_CACHE_MS;
}
const fallbackWeeks = new Set();
const lagOf = id => streamsDe?.release?.[id]?.lag || 0;
let trailerWatch = null;
// An AniList-like show from LiveChart's status (streams-de.json)
const statusMedia = (id, status) => ({
  id: Number(id),
  idMal: fallbackLinks.byAnilist[id]?.malId,
  isAdult: false,
  episodes: status.airingStatus?.episodes || null,
  title: { romaji: status.titles[0], english: status.titles[1] || status.titles[0] },
  synonyms: status.titles,
  siteUrl: status.url || `https://anilist.co/anime/${id}`,
  coverImage: { medium: coverFor(id) },
  externalLinks: []
});
// Observed regional dates are authoritative for a delayed service, including
// the episodes still pending after the Japanese finale. Their numbers are
// already normalized by the refresh; subtract the lag only when rendering.
function regionalAirings() {
  const items = [];
  for (const [id, r] of Object.entries(streamsDe?.release || {})) {
    const status = streamsDe.status?.[id],
      total = status?.airingStatus?.episodes;
    if (!r.lag || !status?.titles?.length) continue;
    const seen = new Map([...(status.airings || []), ...(status.next ? [status.next] : [])].map(a => [a.episode, a]));
    for (const a of seen.values()) {
      if (
        !Number.isSafeInteger(a.episode) ||
        a.episode <= r.lag ||
        (total && a.episode > total + r.lag) ||
        !Number.isFinite(a.at)
      )
        continue;
      items.push({ airingAt: a.at - (r.offset || 0), episode: a.episode, media: statusMedia(id, status) });
    }
  }
  return items;
}
function lagTail(start, observed = regionalAirings()) {
  const end = +start + 7 * 86400000;
  return observed.filter(a => a.airingAt * 1000 >= start && a.airingAt * 1000 < end);
}
function preferRegionalAirings(items, start) {
  const observed = regionalAirings();
  const key = a => a.media.id + ':' + a.episode;
  const exact = new Set(observed.map(key));
  const media = new Map(items.map(a => [key(a), a.media]));
  return [
    ...items.filter(a => !exact.has(key(a))),
    ...lagTail(start, observed).map(a => ({ ...a, media: media.get(key(a)) || a.media }))
  ];
}
async function liveChartWeek(start) {
  await streamsReady;
  if (!Object.keys(streamsDe?.status || {}).length) return null;
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  const items = [];
  for (const [id, status] of Object.entries(streamsDe.status)) {
    if (!/^\d+$/.test(id) || !status.titles?.length) continue;
    const seen = new Set();
    for (const airing of [...(status.airings || []), ...(status.next ? [status.next] : [])]) {
      const at = airing.at - (streamsDe.release?.[id]?.offset || 0);
      if (
        !Number.isInteger(airing.episode) ||
        airing.episode < 1 ||
        !Number.isFinite(at) ||
        at * 1000 < start ||
        at * 1000 >= end ||
        seen.has(airing.episode)
      )
        continue;
      seen.add(airing.episode);
      items.push({ airingAt: at, episode: airing.episode, media: statusMedia(id, status) });
    }
  }
  fallbackWeeks.add(start.getTime());
  setNote(
    'week:' + start.getTime(),
    navigator.onLine === false
      ? `Du bist offline: Sendezeiten von LiveChart (${savedAt(Date.parse(streamsDe.statusUpdated || streamsDe.generated))}).`
      : `~Sendezeiten gerade von LiveChart (${savedAt(Date.parse(streamsDe.statusUpdated || streamsDe.generated))}), AniList antwortet nicht. Wechselt von selbst zurück.`
  );
  return items;
}
let readiedWeek = null;
function readyNeighbours(start) {
  if (
    readiedWeek === start.getTime() ||
    navigator.onLine === false ||
    navigator.connection?.saveData ||
    fallbackWeeks.has(start.getTime())
  )
    return;
  readiedWeek = start.getTime();
  const whenIdle = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 3000 }) : setTimeout(f, 1000));
  whenIdle(() => {
    if (document.hidden || readiedWeek !== start.getTime() || view !== 'week') return;
    for (const by of [7, -14]) {
      const week = new Date(start);
      week.setDate(week.getDate() + by);
      fetchWeek(week).catch(() => {});
      for (const tab of activeTabs(tabs, week)) sheetFor(tab).catch(() => {});
    }
    for (const by of [7, -7]) {
      const week = new Date(start);
      week.setDate(week.getDate() + by);
      readyCovers(week).catch(() => {});
    }
  });
}
const readiedCovers = new Set();
async function readyCovers(week) {
  if (navigator.connection?.saveData) return;
  const [items, sheets] = await Promise.all([fetchWeek(week), Promise.all(activeTabs(tabs, week).map(sheetFor))]);
  const people = activePeople();
  const shows = sheets.flatMap(sheet => people.flatMap(p => [...picks(sheet, p)].map(([show]) => show)));
  for (const { media: m } of items) {
    const url = m.coverImage?.medium;
    if (!url || m.isAdult || readiedCovers.has(url)) continue;
    if (!shows.some(s => titleMatches([s.romaji, s.english], mediaTitles(m)))) continue;
    readiedCovers.add(url);
    new Image().src = safeUrl(url);
  }
}
function planIds(start) {
  if (!streamsDe?.status) return null;
  if (!tabs.length) {
    if (start < Date.now() - 28 * 86400000) return null;
  } else {
    // A newly discovered tab may not have been read by the last streams build yet.
    const covered = Array.isArray(streamsDe.planTabGids)
      ? streamsDe.planTabGids.map(String)
      : tabs.length === 1
        ? [String(tabs[0].gid)]
        : [];
    if (!activeTabs(tabs, start).every(t => covered.includes(String(t.gid)))) return null;
  }
  const ids = new Set(
    Object.keys(streamsDe.status)
      .filter(id => /^\d+$/.test(id))
      .map(Number)
  );
  for (const id of personalWatching()) ids.add(id);
  for (const s of addedShows) if (s.anilist > 0) ids.add(s.anilist);
  for (const m of rewatchMedia.values()) if (m?.id && m.status !== 'FINISHED') ids.add(m.id);
  return ids.size ? [...ids].sort((a, b) => a - b) : null;
}
const weekKeys = start => [...cache.keys()].filter(k => String(k).split(':')[0] === String(start.getTime()));
const weekCached = start => weekKeys(start).length > 0;
function savedWeek(start) {
  try {
    const saved = fixTitles(JSON.parse(localStorage.getItem('week:' + start.getTime())));
    return Array.isArray(saved?.items) && Number.isFinite(saved.time) ? saved : null;
  } catch {
    return null;
  }
}
const forgetWeek = start => weekKeys(start).forEach(k => cache.delete(k));
async function fetchWeek(start) {
  await streamsReady;
  const ids = planIds(start);
  const key = start.getTime() + (ids ? ':' + ids.join(',') : '');
  if (!cache.has(key))
    cache.set(
      key,
      downloadWeek(start, ids).catch(e => {
        cache.delete(key);
        throw e;
      })
    );
  return cache.get(key);
}
async function downloadWeek(start, ids) {
  const storeKey = 'week:' + start.getTime();
  let saved = savedWeek(start);
  if (saved && saved.ids && (!ids || ids.some(id => !saved.ids.includes(id)))) saved = null;
  if (saved && Date.now() - saved.time < weekCacheMs(start)) return saved.items;
  if (saved) {
    // Keep displaying the cached schedule while a background refresh retries.
    // A temporary AniList rate limit is informational, not a broken watch plan.
    const refreshSaved = (wait = 60000) => {
      downloadAirings(start, ids).then(
        items => {
          fallbackWeeks.delete(start.getTime());
          storeWeek(storeKey, items, ids);
          const noted = setNote(storeKey, null);
          if (JSON.stringify(items) !== JSON.stringify(saved.items)) {
            cache.set(start.getTime() + (ids ? ':' + ids.join(',') : ''), Promise.resolve(items));
            safeLoad(true);
          } else if (noted) safeLoad(true);
        },
        () => {
          if (
            setNote(
              storeKey,
              `~AniList ist gerade beschäftigt · Sendezeiten vom ${savedAt(saved.time)} werden weiter angezeigt; automatischer neuer Versuch.`
            )
          )
            safeLoad(true);
          setTimeout(() => {
            // A newer refresh or a different week may already have replaced this cache.
            const latest = savedWeek(start);
            if (!latest || latest.time !== saved.time) return;
            if (document.hidden) {
              setTimeout(
                () => {
                  const current = savedWeek(start);
                  if (current?.time === saved.time) refreshSaved(Math.min(wait * 2, 900000));
                },
                Math.min(wait * 2, 900000)
              );
              return;
            }
            refreshSaved(Math.min(wait * 2, 900000));
          }, wait);
        }
      );
    };
    refreshSaved();
    return saved.items;
  }
  let items;
  try {
    items = await downloadAirings(start, ids);
  } catch (e) {
    const fallback = await liveChartWeek(start);
    if (fallback) {
      retryWeek(start, ids);
      return fallback;
    }
    throw new Error(
      navigator.onLine === false
        ? 'Du bist offline, und diese Woche ist in diesem Browser noch nicht gespeichert.'
        : 'AniList antwortet gerade nicht (es begrenzt, wie oft man fragen darf). Versuch es in einer Minute nochmal.'
    );
  }
  storeWeek(storeKey, items, ids);
  fallbackWeeks.delete(start.getTime());
  setNote(storeKey, null);
  return items;
}
// on the LiveChart stand-in, AniList is asked again in the background (1, 2, 4 … up to 15 minutes apart);
// once it answers, the week switches over and the note goes away
function retryWeek(start, ids, wait = 60000) {
  setTimeout(
    () =>
      downloadAirings(start, ids).then(
        items => {
          if (!fallbackWeeks.delete(start.getTime())) return;
          storeWeek('week:' + start.getTime(), items, ids);
          setNote('week:' + start.getTime(), null);
          cache.set(start.getTime() + (ids ? ':' + ids.join(',') : ''), Promise.resolve(items));
          safeLoad(true);
        },
        () => {
          if (fallbackWeeks.has(start.getTime())) retryWeek(start, ids, Math.min(wait * 2, 900000));
        }
      ),
    wait
  );
}
function storeWeek(storeKey, items, ids) {
  try {
    for (const k of Object.keys(localStorage))
      if (k.startsWith('week:') && k !== storeKey) {
        const t = JSON.parse(localStorage.getItem(k))?.time;
        if (!t || Date.now() - t > WEEK_KEEP_MS) localStorage.removeItem(k);
      }
    stash.set(storeKey, JSON.stringify({ time: Date.now(), items, ...(ids && { ids }) }));
  } catch {}
}
const PLAN_QUERY = QUERY.replace('$to: Int)', '$to: Int, $ids: [Int])').replace(
  'sort: TIME)',
  'mediaId_in: $ids, sort: TIME)'
);
// The Guckplan shows' airing times, saved each morning (tools/airings.mjs): read from the site, so AniList is
// asked only for what the file lacks (personal shows, weeks outside it). Older than a day and a half: not used.
let sharedAiringsFile;
const sharedAirings = () =>
  (sharedAiringsFile ??= fetch('airings.json')
    .then(r => (r.ok ? r.json() : null))
    .then(f => (f && Date.now() - f.generated < 36 * 3600000 && Array.isArray(f.airings) ? f : null))
    .catch(() => null));
async function downloadAirings(start, ids) {
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  const from = Math.floor(start / 1000) - 1;
  const to = Math.floor(end / 1000);
  const shared = ids && (await sharedAirings());
  if (shared && from >= shared.from && to <= shared.to) {
    const wanted = new Set(ids),
      known = new Set(shared.ids);
    const items = shared.airings
      .filter(([id, at]) => wanted.has(id) && at > from && at < to && shared.media[id])
      .map(([id, airingAt, episode]) => ({ airingAt, episode, media: structuredClone(shared.media[id]) }));
    const rest = ids.filter(id => !known.has(id));
    if (rest.length) items.push(...(await askAniListAirings(from, to, rest)));
    return items.sort((a, b) => a.airingAt - b.airingAt);
  }
  return askAniListAirings(from, to, ids);
}
async function askAniListAirings(from, to, ids) {
  const items = [];
  for (let page = 1; ; page++) {
    const data = await anilist(ids ? PLAN_QUERY : QUERY, { page, from, to, ...(ids && { ids }) }, undefined, {
      retries: 1,
      timeout: 12000
    });
    items.push(...data.Page.airingSchedules);
    if (!data.Page.pageInfo.hasNextPage) return items;
  }
}
const slotLabel = s => [s?.tag, s?.time].filter(Boolean).join(' ') || 'kein Tag';
const moveButton = (show, slot) =>
  !canMove() || !show
    ? ''
    : `<button class="move" data-move-title="${esc(show.romaji || show.english)}" data-move-name="${esc(show.english || show.romaji)}"
    data-tag="${esc(slot?.tag || '')}" data-time="${esc(slot?.time || '')}" data-moved="${slot?.from ? 1 : ''}" data-skip="${slot?.skip ? 1 : ''}" data-keep-time="${slot?.keepTime ? 1 : ''}"
    data-from-tag="${esc((slot?.from || slot)?.tag || '')}" data-from-time="${esc((slot?.from || slot)?.time || '')}" draggable="true" title="${slot?.by ? `Zuletzt geändert von ${esc(slot.by)}. ` : ''}Verschieben, Doppelt, Lang, Skippen (die Karte lässt sich auch ziehen)" aria-label="Bearbeiten: ${esc(show.english || show.romaji)}">${MOVE_ICON}</button>`;
// LiveChart's note in a few words and in German: "Recap der Folgen 1–6", "3 Wochen keine Folge", the reason after
// "due to" (common ones translated), otherwise the note itself
const NOTE_REASONS = [
  [/sports?\b/i, 'Sportübertragung'],
  [/election/i, 'Wahlberichterstattung'],
  [/news|breaking/i, 'Nachrichten'],
  [/special program/i, 'Sonderprogramm'],
  [/production|circumstances/i, 'Produktionsgründe'],
  [/holiday|new year|break/i, 'Feiertagspause']
];
const noteReason = note => {
  const text = note.text;
  if (/\brecap\b/i.test(text)) {
    const range = text.match(/recap of episodes?\s+(\d+\s*[–-]\s*\d+)/i);
    return 'Recap' + (range ? ` der Folgen ${range[1].replace(/\s*[–-]\s*/, '–')}` : '');
  }
  const why = text.match(/\b(?:due to|because of)\s+(.+?)\.?$/i)?.[1];
  const reason = why && (NOTE_REASONS.find(([re]) => re.test(why))?.[1] || why);
  // "There will be no episode today, next week, or the following week": the weeks it names
  if (/\bno (?:episode|broadcast)\b/i.test(text)) {
    const weeks =
      /\btoday\b|\bthis week\b/i.test(text) + /\bnext week\b/i.test(text) + /\bfollowing week\b/i.test(text);
    return [weeks > 1 ? `${weeks} Wochen keine Folge` : 'diese Woche keine Folge', reason].filter(Boolean).join(': ');
  }
  if (reason) return reason;
  if (/\bspecial\b/i.test(text)) return 'Sonderprogramm';
  // "Today's broadcast is …": the row already sits on that day, so "today's" becomes "the" (a date
  // in front of an English "'s" read as "am Sa, 28. Nov.'s broadcast")
  return text
    .replace(/\btoday's\b/i, m => (m[0] === 'T' ? 'The' : 'the'))
    .replace(/\.$/, '')
    .replace(/\btoday\b/i, 'am ' + shortDayDate(new Date(note.at * 1000)));
};
const reasonHtml = (note, news, none) =>
  note
    ? esc(noteReason(note))
    : news?.length
      ? `<a href="${safeUrl(news[0].url)}" target="_blank" rel="noopener">${esc(news[0].title)}</a>`
      : none;
const NEXT_KEEP_MS = 6 * 3600000;
const aniNext = new Map();
const airingFacts = new Map();
const pendingNext = new Set();
const dateOf = d => (d?.year && d?.month && d?.day ? new Date(d.year, d.month - 1, d.day).getTime() : null);
const finishedBy = (facts, end) =>
  facts?.status === 'FINISHED' && (!dateOf(facts.endDate) || dateOf(facts.endDate) < end);
// A show that has stopped airing, also before AniList says FINISHED (that takes a few days): its last episode
// (AniList's episode count) aired before the week, or nothing more is announced anywhere and its latest
// episode was before the week (end of a cour, no date for more). Such a show is left out quietly, no warning.
function endedBefore(facts, status, weekStart, next, lag = 0) {
  const aired = Math.max(0, ...(status?.airings || []).filter(a => a.at * 1000 < weekStart).map(a => a.episode));
  if (facts?.episodes > 0 && aired >= facts.episodes + lag) return true;
  // Japan being finished (or not announcing more dates) says nothing about
  // the remainder of an independently delayed regional release.
  if (lag > 0) return false;
  const later = [...(status?.airings || []), ...(status?.next ? [status.next] : []), ...(next ? [next] : [])].some(
    a => a.at * 1000 >= weekStart
  );
  return aired > 0 && !later && facts?.status !== 'NOT_YET_RELEASED';
}
function finishedThisSeason(media, start) {
  const since = new Date(start);
  since.setMonth(since.getMonth() - 3);
  return (dateOf(media.endDate) || dateOf(media.startDate) || 0) >= since.getTime();
}
const covers = (() => {
  try {
    return new Map(Object.entries(JSON.parse(localStorage.getItem('covers')) || {}));
  } catch {
    return new Map();
  }
})();
const coversTried = new Set(),
  pendingCovers = new Set();
function keepCovers() {
  stash.set('covers', JSON.stringify(Object.fromEntries(covers)));
}
function rememberCover(m) {
  const url = m?.coverImage?.medium;
  if (!url || covers.get(String(m.id)) === url) return;
  covers.set(String(m.id), url);
  keepCovers();
}
function coverFor(id) {
  if (!(Number(id) > 0)) return '';
  const url = covers.get(String(id));
  if (!url && !coversTried.has(String(id))) pendingCovers.add(String(id));
  return url || '';
}
async function lookUpCovers() {
  const ids = [...pendingCovers];
  pendingCovers.clear();
  ids.forEach(id => coversTried.add(id));
  try {
    for (let i = 0; i < ids.length; i += 50)
      for (const m of (
        await anilist(
          'query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id coverImage { medium } } } }',
          { ids: ids.slice(i, i + 50).map(Number) },
          undefined,
          { retries: 0, timeout: 8000 }
        )
      ).Page.media)
        rememberCover(m);
  } catch {
    for (const { id, cover } of await savedCovers())
      if (ids.includes(id) && !covers.get(id)) rememberCover({ id, coverImage: { medium: cover } });
  }
}
// asked and not answered yet: a redraw meanwhile must not ask AniList again (30 requests a minute)
const checkingNext = new Set(),
  checkingRewatch = new Set();
function nextFromAniList(id) {
  if (!aniNext.has(id)) {
    try {
      const saved = JSON.parse(localStorage.getItem('next:' + id));
      if (saved && Date.now() - saved.time < NEXT_KEEP_MS) {
        aniNext.set(id, saved.next);
        if (saved.facts) airingFacts.set(id, saved.facts);
      }
    } catch {}
  }
  if ((!aniNext.has(id) || !airingFacts.has(id)) && aniNext.get(id) !== 'failed' && !checkingNext.has(id))
    pendingNext.add(id);
  return aniNext.get(id);
}
async function lookUpNext() {
  const ids = [...pendingNext];
  pendingNext.clear();
  ids.forEach(id => checkingNext.add(id));
  let media = [];
  try {
    for (let i = 0; i < ids.length; i += 50)
      media.push(
        ...(
          await anilist(
            'query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id status episodes startDate { year month day } endDate { year month day } nextAiringEpisode { episode airingAt } } } }',
            { ids: ids.slice(i, i + 50).map(Number) },
            undefined,
            { retries: 0, timeout: 8000 }
          )
        ).Page.media
      );
  } catch {
    for (const id of ids) aniNext.set(id, 'failed');
    return;
  } finally {
    ids.forEach(id => checkingNext.delete(id));
  }
  for (const id of ids) {
    const m = media.find(m => String(m.id) === String(id));
    if (!m) {
      aniNext.set(id, 'failed');
      continue;
    }
    const n = m.nextAiringEpisode;
    const next = n ? { episode: n.episode, at: n.airingAt } : null;
    const facts = { status: m.status, startDate: m.startDate, endDate: m.endDate, episodes: m.episodes || null };
    airingFacts.set(id, facts);
    aniNext.set(id, next);
    stash.set('next:' + id, JSON.stringify({ time: Date.now(), next, facts }));
  }
}
// Fortsetzung angekündigt: for a show whose finale is in the shown week, whether AniList already knows a
// sequel (TV, film, ONA) that hasn't finished yet. Looked up only for those shows, kept for three days.
const sequelOf = new Map(),
  pendingSequels = new Set(),
  checkingSequels = new Set();
const SEQUEL_KEEP_MS = 3 * 86400000;
const NO_SEQUEL_KEEP_MS = 15 * 60000;
// Sourced reports from sequel-reports.json are kept distinct from confirmed AniList relations.
let reportedSequels = {};
let sequelReportsRequest;
function loadSequelReports() {
  return (sequelReportsRequest ??= fetch('sequel-reports.json', { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : {}))
    .then(data => {
      reportedSequels = data?.reports || {};
    })
    .catch(() => {}));
}
function reportedSequelTag(id) {
  if (!sequelReportsRequest) loadSequelReports().then(() => safeLoad(true));
  const report = reportedSequels[id];
  return report
    ? ` <a class="ep-tag sequel-tag" href="${safeUrl(report.url)}" target="_blank" rel="noopener" title="${esc(`${report.title} · Quelle: ${report.source}`)}">Fortsetzung gemeldet (inoffiziell)</a>`
    : '';
}
function sequelTag(m, episodes) {
  if (!isFinale(m, episodes)) return '';
  let saved = sequelOf.get(m.id);
  if (!saved) {
    try {
      saved = JSON.parse(localStorage.getItem('sequel:' + m.id));
    } catch {}
  }
  if (saved && Date.now() - saved.time < (saved.sequel ? SEQUEL_KEEP_MS : NO_SEQUEL_KEEP_MS)) {
    sequelOf.set(m.id, saved);
  } else {
    if (!checkingSequels.has(m.id)) pendingSequels.add(m.id);
    return reportedSequelTag(m.id);
  }
  const s = saved.sequel;
  if (!s) return reportedSequelTag(m.id);
  const when = s.start?.year
    ? s.start.month
      ? new Date(s.start.year, s.start.month - 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
      : String(s.start.year)
    : 'noch ohne Termin';
  return ` <a class="ep-tag sequel-tag" href="${safeUrl(`https://anilist.co/anime/${s.id}`)}" target="_blank" rel="noopener" title="${esc(`${s.title} · ${when}`)}">${s.format === 'MOVIE' ? 'Film offiziell angekündigt' : 'Fortsetzung offiziell angekündigt'}</a>`;
}
async function lookUpSequels() {
  const ids = [...pendingSequels];
  pendingSequels.clear();
  ids.forEach(id => checkingSequels.add(id));
  let media = [];
  try {
    for (let i = 0; i < ids.length; i += 25)
      media.push(
        ...(
          await anilist(
            `query ($ids: [Int]) { Page(perPage: 25) { media(id_in: $ids) { id
  relations { edges { relationType(version: 2) node { id type format status title { romaji english } startDate { year month day } } } } } } }`,
            { ids: ids.slice(i, i + 25).map(Number) },
            undefined,
            { retries: 0, timeout: 8000 }
          )
        ).Page.media
      );
  } catch {
    // Don't persist failed network requests as "no sequel"; retry after a short cooldown.
    for (const id of ids) {
      sequelOf.set(id, { time: Date.now() - NO_SEQUEL_KEEP_MS + 60000, sequel: null });
      checkingSequels.delete(id);
    }
    return;
  }
  for (const id of ids) {
    checkingSequels.delete(id);
    const edges = media.find(m => String(m.id) === String(id))?.relations?.edges || [];
    const next = edges
      .map(e =>
        e.relationType === 'SEQUEL' &&
        e.node?.type === 'ANIME' &&
        ['NOT_YET_RELEASED', 'RELEASING'].includes(e.node.status) &&
        ['TV', 'TV_SHORT', 'MOVIE', 'ONA'].includes(e.node.format)
          ? e.node
          : null
      )
      .find(Boolean);
    const sequel = next
      ? {
          id: next.id,
          format: next.format,
          title: next.title?.english || next.title?.romaji || '',
          start: next.startDate
        }
      : null;
    const saved = { time: Date.now(), sequel };
    sequelOf.set(id, saved);
    stash.set('sequel:' + id, JSON.stringify(saved));
  }
}
const rewatchMedia = new Map();
const pendingRewatch = new Set();
const REWATCH_QUERY = `query ($search: String) {
  Media(search: $search, type: ANIME) {
    id status startDate { year month day } endDate { year month day } nextAiringEpisode { episode airingAt }
    siteUrl title { romaji english } coverImage { medium } externalLinks { site url }
  }
}`;
function rewatchFor(show) {
  const key = 'rewatch:' + norm(show.romaji || show.english);
  if (!rewatchMedia.has(key)) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved && Date.now() - saved.time < WEEK_KEEP_MS) rewatchMedia.set(key, fixTitles(saved.media));
    } catch {}
  }
  if (!rewatchMedia.has(key) && !checkingRewatch.has(key)) pendingRewatch.add(show);
  return rewatchMedia.get(key);
}
async function lookUpRewatches() {
  const shows = new Map([...pendingRewatch].map(show => ['rewatch:' + norm(show.romaji || show.english), show]));
  pendingRewatch.clear();
  for (const key of shows.keys()) checkingRewatch.add(key);
  for (const [key, show] of shows) {
    let media;
    try {
      media = (await anilist(REWATCH_QUERY, { search: show.romaji || show.english })).Media;
    } catch (e) {
      rewatchMedia.set(key, 'failed');
      checkingRewatch.delete(key);
      if (e.status !== 404) continue;
      media = null;
    }
    rewatchMedia.set(key, media);
    checkingRewatch.delete(key);
    stash.set(key, JSON.stringify({ time: Date.now(), media }));
  }
}
const sourceSearchTitle = title =>
  String(title || '').replace(/^(Even the Student Council Has (?:Its )?Holes)!$/i, '$1');
function nyaaQuery(titles) {
  const short = title => {
    const parts = String(title).match(/^(.{8,}?)\s*:\s+(.+)$/);
    const long =
      parts &&
      parts[2].trim().split(/\s+/).length >= 4 &&
      !/\b(?:season|part|cour|final|ii|iii|iv|\d+(?:st|nd|rd|th)?)\b/i.test(parts[2]);
    return (long ? parts[1] : String(title))
      .replace(/["|()]/g, ' ')
      .replace(/\s+-\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };
  const seen = new Set();
  const list = titles
    .filter(Boolean)
    .map(t => short(sourceSearchTitle(t)))
    .filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
  return list.length > 1 ? list.map(t => `(${t})`).join('|') : list[0] || 'anime';
}
const OTHER_SERVICE_COLORS = [
  [/akiba/i, '#ff1a00'],
  [/it'?s anime/i, '#ff0000']
];
function streamLinks(media, wo, searchTitle) {
  return fixLinks(streamLinksFound(media, wo, searchTitle), media.id);
}
function streamLinksFound(media, wo, searchTitle) {
  const links = [];
  links.title = searchTitle || media.title?.english || media.title?.romaji || '';
  links.names = [links.title, media.title?.english, media.title?.romaji];
  const de = streamsDe?.byAnilist[media.id];
  if (de?.length) {
    const video = streamsDe.status?.[media.id]?.video?.url;
    for (const { name, url: listUrl, extra } of de) {
      const url = video && /youtube\.com\/playlist/.test(listUrl) ? video : listUrl;
      const s = SERVICES.find(s => s.match.test(name));
      const label = (s?.label || name) + (extra ? ' + ' + extra : '');
      if (!links.some(l => l.url === url))
        links.push({
          url,
          label,
          color: s?.color || OTHER_SERVICE_COLORS.find(([match]) => match.test(name))?.[1] || 'var(--muted)',
          main: !!s?.main && !extra,
          first: !!s && s.wo === wo && !extra
        });
    }
    return links.sort((a, b) => b.first - a.first);
  }
  for (const s of SERVICES) {
    if (s.wo === 'Y' && wo !== 'Y') continue;
    const series = (media.externalLinks || []).find(l => s.match.test(l.site));
    if (series) links.push({ url: series.url, label: s.label, color: s.color, main: !!s.main, first: s.wo === wo });
  }
  const service = SERVICES.find(s => s.wo === wo);
  if (service?.search && !links.some(l => l.first))
    links.unshift({
      url: service.search + encodeURIComponent(sourceSearchTitle(searchTitle)),
      label: service.label + '-Suche',
      color: service.color,
      main: !!service.main,
      first: true
    });
  return links.sort((a, b) => b.first - a.first);
}
function watchDay(aired, tag, time) {
  const day = new Date(aired);
  const hm = parseTime(time);
  if (hm && hm[0] < NIGHT_UNTIL && day.getHours() * 60 + day.getMinutes() <= hm[0] * 60 + hm[1])
    day.setDate(day.getDate() - 1);
  day.setHours(0, 0, 0, 0);
  const target = WEEKDAYS.indexOf(
    String(tag || '')
      .toLowerCase()
      .replace(/\W/g, '')
      .slice(0, 2)
  );
  if (target < 0) return day;
  day.setDate(day.getDate() + ((target - ((day.getDay() + 6) % 7) + 7) % 7));
  return day;
}
try {
  localStorage.removeItem('resumeWatching');
  localStorage.removeItem('resumeServices');
} catch {}
const SERVICE_ICONS = [
  [/crunchyroll/i, 'crunchyroll'],
  [/netflix/i, 'netflix'],
  [/prime video|amazon|^prime$/i, 'prime-video'],
  [/disney/i, 'disney'],
  [/^adn$|animation digital network/i, 'adn'],
  [/youtube|it'?s anime/i, 'youtube'],
  [/akiba/i, 'akiba'],
  [/hidive/i, 'hidive']
];
const serviceIcon = label => {
  const icon = SERVICE_ICONS.find(([match]) => match.test(label))?.[1];
  return icon
    ? `<span class="svc-icon" data-css="-webkit-mask-image:url(services/${icon}.svg);mask-image:url(services/${icon}.svg)"></span>`
    : '';
};
const ALTERNATIVE_LOOK = [
  [/^aniworld/i, 'aniworld.png', '#657efa'],
  [/^subsplease/i, 'subsplease.png', 'var(--text)'],
  [/^nyaa/i, 'nyaa.png', '#3582f7'],
  [/^0neko/i, '0neko.ico', 'var(--text)']
];
function alternativeButton(l) {
  const [, icon, color] = ALTERNATIVE_LOOK.find(([match]) => match.test(l.label));
  return `<a class="cr none" data-css="${serviceStyle(color)}" href="${safeUrl(l.url)}" target="_blank" rel="noopener" title="Alternative Quelle${l.label.endsWith('Suche') ? ': keine genaue Serienseite gefunden' : ''}">${icon ? `<img class="site-icon" src="services/${icon}" alt="" width="18" height="18">` : ''}${l.label}</a>`;
}
const TEXT_LIFT = {
  '#e50914': '30%',
  '#0578ff': '12%',
  '#ff0000': '25%',
  '#ff1a00': '15%',
  '#657efa': '8%',
  '#3582f7': '8%'
};
const serviceStyle = color => `--svc:${color}${TEXT_LIFT[color] ? ';--text-lift:' + TEXT_LIFT[color] : ''}`;
function linkButtons(links, mediaId, watchers) {
  const button = l =>
    l.main
      ? `<a class="cr" data-css="${serviceStyle(l.color)}" href="${safeUrl(l.url)}" target="_blank" rel="noopener">${serviceIcon(l.label)}${esc(l.label)}</a>`
      : `<a class="cr other" data-css="${serviceStyle(l.color)}" href="${safeUrl(l.url)}" target="_blank" rel="noopener" title="Verfügbar, aber kein Dienst, den wir haben">${serviceIcon(l.label)}${esc(l.label)}</a>`;
  const listed = links.filter(l => l.main);
  const people = watchers ? activePeople().filter(p => watchers.includes(p)) : activePeople();
  const isPrime = l => l.main && /^Prime\b/.test(l.label);
  const primeSwap = listed.some(isPrime) && people.some(p => primeChoice(p) === 'torrent');
  const shown = primeSwap && people.every(p => primeChoice(p) === 'torrent') ? listed.filter(l => !isPrime(l)) : listed;
  const torrent = people.some(p => fallbackChoice(p) === 'torrent');
  const streaming = !people.length || people.some(p => fallbackChoice(p) === 'aniworld');
  const source = fallbackLinks.byAnilist[mediaId] || {};
  const title = sourceSearchTitle(links.title || source.title || 'anime');
  const alternatives = [];
  if (primeSwap || (torrent && !listed.length))
    alternatives.push(
      /^https:\/\/subsplease\.org\/shows\/[^\s"<>]+$/.test(source.subsplease || '')
        ? { label: 'SubsPlease', url: source.subsplease }
        : {
            label: 'Nyaa-Suche',
            url:
              'https://nyaa.si/?f=0&c=1_2&q=' +
              encodeURIComponent(nyaaQuery([...(links.names || [title]), source.title]))
          }
    );
  if (streaming && !listed.length && aniWorldDown() && Number(mediaId) > 0)
    alternatives.push({ label: '0neko', url: 'https://0neko.cc/#/anime/' + Number(mediaId) });
  else if (streaming && !listed.length)
    alternatives.push(
      /^https:\/\/aniworld\.to\/anime\/stream\/[^\s"<>]+$/.test(source.aniworld || '')
        ? { label: 'AniWorld', url: source.aniworld }
        : { label: 'AniWorld-Suche', url: 'https://aniworld.to/search?q=' + encodeURIComponent(title) }
    );
  // one button: the preferred service first (settings → Bevorzugter Dienst), then the fixed order; the rest behind "+N"
  const rank = l =>
    l.label === preferredService() ? -1 : (i => (i < 0 ? 99 : i))(SERVICES.findIndex(sv => sv.label === l.label));
  const [first, ...rest] = [...shown].sort((a, b) => rank(a) - rank(b));
  const more = rest.length
    ? `<button type="button" class="stream-more" data-stream-more aria-expanded="false" title="Auch bei ${esc(rest.map(l => l.label).join(', '))}">+${rest.length}</button><span class="stream-alternatives" hidden>${rest.map(button).join('')}</span>`
    : '';
  return (first ? button(first) : '') + more + alternatives.map(alternativeButton).join('');
}
const preferredService = () => stash.get('servicePriority') || 'Crunchyroll';
const searchKey = (id, ...titles) =>
  `data-search="${esc(titles.filter(Boolean).map(norm).join(' '))}" data-nicks="${esc(nickKeys(id, titles).join('\n'))}"`;
// The search finds a show by its Discord nickname too: looked up when searching, so a new nickname counts at once
const nickKeys = (id, titles) => [
  ...(id ? [String(id)] : []),
  ...titles.filter(Boolean).map(t => 't:' + t.trim().toLowerCase())
];
const nickText = keys =>
  keys
    .filter(k => Object.hasOwn(nicknames, k))
    .map(k => ' ' + norm(nicknames[k]))
    .join('');
function matchesSearch(key, query = $('search').value) {
  const whole = norm(query),
    words = query.trim().split(/\s+/).map(norm).filter(Boolean);
  return !whole || key.includes(whole) || (words.length > 1 && words.every(word => key.includes(word)));
}
let searchGroup = null;
function searchOutsideSelection() {
  if (
    view !== 'week' ||
    $('search').value.trim().length < 2 ||
    !lastWeekRender ||
    +lastWeekRender[1] !== +weekStart(weekOffset)
  )
    return [];
  if (searchGroup?.source !== lastWeekRender) {
    try {
      searchGroup = { source: lastWeekRender, days: render(...lastWeekRender, true) };
    } catch {
      return [];
    }
  }
  const selected = activePeople();
  const people = searchGroup.days.flatMap(day =>
    day.rows.flatMap(row => {
      const titles = [
        row.show?.english,
        row.show?.romaji,
        row.m?.title?.english,
        row.m?.title?.romaji,
        ...(row.m?.synonyms || [])
      ]
        .filter(Boolean)
        .map(norm)
        .join(' ');
      const nick = nickText(nickKeys(row.m?.id || row.alId, [row.show?.english, row.show?.romaji]));
      return matchesSearch(titles + nick) ? row.who || [] : [];
    })
  );
  return [...new Set(people.filter(person => !selected.includes(person)))];
}
// Pause folds are per day and survive re-rendering during this visit. Searching temporarily opens them.
const collapsedPauseDays = new Set();
$('list').addEventListener(
  'toggle',
  e => {
    const fold = e.target;
    if (!fold.matches?.('details.paused-section') || fold.dataset.searchOpened || !fold.isConnected) return;
    if (fold.open) collapsedPauseDays.delete(fold.dataset.pauseDay);
    else collapsedPauseDays.add(fold.dataset.pauseDay);
  },
  true
);
function applySearch() {
  const q = norm($('search').value);
  const items = [...document.querySelectorAll('#list [data-search]')];
  for (const el of items)
    el.classList.toggle(
      'hidden-by-search',
      !!q && !matchesSearch(el.dataset.search + nickText((el.dataset.nicks || '').split('\n')))
    );
  for (const day of document.querySelectorAll('#list .day'))
    day.classList.toggle('hidden-by-search', !!q && !day.querySelector('[data-search]:not(.hidden-by-search)'));
  for (const box of document.querySelectorAll('#list .shared:not([data-search]), #list .paused-section'))
    box.classList.toggle('hidden-by-search', !!q && !box.querySelector('[data-search]:not(.hidden-by-search)'));
  if (q)
    for (const fold of document.querySelectorAll(
      '#list details.not-listed:not([open]), #list details.catchup-overflow:not([open]), #list details.catchup-season:not([open]), #list details.paused-section:not([open])'
    ))
      if (fold.querySelector('[data-search]:not(.hidden-by-search)')) {
        fold.open = true;
        fold.dataset.searchOpened = '1';
      }
  if (!q)
    for (const fold of document.querySelectorAll('#list details[data-search-opened="1"]')) {
      fold.open = false;
      delete fold.dataset.searchOpened;
    }
  // how many shows match, so a shorter list explains itself
  const matching = q ? items.filter(el => !el.classList.contains('hidden-by-search')) : [];
  const watchedFilter =
    view === 'week' && document.body.classList.contains('solo') && document.body.classList.contains('hide-watched');
  const visible = matching.filter(el => !watchedFilter || !el.closest('.row')?.querySelector('.watch.done'));
  const hits = new Set(visible.map(el => el.dataset.search)).size;
  // below the week arrows, so those keep their place while typing
  const place = box => {
    const bar = $('list').querySelector('.weekline');
    bar ? bar.after(box) : $('list').prepend(box);
  };
  let count = $('matchCount');
  if (hits) {
    if (!count) {
      count = document.createElement('div');
      count.id = 'matchCount';
      count.className = 'notice';
      count.setAttribute('role', 'status');
    }
    count.textContent = `${hits} Treffer${view === 'week' ? ' in dieser Woche' : ''}`;
    if (!count.isConnected) place(count);
  } else count?.remove();
  let none = $('noMatch');
  const inWeek = view === 'week' && lastWeekRender && +lastWeekRender[1] === +weekStart(weekOffset);
  let hiddenByFilter = false;
  if (q && !hits && (items.length || inWeek)) {
    if (!none) {
      none = document.createElement('div');
      none.id = 'noMatch';
      none.className = 'nomatch';
      const message = document.createElement('span');
      message.setAttribute('role', 'status');
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'pill';
      clear.textContent = 'Suche leeren';
      clear.onclick = () => {
        if ('showWatched' in clear.dataset || 'revealGroup' in clear.dataset) return;
        $('search').value = '';
        $('search').focus();
        searchChanged();
      };
      none.append(message, clear);
    }
    const clear = none.lastElementChild;
    delete clear.dataset.revealGroup;
    delete clear.dataset.showWatched;
    const group = matching.length ? [] : searchOutsideSelection();
    hiddenByFilter = !!(matching.length || group.length);
    none.firstElementChild.textContent = matching.length
      ? '„Gesehene ausblenden“ verbirgt die passenden Folgen.'
      : group.length
        ? `Passende Serien im Guckplan für ${group.join(', ')}.`
        : `Keine Serie passt zu „${$('search').value.trim()}“${view === 'week' ? ' in dieser Woche' : ''}.`;
    clear.textContent = matching.length ? 'Gesehene zeigen' : group.length ? 'Gruppe einbeziehen' : 'Suche leeren';
    if (matching.length) clear.dataset.showWatched = '';
    if (group.length) clear.dataset.revealGroup = group.join(',');
    if (!none.isConnected) place(none);
  } else none?.remove();
  seasonMatches(q);
  titleLookup(hiddenByFilter ? '' : q);
}
// N35 Nachschlagen: below the search results, matching anime from AniList (English, romaji or Japanese title)
// and your Discord nicknames, each with whether it's in the Guckplan and links to AniList and MyAnimeList
const LOOKUP_FIELDS = 'id idMal siteUrl format seasonYear title { english romaji native }';
const lookupCache = new Map();
let lookupTimer = null,
  lookupTurn = 0;
function titleLookup(q, requested = false) {
  document.getElementById('titleLookup')?.remove();
  document.getElementById('lookupMore')?.remove();
  clearTimeout(lookupTimer);
  const turn = ++lookupTurn;
  if (q.length < 3 || !['week', 'catchup'].includes(view)) return;
  if (!requested && document.querySelector('#list [data-search]:not(.hidden-by-search)')) {
    const button = document.createElement('button');
    button.id = 'lookupMore';
    button.className = 'pill';
    button.type = 'button';
    button.textContent = 'Weitere Titel suchen';
    button.title = 'Zusätzlich auf AniList suchen';
    button.onclick = () => titleLookup(q, true);
    $('matchCount')?.append(button);
    return;
  }
  if (lookupCache.has(q)) {
    drawLookup(q, lookupCache.get(q));
    return;
  }
  const raw = $('search').value.trim();
  lookupTimer = setTimeout(async () => {
    const nickIds = Object.entries(nicknames)
      .filter(([k, v]) => /^\d+$/.test(k) && norm(v).includes(q))
      .map(([k]) => Number(k))
      .slice(0, 5);
    try {
      const data = await anilist(
        `query ($s: String${nickIds.length ? ', $ids: [Int]' : ''}) { search: Page(perPage: 5) { media(search: $s, type: ANIME, isAdult: false) { ${LOOKUP_FIELDS} } }${nickIds.length ? ` nick: Page(perPage: 5) { media(id_in: $ids, type: ANIME) { ${LOOKUP_FIELDS} } }` : ''} }`,
        { s: raw, ...(nickIds.length && { ids: nickIds }) },
        undefined,
        { retries: 0 }
      );
      const media = [
        ...new Map([...(data.nick?.media || []), ...(data.search?.media || [])].map(m => [m.id, m])).values()
      ];
      lookupCache.set(q, media);
      if (turn === lookupTurn && norm($('search').value) === q) drawLookup(q, media);
    } catch {}
  }, 700);
}
function drawLookup(q, media) {
  document.getElementById('titleLookup')?.remove();
  if (!media.length) return;
  const planned = new Set();
  for (const sheet of lastWeekRender?.[2]?.values() || [])
    for (const show of sheet?.shows || [])
      if (!show.hidden) for (const t of [show.romaji, show.english]) if (t) planned.add(norm(t));
  const box = document.createElement('section');
  box.id = 'titleLookup';
  box.className = 'season-matches title-lookup';
  box.innerHTML = `<h3>Nachschlagen</h3>${media
    .map(m => {
      const nick = nicknames[String(m.id)] || '';
      const inPlan = [m.title.english, m.title.romaji].some(t => t && planned.has(norm(t)));
      const sub = [
        m.title.english && m.title.romaji !== m.title.english ? m.title.romaji : '',
        m.title.native,
        [m.format?.replace('_', ' '), m.seasonYear].filter(Boolean).join(' ')
      ]
        .filter(Boolean)
        .join(' · ');
      return (
        `<div class="season-match lookup-match"><div><b>${esc(m.title.english || m.title.romaji)}</b>${nick ? html` <span class="lookup-chip" title="Spitzname">„${nick}“</span>` : ''}${inPlan ? ' <span class="lookup-chip on">im Guckplan</span>' : ''}<small>${esc(sub)}</small></div>` +
        `<span class="lookup-links"><a href="${safeUrl(m.siteUrl || 'https://anilist.co/anime/' + m.id)}" target="_blank" rel="noopener">AniList</a>${m.idMal ? `<a href="https://myanimelist.net/anime/${m.idMal}" target="_blank" rel="noopener">MAL</a>` : ''}</span></div>`
      );
    })
    .join('')}`;
  $('list').append(box);
}
// Suche über die ganze Season (idea 132): in the Zeitplan, shows of the shown week's Guckplan that match but
// aren't on this week, with their usual day and time and who watches them
function seasonMatches(q) {
  $('seasonMatches')?.remove();
  if (!q || q.length < 2 || view !== 'week' || !lastWeekRender) return;
  const weekKeys = [...document.querySelectorAll('#list [data-search]')].map(el => el.dataset.search);
  const found = new Map();
  // the Guckplan has no AniList ids: a nickname's show is found by the titles LiveChart gives that id
  const nicked = Object.entries(nicknames)
    .filter(([, nick]) => matchesSearch(norm(nick)))
    .flatMap(([id]) => streamsDe?.status?.[id]?.titles || []);
  for (const sheet of lastWeekRender[2].values()) {
    if (!sheet?.people) continue;
    for (const person of sheet.people)
      for (const [show, slot] of picks(sheet, person)) {
        const key = [show.romaji, show.english].filter(Boolean).map(norm).join(' ');
        if (
          !(
            matchesSearch(key + nickText(nickKeys(0, [show.romaji, show.english]))) ||
            (nicked.length && titleMatches([show.romaji, show.english], nicked))
          ) ||
          weekKeys.some(k => k === key || (norm(show.romaji) && k.includes(norm(show.romaji))))
        )
          continue;
        const entry = found.get(key) || { show, slot, who: [] };
        if (!entry.slot?.tag && slot?.tag) entry.slot = slot;
        entry.who.push(person);
        found.set(key, entry);
      }
  }
  if (!found.size) return;
  const box = document.createElement('section');
  box.id = 'seasonMatches';
  box.className = 'season-matches';
  box.innerHTML = `<h3>Diese Season, nicht in dieser Woche</h3>${[...found.values()]
    .map(({ show, slot, who }) => {
      const mv = moveFor(show, lastWeekRender[1]);
      const when = [mv?.tag || slot?.tag, mv ? mv.time : slot?.time].filter(Boolean).join(' ') || 'ohne festen Tag';
      return `<div class="season-match"><b>${esc(show.english || show.romaji)}</b><span>${esc(when)}</span><span class="who">${[...new Set(who)].map(p => `<span data-css="${personStyle(p)}">${profileLink(p)}</span>`).join('')}</span></div>`;
    })
    .join('')}`;
  $('list').append(box);
}
const searching = () => !!norm($('search').value);
let searchedWeek = false;
function searchChanged() {
  if (view === 'week' && range !== 'week' && searching() !== searchedWeek) safeLoad(true);
  else applySearch();
  searchedWeek = searching();
}
$('search').addEventListener('input', searchChanged);
// Recent searches: the last six terms that found something, offered by the browser as suggestions
const RECENT_MAX = 6;
let recentTimer = 0;
const recentSearches = () => {
  try {
    const v = JSON.parse(localStorage.getItem('recentSearches') || '[]');
    return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
};
function drawRecentSearches() {
  $('recentSearches').replaceChildren(
    ...recentSearches().map(term => Object.assign(document.createElement('option'), { value: term }))
  );
  $('clearSearches').hidden = !recentSearches().length;
}
// U48: clear them, from the open search bar
$('clearSearches').onclick = () => {
  stash.drop('recentSearches');
  drawRecentSearches();
  notice('Letzte Suchen gelöscht.');
};
function rememberSearch() {
  const term = $('search').value.trim();
  if (term.length < 2 || !document.querySelector('#list [data-search]:not(.hidden-by-search)')) return;
  const next = [term, ...recentSearches().filter(t => t.toLowerCase() !== term.toLowerCase())].slice(0, RECENT_MAX);
  stash.set('recentSearches', JSON.stringify(next));
  drawRecentSearches();
}
drawRecentSearches();
$('search').addEventListener('input', () => {
  clearTimeout(recentTimer);
  recentTimer = setTimeout(rememberSearch, 1500);
});
$('search').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
  clearTimeout(recentTimer);
  rememberSearch();
  const row = keyRows().find(r => !r.hidden && getComputedStyle(r).display !== 'none');
  if (row && searching()) {
    e.preventDefault();
    selectRow(row);
    row.scrollIntoView?.({ block: 'center', behavior: 'auto' });
  }
});
// U: on a phone the day's buttons can wrap to the start of a line; the menu then opens to the right of ⋯
// instead of off the screen's left edge, and is never wider than the screen
function keepMenuInView(menu) {
  menu.style.left = menu.style.right = menu.style.minWidth = '';
  const pad = 8,
    vw = document.documentElement.clientWidth,
    room = vw - 2 * pad;
  if (menu.offsetWidth > room) menu.style.minWidth = room + 'px';
  const box = menu.getBoundingClientRect();
  if (box.left >= pad && box.right <= vw - pad) return;
  const anchor = menu.parentElement.getBoundingClientRect(),
    width = Math.min(menu.offsetWidth, room);
  menu.style.right = 'auto';
  menu.style.left = Math.max(pad, Math.min(anchor.left, vw - pad - width)) - anchor.left + 'px';
}
$('list').addEventListener('click', e => {
  const toggle = e.target.closest('[data-day-more]');
  for (const menu of document.querySelectorAll('#list .day-menu:not([hidden])'))
    if (menu.previousElementSibling !== toggle) {
      menu.hidden = true;
      menu.previousElementSibling.setAttribute('aria-expanded', 'false');
    }
  if (toggle) {
    const menu = toggle.nextElementSibling;
    menu.hidden = !menu.hidden;
    toggle.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) keepMenuInView(menu);
  } else if (e.target.closest('.day-menu :is(button, a)')) {
    const menu = e.target.closest('.day-menu');
    menu.hidden = true;
    menu.previousElementSibling.setAttribute('aria-expanded', 'false');
  }
});
document.addEventListener('click', e => {
  if (!e.target.closest('.day-more'))
    for (const menu of document.querySelectorAll('#list .day-menu:not([hidden])')) {
      menu.hidden = true;
      menu.previousElementSibling.setAttribute('aria-expanded', 'false');
    }
});
// Q7: in Edit, a double click on a show opens its move dialog (the same as the small move button)
$('list').addEventListener('dblclick', e => {
  if (!$('moveButtons').checked || e.target.closest('button, a, input, select')) return;
  const move = e.target.closest('.row')?.querySelector('button.move');
  if (move) {
    getSelection()?.removeAllRanges();
    move.click();
  }
});
// Q8: a right click on a day's heading opens its "⋯" menu (the button stays for touch)
$('list').addEventListener('contextmenu', e => {
  const more = !e.target.closest('a, button') && e.target.closest('.day > h2')?.querySelector('[data-day-more]');
  if (!more) return;
  e.preventDefault();
  if (more.nextElementSibling.hidden) more.click();
});
$('list').addEventListener('click', e => {
  const more = e.target.closest('[data-stream-more]');
  if (!more) return;
  const others = more.nextElementSibling;
  others.hidden = !others.hidden;
  more.setAttribute('aria-expanded', String(!others.hidden));
});
document.addEventListener('click', e => {
  const chip = e.target.closest('#airingWarnings');
  if (!chip) return;
  alertsOpen = !alertsOpen;
  chip.setAttribute('aria-expanded', String(alertsOpen));
  $('airingBody').hidden = !alertsOpen;
});
let epPeekTimer = null;
function closeEpPeeks() {
  clearTimeout(epPeekTimer);
  epPeekTimer = null;
  for (const el of document.querySelectorAll('#list .ep-peek')) {
    el.previousElementSibling?.setAttribute('aria-expanded', 'false');
    el.remove();
  }
}
function toggleEpPeek(trigger) {
  const existing = trigger.nextElementSibling?.classList.contains('ep-peek') ? trigger.nextElementSibling : null;
  closeEpPeeks();
  if (existing) return;
  const text = trigger.dataset.epPeek || trigger.getAttribute('title');
  if (!text) return;
  const chip = document.createElement('span');
  chip.className = 'ep-peek';
  chip.setAttribute('role', 'status');
  chip.textContent = text;
  trigger.setAttribute('aria-expanded', 'true');
  trigger.insertAdjacentElement('afterend', chip);
  epPeekTimer = setTimeout(() => {
    if (chip.isConnected) closeEpPeeks();
  }, 4500);
}
$('list').addEventListener('click', e => {
  const trigger = e.target.closest('.ep-num[data-ep-peek]');
  if (!trigger) return;
  e.stopPropagation();
  toggleEpPeek(trigger);
});
$('list').addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const trigger = e.target.closest('.ep-num[data-ep-peek]');
  if (!trigger) return;
  e.preventDefault();
  toggleEpPeek(trigger);
});
document.addEventListener('click', e => {
  if (!e.target.closest('.ep-num[data-ep-peek], .ep-peek')) closeEpPeeks();
});
function openSearch(open) {
  $('searchBox').classList.toggle('open', open);
  document.body.classList.toggle('searching', open);
  $('searchButton').setAttribute('aria-expanded', String(open));
  $('searchButton').setAttribute('aria-label', open ? 'Suche leeren und schließen' : 'Serien suchen');
  if (open) $('search').focus();
}
$('searchButton').onclick = () => {
  const open = $('searchBox').classList.contains('open');
  if (open) {
    $('search').value = '';
    searchChanged();
  }
  openSearch(!open);
};
$('search').addEventListener('blur', e => {
  if (e.relatedTarget === $('searchButton')) return;
  if (!$('search').value) openSearch(false);
});
$('search').addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  $('search').value = '';
  searchChanged();
  openSearch(false);
  $('searchButton').focus();
});
{
  let lastY = scrollY;
  const header = document.querySelector('header');
  addEventListener(
    'scroll',
    () => {
      const y = scrollY;
      const keep =
        innerWidth > 560 ||
        y <= 4 ||
        document.body.classList.contains('searching') ||
        document.querySelector('header .popover:not([hidden])') ||
        header.contains(document.activeElement);
      if (keep || y < lastY - 4) header.classList.remove('away');
      else if (y > lastY + 4) header.classList.add('away');
      if (Math.abs(y - lastY) > 4) lastY = y;
    },
    { passive: true }
  );
}
// The plan's times are German evening times laid out on this device's clock, so "now" is compared
// as German wall time: on a device set to another time zone the "Jetzt" line and the faded rows
// would otherwise be off by the difference. In Germany both are the same.
const berlinWallClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23'
});
function berlinWallNow(at = Date.now()) {
  const p = Object.fromEntries(berlinWallClock.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second).getTime() + (at % 1000);
}
function tick() {
  const real = Date.now(),
    now = berlinWallNow(real);
  for (const r of document.querySelectorAll('.row[data-fade-at]'))
    r.classList.toggle('aired', now >= Number(r.dataset.fadeAt));
  document.querySelector('.now-line')?.remove();
  const items = [
    ...document.querySelectorAll('.day.is-today > .row[data-fade-at], .day.is-today > .shared:has(.row[data-fade-at])')
  ];
  const byRelease = choices.time === 'release';
  const done = r => (byRelease && r.dataset.at ? real >= Number(r.dataset.at) : r.classList.contains('aired'));
  const past = el => [...(el.matches('.row') ? [el] : el.querySelectorAll('.row[data-fade-at]'))].every(done);
  const next = items.findIndex(el => !past(el));
  // before the next slot, the line also says when it starts: "Jetzt · nächste in 25 Min." (from an hour on: "um 21:30")
  const nextRow =
    next > 0 &&
    !byRelease &&
    (items[next].matches('.row') ? items[next] : items[next].querySelector('.row[data-fade-at]'));
  const wait = nextRow ? Math.ceil((Number(nextRow.dataset.fadeAt) - now) / 60000) : 0;
  const when = wait <= 0 ? '' : wait < 60 ? ` · nächste in ${wait} Min.` : ` · nächste um ${nextRow.dataset.watchTime}`;
  if (next !== 0 && items.length)
    (next > 0 ? items[next] : items.at(-1)).insertAdjacentHTML(
      next > 0 ? 'beforebegin' : 'afterend',
      `<div class="now-line" aria-hidden="true"><span>Jetzt${when}</span></div>`
    );
  document.querySelector('.next-watch-slot')?.classList.remove('next-watch-slot');
  if (!byRelease && next >= 0) items[next].classList.add('next-watch-slot');
  tabTitle();
  if (document.visibilityState !== 'hidden' && watchEvening().toDateString() !== shownDay) freshen();
}
// the browser tab shows the site's name only (Ryo, 17.12.); the installed app's badge counts tonight's open episodes
function tabTitle() {
  const open = document.querySelectorAll('.day.is-today .row .watch:not(.done, .ghost)').length;
  for (const b of document.querySelectorAll('.daystrip [data-jump]:is(.past, .today)'))
    b.classList.toggle(
      'open',
      !!document.querySelector(`.day[data-date="${b.dataset.jump}"] .row .watch:not(.done, .ghost)`)
    );
  document.title = 'Simulcast-Plan';
  if (navigator.setAppBadge) (open ? navigator.setAppBadge(open) : navigator.clearAppBadge()).catch(() => {});
}
document.addEventListener('visibilitychange', () => document.hidden && tick());
setInterval(tick, 30000);
const COME_BACK_MS = 30 * 60000;
let shownDay = watchEvening().toDateString();
let hiddenAt = 0;
async function freshen(fetchAgain = false) {
  if (typeof load !== 'function') return;
  if (document.querySelector('dialog[open], #markAll.sure, .drop[data-sure], .move-dragging')) return;
  shownDay = watchEvening().toDateString();
  if (fetchAgain) {
    const start = weekStart(weekOffset),
      lastWeek = new Date(start);
    lastWeek.setDate(lastWeek.getDate() - 7);
    forgetWeek(start);
    forgetWeek(lastWeek);
    sheets.clear();
    if (auth && typeof loadMe === 'function') await loadMe().catch(() => {});
  }
  await refreshSiteData();
  return safeLoad(true);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  const away = hiddenAt && Date.now() - hiddenAt >= COME_BACK_MS;
  const restore = () => {
    if (typeof restoreOpenedShow === 'function') restoreOpenedShow();
  };
  if (away || watchEvening().toDateString() !== shownDay) freshen(away).finally(restore);
  else restore();
  hiddenAt = 0;
});
const FIRST_SLOT = [19, 0];
const SLOT_MINUTES = 30;
function assignWatchTimes(day) {
  const personal = day.rows.filter(r => r.slot?.alone);
  day.rows = day.rows.filter(r => !r.slot?.alone);
  const at = (h, m) => new Date(day.date).setHours(h < NIGHT_UNTIL ? h + 24 : h, m, 0, 0);
  const taken = new Set();
  for (const r of day.rows) {
    const hm = parseTime(r.slot.time);
    r.watchAt = hm ? at(...hm) : null;
    if (hm) taken.add(r.watchAt);
  }
  let i = 0;
  for (const r of day.rows.filter(r => r.watchAt === null).sort((a, b) => a.when - b.when)) {
    do r.watchAt = at(FIRST_SLOT[0], FIRST_SLOT[1] + SLOT_MINUTES * i++);
    while (taken.has(r.watchAt));
    taken.add(r.watchAt);
  }
  day.rows.sort((a, b) => a.watchAt - b.watchAt || a.when - b.when);
  day.rows.push(...personal);
}
function delayClock(date, clock) {
  const hm = parseTime(clock);
  if (!hm) return null;
  const at = new Date(date);
  at.setHours(hm[0] + (hm[0] < NIGHT_UNTIL ? 24 : 0), hm[1], 0, 0);
  return at.getTime();
}
// "Zeiten beibehalten" per day. Saved for everyone in moves.json as { show: '@pauses', week, day }.
// With the setting on, neither automatic pauses nor manually skipped shows free their slots.
const PAUSES_KEPT = '@pauses';
function pauseShiftEnabled(date) {
  return !moves.some(m => m.show === PAUSES_KEPT && m.day === date);
}
function applyDelays(day, timeline = day) {
  const list = delaysOf(isoDay(day.date));
  const keyOf = r => norm(r.show?.romaji || r.show?.english || '');
  const startOf = x =>
    x.show[0] === '@'
      ? delayClock(day.date, x.show.slice(1))
      : (timeline.rows.find(r => keyOf(r) === x.show)?.plannedAt ??
        timeline.rows.find(r => keyOf(r) === x.show)?.watchAt);
  day.delayStarts = list.map(x => ({ ...x, at: startOf(x) })).filter(x => x.at != null);
  const planned = r => r.plannedAt ?? r.watchAt;
  const slots = new Map();
  for (const r of timeline.rows.filter(r => !r.slot?.alone))
    slots.set(planned(r), [...(slots.get(planned(r)) || []), r]);
  // Automatic breaks may free a slot just like a manually skipped show. A skip with "Zeiten beibehalten" frees
  // nothing: its slot stays empty, but slots freed before it still move it and everything after it up.
  const shiftTimes = pauseShiftEnabled(isoDay(day.date));
  const freed = shiftTimes
    ? [...slots].filter(([, rs]) => rs.every(r => r.pause && !r.slot?.keepTime)).map(([at]) => at)
    : [];
  // an anchored show (it waits for someone, see decide in render): slots freed before it move neither it nor later shows
  const anchors = [...slots].filter(([, rs]) => rs.some(r => r.anchor)).map(([at]) => at);
  // A double episode ("Doppelt") or an overlong one ("Lang", LiveChart) needs two slots: later shows move back.
  // A batch of episodes needs one slot each.
  const extraSlots = r => (!r.pause && (!r.extra || isBlock(r.extra)) ? rowSlots(r) - 1 : 0);
  // Fixed days retain their original start times even when a long or double episode is dragged to a new slot.
  // Explicit delays still apply, but automatic padding (like automatic pause collapse) is disabled.
  const longs = shiftTimes
    ? [...slots].map(([at, rs]) => [at, Math.max(0, ...rs.map(extraSlots))]).filter(([, n]) => n)
    : [];
  for (const r of day.rows) {
    if (r.slot?.alone) continue;
    const shared = timeline.rows.find(other => keyOf(other) === keyOf(r));
    if (shared && timeline !== day) r.watchAt = planned(shared);
    const minutes = day.delayStarts.filter(x => r.watchAt >= x.at).reduce((n, x) => n + x.minutes, 0);
    const fixed = r.pause && !r.slot?.keepTime;
    const anchor = Math.max(-Infinity, ...anchors.filter(at => at <= r.watchAt));
    const earlier = fixed ? 0 : freed.filter(at => at < r.watchAt && at > anchor).length * SLOT_MINUTES;
    const later = fixed ? 0 : longs.filter(([at]) => at < r.watchAt).reduce((n, [, k]) => n + k, 0) * SLOT_MINUTES;
    if (minutes || earlier || later)
      Object.assign(r, {
        plannedAt: r.watchAt,
        delay: minutes,
        earlier,
        later,
        watchAt: r.watchAt + (minutes + later - earlier) * 60000
      });
  }
}
function nearDayName(date) {
  const start = watchEvening();
  const away = Math.round((new Date(date).setHours(0, 0, 0, 0) - start) / 86400000);
  return away === 0 ? 'Heute' : away === 1 ? 'Morgen' : '';
}
function releaseOrder(groups) {
  const releasedAt = group => Math.min(...group.map(r => (r.it ? new Date(r.when).getTime() : Infinity)));
  return [...groups].sort((a, b) => {
    const [x, y] = [releasedAt(a), releasedAt(b)];
    return x === y ? 0 : x - y;
  });
}
const LOADING_HTML =
  '<div class="status loading">Lädt …</div><div class="skeleton" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>';
var enter = null;
// whether the overview chip above the week is open (kept across redraws)
var alertsOpen = false;
// Several episodes released at once can be split into blocks on different evenings (app-split.js). Each block is a
// planned entry in moves.json like a catch-up, told apart by its key: "extra:<AniList id>:<first episode>".
const isBlock = x => !!x?.extra && /^extra:\d+:\d+$/.test(x.show || '');
// (out: only those of the release that ends with this episode)
const blocksOf = (id, out) =>
  moves
    .filter(x => isBlock(x) && Number(x.media?.id) === Number(id) && (!out || x.out === out))
    .sort((a, b) => a.first - b.first);
// how many slots a row takes: one per episode of a batch or block, two for a long episode
const rowSlots = r =>
  Math.max(r.long ? 2 : 1, r.slot?.double || r.double || isBlock(r.extra) ? r.episodes?.length || 1 : 1);
// Informational only: a mismatch is a reason to double-check, not an automatic progress correction.
function episodeNumberWarning(media) {
  const count = MAL.episodeMismatch(media);
  return count
    ? ` <span class="catchup-tag" title="Unterschiedliche Folgenzahlen in AniList und MyAnimeList, bitte Zuordnung prüfen">Folgenzahl: AniList ${count.anilist} · MAL ${count.mal}</span>`
    : '';
}
function episodeTags(episodes, total, long = false, double = false) {
  const finale = total > 1 && Math.max(...episodes) === total;
  const premiere = total !== 1 && Math.min(...episodes) === 1;
  const batch = double && episodes.length > 2;
  if (batch) double = false;
  const label = finale
    ? long
      ? 'Extended Finale'
      : double
        ? 'Doppel-Finale'
        : 'Finale'
    : premiere
      ? long
        ? 'Extended Premiere'
        : double
          ? 'Doppel-Premiere'
          : 'Premiere'
      : long
        ? 'Lang'
        : double
          ? 'Doppelfolge'
          : batch
            ? `${episodes.length} Folgen`
            : '';
  const why = batch
    ? `${episodes.length} Folgen auf einmal erschienen: braucht ${episodes.length} Slots`
    : long
      ? 'Lange Folge: braucht zwei Slots'
      : double
        ? 'Zwei Folgen in einer Ausstrahlung: braucht zwei Slots'
        : '';
  return label ? `<span class="ep-tag"${why ? ` title="${why}"` : ''}>${label}</span>` : '';
}
// Confirmed episode counts used only when the schedule providers have not supplied one yet.
// Secret Saint: TVmaze lists 13 ordered episodes; episode 13 was released on 19 December 2026.
const confirmedEpisodeCounts = { 187402: 13 };
// Airing progress, not the signed-in viewer's watch progress. Never invent a denominator.
function knownEpisodes(m) {
  const id = m?.id;
  const facts = airingFacts.get(id) || airingFacts.get(String(id));
  const live = streamsDe?.status?.[id]?.airingStatus?.episodes;
  const counts = [m?.episodes, facts?.episodes, live, confirmedEpisodeCounts[id]];
  return counts.find(n => Number.isSafeInteger(n) && n > 0) || null;
}
function isFinale(m, episodes) {
  const total = knownEpisodes(m);
  return total > 1 && episodes?.length > 0 && Math.max(...episodes) === total;
}
function episodeCountHint(episodes, total) {
  const current = Math.max(...episodes);
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(current) || current <= 0 || current > total)
    return '';
  return `Staffelverlauf: Folge ${current} von ${total} (${Math.round((current / total) * 100)} %)`;
}
function episodePeekLabel(episodes, total) {
  const current = Math.max(...episodes);
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(current) || current <= 0 || current > total)
    return '';
  return `${current} / ${total} · ${Math.round((current / total) * 100)} %`;
}
function seasonProgress(episodes, total) {
  const hint = episodeCountHint(episodes, total);
  if (!hint) return '';
  const current = Math.max(...episodes);
  const percent = Math.round((current / total) * 100);
  return `<div class="season-progress" role="progressbar" aria-label="Staffelverlauf" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${current}" title="${hint}"><span data-css="width:${percent}%"></span></div>`;
}
const artStyle = m =>
  m?.coverImage?.medium ? `data-css="--art:url(&quot;${safeUrl(m.coverImage.medium)}&quot;)"` : '';
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
var lastWeekRender = null;
var glideFrom = null;
const GLIDERS = '#list .row, #list .day > h2';
const glideKey = el => (el.matches('h2') ? 'day ' + el.parentElement.dataset.date : el.dataset.search || '');
const innerLeft = (el, part) => el.querySelector(part)?.getBoundingClientRect().left ?? null;
function rememberPlaces() {
  if (calmMotion()) return;
  glideFrom = new Map();
  for (const el of document.querySelectorAll(GLIDERS)) {
    const key = glideKey(el);
    if (!glideFrom.has(key)) glideFrom.set(key, []);
    const { left, top, bottom } = el.getBoundingClientRect();
    glideFrom.get(key).push({
      left,
      top,
      bottom,
      time: el.querySelector('.time')?.textContent,
      img: innerLeft(el, 'img'),
      info: innerLeft(el, '.info')
    });
  }
}
function playGlide() {
  const from = glideFrom;
  glideFrom = null;
  if (!from || calmMotion()) return;
  const glide = { duration: 280, easing: 'cubic-bezier(.2, .7, .2, 1)' },
    fade = { duration: 200, easing: 'ease-out' };
  const seen = (top, bottom) => bottom > 0 && top < innerHeight;
  for (const el of document.querySelectorAll(GLIDERS)) {
    const now = el.getBoundingClientRect(),
      was = from.get(glideKey(el))?.shift();
    if (!seen(now.top, now.bottom) && !(was && seen(was.top, was.bottom))) continue;
    for (const img of el.querySelectorAll('img')) {
      img.loading = 'eager';
      img.decoding = 'sync';
    }
    if (!was || el.closest('.shared')) {
      el.animate?.([{ opacity: 0 }, { opacity: 1 }], fade);
      continue;
    }
    if (was.left !== now.left || was.top !== now.top)
      el.animate?.(
        [{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: 'none' }],
        glide
      );
    const time = el.querySelector('.time');
    if (time && time.textContent !== was.time) time.animate?.([{ opacity: 0 }, { opacity: 1 }], fade);
    for (const [part, left] of [
      ['img', was.img],
      ['.info', was.info]
    ]) {
      const moved = left === null ? 0 : left - was.left - ((innerLeft(el, part) ?? now.left) - now.left);
      if (moved)
        el.querySelector(part).animate?.([{ transform: `translateX(${moved}px)` }, { transform: 'none' }], glide);
    }
  }
}
function redrawWeek() {
  if (view !== 'week' || !lastWeekRender || lastWeekRender[1].getTime() !== weekStart(weekOffset).getTime())
    return false;
  rememberPlaces();
  render(...lastWeekRender);
  glideFrom = null;
  chaseLookups();
  return true;
}
const redraw = () => {
  if (!redrawWeek()) safeLoad(true);
};
function chaseLookups() {
  if (pendingRewatch.size) lookUpRewatches().then(() => safeLoad(true));
  if (pendingNext.size) lookUpNext().then(() => safeLoad(true));
  if (pendingCovers.size) lookUpCovers().then(() => safeLoad(true));
  if (pendingSequels.size) lookUpSequels().then(() => safeLoad(true));
}
function playEnter() {
  playGlide();
  const move = enter;
  enter = null;
  if (!move || calmMotion()) return;
  $('list').animate?.(
    [
      { opacity: 0, transform: `translate(${move.x || 0}px, ${move.y || 0}px)` },
      { opacity: 1, transform: 'none' }
    ],
    { duration: 110, easing: 'ease-out' }
  );
}
window.ResizeObserver &&
  new ResizeObserver(() =>
    document.documentElement.style.setProperty('--head', document.querySelector('header').offsetHeight + 'px')
  ).observe(document.querySelector('header'));
function scrollToStart() {
  const today = range === 'week' && weekOffset === 0 && !searching() && document.querySelector('#list .day.is-today');
  const top = today
    ? today.getBoundingClientRect().top + window.scrollY - document.querySelector('header').offsetHeight - 10
    : 0;
  window.scrollTo(0, Math.max(0, top));
}
const showScores = new WeakMap();
const renderedDayHtml = new WeakMap();
function updateWeekMarkup(html, keepDays) {
  const list = $('list');
  if (!keepDays) {
    list.innerHTML = html;
    for (const day of list.querySelectorAll(':scope > .day[data-date]')) renderedDayHtml.set(day, day.outerHTML);
    return;
  }
  const template = document.createElement('template');
  template.innerHTML = html;
  const nextDays = new Set([...template.content.querySelectorAll('.day[data-date]')].map(day => day.dataset.date));
  const days = new Map();
  for (const day of list.querySelectorAll(':scope > .day[data-date]')) {
    if (nextDays.has(day.dataset.date)) days.set(day.dataset.date, day);
    else day.remove();
  }
  let cursor = list.firstElementChild;
  for (const next of [...template.content.children]) {
    while (next.dataset.date && cursor && !cursor.dataset.date) {
      const extra = cursor;
      cursor = cursor.nextElementSibling;
      extra.remove();
    }
    const old = days.get(next.dataset.date);
    const markup = next.outerHTML;
    const node = old && renderedDayHtml.get(old) === markup ? old : cursor?.isEqualNode(next) ? cursor : next;
    if (node !== cursor) {
      if (cursor && (next.dataset.date ? cursor === old : !cursor.dataset.date)) cursor.replaceWith(node);
      else list.insertBefore(node, cursor);
    }
    cursor = node.nextElementSibling;
    if (next.dataset.date) renderedDayHtml.set(node, markup);
  }
  while (cursor) {
    const next = cursor.nextElementSibling;
    cursor.remove();
    cursor = next;
  }
}
// shifted: no longer used (shows are decided in time order, see decide below); kept for the argument order
// readiness: return the Plan-Check issues instead of days; snapshotPerson: one person's plan (Planänderungen)
function render(
  items,
  start,
  plans,
  everyone = false,
  keepDays = false,
  shifted = null,
  readiness = false,
  snapshotPerson = null
) {
  if (!everyone) lastWeekRender = [items, start, plans];
  const restore = everyone ? null : preserveListPosition();
  if (!everyone) updateFallbackControls();
  const fallback = fallbackWeeks.has(start.getTime());
  const people = snapshotPerson
    ? [snapshotPerson]
    : everyone || editingAll()
      ? [...new Set([...plans.values()].flatMap(s => s.people))]
      : activePeople();
  if (!people.length) {
    $('list').innerHTML =
      '<div class="status">Keine Person ausgewählt.<button class="pill empty-action" data-pick-people>Personen auswählen</button></div>';
    return;
  }
  const whoBySheet = new Map();
  const chosen = new Map(
    [...plans.values()].map(s => {
      const merged = new Map();
      const who = new Map();
      for (const p of s.people)
        for (const [show, slot] of picks(s, p)) {
          if (people.includes(p) && !merged.get(show)?.time) merged.set(show, slot);
          who.set(show, [...(who.get(show) || []), p]);
        }
      for (const [show, slot] of merged) {
        const mv = moveFor(show, start);
        if (mv?.skip)
          merged.set(show, {
            ...slot,
            ...(mv.tag && { tag: mv.tag, time: mv.time }),
            skip: true,
            keepTime: !!mv.keepTime,
            from: slot,
            ...(mv.by && { by: mv.by })
          });
        else if (mv)
          merged.set(show, {
            ...slot,
            tag: mv.tag,
            time: mv.time,
            from: slot,
            ...(mv.week && { thisWeek: true }),
            ...(mv.by && { by: mv.by }),
            ...(mv.double && { double: true }),
            ...(mv.long && { long: true })
          });
      }
      whoBySheet.set(s, who);
      // Only the selected person's Solo view includes their private, untimed plan.
      // Add after group moves so those moves cannot schedule a personal entry.
      if (!everyone && $('personalShows')?.checked && mode === 'solo' && people.length === 1) {
        for (const [show, slot] of alonePicks(s, people[0])) {
          merged.set(show, slot);
          who.set(show, [people[0]]);
        }
      }
      return [s, merged];
    })
  );
  const showWho = $('who').checked;
  const others = who => (mode === 'solo' ? who?.filter(p => !activePeople().includes(p)) : who);
  const whoChips = (all, away = [], maybe = []) => {
    const who = others(all);
    return showWho && who?.length
      ? `<span class="who">${who.map(p => (away.includes(p) ? (maybe.includes(p) ? `<span class="away maybe" title="Spontan da">${profileLink(p)}</span>` : `<span class="away" title="Abwesend">${profileLink(p)}</span>`) : `<span data-css="${personStyle(p)}">${profileLink(p)}</span>`)).join('')}${who.length > 2 ? `<button class="who-more" data-more="+${who.length - 2}" aria-expanded="false" aria-label="Alle anzeigen: ${esc(who.join(', '))}">+${who.length - 2}</button>` : ''}</span>`
      : '';
  };
  const found = new Set();
  // per weekday, the people not shown here who have a show with a time then: an empty day can say it is only
  // empty for this view, and offer to show them
  const othersDays = new Map();
  if (!everyone)
    for (const s of plans.values())
      for (const p of s.people.filter(p => !people.includes(p)))
        for (const [show, slot] of picks(s, p))
          if (slot?.tag && slot?.time && !chosen.get(s).has(show)) {
            if (!othersDays.has(slot.tag)) othersDays.set(slot.tag, new Set());
            othersDays.get(slot.tag).add(p);
          }
  const droppedByMe = id =>
    !everyone &&
    !!auth &&
    mode === 'solo' &&
    soloPerson === ownPerson() &&
    knownEntries.get(Number(id))?.status === 'DROPPED';
  const watchDate = watchEvening();
  const today = watchDate.toDateString();
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    days.push({ date: d, rows: [], hidden: 0 });
  }
  const score = (s, m) => {
    let known = showScores.get(s);
    if (!known) showScores.set(s, (known = new Map()));
    let value = known.get(m.id);
    if (value === undefined) known.set(m.id, (value = titleScore([s.romaji, s.english], mediaTitles(m))));
    return value;
  };
  if (!fallback) items = preferRegionalAirings(items, start);
  items = [...items, ...addedAirings(start)];
  const best = new Map();
  const showsOf = sheet =>
    sheet ? [...sheet.shows, ...[...chosen.get(sheet).keys()].filter(s => !sheet.shows.includes(s))] : [];
  for (const sheet of plans.values())
    for (const s of showsOf(sheet)) best.set(s, Math.max(0, ...items.map(it => score(s, it.media))));
  for (const it of items) {
    const m = it.media;
    MAL.rememberMedia(m);
    if (m.isAdult) continue;
    const when = new Date((it.airingAt + (streamsDe?.release?.[m.id]?.offset || 0)) * 1000);
    const episode = it.episode - lagOf(m.id);
    if (episode < 1) continue;
    let show, sheet;
    for (const tab of activeTabs(tabs, when)) {
      sheet = plans.get(tab.gid);
      const matches = showsOf(sheet).filter(s => best.get(s) > 0 && score(s, m) === best.get(s));
      show = matches.find(s => chosen.get(sheet).has(s)) || matches[0];
      if (show) break;
    }
    const slot = show && chosen.get(sheet).get(show);
    if (!slot) {
      // Currently watching on the connected list, but not in this person's group plan.
      // Use real episode dates; no weekly estimates, shifts, or shared editor actions.
      if (!everyone && personalWatching().has(m.id) && !show?.hidden) {
        const day = days.find(d => d.date.toDateString() === when.toDateString());
        if (day) {
          const existing = day.rows.find(r => r.slot?.alone && r.m?.id === m.id);
          if (existing) {
            if (!existing.episodes.includes(episode)) existing.episodes.push(episode);
          } else
            day.rows.push({
              it,
              m,
              when,
              episodes: [episode],
              show: show || { romaji: m.title.romaji, english: m.title.english },
              slot: { alone: true, time: '', tag: DAY_TAGS[(day.date.getDay() + 6) % 7] },
              links: streamLinks(m, show?.wo, m.title.english || m.title.romaji),
              who: [soloPerson]
            });
          if (show) found.add(show);
        }
      }
      continue;
    }
    rememberCover(m);
    const links = streamLinks(m, show.wo, m.title.english || m.title.romaji);
    const dayOf = date => days.find(d => d.date.toDateString() === date.toDateString());
    let day = dayOf(watchDay(when, slot.tag, slot.time));
    // moved for this week only, to a day before the episode is out: it stays in this week, on its release day,
    // and last week's episode (watched in its usual slot) doesn't come back
    if (slot.thisWeek && dayOf(watchDay(when, slot.from.tag, slot.from.time)))
      day ||= dayOf(watchDay(when, '', slot.time));
    else if (slot.thisWeek) day = null;
    if (!day) continue;
    found.add(show);
    // watched in a block on another evening (Folgen aufteilen)
    if (blocksOf(m.id).some(x => x.first <= episode && episode <= x.last)) continue;
    if (droppedByMe(m.id)) {
      if (!(day.counted ??= new Set()).has(show)) {
        day.counted.add(show);
        day.hidden++;
      }
      continue;
    }
    if (slot.skip) {
      if (!day.rows.some(r => r.skipped && r.show === show))
        day.rows.push({
          pause: true,
          skipped: true,
          show,
          slot,
          when,
          episode,
          alId: m.id,
          links,
          who: whoBySheet.get(sheet)?.get(show)
        });
      continue;
    }
    // LiveChart's recap broadcasts still appear in AniList's airing schedule. They
    // are not regular episodes, even when watched on a different weekday.
    const status = streamsDe?.status?.[m.id];
    const sameBroadcast = r => r.episode === it.episode && (!r.at || Math.abs(r.at - it.airingAt) < 2 * 86400);
    const recap = (status?.recaps || []).find(sameBroadcast);
    const broadcastBreak = (status?.broadcastBreaks || []).find(sameBroadcast);
    const total = knownEpisodes(m);
    const long = slot.long || (status?.long || []).some(r => (r.finale ? episode === total : sameBroadcast(r)));
    if (recap || broadcastBreak) {
      if (!day.rows.some(r => r.show === show))
        day.rows.push({
          pause: true,
          recap: !!recap,
          show,
          slot,
          when,
          episode,
          alId: m.id,
          note: { text: recap ? 'Recap episode' : broadcastBreak.text, at: it.airingAt },
          news: []
        });
      continue;
    }
    const existing = days.flatMap(d => d.rows).find(r => r.m?.id === m.id);
    // two episodes in one broadcast (a double premiere, a double finale): one row, and it needs two slots
    if (existing) {
      existing.episodes.push(episode);
      if (existing.it && Math.abs(existing.it.airingAt - it.airingAt) < 6 * 3600) existing.double = true;
    }
    // episodes of 40 minutes or more (AniList's length) need two slots, like LiveChart's "Lang"
    else
      day.rows.push({
        it,
        m,
        links,
        when,
        slot,
        show,
        episodes: [episode],
        who: whoBySheet.get(sheet).get(show),
        ...((long || m.duration >= 40) && { long: true })
      });
  }
  for (const x of moves.filter(m => m.extra && m.week === isoDay(start) && m.media?.id)) {
    const day = days.find(d => isoDay(d.date) === x.day);
    const m = { ...x.media, coverImage: x.media.coverImage || { medium: '' }, title: x.media.title || {} };
    // a catch-up is the group moving the show: it's there for those who watch it in the Guckplan
    const who =
      [...whoBySheet.values()]
        .flatMap(w => [...w])
        .find(([show]) => titleMatches([show.romaji, show.english], mediaTitles(m)))?.[1] || [];
    const block = isBlock(x);
    if (block) {
      // the show has its place this week: no pause row for it as well
      for (const picked of chosen.values())
        for (const show of picked.keys())
          if (titleMatches([show.romaji, show.english], mediaTitles(m))) found.add(show);
      if (droppedByMe(m.id)) continue;
    }
    if (!day || (who.length ? !who.some(p => people.includes(p)) : mode === 'solo')) continue;
    const name = m.title.english || m.title.romaji || x.title;
    const episodes = Array.from({ length: Math.max(1, x.last - x.first + 1) }, (_, i) => x.first + i);
    day.rows.push({
      extra: x,
      m,
      links: streamLinks(m, undefined, name),
      when: new Date(day.date),
      episodes,
      who,
      slot: { tag: DAY_TAGS[(day.date.getDay() + 6) % 7], time: x.time || '' },
      show: block
        ? { romaji: m.title.romaji || name, english: name }
        : { romaji: `${m.title.romaji || name} · Nachholen`, english: `${name} · Nachholen` }
    });
  }
  const heads = p => (p === 'MaRyo' ? 2 : 1);
  const fullDays =
    (!everyone || snapshotPerson) &&
    (delays.length ||
      absentDays.length ||
      absentRules.length ||
      groupSeen.size ||
      moves.some(m => m.skip || m.double || m.long || isBlock(m)) ||
      Object.values(streamsDe?.status || {}).some(s => s.long?.length))
      ? render(items, start, plans, true)
      : null;
  const showKey = (day, r) => isoDay(day.date) + '|' + norm(r.show?.romaji || r.show?.english || '');
  // the group's final times (a skipped show: the time it was skipped at), so one person's plan decides the same
  const finalAt =
    fullDays &&
    new Map(
      fullDays.flatMap(d =>
        d.rows
          .filter(r => r.decidedAt != null || (!r.pause && r.watchAt != null))
          .map(r => [showKey(d, r), r.decidedAt ?? r.watchAt])
      )
    );
  for (const day of days) {
    // planned times first, so "ab 21:00" / "bis 20:00" know when each show is (assigned again below)
    assignWatchTimes(day);
    const dayStart = new Date(day.date).setHours(0, 0, 0, 0);
    // A show is decided at the time it really gets: in time order, after the skips before it have moved it up
    // (and delays, Lang/Doppelt moved it on). The group's plan decides; one person's plan takes its times.
    // anchor: the time it gets if skips before it don't move it (nor the shows after it) up
    const timeOf = (i, anchor = false) => {
      if (finalAt) return finalAt.get(showKey(day, day.rows[i])) ?? day.rows[i].watchAt;
      const trial = { date: day.date, rows: day.rows.map(x => ({ ...x })) };
      if (anchor) trial.rows[i].anchor = true;
      applyDelays(trial);
      return trial.rows[i].watchAt;
    };
    const decide = (r, i) => {
      if (r.slot?.alone || r.pause || !r.episodes) return r;
      if (r.slot?.double) {
        const first = Math.min(...r.episodes);
        if (first > 1 && !r.episodes.includes(first - 1)) r.episodes.unshift(first - 1);
      }
      let at = timeOf(i);
      // everyone has already seen this episode before its slot: it is skipped, later shows move up
      const newest = Math.max(...r.episodes);
      if (r.m?.id && seenByAll(r.who, r.m.id, newest, at))
        return {
          pause: true,
          skipped: true,
          seen: true,
          decidedAt: at,
          watchAt: r.watchAt,
          show: r.show,
          slot: r.slot,
          when: r.when,
          episode: newest,
          alId: r.m.id,
          links: r.links,
          who: r.who
        };
      const absent = t => {
        const minute = t == null ? null : Math.round((t - dayStart) / 60000);
        const isAway = p => awayAt(isoDay(day.date), p, minute, norm(r.show?.romaji || r.show?.english || ''));
        return {
          missing: (r.who || []).filter(isAway),
          left: (r.who || []).filter(p => !isAway(p)).reduce((n, p) => n + heads(p), 0)
        };
      };
      let { missing, left } = absent(at);
      // moved up into someone's absence by an earlier skip, but watchable at its own time: it keeps that time
      // (the group waits) instead of being skipped too
      let anchor = false;
      if (missing.length && left <= 1 && !finalAt) {
        const own = timeOf(i, true);
        const there = own !== at && absent(own);
        if (there && (!there.missing.length || there.left > 1)) {
          ({ missing, left } = there);
          at = own;
          anchor = true;
        }
      }
      if (anchor) r = { ...r, anchor };
      if (!missing.length) return r;
      const maybe = missing.filter(p => absencesForDay(isoDay(day.date)).some(x => x.maybe && x.people?.includes(p)));
      if (left > 1) return { ...r, away: missing, maybe };
      return {
        pause: true,
        skipped: true,
        show: r.show,
        slot: r.slot,
        when: r.when,
        episode: Math.min(...r.episodes),
        missing,
        maybe,
        alId: r.m?.id,
        links: r.links,
        who: r.who,
        awayDay: isoDay(day.date),
        decidedAt: at,
        watchAt: r.watchAt
      };
    };
    for (let i = 0; i < day.rows.length; i++) day.rows[i] = decide(day.rows[i], i);
  }
  const weekTabs = new Set(days.map(d => tabFor(tabs, d.date).gid));
  const weekEnd = days[6].date.getTime() + 86400000;
  const unknown = [];
  const breaks = [];
  const busy = () => `${unreachable('AniList')}, daher ist unklar, ob sie läuft`;
  for (const [show, slot] of !streamsDe
    ? []
    : [...weekTabs].flatMap(gid => (plans.has(gid) ? [...chosen.get(plans.get(gid))] : []))) {
    if (found.has(show)) continue;
    if ([...found].some(f => titleMatches([f.romaji, f.english], [show.romaji, show.english]))) continue;
    const [alId, status] =
      Object.entries(streamsDe?.status || {}).find(([, s]) => titleMatches([show.romaji, show.english], s.titles)) ||
      [];
    if (droppedByMe(alId)) continue;
    let upcoming = status?.next;
    const lag = lagOf(alId);
    const regionalFacts = { ...(airingFacts.get(alId) || status?.airingStatus), episodes: knownEpisodes({ id: alId }) };
    if (lag ? endedBefore(regionalFacts, status, +start, upcoming, lag) : finishedBy(regionalFacts, weekEnd)) continue;
    if (fallback) {
      const day = days.find(d => WEEKDAYS.indexOf(norm(slot.tag).slice(0, 2)) === (d.date.getDay() + 6) % 7);
      if (!day) {
        unknown.push({ show, why: 'Kein Guck-Tag im Guckplan eingetragen' });
        continue;
      }
      if (lag && !upcoming) {
        unknown.push({ show, why: 'Regionaler Folgentermin noch nicht bestätigt' });
        continue;
      }
      const note = (status?.notes || []).find(n => n.at * 1000 >= start.getTime() - 86400000 && n.at * 1000 < weekEnd);
      if (upcoming?.at * 1000 >= weekEnd && upcoming.episode - lag <= 1) continue;
      if (upcoming?.at * 1000 >= weekEnd && note) {
        const why = { note: note || null, news: status.news || [] };
        const when = new Date(upcoming.at * 1000);
        day.rows.push({ pause: true, show, slot, when, episode: upcoming.episode - lagOf(alId), alId, ...why });
        breaks.push({ show, when, episode: upcoming.episode - lagOf(alId), ...why });
      } else {
        const m = {
          id: Number(alId) || 0,
          title: { romaji: show.romaji, english: show.english },
          externalLinks: [],
          coverImage: { medium: coverFor(alId) }
        };
        day.rows.push({
          fallback: true,
          show,
          slot,
          when: day.date,
          m,
          links: streamLinks(m, show.wo, show.english || show.romaji),
          who: [...whoBySheet.values()].find(w => w.has(show))?.get(show)
        });
      }
      found.add(show);
      continue;
    }
    if (lag && (!upcoming || upcoming.at * 1000 < days[0].date.getTime())) {
      unknown.push({ show, why: 'Regionaler Folgentermin noch nicht bestätigt' });
      continue;
    }
    if (status && (!upcoming || upcoming.at * 1000 < days[0].date.getTime())) {
      // Already over: the episode count and the weekly dates put the last episode before this week (no need to ask AniList)
      const count = (airingFacts.get(alId) || status.airingStatus)?.episodes;
      if (
        upcoming &&
        count >= upcoming.episode &&
        (upcoming.at + (count - upcoming.episode) * 7 * 86400) * 1000 < days[0].date.getTime()
      )
        continue;
      const fresh = nextFromAniList(alId);
      if (finishedBy(airingFacts.get(alId), weekEnd)) continue;
      if (fresh === undefined) {
        unknown.push({ show, why: 'wird bei AniList geprüft …' });
        continue;
      }
      if (fresh === 'failed') {
        unknown.push({ show, why: busy() });
        continue;
      }
      upcoming = fresh && { episode: fresh.episode, at: fresh.at + (streamsDe?.release?.[alId]?.offset || 0) };
    }
    const facts = { ...(airingFacts.get(alId) || status?.airingStatus), episodes: knownEpisodes({ id: alId }) };
    if (status && endedBefore(facts, status, days[0].date.getTime(), upcoming, lag)) continue;
    if (status && !upcoming) {
      unknown.push({
        show,
        why:
          airingFacts.get(alId)?.status === 'RELEASING'
            ? 'Läuft noch; nächster Folgentermin nicht angekündigt'
            : 'Ausstrahlung konnte nicht bestätigt werden'
      });
      continue;
    }
    const day = days.find(d => WEEKDAYS.indexOf(norm(slot.tag).slice(0, 2)) === (d.date.getDay() + 6) % 7);
    if (!day) {
      unknown.push({ show });
      continue;
    }
    if (weekEnd < Date.now()) {
      const back =
        status &&
        [...(status.airings || []), ...(upcoming ? [upcoming] : [])]
          .filter(a => a.at * 1000 >= weekEnd)
          .sort((a, b) => a.at - b.at)[0];
      if (back?.episode - lagOf(alId) <= 1) continue;
      if (!back) {
        unknown.push({ show });
        continue;
      }
      upcoming = back;
    }
    if (
      !lag &&
      status &&
      upcoming &&
      weekEnd >= Date.now() &&
      upcoming.at * 1000 >= days[0].date.getTime() &&
      upcoming.at * 1000 < weekEnd
    ) {
      // LiveChart still has an episode this week, but AniList's schedule for the week has none: usually a break announced
      // after the last LiveChart refresh. AniList's next date decides, so the row becomes a pause instead of "nicht gefunden".
      const fresh = nextFromAniList(alId);
      if (fresh === undefined) {
        unknown.push({ show, why: 'wird bei AniList geprüft …' });
        continue;
      }
      if (fresh === 'failed') {
        unknown.push({ show, why: busy() });
        continue;
      }
      if (fresh) upcoming = { episode: fresh.episode, at: fresh.at + (streamsDe?.release?.[alId]?.offset || 0) };
    }
    const next = upcoming && new Date(upcoming.at * 1000);
    // a show that only starts after this week (its first episode comes later, e.g. the next season's plan in the
    // week it begins) has no break here: no pause row, and no freed slot that would pull later shows forward
    if (next && next >= weekEnd && upcoming.episode - lagOf(alId) <= 1) continue;
    if (next && next >= weekEnd) {
      const note = (status.notes || []).find(
        n => n.at * 1000 >= days[0].date.getTime() - 86400000 && n.at * 1000 < weekEnd
      );
      const why = { note: note || null, news: status.news || [] };
      day.rows.push({ pause: true, show, slot, when: next, episode: upcoming.episode - lagOf(alId), alId, ...why });
      breaks.push({ show, when: next, episode: upcoming.episode - lagOf(alId), ...why });
      found.add(show);
      continue;
    }
    const media = !status && rewatchFor(show);
    if (media && media !== 'failed' && droppedByMe(media.id)) continue;
    if (media === 'failed') unknown.push({ show, why: busy() });
    else if (media && media.status === 'FINISHED') {
      if (finishedThisSeason(media, start)) continue;
      const links = streamLinks(media, show.wo, media.title.english || media.title.romaji);
      day.rows.push({
        rewatch: true,
        m: media,
        links,
        slot,
        show,
        when: day.date,
        who: [...whoBySheet.values()].find(w => w.has(show))?.get(show)
      });
      found.add(show);
    } else if (media?.nextAiringEpisode && new Date(media.nextAiringEpisode.airingAt * 1000) >= weekEnd) {
      if (media.nextAiringEpisode.episode - lagOf(media.id) <= 1) continue;
      const when = new Date((media.nextAiringEpisode.airingAt + (streamsDe?.release?.[media.id]?.offset || 0)) * 1000);
      const why = { note: null, news: [] };
      day.rows.push({
        pause: true,
        show,
        slot,
        when,
        episode: media.nextAiringEpisode.episode - lagOf(media.id),
        alId: media.id,
        ...why
      });
      breaks.push({ show, when, episode: media.nextAiringEpisode.episode - lagOf(media.id), ...why });
      found.add(show);
    } else
      unknown.push({
        show,
        why:
          media === false
            ? 'Folge für diese Woche angekündigt, bei AniList aber nicht im Sendeplan'
            : media === undefined
              ? 'Ausstrahlung wird geprüft…'
              : media?.status === 'RELEASING'
                ? 'Läuft noch; kein Folgentermin für diese Woche bestätigt'
                : 'Serie nicht gefunden oder Ausstrahlung nicht bestätigt'
      });
  }
  // An explicit personal entry still belongs on its day when episode matching fails.
  // Never invent an episode number or let these rows enter the group timeline.
  for (const selected of chosen.values())
    for (const [show, slot] of selected) {
      if (!slot.alone || days.some(d => d.rows.some(r => r.show === show))) continue;
      // left out on purpose above (over, not started yet, dropped), not a failed match
      if (streamsDe && !unknown.some(u => u.show === show)) continue;
      const day = days.find(d => WEEKDAYS.indexOf(norm(slot.tag).slice(0, 2)) === (d.date.getDay() + 6) % 7);
      if (!day) continue;
      const [id] =
        Object.entries(streamsDe?.status || {}).find(([, s]) => titleMatches([show.romaji, show.english], s.titles)) ||
        [];
      const m = {
        id: Number(id) || 0,
        title: { romaji: show.romaji, english: show.english },
        externalLinks: [],
        coverImage: { medium: coverFor(id) }
      };
      day.rows.push({
        personalUnconfirmed: true,
        show,
        slot,
        m,
        when: day.date,
        links: streamLinks(m, show.wo, show.english || show.romaji),
        who: people
      });
      for (let i = unknown.length - 1; i >= 0; i--) if (unknown[i].show === show) unknown.splice(i, 1);
    }
  // A recap week can also come out as a break: AniList doesn't count the recap as an episode, so the
  // show has none this week. LiveChart still has the recap (or its note) for this week: it's a recap.
  const recapThisWeek = r => {
    const status = streamsDe?.status?.[r.alId];
    const inWeek = at => at * 1000 >= days[0].date.getTime() - 86400000 && at * 1000 < weekEnd;
    return (status?.recaps || []).some(x => inWeek(x.at)) || /\brecap/i.test(r.note?.text || '');
  };
  for (const d of days)
    for (const r of d.rows) if (r.pause && !r.skipped && !r.recap && recapThisWeek(r)) r.recap = true;
  for (const d of days) {
    assignWatchTimes(d);
    applyDelays(d, fullDays?.find(full => isoDay(full.date) === isoDay(d.date)) || d);
    for (const r of d.rows) if (r.extra) r.when = new Date(r.watchAt);
  }
  if (readiness) {
    const issues = [];
    const add = (show, slot, date, reason) => issues.push({ show, slot, date: date && isoDay(date), reason });
    const scheduledDate = slot =>
      days.find(day => WEEKDAYS[(day.date.getDay() + 6) % 7] === norm(slot?.tag || '').slice(0, 2))?.date;
    const unscheduled = new Set();
    for (const gid of weekTabs)
      for (const [show, slot] of chosen.get(plans.get(gid)) || []) {
        if (slot.skip) continue;
        if (!scheduledDate(slot)) {
          unscheduled.add(show);
          add(show, slot, null, 'Kein Guck-Tag eingetragen');
        }
      }
    for (const day of days)
      for (const row of day.rows) {
        if (!row.show || row.extra || unscheduled.has(row.show)) continue;
        if (!row.pause && !parseTime(row.slot?.time))
          add(row.show, row.slot, day.date, 'Keine Guck-Uhrzeit eingetragen');
        if (row.skipped && row.missing?.length) add(row.show, row.slot, day.date, 'Zu wenige Zuschauer');
        else if (row.fallback) add(row.show, row.slot, day.date, 'Ausstrahlung unbestätigt');
      }
    for (const { show, why } of unknown) {
      const slot = [...chosen.values()].find(picks => picks.has(show))?.get(show);
      if (slot?.skip || unscheduled.has(show)) continue;
      const date = scheduledDate(slot);
      add(show, slot, date, date ? why || 'Ausstrahlung unbestätigt' : 'Kein Guck-Tag eingetragen');
    }
    return issues;
  }
  if (everyone) return days;
  const todayIndex = days.findIndex(d => d.date.toDateString() === today);
  const picked = range === 'day' && !searching() && days.find(d => isoDay(d.date) === pickedDay);
  const ordered = picked
    ? [picked]
    : searching() || todayIndex < 0 || range === 'week'
      ? days
      : range === 'today'
        ? [days[todayIndex]]
        : days.slice(todayIndex);
  const weekDiagnostics = [];
  let html = ordered
    .map(({ date, rows, hidden }) => {
      const others = [...(othersDays.get(DAY_TAGS[(date.getDay() + 6) % 7]) || [])],
        forOthers = hidden || others.length;
      const fullDate = `${dayName(date)}, ${germanDate(date)}`;
      const heading = `<b>${esc(nearDayName(date) || dayName(date))}</b><span class="day-date">, ${esc(germanDate(date))}</span>`;
      const keepTimes = !pauseShiftEnabled(isoDay(date));
      const pauseShiftButton = editingAll()
        ? `<button type="button" class="pill pause-shift" data-pause-shift="${isoDay(date)}" aria-pressed="${keepTimes}" title="${keepTimes ? 'Aktiv: Pausen und Skips lassen ihre Slots frei; beim Ziehen bleiben andere Zeiten erhalten' : 'Inaktiv: Pausen und Skips rücken spätere Serien vor; beim Ziehen dürfen Slots weiterrücken'}">Zeiten beibehalten</button>`
        : '';
      const checkSpace = auth ? '<div class="drop-space"></div><div class="watch-space"></div>' : '';
      const backLine = (when, note, news) =>
        [
          when && Number.isFinite(new Date(when).getTime()) ? `Zurück am ${shortDayDate(when)}` : '',
          reasonHtml(note, news, '')
        ]
          .filter(Boolean)
          .join(' · ');
      // U39: why a show is set out: who is away (and how), who is left, and that one person isn't enough
      const awayWhy = (day, missing, who, watchAt) => {
        const time = clockHM.format(new Date(watchAt));
        const why = missing.map(p => {
          const x = absencesForDay(day).find(e => e.people?.includes(p));
          return `${p} (${x ? [awayLabel(x), x.reason, x.rule ? 'wiederkehrend' : ''].filter(Boolean).join(', ') : showAbsencesFor(day).some(e => e.person === p) ? 'nicht bei dieser Folge' : 'abwesend'})`;
        });
        const left = (who || []).filter(p => !missing.includes(p));
        return `Um ${time} fehlen: ${why.join(', ')}. ${left.length ? `Übrig: ${left.join(', ')}` : 'Niemand bleibt übrig'}. Eine Serie läuft nur, wenn mindestens zwei Personen dabei sind, also setzt sie an diesem Tag aus.`;
      };
      const pause = ({
        show,
        slot,
        when,
        episode,
        note,
        news,
        watchAt,
        plannedAt,
        skipped,
        missing,
        maybe,
        recap,
        alId,
        links,
        who,
        awayDay,
        seen
      }) => `
      <div class="row pause${skipped ? ' skipped' : ''}" ${searchKey(alId, show.english, show.romaji)}>
        <div class="time" title="Ursprüngliche Planzeit">Pause<small>${clockHM.format(new Date(plannedAt ?? watchAt))}</small></div>
        ${coverFor(alId) ? `<img src="${safeUrl(coverFor(alId))}" alt="" loading="lazy">` : '<span class="no-cover"></span>'}
        <div class="info">
          <div class="title">${alId ? `<a href="${safeUrl(`https://anilist.co/anime/${alId}`)}" target="_blank" rel="noopener" title="${esc(show.english || show.romaji)}">${esc(show.english || show.romaji)}</a>` : esc(show.english || show.romaji)}${skipped && missing?.length && awayDay ? `<button type="button" class="ep-tag away-why-tag" data-away-why aria-expanded="false" title="Warum setzt die Serie aus?">Abwesend</button>` : seen ? `<span class="ep-tag" title="Alle, die die Serie schauen, haben diese Folge auf AniList schon abgehakt">Schon gesehen</span>` : skipped || recap ? `<span class="ep-tag">${skipped ? 'Skip' : 'Recap'}</span>` : ''}</div>
          <div class="ep">${skipped ? `${missing?.length ? (missing.every(p => maybe?.includes(p)) ? `${missing.map(esc).join(', ')} spontan da` : `${missing.map(esc).join(', ')} ${missing.length === 1 ? 'fehlt' : 'fehlen'}`) : seen ? `Folge ${episode} · alle haben sie schon gesehen` : `Folge ${episode}`}${slot.keepTime ? ' <span class="keep-time-note">Zeiten beibehalten</span>' : ''}` : recap ? 'Keine reguläre Folge' : backLine(when, note, news)}</div>${skipped && missing?.length && awayDay ? `<div class="away-why" hidden>${esc(awayWhy(awayDay, missing, who, watchAt))}</div>` : ''}
        </div>
        <div class="links">${skipped && alId ? linkButtons(links || [], alId, who) : ''}</div>
        ${skipped && alId && episode > 0 && ownShow(alId, who) ? `${auth ? dropButton(alId, planDropContext(show, plans, accountPerson(), auth)) : ''}${watchButton(alId, episode)}` : checkSpace}${moveButton(show, slot)}
      </div>`;
      const rewatch = ({ m, links, watchAt, who, show, slot }, sharedTime) => `
      <div class="row" ${artStyle(m)} data-watch-time="${clockHM.format(new Date(watchAt))}" data-fade-at="${watchAt}" ${searchKey(m.id, m.title.english, m.title.romaji, show?.english, show?.romaji)}>
        ${sharedTime ? '' : '<div class="time">Rewatch</div>'}
        <img src="${safeUrl(m.coverImage.medium)}" alt="" loading="lazy">
        <div class="info">
          <div class="title"><a href="${safeUrl(m.siteUrl)}" target="_blank" rel="noopener" title="${esc(cardTitle(show, m))}">${esc(cardTitle(show, m))}</a></div>
          <div class="ep">Rewatch</div>
        </div>
        <div class="links">${linkButtons(links, m.id, who)}</div>
        ${checkSpace}${moveButton(show, slot)}
      </div>`;
      const hhmm = t => clockHM.format(new Date(t));
      const hasShift = r => Number.isFinite(r.plannedAt) && (r.delay || r.earlier || r.later);
      const shiftControl = (r, content) => {
        if (!hasShift(r)) return content;
        const delayReasons = [
          ...new Set(
            (date ? days.find(day => day.date === date)?.delayStarts || [] : [])
              .filter(note => note.at <= r.plannedAt)
              .map(note => note.reason)
              .filter(Boolean)
          )
        ];
        const reasons = [
          r.delay && '+' + r.delay + ' Min. Verspätung' + (delayReasons.length ? ' · ' + delayReasons.join(', ') : ''),
          r.earlier && '−' + r.earlier + ' Min. durch übersprungene Folgen oder Pausen',
          r.later && '+' + r.later + ' Min. durch eine lange oder doppelte Folge davor'
        ].filter(Boolean);
        return (
          '<button type="button" class="shift-time" data-shift-time="' +
          esc(JSON.stringify({ from: hhmm(r.plannedAt), to: hhmm(r.watchAt), reasons })) +
          '" aria-label="Uhrzeitänderung erklären" title="Warum diese Uhrzeit?">' +
          content +
          (choices.time !== 'release' && r.plannedAt !== r.watchAt
            ? '<small class="original-watch-time">vorher ' + hhmm(r.plannedAt) + '</small>'
            : '') +
          '</button>'
        );
      };
      const row = (r, sharedTime = false) => {
        const html = r.pause
          ? pause(r)
          : r.fallback
            ? fallbackRow(r, sharedTime)
            : r.rewatch
              ? rewatch(r, sharedTime)
              : episodeRow(r, sharedTime);
        // an episode row always shows its watch time, also when the sheet's slot has no clock time: on the rail too
        const timed = choices.time !== 'release' && !r.pause && !r.rewatch && !r.fallback;
        const card = timed && !sharedTime ? html.replace('class="row', 'class="row timeline-entry') : html;
        return !hasShift(r)
          ? card
          : card
              .replace(/data-watch-time="[^"]*"/, 'data-watch-time="' + hhmm(r.plannedAt) + '"')
              .replace(
                /<div class="time"(?: title="[^"]*")?>([\s\S]*?)<\/div>/,
                (_, content) =>
                  '<div class="time' + (r.delay || r.later ? ' late' : '') + '">' + shiftControl(r, content) + '</div>'
              );
      };
      const delayNote = g =>
        (rows.length && date ? days.find(d => d.date === date)?.delayStarts || [] : [])
          .filter(x => {
            const first = Math.min(...rows.map(r => r.plannedAt ?? r.watchAt).filter(at => at >= x.at));
            return g.some(r => (r.plannedAt ?? r.watchAt) === first);
          })
          .map(
            x =>
              `<div class="delay-note" role="note"><span><b>+${x.minutes} Min.</b> · ${esc(x.reason)}</span>${delaysUrl ? `<button class="pill" data-delay-edit="${esc(x.show)}" title="Diese Verspätung ändern">Edit</button>` : ''}</div>`
          )
          .join('');
      const fallbackRow = (
        { show, slot, watchAt, m, links, who },
        sharedTime
      ) => `<div class="row" data-watch-time="${clockHM.format(new Date(watchAt))}" ${searchKey(m.id, show.english, show.romaji)}>
      ${sharedTime ? '' : `<div class="time" title="Unser Plan">${parseTime(slot.time) ? hm(new Date(watchAt)) : esc(slot.tag)}</div>`}
      <img src="${m.coverImage?.medium ? safeUrl(m.coverImage.medium) : 'cover-fallback.svg'}" alt="" loading="lazy">
      <div class="info"><div class="title">${esc(show.english || show.romaji)}</div><div class="ep">Folge nicht bestätigt${whoChips(who)}</div></div>
      <div class="links">${linkButtons(links, m.id, who)}</div>${checkSpace}${moveButton(show, slot)}</div>`;
      const hm = d => clockHM.format(d);
      const timeCell = (when, watchAt) => {
        const weekday = shortDayName(when);
        const release = `${weekday} ${hm(when)}`;
        const releaseCell = `<span class="time-day${when.toDateString() === date.toDateString() ? ' same' : ''}">${weekday}</span> ${hm(when)}`;
        const watch = hm(new Date(watchAt));
        return choices.time === 'watch'
          ? watch
          : choices.time === 'both'
            ? `${watch}<small><span class="out">ab </span>${release}</small>`
            : releaseCell;
      };
      const timeHint =
        { watch: 'Unser Plan', release: 'Release', both: 'Unser Plan, darunter Release' }[choices.time] || 'Release';
      // the episode isn't out yet at our watch time (a delay or a move put it before the release)
      const notOutTag = (when, watchAt) =>
        when.getTime() > watchAt + 60000
          ? `<span class="ep-tag not-out" title="Die Folge erscheint erst nach unserer Guckzeit">erst ab ${shortDayName(when)} ${hm(when)}</span>`
          : '';
      const episodeRow = (
        { it, m, links, when, watchAt, episodes, who, slot, show, extra, away, maybe, long, double },
        sharedTime = false
      ) => {
        const totalEpisodes = knownEpisodes(m);
        // The shared schedule is generated in the morning. Recheck missing metadata on the current week.
        if (!totalEpisodes && !extra && weekOffset === 0) nextFromAniList(String(m.id));
        const epLabel =
          episodes.length > 1 ? `Folgen ${Math.min(...episodes)}–${Math.max(...episodes)}` : `Folge ${episodes[0]}`;
        const epHint = episodeCountHint(episodes, totalEpisodes);
        const epPeek = episodePeekLabel(episodes, totalEpisodes);
        const block = isBlock(extra),
          blocks = block ? blocksOf(m.id, extra.out) : [];
        const extraTag = block
          ? blocks.length > 1
            ? `<span class="ep-tag" title="Die Folgen sind auf ${blocks.length} Abende aufgeteilt">Teil ${blocks.indexOf(extra) + 1} von ${blocks.length}</span>`
            : ''
          : extra
            ? '<span class="catchup-tag">Nachholen</span> '
            : '';
        const slots = Math.max(rowSlots({ slot, episodes, extra, long, double }), episodes.length > 1 ? 2 : 1);
        return `
      <div class="row${extra && !block ? ' catchup-planned' : ''}" ${artStyle(m)} data-watch-time="${hm(new Date(watchAt))}"${slots > 1 ? ` data-len="${slots}"` : ''} data-at="${when.getTime()}" data-fade-at="${Math.max(when.getTime(), watchAt)}" ${searchKey(m.id, ...mediaTitles(m), show?.english, show?.romaji)}>
        ${sharedTime ? '' : `<div class="time" title="${block ? 'Unser Plan' : extra ? 'Unser Plan (Nachholen)' : timeHint}">${extra ? hm(new Date(watchAt)) : timeCell(when, watchAt)}</div>`}
        <img src="${m.coverImage?.medium ? safeUrl(m.coverImage.medium) : 'cover-fallback.svg'}" alt="" loading="lazy">
        <div class="info">
          <div class="title"><a href="${safeUrl(m.siteUrl)}" target="_blank" rel="noopener" title="${esc(cardTitle(show, m))}">${esc(cardTitle(show, m))}</a></div>
          <div class="ep">${block ? '' : extraTag}${epHint ? `<span class="ep-num" role="button" tabindex="0" aria-expanded="false" title="${epHint}" data-ep-peek="${epPeek}">${epLabel}</span>` : epLabel}${block ? extraTag : ''}${sharedTime && choices.time === 'both' ? ` <span class="parallel-release" title="Release">ab ${shortDayName(when)} ${hm(when)}</span>` : ''}${extra ? '' : behindTag(m, Math.min(...episodes))}${episodeTags(episodes, totalEpisodes, long, double && episodes.length > 1)}${episodeNumberWarning(m)}${extra ? '' : notOutTag(when, watchAt)}${extra ? '' : sequelTag(m, episodes)}${whoChips(who, away, maybe)}${ownShow(m.id, who) && auth ? ' <span class="overdue-watch-status">· Noch offen</span>' : ''}${!extra && show && auth?.name && $('soloLaterButtons')?.checked && ownShow(m.id, who) ? soloLaterButton(m, episodes, when, show.wo) : ''}</div>
          ${extra && !block ? '' : seasonProgress(episodes, totalEpisodes)}
        </div>
        <div class="links">${linkButtons(links, m.id, who)}${planScoreBox(m.id, who)}</div>
        ${m.id < 0 && who?.includes(ownPerson()) ? addedWatchButton(m.id, Math.max(...episodes)) : ownShow(m.id, who) ? `${auth ? dropButton(m.id, extra ? null : planDropContext(show, plans, accountPerson(), auth)) : ''}${watchButton(m.id, Math.max(...episodes))}` : checkSpace}${extra ? (canMove() ? `<button class="move" data-extra="${esc(extra.show)}" ${block ? 'title="Aufteilung ändern: Folgen, Tage und Uhrzeiten" aria-label="Aufteilung ändern"' : 'title="Nachholen: Tag, Uhrzeit oder Folgen ändern, oder entfernen" aria-label="Nachholen ändern"'}>${MOVE_ICON}</button>` : '') : moveButton(show, slot)}
      </div>`;
      };
      const groups = [];
      // Keep pauses out of the active timeline, but retain them for reports and other day actions.
      const displayRows = rows.filter(r => !r.slot?.alone).sort((a, b) => a.watchAt - b.watchAt);
      const paused = displayRows
        .filter(r => r.pause)
        .sort((a, b) => (a.plannedAt ?? a.watchAt) - (b.plannedAt ?? b.watchAt));
      for (const r of displayRows.filter(r => !r.pause)) {
        const previous = groups.at(-1)?.[0];
        if (
          !r.pause &&
          !r.skipped &&
          previous &&
          !previous.pause &&
          !previous.skipped &&
          previous.watchAt === r.watchAt
        )
          groups.at(-1).push(r);
        else groups.push([r]);
      }
      const ordered = choices.time === 'release' ? releaseOrder(groups) : groups;
      // Trailer watch (trailer-watch.json) at its time, or first in the day while the time is tba: to the voting
      const tw =
        typeof NotifyCore !== 'undefined' && NotifyCore.watchValid(trailerWatch) && trailerWatch.day === isoDay(date)
          ? trailerWatch
          : null;
      const twAt = tw?.time ? NotifyCore.berlinAt(tw.day, tw.time) : null;
      const twRow = tw
        ? `<a class="row trailer-watch-row${choices.time !== 'release' ? ' timeline-entry' : ''}" href="season-preview.html"${twAt ? ` data-watch-time="${tw.time}"` : ''} title="Trailer watch ${esc(tw.season)}: Ja, Nein oder Vielleicht in der Season Preview"><div class="time">${twAt ? tw.time : 'tba'}</div><img src="icon-192.png" alt="" loading="lazy"><div class="info"><div class="title">Trailer watch</div><div class="ep">Klicke hier für die Auswahl</div></div></a>`
        : '';
      const busy = ordered.length + paused.length + (tw ? 1 : 0);
      const twIndex = twAt ? ordered.findIndex(g => g[0].watchAt > twAt) : 0;
      let body = busy
        ? [
            ...ordered.slice(0, twIndex < 0 ? ordered.length : twIndex),
            'tw',
            ...ordered.slice(twIndex < 0 ? ordered.length : twIndex)
          ]
            .map(g => {
              if (g === 'tw') return twRow;
              const note = delayNote(g);
              if (g.length === 1) return note + row(g[0]);
              const sharedTime = choices.time !== 'release' && g.some(r => !r.rewatch && !r.fallback);
              const heading = sharedTime
                ? `<div class="parallel-heading"><b>${shiftControl(g.find(hasShift) || g[0], hm(new Date(g[0].watchAt)))}</b><span>Parallel</span></div>`
                : '';
              return (
                note +
                `<div class="shared parallel-slot${sharedTime ? ' timeline-entry' : ''}">${heading}${g.map(r => row(r, sharedTime)).join('')}</div>`
              );
            })
            .join('')
        : range === 'today' && !searching()
          ? '<div class="ep empty-day"><button class="pill" data-rest-of-week>Rest der Woche anzeigen</button></div>'
          : '';
      const isToday = date.toDateString() === today;
      const personalRows = rows.filter(r => r.slot?.alone);
      if (personalRows.length) {
        if (!busy) body = '';
        const personal = r => {
          const m = r.m,
            id = m?.id || r.alId;
          const title = cardTitle(r.show, m);
          const episodes = r.episodes || (r.episode ? [r.episode] : []);
          const label = r.personalUnconfirmed
            ? 'Folgendaten nicht verfügbar'
            : r.pause
              ? 'Pause'
              : r.rewatch
                ? 'Rewatch'
                : episodes.length
                  ? episodes.length > 1
                    ? `Folgen ${Math.min(...episodes)}–${Math.max(...episodes)}`
                    : `Folge ${episodes[0]}`
                  : 'Allein';
          const totalEpisodes =
            !r.personalUnconfirmed && !r.pause && !r.rewatch && episodes.length ? knownEpisodes(m) : null;
          const epHint = totalEpisodes ? episodeCountHint(episodes, totalEpisodes) : '';
          const epPeek = totalEpisodes ? episodePeekLabel(episodes, totalEpisodes) : '';
          return `<div class="row alone-row" ${m ? artStyle(m) : ''} ${searchKey(m?.id || r.alId, title, r.show?.romaji)}>
      <div class="time alone-time" title="Ohne feste Uhrzeit">–</div>
      ${m?.coverImage?.medium ? `<img src="${safeUrl(m.coverImage.medium)}" alt="" loading="lazy">` : ''}
      <div class="info"><div class="title">${m?.siteUrl ? `<a href="${safeUrl(m.siteUrl)}" target="_blank" rel="noopener">${esc(title)}</a>` : esc(title)}</div><div class="ep">${epHint ? `<span class="ep-num" role="button" tabindex="0" aria-expanded="false" title="${epHint}" data-ep-peek="${epPeek}">${label}</span>` : label}${totalEpisodes && isFinale(m, episodes) ? '<span class="ep-tag">Finale</span>' : ''}${r.pause && r.when ? ` · ${backLine(r.when, r.note, r.news || [])}` : ''}</div>${epHint ? seasonProgress(episodes, totalEpisodes) : ''}</div>
      <div class="links">${linkButtons(r.links || [], id, r.who)}${planScoreBox(id, r.who)}</div>
      ${!r.pause && id && episodes.length && ownShow(id, r.who) ? `${auth ? dropButton(id, planDropContext(r.show, plans, accountPerson(), auth)) : ''}${watchButton(id, Math.max(...episodes))}` : checkSpace}</div>`;
        };
        body += `<section class="alone-plan" aria-label="Allein ohne feste Uhrzeit"><h3>Allein <span>· ohne feste Uhrzeit</span></h3>${personalRows.map(personal).join('')}</section>`;
      }
      if (paused.length) {
        const day = isoDay(date);
        const open = !collapsedPauseDays.has(day);
        body += `<details class="paused-section" data-pause-day="${day}"${open ? ' open' : ''}><summary>Pausen <span class="pause-count">(${paused.length})</span></summary>${paused.map(r => delayNote([r]) + row(r)).join('')}</details>`;
      }
      // today, with a connected list: one button ticks every episode of the day that isn't ticked yet
      // (only shows this account's person watches, or that are on its list: see ownShow)
      const openToday =
        !auth || !isToday
          ? 0
          : new Set(
              ordered
                .flat(Infinity)
                .filter(
                  r =>
                    r?.m?.id &&
                    r.episodes?.length &&
                    !r.pause &&
                    ownShow(r.m.id, r.who) &&
                    (myProgress.get(r.m.id) || 0) < Math.max(...r.episodes)
                )
                .map(r => r.m.id)
            ).size;
      const diagnosticRows = displayRows
        .map(r => ({
          title: r.show?.english || r.show?.romaji || r.m?.title?.english || r.m?.title?.romaji,
          aniList: r.m?.id || r.alId,
          mal: r.m?.idMal,
          source:
            r.rewatch || r.extra
              ? 'AniList-Metadaten'
              : fallback
                ? 'LiveChart (Ersatzdaten)'
                : r.pause || r.fallback
                  ? 'Guckplan / LiveChart'
                  : 'AniList'
        }))
        .filter(r => r.title);
      // U45: the shown stream links, for "Falschen Link melden" in the same menu
      const reportRows = displayRows.flatMap(r => {
        const title = r.show?.english || r.show?.romaji || r.m?.title?.english || r.m?.title?.romaji,
          aniList = r.m?.id || r.alId;
        const links = (r.links || []).filter(l => l?.url && l.label).map(l => ({ label: l.label, url: l.url }));
        return title && aniList && links.length ? [{ title, aniList, links }] : [];
      });
      // U57: the day's stream links to copy, one line per show (the first link of each row, the one shown first)
      const copyLinksButton = reportRows.length
        ? '<button type="button" class="pill day-edit day-copy-links" data-copy-links="' +
          esc(JSON.stringify(reportRows.map(r => [r.title, r.links[0].url]))) +
          '" title="Stream-Links des Tages kopieren" aria-label="Links kopieren"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>'
        : '';
      const reportButton = reportRows.length
        ? '<button type="button" class="pill day-edit day-report" data-link-report="' +
          esc(JSON.stringify(reportRows)) +
          '" title="Falschen Stream-Link melden" aria-label="Link melden" aria-haspopup="dialog"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 21V4h11l-1.5 4L16 12H5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>'
        : '';
      // Awards-Merkzettel: the day's shows with their episode, noted in this browser for the season's Awards
      const awardRows = [
        ...new Map(
          displayRows
            .filter(r => !r.pause && r.episodes?.length)
            .map(r => [
              r.show?.english || r.show?.romaji || r.m?.title?.english || r.m?.title?.romaji,
              Math.max(...r.episodes)
            ])
            .filter(([title]) => title)
        )
      ];
      const awardsButton = awardRows.length
        ? '<button type="button" class="pill day-edit day-awards" data-awards-note="' +
          esc(JSON.stringify({ day: isoDay(date), shows: awardRows })) +
          '" title="Eine Serie oder Folge für die Awards merken" aria-label="Für die Awards merken" aria-haspopup="dialog"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>'
        : '';
      // Q17: for editors, the day's Guckplan tab in Google Sheets
      const sheetButton = canMove()
        ? `<a class="pill day-edit day-sheet" href="${esc(SHEET + '/edit#gid=' + tabFor(tabs, date).gid)}" target="_blank" rel="noopener" title="Im Guckplan öffnen" aria-label="Im Guckplan öffnen"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 10h16M4 15h16M10 4v16" fill="none" stroke="currentColor" stroke-width="2"/></svg></a>`
        : '';
      // B10: the day's change history from moves.json's commits (who may edit, see openDayHistory)
      const historyButton = canMove()
        ? '<button type="button" class="pill day-edit day-history" data-day-history title="Änderungen an diesem Tag" aria-label="Änderungen an diesem Tag" aria-haspopup="dialog"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v4l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'
        : '';
      weekDiagnostics.push(...diagnosticRows);
      const watchedButton = openToday
        ? `<button type="button" class="pill day-absent-button day-watched" data-day-watched title="Alle ${openToday} heutigen Folgen als gesehen markieren">Alle gesehen</button>`
        : '';
      return `<section class="day${choices.time === 'release' ? '' : ' watch-timeline'}${isToday ? ' is-today' : ''}${range === 'day' && isoDay(date) === pickedDay ? ' picked-day' : ''}${busy || personalRows.length ? '' : ' empty'}" data-date="${isoDay(date)}" data-move-day="${['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'][date.getDay()]}"><h2${isToday ? ' aria-current="date"' : ''}${nearDayName(date) ? ` title="${esc(fullDate)}"` : ''}><span>${heading}</span>${busy ? '' : `<span class="day-none">${personalRows.length ? '<span class="sep">· </span>ohne Gruppentermin' : forOthers ? `<span class="sep">· </span>${mode === 'solo' ? 'nichts für dich' : 'nichts für die Auswahl'} <button type="button" class="pill day-reveal" data-reveal-group="${esc(others.join(','))}" title="${hidden ? 'Hier liegt eine Serie, die du gedroppt hast. ' : ''}${others.length ? esc(others.join(', ')) + ' schauen an diesem Tag etwas. ' : ''}In der Gruppen-Ansicht zeigen">${mode === 'solo' ? 'Gruppe ansehen' : '+ ' + esc(others.length > 2 ? others.length + ' Personen' : others.join(', '))}</button>` : '<span class="sep">· </span>nichts geplant'}</span>`}${
        awayText(isoDay(date)).length
          ? `<button type="button" class="away-note" data-day-absent title="${esc('Abwesend: ' + awayText(isoDay(date)).join(', '))} · Abwesenheiten bearbeiten"><span class="sep">· </span>Abwesend: <span class="away-full">${esc(awayText(isoDay(date)).join(', '))}</span><span class="away-names">${esc(
              awayText(isoDay(date))
                .map(t => t.replace(/\s*\(.*\)$/, ''))
                .join(', ')
            )}</span></button>`
          : ''
      }${attendanceConfirmButton(isoDay(date))}${pauseShiftButton}${delaysUrl && ((isToday && ordered.length) || delays.some(x => x.day === isoDay(date))) ? `<button class="pill day-delay${delays.some(x => x.day === isoDay(date)) ? ' on' : ''}" data-day-delay title="Verspätung">Verspätung</button>` : ''}${watchedButton}${dayMenu(`${copyLinksButton}${reportButton}${awardsButton}${sheetButton}${historyButton}${canMove() && isoDay(date) >= isoDay(watchDate) ? '<button class="pill day-edit day-discord" data-day-discord title="Als Discord-Nachricht kopieren" aria-label="Discord"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.028C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.873-1.295 1.226-1.994a.076.076 0 0 0-.042-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.291a.074.074 0 0 1 .078-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.009c.12.1.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg></button>' : ''}${!isToday && isoDay(date) > isoDay(watchDate) ? `<button class="pill day-absent-button${awayText(isoDay(date)).length ? ' on' : ''}" data-day-absent title="${awayText(isoDay(date)).length ? esc('Abwesend: ' + awayText(isoDay(date)).join(', ')) : 'Abwesend'}" aria-label="Abwesend">${AWAY_ICON}</button>` : ''}${canMove() && isoDay(date) >= isoDay(watchDate) ? '<button class="pill day-edit day-pencil" data-day-edit title="Tag als Liste bearbeiten" aria-label="Bearbeiten"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' : ''}`)}</h2>${body}</section>`;
    })
    .join('');
  // A day's less frequent actions (all ✓, Discord, edit, absences) sit behind one "⋯" instead of a row of icons
  function dayMenu(items) {
    return items
      ? `<span class="day-more"><button type="button" class="pill day-more-btn" data-day-more aria-haspopup="true" aria-expanded="false" aria-label="Mehr zu diesem Tag" title="Mehr zu diesem Tag">⋯</button><span class="day-menu" hidden>${items}</span></span>`
      : '';
  }
  const nowDay = watchDate;
  const strip = `<nav class="daystrip" aria-label="Einen Tag anzeigen">${days
    .map(({ date, rows }) => {
      const long = `${dayName(date)}, ${germanDate(date)}`;
      const alone =
        !searching() &&
        (range === 'day' ? isoDay(date) === pickedDay : range === 'today' && date.toDateString() === today);
      const late = date >= nowDay && delays.some(x => x.day === isoDay(date));
      const state = [
        date.toDateString() === today ? 'today' : date < nowDay ? 'past' : '',
        rows.length ? '' : 'free',
        alone ? 'picked' : '',
        late ? 'late' : ''
      ]
        .filter(Boolean)
        .join(' ');
      return `<button data-jump="${isoDay(date)}"${state ? ` class="${state}"` : ''}${date.toDateString() === today ? ' aria-current="date"' : ''} aria-pressed="${alone}" aria-label="${esc(long)}: ${rows.length} ${rows.length === 1 ? 'Serie' : 'Serien'}${late ? ', mit Verspätung' : ''}"${late ? ' title="Mit Verspätung"' : ''}><span>${esc(shortDayName(date))}</span> <b>${date.getDate()}</b></button>`;
    })
    .join('')}</nav>`;
  const daysOld = time => Math.floor((Date.now() - time) / 86400000);
  const linksAge = streamsDe?.generated ? daysOld(Date.parse(streamsDe.generated)) : 0;
  const statusAge = streamsDe
    ? daysOld(Math.max(Date.parse(streamsDe.generated) || 0, Date.parse(streamsDe.statusUpdated) || 0))
    : 0;
  let staleNotice = '';
  if (statusAge >= 3)
    staleNotice = `<div class="notice">Die LiveChart-Daten wurden vor ${statusAge} Tagen zuletzt aktualisiert.</div>`;
  else if (linksAge >= 14)
    staleNotice = `<div class="notice">Die Stream-Links wurden vor ${linksAge} Tagen zuletzt aktualisiert.</div>`;
  const since = [...plans.values()].find(s => s.sinceBackup)?.sinceBackup;
  if (since)
    staleNotice += `<p class="datanote-quiet">Seit der Sicherung im Sheet: ${[
      since.added && `${since.added} ${since.added === 1 ? 'Serie' : 'Serien'} neu`,
      since.changed && `${since.changed} ${since.changed === 1 ? 'Zeit' : 'Zeiten'} geändert`
    ]
      .filter(Boolean)
      .join(', ')}</p>`;
  const copy = [...plans.values()].find(s => s.backup)?.backup;
  if (copy)
    staleNotice =
      `<div class="notice"><span class="stale-chip" title="Google antwortet gerade nicht: das ist die Sicherung${copy.at ? ` von ${esc(savedAt(copy.at))} Uhr` : ''}. Verschiebungen sind aktuell, Änderungen im Sheet seit der Sicherung fehlen noch.">` +
      `Offline-Kopie${copy.at ? ` von ${esc(savedAt(copy.at))}` : ''} · Sheet-Änderungen seitdem fehlen <button type="button" class="pill retry">Nochmal versuchen</button></span></div>` +
      staleNotice;
  // finales are marked on their rows; the overview lists only what the days do not show
  const late = lateLines(plans);
  const lines = [
    ...late,
    ...breaks.map(
      b =>
        `<div><b>${esc(b.show.english || b.show.romaji)}</b> · ${['Zurück am ' + shortDayDate(b.when), reasonHtml(b.note, b.news, '')].filter(Boolean).join(' · ')}</div>`
    ),
    ...unknown.map(
      ({ show: s, why }) =>
        `<div><b>${esc(s.english || s.romaji)}</b> · <span class="why">${esc(why || 'Keine Folge für diese Woche bestätigt; Ausstrahlung unklar')}</span></div>`
    )
  ];
  // The chip stays where it is (right of the day strip); what it lists opens underneath, across the full width.
  // Plan-Check lists what to fix in the plan, with the move editor: only for those who can edit it
  // U: the checks (Plan-Check, Seriendaten) are in "Wartung" (Mehr), not in the plan itself
  $('planReadinessButton').hidden = !canMove();
  {
    const seen = new Set(),
      shows = weekDiagnostics.filter(r => !seen.has(r.title) && seen.add(r.title));
    $('seriesDataButton').dataset.planDiagnostic = JSON.stringify({ week: start.getTime(), shows });
    $('seriesDataButton').disabled = !shows.length;
  }
  const alerts = !lines.length
    ? ''
    : `<button type="button" id="airingWarnings" class="alerts-chip" aria-expanded="${alertsOpen}" aria-controls="airingBody"><span class="notice-count">${[late.length ? `${late.length} neu` : '', breaks.length ? `${breaks.length} ${breaks.length === 1 ? 'Pause' : 'Pausen'}` : '', unknown.length ? `${unknown.length} unbestätigt` : ''].filter(Boolean).join(' · ')}</span></button>`;
  const alertsBody = !lines.length
    ? ''
    : `<div id="airingBody" class="alerts alerts-body"${alertsOpen ? '' : ' hidden'}>${lines.join('')}</div>`;
  // U: the week arrows sit at both ends of the day strip, not in the controls row
  const stepPrev =
      '<button type="button" class="icon strip-step" data-week-step="-1" aria-label="Vorherige Woche" title="Vorherige Woche"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><use href="icons.svg#back"/></svg></button>',
    stepNext =
      '<button type="button" class="icon strip-step" data-week-step="1" aria-label="Nächste Woche" title="Nächste Woche"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><use href="icons.svg#next"/></svg></button>';
  html =
    `${staleNotice}<div class="weekline">${stepPrev}${strip}${stepNext}${alerts}${alertsBody}</div>${seasonEndLine()}` +
    html;
  const lastWeek = new Date(start);
  lastWeek.setDate(lastWeek.getDate() - 7);
  html = notesHtml(['week:' + lastWeek.getTime(), 'week:' + start.getTime(), 'weekPreview:' + start.getTime()]) + html;
  document.body.style.removeProperty('--time-width');
  updateWeekMarkup(html, keepDays);
  // phone: the pause chip goes into the Heute/Woche row instead of a row of its own
  document.querySelector('.weeknav > #airingWarnings')?.remove();
  if ($('airingWarnings') && matchMedia('(max-width: 560px)').matches)
    document.querySelector('.weeknav').prepend($('airingWarnings'));
  drawStartingSoon(start);
  drawPlanOffer();
  tick();
  const times = [...document.querySelectorAll('.time')];
  document.body.style.setProperty('--time-width', Math.max(0, ...times.map(t => t.scrollWidth)) + 'px');
  applySearch();
  syncSavingButtons();
  restore();
  if (sharedShowKey) {
    const show = [...$('list').querySelectorAll('.row[data-search]')].find(
      row => row.dataset.search === sharedShowKey && !row.closest('.hidden-by-search')
    );
    if (show) {
      show.classList.add('stream-return');
      if (!sharedShowShown) {
        sharedShowShown = true;
        show.scrollIntoView?.({ block: 'center' });
        setTimeout(() => {
          sharedShowKey = '';
          $('list').querySelector('.stream-return')?.classList.remove('stream-return');
        }, 3500);
      }
    }
  }
  showMoved();
  playEnter();
}
const LIST_QUERY = `query ($user: String) {
  MediaListCollection(userName: $user, type: ANIME, status_in: [CURRENT, REPEATING]) {
    lists { entries { progress status score updatedAt media {
      id status episodes duration siteUrl synonyms title { romaji english } coverImage { medium }
      externalLinks { site url } nextAiringEpisode { episode airingAt } startDate { year month day } endDate { year month day }
    } } }
  }
}`;
const LIST_CACHE_MS = 10 * 60 * 1000;
const friendList = $('friendList');
const listUser = () => friendList.value || $('anilistUser').value.trim();
// The person selected in Solo is also the default person in Catch-up and Non-seasonal.
const listProfiles = new Map();
let localPlanPeople = [];
