let planUnavailable = { Belly: [0] };
let planStarts = { standard: '19:00', days: ['', '', '', '', '', '', ''] };
let planBusy = null;
let planMoves = 'rarely';
let planMaxDelayDays = 3;
let planFixed = [];
let planBreaks = {};
let planUntil = {};
try {
planUnavailable = JSON.parse(localStorage.getItem('planUnavailable')) || planUnavailable;
planStarts = JSON.parse(localStorage.getItem('planStarts')) || { ...planStarts, standard: localStorage.getItem('planStart') || '19:00' };
planBusy = JSON.parse(localStorage.getItem('planBusy'));
try {
  const savedMoves = localStorage.getItem('planMoves');
  if (MOVE_COST[savedMoves] !== undefined) planMoves = savedMoves;
  const savedDelay = localStorage.getItem('planMaxDelayDays');
  if (savedDelay !== null && /^[0-6]$/.test(savedDelay)) planMaxDelayDays = Number(savedDelay);
  planFixed = JSON.parse(localStorage.getItem('planFixed') || 'null') || [];
  planBreaks = JSON.parse(localStorage.getItem('planBreaks') || 'null') || {};
  planUntil = JSON.parse(localStorage.getItem('planUntil') || 'null') || {};
} catch {}
} catch {}
const saveSettings = () => {
try {
localStorage.setItem('planUnavailable', JSON.stringify(planUnavailable));
localStorage.setItem('planStarts', JSON.stringify(planStarts));
localStorage.setItem('planBusy', JSON.stringify(planBusy || []));
try {
  localStorage.setItem('planMoves', planMoves);
  localStorage.setItem('planMaxDelayDays', String(planMaxDelayDays));
  localStorage.setItem('planFixed', JSON.stringify(planFixed));
  localStorage.setItem('planBreaks', JSON.stringify(planBreaks));
  localStorage.setItem('planUntil', JSON.stringify(planUntil));
} catch {}
} catch {}
if (typeof markStale === 'function' && !keepFresh) markStale();
};
let planTabGid = new URLSearchParams(location.search).get('seasonTab');
if(!planTabGid)try{planTabGid=sessionStorage.getItem('planner.seasonTab');}catch{}
// A suggestion shared as a link (#vorschlag=…): tab, start times and the slots by show title
const toLink = obj => btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromLink = text => JSON.parse(decodeURIComponent(escape(atob(text.replace(/-/g, '+').replace(/_/g, '/')))));
let sharedPlan = null;
try {
const m = location.hash.match(/^#vorschlag=([\w-]+)$/);
if (m) { const v = fromLink(m[1]); if (v?.v === 1 && Array.isArray(v.d)) { sharedPlan = v; planTabGid = String(v.tab || ''); } }
} catch {}
let planOutcome = null;
let plannerLoadVersion = 0, plannerRun = null, plannerSettingsVersion = 0;
let planView = 'suggestion';
try { planView = localStorage.getItem('planView') || planView; } catch {}
let tabs = [];
let streamsDe = null;
let noticeTimer = null;
let noticeAutoHideMs = 0;
let noticeHoverBound = false;
function hideNotice() {
 clearTimeout(noticeTimer);
 noticeTimer = null;
 noticeAutoHideMs = 0;
 if ($('notice')) $('notice').hidden = true;
 if ($('noticeSpinner')) $('noticeSpinner').hidden = true;
 if ($('noticeActions')) { $('noticeActions').replaceChildren(); $('noticeActions').hidden = true; }
}
function scheduleNoticeHide(ms) {
 clearTimeout(noticeTimer);
 noticeAutoHideMs = ms > 0 ? ms : 0;
 if (ms > 0) noticeTimer = setTimeout(hideNotice, ms);
}
function notice(text, ms = 3000, { busy = false, actions = [] } = {}) {
 const box = $('notice');
 if (box && !noticeHoverBound) {
  noticeHoverBound = true;
  box.addEventListener('pointerenter', () => clearTimeout(noticeTimer));
  box.addEventListener('focusin', () => clearTimeout(noticeTimer));
  box.addEventListener('pointerleave', () => { if (noticeAutoHideMs > 0 && !box.hidden) scheduleNoticeHide(Math.min(noticeAutoHideMs, 4000)); });
 }
 if ($('noticeSpinner')) $('noticeSpinner').hidden = !busy;
 if ($('noticeText')) $('noticeText').textContent = text;
 const actionBox = $('noticeActions');
 if (actionBox) {
  actionBox.replaceChildren();
  for (const act of actions || []) {
   if (!act?.label) continue;
   if (act.href) {
    const url = typeof safeUrl === 'function' ? safeUrl(act.href) : act.href;
    if (!url || !/^https:\/\//i.test(url)) continue;
    const link = document.createElement('a');
    link.className = 'notice-action';
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = act.label;
    actionBox.append(link);
   } else if (typeof act.onClick === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'notice-action';
    btn.textContent = act.label;
    btn.onclick = () => { hideNotice(); act.onClick(); };
    actionBox.append(btn);
   }
  }
  actionBox.hidden = !actionBox.childElementCount;
 }
 if (box) box.hidden = false;
 scheduleNoticeHide(ms);
}
function confirmDialog({ title, text, confirmLabel = 'Bestätigen' }) {
 const dlg = $('planConfirmDlg');
 if (!dlg || typeof dlg.showModal !== 'function') return Promise.resolve(confirm(`${title}\n\n${text}`));
 if ($('planConfirmTitle')) $('planConfirmTitle').textContent = title;
 if ($('planConfirmText')) $('planConfirmText').textContent = text;
 if ($('planConfirmOk')) $('planConfirmOk').textContent = confirmLabel;
 return new Promise(resolve => {
  const onBackdrop = e => { if (e.target === dlg) dlg.close('cancel'); };
  const onClose = () => {
   dlg.removeEventListener('click', onBackdrop);
   resolve(dlg.returnValue === 'ok');
  };
  dlg.addEventListener('click', onBackdrop);
  dlg.addEventListener('close', onClose, { once: true });
  dlg.returnValue = 'cancel';
  dlg.showModal();
 });
}
const nextPaint = () => new Promise(r => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));
function setPlanActivity(active, text = '', progress = null) {
 const box = $('planActivity');
 if (!box) return;
 if (!active) {
  box.hidden = true;
  box.classList.remove('determinate');
  const bar = $('planActivityBar');
  if (bar) bar.style.width = '';
  return;
 }
 const label = $('planActivityText');
 if (label && text) label.textContent = text;
 const bar = $('planActivityBar');
 if (typeof progress === 'number' && Number.isFinite(progress)) {
  const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
  box.classList.add('determinate');
  if (bar) bar.style.width = pct + '%';
 } else {
  box.classList.remove('determinate');
  if (bar) bar.style.width = '';
 }
 box.hidden = false;
}
function setButtonBusy(ids, busy) {
 for (const id of ids) {
  const el = $(id);
  if (!el) continue;
  el.disabled = !!busy;
  if (busy) el.setAttribute('aria-busy', 'true');
  else el.removeAttribute('aria-busy');
 }
}
async function seasonListTabs() {
const { all } = await sheetTabs();
return [...all]
.map(([name, gid]) => ({ name, gid }))
.map(t => ({ ...t, season: t.name.match(/^(Winter|Frühling|Sommer|Herbst)\s+(\d{4})$/i) }))
.filter(t => t.season)
.map(({ name, gid, season }) => ({ name, gid, list: true, start: new Date(Number(season[2]), SEASON_MONTH[season[1].toLowerCase()], 1).getTime() }))
.sort((a, b) => b.start - a.start);
}
const plannerJson = name => fetch(name, { signal: AbortSignal.timeout(4000) })
 .then(r => r.ok ? r.json() : null).catch(() => null);
const plannerAssets = Promise.all([plannerJson('streams-de.json'), plannerJson('seasons.json'), plannerJson('moves.json'), plannerJson('nicknames.json')])
 .then(([streams, seasons, calendar, nicks]) => {
  streamsDe = withOwnReleases(streams, goodReleases(calendar?.releases));
  setSheetNicks(nicks?.names, streams?.status);
  return Object.values(seasons?.seasons || {}).flat();
 });
const ready = Promise.all([guckplanTabs(), seasonListTabs().catch(() => [])])
 .then(([guckplans, lists]) => { tabs = [...guckplans, ...lists]; }, e => console.warn('Sheet tabs not loaded:', e));
const minutesOf = time => {
const hm = parseTime(time);
return hm ? (hm[0] < NIGHT_UNTIL ? hm[0] + 24 : hm[0]) * 60 + hm[1] : null;
};
const clock = min => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const dayIndex = tag => WEEKDAYS.indexOf(norm(tag).slice(0, 2));
const bits = mask => { let n = 0; for (; mask; mask &= mask - 1) n++; return n; };
// Use the actual assigned viewers, including votes pointing to a parallel show,
// so the collapsed table, proposal and sheet export all have the same main row.
function mainFirst(slot, shows) {
 const yes = i => shows[i].people.filter(p => /^ja$/i.test((shows[i].row?.votes?.[p] || '').trim())).length;
 return slot.slice().sort((a,b) => shows[b].people.length - shows[a].people.length || yes(b) - yes(a));
}
// Test mode: made-up votes per show and person, only in this browser ("planTestVotes:<tab>"); the Sheet
// is never written and the export is locked, so everything can be tried before real voting.
let planTest = false;
try { planTest = localStorage.getItem('planTest') === 'true'; } catch {}
const testKey = tab => 'planTestVotes:' + tab.gid;
const testVotes = tab => { try { return JSON.parse(localStorage.getItem(testKey(tab))) || {}; } catch { return {}; } };
const saveTestVotes = (tab, votes) => { try { localStorage.setItem(testKey(tab), JSON.stringify(votes)); } catch {} };
const showKey = show => show.romaji || show.english;
const sheetCache = new Map(), mediaCache = new Map();
// E4: before the season, votes in the season list ("Winter 2027") that changed since its Guckplan was made (the
// Guckplan's columns still hold the votes of that day), e.g. during the Trailer Watch. Only standard answers count; a cell that names
// a parallel show is the planner's own pointer, not a vote.
const VOTE_WORDS = { ja: 'Ja', vielleicht: 'Vielleicht', nein: 'Nein', '': '', default: '' };
function voteChanges(guck, list) {
const word = v => VOTE_WORDS[String(v || '').trim().toLowerCase()];
const byTitle = new Map(list.shows.flatMap(r => [r.romaji, r.english].filter(Boolean).map(t => [norm(t), r])));
const people = guck.people.filter(p => list.people.includes(p)), out = [];
for (const row of guck.shows) {
 const other = byTitle.get(norm(row.romaji)) || byTitle.get(norm(row.english));
 if (!other) continue;
 for (const person of people) {
  const from = word(row.votes?.[person]), to = word(other.votes?.[person]);
  if (from !== undefined && to !== undefined && from !== to) out.push({ row, title: row.english || row.romaji, person, from, to });
 }
}
return out;
}
let useListVotes = false; // E4: plan this Guckplan with the list's newer votes (only in this browser until saved)
async function plannerData(tab, withList = false) {
if (!sheetCache.has(tab.gid)) { const loaded = await loadPlan(tab); rememberColors([loaded]); sheetCache.set(tab.gid, loaded); }
await plannerAssets; // the nicknames people write in the cells
const real = sheetCache.get(tab.gid);
// only until the season starts: after that votes change in the Guckplan itself and the Plan follows them at once
const listTab = withList && !tab.list && tab.start && Date.now() < tab.start ? tabs.find(t => t.list && tabSeason(t) === tabSeason(tab)) : null;
if (listTab && !sheetCache.has(listTab.gid)) sheetCache.set(listTab.gid, await loadPlan(listTab).catch(() => null));
const listChanges = listTab && sheetCache.get(listTab.gid) ? voteChanges(real, sheetCache.get(listTab.gid)) : [];
const override = planTest ? testVotes(tab) : {};
if (!planTest && useListVotes) for (const c of listChanges) override[showKey(c.row)] = { ...override[showKey(c.row)], [c.person]: c.to };
const sheet = planTest || (useListVotes && listChanges.length) ? { ...real, shows: real.shows.map(s => override[showKey(s)] ? { ...s, votes: { ...s.votes, ...override[showKey(s)] } } : s) } : real;
const byShow = new Map();
for (const person of sheet.people)
for (const [show, slot] of picks(sheet, person)) {
const entry = byShow.get(show) || { show, people: [], slot };
entry.people.push(person);
if (!entry.slot?.tag && slot.tag) entry.slot = slot;
byShow.set(show, entry);
}
// A show selected by just one person is a personal watch, not a group slot.
const soloRows = new Set([...byShow.values()].filter(e => e.people.length === 1).map(e => e.show));
const entries = [...byShow.values()].filter(e => e.people.length >= 2);
const unknown = entries.map(e => e.show).filter(s => !mediaCache.has(showKey(s)));
if (unknown.length) (await plannerMedia(unknown, await plannerAssets))
 .forEach((m, i) => { if (m) mediaCache.set(showKey(unknown[i]), m); });
const media = entries.map(e => mediaCache.get(showKey(e.show)));
// everyone with a visible column, also those who haven't picked a show yet (their availability can be set ahead)
const people = sheet.people.slice();
const idle = new Set(people.filter(p => !entries.some(e => e.people.includes(p))));
const selected = entries.map((e, i) => {
const m = media[i];
let release = null;
if (m?.releaseAt) {
const out = new Date(m.releaseAt * 1000);
release = { day: (out.getDay() + 6) % 7, min: out.getHours() * 60 + out.getMinutes() };
}
const day = dayIndex(e.slot?.tag);
const start = showStart(e.show, m);
if (!release && m?.episodes === 1 && start) release = {day:(new Date(start).getDay()+6)%7,min:0,dateOnly:true};
return {
title: m?.title?.english || e.show.english || e.show.romaji || m?.title?.romaji,
sheetTitle: e.show.romaji || e.show.english,
row: e.show,
mal: m?.idMal ? `https://myanimelist.net/anime/${m.idMal}` : '',
people: e.people,
mask: e.people.reduce((mask, p) => mask | (1 << people.indexOf(p)), 0),
release,
releaseKnown: !!(release || m?.finished || m?.confirmed),
episodes: Number.isInteger(m?.episodes) && m.episodes > 0 ? m.episodes : null,
releaseAt: m?.releaseAt || null,
short: m?.short || (!!m?.duration && m.duration <= 15),
current: day >= 0 ? { day, min: minutesOf(e.slot.time), slot: Number(e.slot.slot) || null } : null,
start,
};
});
// A confirmed single episode is a one-off event, not a weekly series.
const specials = selected.filter(s => s.episodes === 1);
const shows = selected.filter(s => s.episodes !== 1);
return { tab, people, idle, shows, sheet, real, soloRows, specials, listTab, listChanges };
}
// When a show starts (ms): the list's Startdatum, else AniList's start date, else its first episode's airing
function showStart(row, m) {
const d = String(row?.start || '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
if (d) return new Date(+d[3], +d[2] - 1, +d[1]).getTime();
if (m?.premiere) return m.premiere * 1000;
const a = m?.startDate;
if (a?.year && a.month && a.day) return new Date(a.year, a.month - 1, a.day).getTime();
return m?.nextAiringEpisode?.episode === 1 ? m.nextAiringEpisode.airingAt * 1000 : null;
}
// Startwochen (idea 90): plan only the shows that have started by the chosen week ('' = all shows)
let planWeek = '';
let planCalendarDate = '';
const mondayOf = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function specialWeek(s) {
 const at = s.releaseAt ? s.releaseAt * 1000 : s.start;
 if (!at) return '';
 const date = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
 return isoOf(mondayOf(new Date(date + 'T12:00:00')));
}
function startWeeks(data) {
const thisWeek = mondayOf(Date.now()).getTime();
const regular = data.shows.filter(s => s.start && mondayOf(s.start).getTime() > thisWeek).map(s => isoOf(mondayOf(s.start)));
const specials = data.specials || [];
// Include release weeks even when no regular series premieres that week.
const weeks = [...new Set([...regular,...specials.map(specialWeek).filter(Boolean)])].sort();
return weeks.map(w => { const end = new Date(w + 'T00:00'); end.setDate(end.getDate() + 7);
 return {week:w,count:data.shows.filter(s => !s.start || s.start < end.getTime()).length + specials.filter(s=>specialWeek(s)===w).length}; });
}
function forWeek(data) {
if (!planWeek) return data;
const end = new Date(planWeek + 'T00:00'); end.setDate(end.getDate() + 7);
const allSpecials = data.specials || [], specials = allSpecials.filter(s=>specialWeek(s)===planWeek);
return { ...data, allShows: data.shows, allSpecials, specials: allSpecials.filter(s=>specialWeek(s)!==planWeek),
 shows: [...data.shows.filter(s => !s.start || s.start < end.getTime()), ...specials] };
}
// Ü1: in a chosen week, last season's group shows that still have episodes then (a late finale, a regional delay)
// join the suggestion and are placed freely like the others; they are never written to this season's Guckplan
async function withCarryOver(data) {
if (!planWeek || !streamsDe?.status) return data;
const prev = tabs.filter(t => !t.list && t.start < data.tab.start).sort((a, b) => b.start - a.start)[0];
if (!prev) return data;
const from = new Date(planWeek + 'T00:00').getTime(), to = from + 7 * 86400000;
const old = await plannerData(prev).catch(() => null);
const season = tabSeason(prev).split(' ')[0];
const titles = s => [s.row.romaji, s.row.english];
const carry = (old?.shows || []).flatMap(s => {
 if ((data.allShows || data.shows).some(n => titleMatches(titles(n), titles(s)))) return [];
 const status = Object.values(streamsDe.status).find(st => titleMatches(titles(s), st.titles || []));
 const at = [...new Set([...(status?.airings || []), ...(status?.next ? [status.next] : [])].map(a => a.at * 1000))].filter(t => t >= from);
 if (!at.some(t => t < to)) return [];
 const people = s.people.filter(p => data.people.includes(p));
 if (people.length < 2) return [];
 return [{ ...s, people, mask: people.reduce((mask, p) => mask | (1 << data.people.indexOf(p)), 0),
  carry: { season, left: at.length, last: Math.max(...at), finale: !status.next || status.airingStatus?.status === 'FINISHED' } }];
});
return carry.length ? { ...data, shows: [...data.shows, ...carry], carry } : data;
}
function plannerPublishedMedia(show, seasonEntries) {
const titles = [show.romaji, show.english];
const exact = (items, names) => items.find(item => titleScore(titles, names(item)) === 2);
const uniquePartial = (items, names) => {
 const partial = items.filter(item => titleScore(titles, names(item)) === 1);
 return partial.length === 1 ? partial[0] : null;
};
const status = Object.entries(streamsDe?.status || {});
const seasonTitles = entry => [entry.romaji, entry.english];
const statusTitles = ([, entry]) => entry.titles || [];
const exactSeason = exact(seasonEntries, seasonTitles);
const match = (exactSeason?.livechartId && status.find(([, entry]) => entry.url?.endsWith('/anime/' + exactSeason.livechartId)))
 || exact(status, statusTitles) || uniquePartial(status, statusTitles);
const livechartId = match?.[1]?.url?.match(/\/anime\/(\d+)$/)?.[1];
const season = (livechartId && seasonEntries.find(entry => String(entry.livechartId) === livechartId))
 || exactSeason || (!match && uniquePartial(seasonEntries, seasonTitles));
if (!match && !season) return null;
const id = Number(match?.[0]) || null;
const exactStatus = match && (titleScore(titles, statusTitles(match)) === 2 ||
 (exactSeason?.livechartId && match[1].url?.endsWith('/anime/' + exactSeason.livechartId)));
const entry = match?.[1];
const now = Date.now() / 1000;
const airingStatus = entry?.airingStatus?.status;
const finished = airingStatus === 'FINISHED' || airingStatus === 'CANCELLED';
const releaseAt = finished ? 0 : entry?.next?.at >= now - 7 * 86400 ? entry.next.at
 : season?.precision >= 4 && season.premiere >= now ? season.premiere + (streamsDe?.release?.[id]?.offset || 0) : 0;
return {
 id, releaseAt, finished, idMal: Number(season?.mal?.match(/\/anime\/(\d+)/)?.[1]) || null,
 premiere: season?.precision >= 3 ? season.premiere : null, startDate: entry?.airingStatus?.startDate,
 title: { english: season?.english || show.english, romaji: season?.romaji || show.romaji },
 short: season?.short,
 episodes: (exactStatus ? entry?.airingStatus?.episodes : null) ?? exactSeason?.episodes ?? null,
 identityExact: !!(exactStatus || exactSeason),
};
}
async function plannerMedia(shows, seasonEntries) {
const fields = 'id idMal episodes duration title { romaji english } nextAiringEpisode { airingAt episode } startDate { year month day }';
const published = shows.map(show => plannerPublishedMedia(show, seasonEntries));
const incomplete = published.flatMap((m, i) => m?.idMal && (m.releaseAt || m.finished) && m.short !== undefined && Number.isInteger(m.episodes) && m.episodes > 0 ? [] : [i]);
if (!incomplete.length) return published;
const live = new Map();
const jobs = [];
const queryAniList = (query, variables) => anilist(query, variables, undefined, { retries: 0, timeout: 2600 });
const ids = [...new Set(incomplete.map(i => published[i]?.id).filter(Boolean))];
for (let at = 0; at < ids.length; at += 50) {
const batch = ids.slice(at, at + 50);
jobs.push(queryAniList(`query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${fields} } } }`, { ids: batch })
 .then(data => {
  const matches = new Map((data?.Page?.media || []).map(media => [media.id, media]));
  for (const i of incomplete) if (matches.has(published[i]?.id)) live.set(i, matches.get(published[i].id));
 }));
}
// The seasonal catalog already knows the MAL ID for many upcoming shows.
const malIds = [...new Set(incomplete.filter(i => !published[i]?.id).map(i => published[i]?.idMal).filter(Boolean))];
for (let at = 0; at < malIds.length; at += 50) {
 const batch = malIds.slice(at, at + 50);
 jobs.push(queryAniList(`query ($ids: [Int]) { Page(perPage: 50) { media(idMal_in: $ids, type: ANIME) { ${fields} } } }`, {ids:batch})
  .then(data => {
   const matches = new Map((data?.Page?.media || []).map(media => [media.idMal, media]));
   for (const i of incomplete) if (!published[i]?.id && matches.has(published[i]?.idMal)) live.set(i, matches.get(published[i].idMal));
  }));
}
const missing = incomplete.filter(i => !published[i]?.id && !published[i]?.idMal);
for (let at = 0; at < missing.length; at += 15) {
const batch = missing.slice(at, at + 15);
const query = `query (${batch.map(i => `$t${i}: String`).join(', ')}) {${batch.map(i =>
` s${i}: Page(perPage: 1) { media(search: $t${i}, type: ANIME, status_in: [RELEASING, NOT_YET_RELEASED], sort: SEARCH_MATCH) { ${fields} } }`).join('')} }`;
jobs.push(queryAniList(query, Object.fromEntries(batch.map(i => [`t${i}`, shows[i].romaji || shows[i].english])))
 .then(data => { for (const i of batch) if (data?.[`s${i}`]?.media?.[0]) live.set(i, data[`s${i}`].media[0]); }));
}
let timer;
await Promise.race([Promise.allSettled(jobs), new Promise(resolve => { timer = setTimeout(resolve, 2800); })]);
clearTimeout(timer);
return published.map((saved, i) => {
 const media = live.get(i);
 if (!media) return saved;
 const next = media.nextAiringEpisode;
 return {
  ...saved, ...media, confirmed: true, idMal: media.idMal || saved?.idMal, episodes: ((saved?.identityExact && (saved.id === media.id || (saved.idMal && saved.idMal === media.idMal))) ||
   titleScore([shows[i].romaji, shows[i].english], [media.title?.romaji, media.title?.english]) === 2
   ? media.episodes : null) ?? saved?.episodes ?? null,
  releaseAt: saved?.releaseAt || (!saved?.finished && next
   ? next.airingAt + (streamsDe?.release?.[media.id]?.offset || 0) : 0),
 };
});
}
async function seasonplanRows() {
const { all } = await sheetTabs();
const gid = [...all].find(([name]) => /^Seasonpl(?:ä|\\u00e4)ne$/.test(name))?.[1];
if (!gid) return [];
const text = await Promise.race([sheetCsvOrBackup(gid).catch(() => ''), new Promise(r => setTimeout(() => r(''), 6000))]);
return parseCsv(text).map(r => r.map(c => c.trim()));
}
async function seasonplanBusy(data, rows = seasonplanRows()) {
const v = await rows;
const titles = data.shows.flatMap(s => [norm(s.title), norm(s.sheetTitle)]).filter(Boolean);
const blockPeople = name => name.split(/\s*(?:&|,|\+|\bund\b)\s*/i).map(n => norm(n) === 'blau' ? 'blue' : norm(n))
.flatMap(n => data.people.filter(p => n && norm(p) === n));
const ranges = [];
for (let r = 0; r < v.length; r++)
for (let c = 1; c < v[r].length; c++) {
if (norm(v[r][c]) !== 'montag') continue;
let name = '';
for (let up = r - 1; up >= 0 && !name; up--) name = v[up][c - 1] || v[up][c] || '';
const who = blockPeople(name);
if (!who.length) continue;
const entries = [];
for (let x = r + 1; x < v.length; x++) {
const time = minutesOf(v[x][c - 1]);
if (time === null) continue;
for (let d = 0; d < 7; d++) if (v[x][c + d]) entries.push({ d, time, text: v[x][c + d] });
}
const anime = e => e.text.split(/[^A-Za-zÄÖÜäöüß0-9]+/).some(w => w.length >= 4 && titles.some(t => t.includes(norm(w))));
if (!entries.length || entries.filter(anime).length / entries.length >= 0.3) continue;
entries.sort((a, b) => a.d - b.d || a.time - b.time);
for (const e of entries) {
const last = ranges[ranges.length - 1];
if (last && last.c === c && last.d === e.d && last.note === e.text && last.to === e.time) last.to = e.time + SLOT_LENGTH;
else ranges.push({ c, who, d: e.d, from: e.time, to: e.time + SLOT_LENGTH, note: e.text });
}
}
return ranges.flatMap(r => r.who.map(person => ({ person, day: r.d, from: clock(r.from), to: clock(r.to), note: r.note })));
}
async function loadPlanner() {
const version=++plannerLoadVersion;
plannerRun=null;
const active=()=>plannerLoadVersion===version;
await ready;
if(!active())return;
$('planSetup').inert=false;
const tab = tabs.find(t => t.gid === planTabGid) || tabs[0] || FALLBACK_TAB;
planTabGid = tab.gid;
if(!sharedPlan)try{sessionStorage.setItem('planner.seasonTab',String(tab.gid));}catch{}
$('planSetup').innerHTML = '';
$('planOut').innerHTML = `<div class="status plan-busy" role="status" aria-busy="true"><div class="plan-busy-head"><span class="plan-spinner" aria-hidden="true"></span><span>Lese ${esc(tab.name)} und suche die Release-Zeiten…</span></div><span class="plan-indeterminate" aria-hidden="true"></span></div>`;
setPlanActivity(true, `Lade ${tab.name} und Release-Zeiten …`);
const appointmentRows = !planBusy ? seasonplanRows().catch(() => []) : null;
const absenceSnapshot = loadPlannerAbsences();
let data;
try {
data = await plannerData(tab, true);
} catch (e) {
if(active()){
 setPlanActivity(false);
 $('planOut').innerHTML = '<div class="status-box"></div>';
 const box=$('planOut').firstElementChild;
 box.textContent=failText(e,'Die Plandaten konnten nicht geladen werden');
 retrySoon(box,()=>{if(active()&&box.isConnected)loadPlanner();});
}
return;
}
if(!active())return;
if (!planBusy) {
let busy;
try { busy = await seasonplanBusy(data, appointmentRows); } catch { busy=[]; }
if(!active())return;
planBusy=busy;
saveSettings();
}
if (sharedPlan?.w !== undefined) planWeek = sharedPlan.w || '';
if (planWeek && !startWeeks(data).some(w => w.week === planWeek)) planWeek = '';
data = await withCarryOver(forWeek(data));
if(!active())return;
data.busyFrom = planWeek ? new Date(planWeek + 'T00:00').getTime() : Math.max(Date.now(), data.tab.start || 0);
if (sharedPlan) {
// a shared suggestion: its start times for this visit (saved only if a setting is changed), its slots
if (String(sharedPlan.tab) === tab.gid) {
const st = sharedPlan.s;
if (st && typeof st.standard === 'string' && Array.isArray(st.days) && st.days.length === 7) planStarts = { standard: st.standard, days: st.days.map(x => typeof x === 'string' ? x : '') };
planOutcome = { tab: tab.gid, plan: decodePlan(data, sharedPlan.d) };
planHistory = [];
notice('Geteilter Vorschlag geöffnet');
}
sharedPlan = null;
history.replaceState(null, '', location.pathname + location.search);
}
$('planSetup').innerHTML = plannerSetup(data);
// W2: the second half is left out on phones, so the line stays one line and the title isn't pushed out
$('tabName').innerHTML = planTest ? 'Testmodus<span class="tab-more"> · ausgedachte Stimmen, am Sheet ändert sich nichts</span>' : 'Nur ein Vorschlag<span class="tab-more"> · am Guckplan ändert sich nichts</span>';
document.body.classList.toggle('plan-testing', planTest);
bindPlannerSetup(data);
if (planOutcome?.tab === tab.gid) { setPlanActivity(false); showPlan(data, planOutcome.plan); }
else generatePlan(data, false, absenceSnapshot);
}
let planOpen = { avail: true };
try { planOpen = JSON.parse(localStorage.getItem('planOpen')) || planOpen; } catch {}
const group = (id, title, count, body) => `<details class="plan-group" data-group="${id}"${planOpen[id] ? ' open' : ''}>
    <summary><span>${title}</span>${count ? `<span class="plan-count">${count}</span>` : ''}</summary><div class="plan-group-body">${body}</div></details>`;
const carryText = c => c.left === 1 && c.finale ? `Finale ${germanDate(new Date(c.last))}`
 : `${c.left === 1 ? 'noch 1 Folge' : `noch ${c.left} Folgen`}, ${c.finale ? 'Finale' : 'letzte bekannte'} ${germanDate(new Date(c.last))}`;
function planWeekChoice(data) {
const full = data.allShows || data.shows, weeks = startWeeks({ shows: full, specials: data.allSpecials || data.specials });
if (!weeks.length) return '';
const label = w => `Woche ab ${germanDate(new Date(w.week + 'T00:00'))} (${w.count} Serien)`;
const carry = data.carry?.length ? `<p class="ep plan-carry-note">Dazu aus ${esc(data.carry[0].carry.season)}: ${data.carry.map(s => `${esc(s.title)} (${carryText(s.carry)})`).join(', ')}</p>` : '';
return `<label class="plan-week">Plan für <select id="planWeek" class="pill"><option value="">alle Serien (${full.length})</option>${weeks.map(w => `<option value="${w.week}"${w.week === planWeek ? ' selected' : ''}>${esc(label(w))}</option>`).join('')}</select></label>${carry}`;
}
function plannerSetup(data) {
const tabOptions = (tabs.length ? tabs : [FALLBACK_TAB]).map(t =>
`<option value="${esc(t.gid)}"${t.gid === data.tab.gid ? ' selected' : ''}>${esc(t.name)}${t.list ? ' (Abstimmung)' : ''}</option>`).join('');
const header = `<span></span>${PLAN_DAYS_SHORT.map(day => `<span class="avail-head">${day}</span>`).join('')}<span class="avail-head" title="Letzte Folge vorbei bis">Bis</span>`;
const starts = `<span class="avail-name everyone" title="Startzeit pro Tag (leer = Standard)">Start</span>${PLAN_DAYS.map((day, d) =>
`<input class="avail-start" data-day="${d}" value="${esc(planStarts.days[d] || '')}" placeholder="${esc(planStarts.standard)}"
      inputmode="numeric" maxlength="5" aria-label="Start am ${day}" title="Start am ${day} (leer = Standard)">`).join('')}<span></span>`;
const grid = [EVERYONE, ...data.people].map(p => `
    <span class="avail-name${p === EVERYONE ? ' everyone' : ''}${data.idle?.has(p) ? ' idle' : ''}" data-css="${p === EVERYONE ? '' : personStyle(p)}"${data.idle?.has(p) ? ' title="Hat in diesem Tab noch keine Serie gewählt"' : ''}>${p === EVERYONE ? 'Alle' : esc(p)}</span>${PLAN_DAYS_SHORT.map((day, d) =>
`<button class="avail-day" data-person="${esc(p)}" data-day="${d}" aria-pressed="${(planUnavailable[p] || []).includes(d)}"
        title="${p === EVERYONE ? 'Niemand guckt' : esc(p) + ' kann nicht'} am ${PLAN_DAYS[d]}">${day}</button>`).join('')}
      <input class="avail-start avail-until" data-person="${esc(p)}" value="${esc(planUntil[p] || '')}" placeholder="–" inputmode="numeric" maxlength="5"
        aria-label="${p === EVERYONE ? 'Alle' : esc(p)}: letzte Folge vorbei bis" title="${p === EVERYONE ? 'Alle' : esc(p)}: letzte Folge vorbei bis (leer = egal)">`).join('');
const offDays = Object.values(planUnavailable).reduce((n, days) => n + days.length, 0);
const ruleCount = (planMoves !== 'rarely' ? 1 : 0) + (planMaxDelayDays !== 3 ? 1 : 0) + Object.keys(planBreaks).length;
return `<div class="plan-setup-head">
      <label for="planTab">Guckplan</label>
      <select id="planTab" class="pill" aria-label="Guckplan">${tabOptions}</select>
    </div>
    ${planWeekChoice(data)}
    <button id="planRun" class="pill plan-go">Plan erstellen</button>
    <p id="planStale" class="plan-stale" hidden>Einstellungen geändert. „Neu erstellen“ übernimmt sie.</p>
    <details class="plan-group plan-settings" data-group="settings"${planOpen.settings || planTest ? ' open' : ''}>
    <summary>Planung einstellen</summary>
    <div class="plan-settings-body">
    ${group('avail', 'Wer kann wann', offDays ? `${offDays}× nicht da` : '', `
      <label class="plan-start">Start <input id="planStandard" class="pill" value="${esc(planStarts.standard)}" inputmode="numeric" maxlength="5" aria-label="Standard-Startzeit"></label>
      <label class="plan-calendar-date">Woche für einmalige Abwesenheiten <input id="planCalendarDate" type="date" value="${esc(planCalendarDate)}"></label>
      <p class="plan-hint">Tag antippen = an dem Tag nicht da. „Bis“ = spätestens fertig um.</p>
      <div class="avail">${header}${starts}${grid}</div>`)}
    ${group('busy', 'Feste Termine', (planBusy || []).filter(e => e.note !== 'Abwesend (wiederkehrend)').length || '', `
      <p class="plan-hint">Zeiten, in denen jemand nicht kann. „Alle“ lässt die Zeit ganz frei.</p>
      <div id="busyList" class="busy-list">${busyRows(data)}</div>
      <div class="plan-actions busy-actions">
        <button id="busyAdd" class="pill">+ Termin</button>
        <button id="busyReload" class="pill" title="Termine aus dem Tab „Seasonpläne“ übernehmen (ersetzt die Liste)"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><use href="icons.svg#refresh"/></svg> Aus Seasonpläne</button>
      </div>`)}
    ${group('fixed', 'Serien festlegen', planFixed.length || '', `
      <p class="plan-hint">Eine Serie auf einen Tag, einen Slot oder nur einen Tag ohne Uhrzeit (z. B. spät nachts) legen.</p>
      <div id="fixedList" class="busy-list">${fixedRows(data)}</div>
      <div class="plan-actions busy-actions"><button id="fixedAdd" class="pill">+ Serie</button></div>`)}
    ${group('rules', 'Regeln', ruleCount || '', `
      <div class="plan-rule"><span>Serien auf einen anderen Tag als den Release legen</span>
      <div class="segmented plan-moves" role="group" aria-label="Andere Tage">${[['ok', 'Wenn es hilft'], ['rarely', 'Selten'], ['never', 'Nie']].map(([v, label]) =>
`<button data-moves="${v}" aria-pressed="${planMoves === v}">${label}</button>`).join('')}</div></div>
      <label class="plan-rule"><span>Maximale Verschiebung nach Release</span>
      <select id="planMaxDelayDays" class="pill" aria-label="Maximale Verschiebung nach Release"${planMoves === 'never' ? ' disabled' : ''}>
      ${Array.from({length:7},(_,d)=>`<option value="${d}"${d === (planMoves === 'never' ? 0 : planMaxDelayDays) ? ' selected' : ''}>${d} ${d === 1 ? 'Tag' : 'Tage'}</option>`).join('')}</select></label>
      <div class="plan-rule"><span>Pausen: Name antippen. ★ = möglichst keine Pausen, ☕ = Pausen gehen zuerst an sie</span>
      <div class="plan-break-prefs">${data.people.map(p => breakChip(p)).join('')}</div></div>`)}
    <div class="plan-test-toggle"><button id="planTestToggle" class="pill" aria-pressed="${planTest}" title="Mit ausgedachten Stimmen planen: nichts geht ins Sheet">Testmodus</button>${planTest ? '<span>Ausgedachte Stimmen</span>' : ''}</div>
    </div></details>`;
}
const breakChip = p => {
const pref = planBreaks[p] || 'normal';
return `<button class="break-pref ${pref}" data-break-person="${esc(p)}" data-css="${personStyle(p)}"
    title="Pausen für ${esc(p)}: ${pref === 'protect' ? 'möglichst vermeiden' : pref === 'fine' ? 'gehen zuerst an sie' : 'normal'}">${BREAK_LABEL[pref] ? `${BREAK_LABEL[pref]} ` : ''}${esc(p)}</button>`;
};
const selectOptions = (list, value) => list.map(([v, label]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(label)}</option>`).join('');
const removeButton = '<button class="round busy-remove" aria-label="Entfernen" title="Entfernen"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><use href="icons.svg#close"/></svg></button>';
function fixedRows(data) {
if (!planFixed.length) return '<div class="ep busy-empty">Keine.</div>';
const shows = data.shows.map(s => [s.sheetTitle, s.title]).sort((a, b) => a[1].localeCompare(b[1]));
const days = [['release', 'Release-Tag'], ...PLAN_DAYS_SHORT.map((d, j) => [j, d])];
const slots = [['', 'Beliebiger Slot'], ...Array.from({ length: 10 }, (_, k) => [k + 1, `Slot ${k + 1}`]), ['none', 'Nur Tag (ohne Slot)']];
return planFixed.map((f, i) => `
    <div class="busy-row fixed-row" data-i="${i}">
      <select class="pill fixed-show" data-field="show" aria-label="Serie">${selectOptions(shows, f.show)}</select>
      <select class="pill" data-field="day" aria-label="Tag">${selectOptions(days, f.day)}</select>
      <select class="pill" data-field="slot" aria-label="Slot">${selectOptions(slots, f.slot)}</select>
      ${removeButton}
    </div>`).join('');
}
function absenceBusy(rules, people, week, dated = []) {
 const monday = Date.parse(week + 'T12:00:00Z');
 const matches = new Map();
 const add = (name, day, rule, note) => {
  const person = people.find(p => norm(p) === norm(name));
  if (!person || rule.maybe) return;
  const from = rule.from || (rule.until ? '12:00' : ''), to = rule.from ? '05:59' : rule.until || '';
  matches.set(JSON.stringify([person, day, from, to]), {person, day, from, to, note});
 };
 for (let day = 0; day < 7; day++) {
  const date = new Date(monday + day * 86400000).toISOString().slice(0, 10);
  for (const rule of rules || []) {
   if (rule?.weekdays?.includes(day) && (!rule.start || date >= rule.start)
    && (!rule.end || date <= rule.end) && !rule.skip?.includes(date))
    add(rule.person, day, rule, 'Abwesend (wiederkehrend)');
  }
  for (const entry of dated || []) if (entry?.day === date)
   for (const person of entry.people || []) add(person, day, entry, 'Abwesend (diese Woche)');
 }
 return [...matches.values()];
}
function busyRows(data) {
if (!planBusy?.some(e => e.note !== 'Abwesend (wiederkehrend)')) return '<div class="ep busy-empty">Keine.</div>';
const who = [[EVERYONE, 'Alle'], ...data.people.map(p => [p, p])];
return planBusy.flatMap((e, i) => e.note === 'Abwesend (wiederkehrend)' ? [] : [`
    <div class="busy-row" data-i="${i}">
      <select class="pill" data-field="person" aria-label="Wer">${selectOptions(who, e.person)}</select>
      <select class="pill" data-field="day" aria-label="Tag">${selectOptions(PLAN_DAYS_SHORT.map((d, j) => [j, d]), e.day)}</select>
      <input class="pill busy-time" data-field="from" value="${esc(e.from || '')}" placeholder="von" inputmode="numeric" maxlength="5" aria-label="Von">
      <input class="pill busy-time" data-field="to" value="${esc(e.to || '')}" placeholder="bis" inputmode="numeric" maxlength="5" aria-label="Bis">
      ${removeButton}
      <input class="pill busy-note" data-field="note" value="${esc(e.note || '')}" placeholder="Notiz" aria-label="Notiz">
      ${data.busyFrom && endedBusy(e.note, data.busyFrom) ? `<small class="ep busy-ended">Serie lief bis ${germanDate(new Date(endedBusy(e.note, data.busyFrom)))} · zählt nicht mehr</small>` : ''}
    </div>`]).join('');
}
function bindPlannerSetup(data) {
$('planTab').onchange = () => { planTabGid = $('planTab').value; planOutcome = null; useListVotes = false; planWeek = ''; planCalendarDate = ''; loadPlanner(); };
if ($('planWeek')) $('planWeek').onchange = () => { planWeek = $('planWeek').value; planOutcome = null; planHistory = []; loadPlanner(); };
for (const d of document.querySelectorAll('.plan-group'))
d.ontoggle = () => { planOpen[d.dataset.group] = d.open; try { localStorage.setItem('planOpen', JSON.stringify(planOpen)); } catch {} };
const count = (id, n) => {
const summary = document.querySelector(`[data-group="${id}"] summary`);
summary.querySelector('.plan-count')?.remove();
if (n) summary.insertAdjacentHTML('beforeend', `<span class="plan-count">${n}</span>`);
};
const recount = () => {
const offDays = Object.values(planUnavailable).reduce((n, days) => n + days.length, 0);
count('avail', offDays ? `${offDays}× nicht da` : '');
count('busy', planBusy.filter(e => e.note !== 'Abwesend (wiederkehrend)').length);
count('fixed', planFixed.length);
count('rules', (planMoves !== 'rarely' ? 1 : 0) + (planMaxDelayDays !== 3 ? 1 : 0) + Object.keys(planBreaks).length);
};
const changed = () => { saveSettings(); recount(); };
$('planStandard').onchange = () => {
planStarts.standard = minutesOf($('planStandard').value) !== null ? $('planStandard').value : '19:00';
$('planStandard').value = planStarts.standard;
for (const input of document.querySelectorAll('.avail-start:not(.avail-until)')) input.placeholder = planStarts.standard;
changed();
};
$('planCalendarDate').onchange = () => { planCalendarDate = $('planCalendarDate').value; changed(); };
for (const input of document.querySelectorAll('.avail-until'))
input.onchange = () => {
const p = input.dataset.person;
if (minutesOf(input.value) !== null) planUntil[p] = input.value; else delete planUntil[p];
input.value = planUntil[p] || '';
changed();
};
for (const input of document.querySelectorAll('.avail-start:not(.avail-until)'))
input.onchange = () => {
planStarts.days[Number(input.dataset.day)] = minutesOf(input.value) !== null ? input.value : '';
input.value = planStarts.days[Number(input.dataset.day)];
changed();
};
for (const b of document.querySelectorAll('.avail-day'))
b.onclick = () => {
const days = new Set(planUnavailable[b.dataset.person] || []);
const d = Number(b.dataset.day);
days.has(d) ? days.delete(d) : days.add(d);
planUnavailable[b.dataset.person] = [...days].sort();
b.setAttribute('aria-pressed', days.has(d));
changed();
};
const redrawBusy = () => { $('busyList').innerHTML = busyRows(data); bindBusy(); };
const bindBusy = () => {
for (const row of document.querySelectorAll('#busyList .busy-row')) {
const e = planBusy[Number(row.dataset.i)];
for (const field of row.querySelectorAll('[data-field]'))
field.onchange = () => { e[field.dataset.field] = field.dataset.field === 'day' ? Number(field.value) : field.value; changed(); };
row.querySelector('.busy-remove').onclick = () => { planBusy.splice(Number(row.dataset.i), 1); changed(); redrawBusy(); };
}
};
bindBusy();
$('busyAdd').onclick = () => { planBusy.push({ person: EVERYONE, day: 0, from: '', to: '', note: '' }); changed(); redrawBusy(); };
$('busyReload').onclick = async () => {
setButtonBusy(['busyReload'], true);
setPlanActivity(true, 'Lade Termine aus „Seasonpläne“ …');
try { planBusy = await seasonplanBusy(data); }
catch { notice('Die Seasonpläne ließen sich nicht lesen.'); return; }
finally { setButtonBusy(['busyReload'], false); setPlanActivity(false); }
changed();
redrawBusy();
notice('Termine aus Seasonpläne übernommen');
};
for (const b of document.querySelectorAll('[data-moves]'))
b.onclick = () => {
planMoves = b.dataset.moves;
$('planMaxDelayDays').disabled = planMoves === 'never';
$('planMaxDelayDays').value = String(planMoves === 'never' ? 0 : planMaxDelayDays);
for (const o of document.querySelectorAll('[data-moves]')) o.setAttribute('aria-pressed', o === b);
changed();
};
$('planMaxDelayDays').onchange = e => {
 const value = Number(e.target.value);
 if (Number.isInteger(value) && value >= 0 && value <= 6) planMaxDelayDays = value;
 changed();
};
const NEXT_PREF = { normal: 'protect', protect: 'fine', fine: 'normal' };
for (const b of document.querySelectorAll('[data-break-person]'))
b.onclick = () => {
const p = b.dataset.breakPerson;
const pref = NEXT_PREF[planBreaks[p] || 'normal'];
if (pref === 'normal') delete planBreaks[p]; else planBreaks[p] = pref;
changed();
b.outerHTML = breakChip(p);
bindPlannerSetup(data);
};
const redrawFixed = () => { $('fixedList').innerHTML = fixedRows(data); bindFixed(); };
const bindFixed = () => {
for (const row of document.querySelectorAll('#fixedList .busy-row')) {
const f = planFixed[Number(row.dataset.i)];
for (const field of row.querySelectorAll('[data-field]'))
field.onchange = () => {
const v = field.value;
f[field.dataset.field] = field.dataset.field === 'show' || v === 'release' || v === 'none' || v === '' ? v : Number(v);
changed();
};
row.querySelector('.busy-remove').onclick = () => { planFixed.splice(Number(row.dataset.i), 1); changed(); redrawFixed(); };
}
};
bindFixed();
$('fixedAdd').onclick = () => {
const free = data.shows.find(s => !planFixed.some(f => f.show === s.sheetTitle));
if (!free) return;
planFixed.push({ show: free.sheetTitle, day: 'release', slot: '' });
changed();
redrawFixed();
};
$('planRun').onclick = () => { if (testDirty) { testDirty = false; planOutcome = null; loadPlanner(); } else generatePlan(data, true); };
$('planTestToggle').onclick = () => {
planTest = !planTest;
try { localStorage.setItem('planTest', planTest); } catch {}
testDirty = false; planOutcome = null; planHistory = [];
loadPlanner();
};
}
// after a settings change the shown plan is outdated: say so at the button
function markStale() {
plannerSettingsVersion++;
if (!planOutcome || !$('planStale')) return;
$('planStale').hidden = false;
$('planRun').textContent = 'Neu erstellen';
$('planRun').classList.add('stale');
}
// compact rows: one line per slot, like the main plan's compact setting (taken from there until changed here)
let planDense = false;
let planOnlyChanges = false;
try { planOnlyChanges = localStorage.getItem('planOnlyChanges') === 'true'; } catch {}
try { planDense = (localStorage.getItem('planDense') ?? (localStorage.getItem('density') === 'compact' ? 'true' : 'false')) === 'true'; } catch {}
let testDirty = false;  // test votes changed since the plan was made
let keepFresh = false;  // a start shift from the plan itself doesn't make the plan outdated
let planHistory = [];
// Slots by show title (for variants and links) and back; shows not in it go to the end of their release day
const encodePlan = (data, plan) => plan.map(day => day.map(slot => slot.map(i => data.shows[i].sheetTitle)));
function decodePlan(data, days) {
const ctx = planContext(data), index = new Map(data.shows.map((s, i) => [s.sheetTitle, i])), placed = new Set();
const plan = PLAN_DAYS.map((_, d) => (Array.isArray(days?.[d]) ? days[d] : []).flatMap(slot => {
if (!Array.isArray(slot)) return [];
if (!slot.length) return [[]];
const ids = slot.map(t => index.get(t)).filter(i => i !== undefined && !ctx.fixed[i]?.dayOnly && !placed.has(i));
ids.forEach(i => placed.add(i));
return ids.length ? [ids] : [];
}));
for (const i of ctx.active) if (!placed.has(i)) {
const s = data.shows[i], d = ctx.fixed[i]?.day ?? s.release?.day ?? s.current?.day ?? 0;
plan[d].push([i]);
}
for (const day of plan) { while (day.length && !day[0].length) day.shift(); while (day.length && !day.at(-1).length) day.pop(); }
return plan;
}
// Varianten: saved suggestions per tab, in this browser
const loadVariants = () => { try { return JSON.parse(localStorage.getItem('planVariants')) || {}; } catch { return {}; } };
const saveVariants = all => { try { localStorage.setItem('planVariants', JSON.stringify(all)); } catch {} };
let compareWith = null;   // id of the variant the suggestion is compared with (null: the Guckplan)
function variantNow(ctx, vplan) {
return { plan: vplan, unplaced: [], dayOnly: ctx.dayOnly,
days: vplan.map((slots, d) => slots.map((slot, k) => ({ at: planSlotTime(ctx.times[d], k), shows: slot })).filter(x => x.shows.length)) };
}   // earlier versions of the suggestion while it is edited by hand (Rückgängig)
let planDrag = null;    // the shown plan, for drag and drop
// Test mode: the votes table (shows × people). A cell cycles Ja → Vielleicht → Nein → Default.
const TEST_CYCLE = ['Ja', 'Vielleicht', 'Nein', 'Default'];
const TEST_MARK = { ja: ['✓', 'yes'], vielleicht: ['?', 'maybe'], nein: ['✕', 'no'] };
const testCell = value => TEST_MARK[norm(value || '')] || ['·', 'none'];
function testPanel(data) {
const override = testVotes(data.tab), real = data.real;
const shows = real.shows.filter(s => !s.hidden);
const changed = Object.values(override).reduce((n, v) => n + Object.keys(v).length, 0);
let open = true;
try { open = localStorage.getItem('planTestOpen') !== 'false'; } catch {}
return `<details class="plan-test" id="planTestPanel"${open ? ' open' : ''}><summary><h2>Test-Stimmen <span class="plan-count" id="planTestCount">${changed ? `${changed} geändert` : 'wie im Sheet'}</span></h2></summary>
    <p class="plan-hint">Zelle antippen: ✓ Ja → ? Vielleicht → ✕ Nein → · Default. Danach „Neu erstellen“.</p>
    <div class="plan-actions plan-test-actions"><button type="button" class="pill" data-test-fill="random">Zufällig füllen</button><button type="button" class="pill" data-test-fill="no">Alle auf Nein</button><button type="button" class="pill" data-test-fill="sheet">Wie im Sheet</button></div>
    <div class="plan-test-scroll"><table class="plan-test-table"><thead><tr><th></th>${real.people.map(p => `<th><span data-css="${personStyle(p)}">${esc(p)}</span></th>`).join('')}</tr></thead>
    <tbody>${shows.map((s, i) => `<tr><th title="${esc(s.english || s.romaji)}">${esc(s.english || s.romaji)}</th>${real.people.map(p => {
      const value = override[showKey(s)]?.[p] ?? s.votes[p] ?? '';
      const [mark, cls] = testCell(value);
      return `<td><button type="button" class="test-vote ${cls}${override[showKey(s)]?.[p] !== undefined ? ' edited' : ''}" data-test-show="${i}" data-test-person="${esc(p)}" title="${esc(p)}: ${esc(value || 'leer')}">${mark}</button></td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}
function bindTestPanel(data) {
const real = data.real, shows = real.shows.filter(s => !s.hidden);
const changedNow = () => {
const n = Object.values(testVotes(data.tab)).reduce((n, v) => n + Object.keys(v).length, 0);
$('planTestCount').textContent = n ? `${n} geändert` : 'wie im Sheet';
testDirty = true;
$('planStale').textContent = 'Test-Stimmen geändert. „Neu erstellen“ übernimmt sie.';
$('planStale').hidden = false;
$('planRun').textContent = 'Neu erstellen';
$('planRun').classList.add('stale');
};
$('planTestPanel').ontoggle = () => { try { localStorage.setItem('planTestOpen', $('planTestPanel').open); } catch {} };
for (const b of document.querySelectorAll('[data-test-show]'))
b.onclick = () => {
const s = shows[Number(b.dataset.testShow)], p = b.dataset.testPerson, key = showKey(s);
const votes = testVotes(data.tab);
const now = votes[key]?.[p] ?? s.votes[p] ?? '';
const at = TEST_CYCLE.findIndex(v => norm(v) === norm(now));
const next = TEST_CYCLE[(at + 1) % TEST_CYCLE.length];
votes[key] = { ...votes[key], [p]: next };
if (norm(next) === norm(s.votes[p] || '') || (next === 'Default' && !s.votes[p])) delete votes[key][p];
if (!Object.keys(votes[key]).length) delete votes[key];
saveTestVotes(data.tab, votes);
const [mark, cls] = testCell(next);
b.className = `test-vote ${cls}${votes[key]?.[p] !== undefined ? ' edited' : ''}`;
b.textContent = mark;
b.title = `${p}: ${next}`;
changedNow();
};
for (const b of document.querySelectorAll('[data-test-fill]'))
b.onclick = () => {
const fill = b.dataset.testFill, votes = {};
if (fill !== 'sheet')
for (const s of shows) votes[showKey(s)] = Object.fromEntries(real.people.map(p => {
const r = Math.random();
return [p, fill === 'no' ? 'Nein' : r < 0.35 ? 'Ja' : r < 0.45 ? 'Vielleicht' : r < 0.85 ? 'Nein' : 'Default'];
}));
saveTestVotes(data.tab, votes);
testDirty = false; planOutcome = null; planHistory = [];
loadPlanner();
notice(fill === 'sheet' ? 'Test-Stimmen wie im Sheet' : fill === 'no' ? 'Alle auf Nein gesetzt' : 'Zufällig gefüllt');
};
}
const loadPlannerAbsences = () => fetch('moves.json',{cache:'no-cache', signal:AbortSignal.timeout(3000)})
 .then(response=>response.ok ? response.json() : null).catch(()=>null);
async function plannerCalendar(data, snapshot) {
 const berlin = new Intl.DateTimeFormat('en-CA',{ timeZone:'Europe/Berlin' });
 const reference = planCalendarDate || planWeek;
 const date = reference || berlin.format(new Date(Math.max(Date.now(), data.tab.start || 0)));
 const noon = new Date(date + 'T12:00:00Z');
 const week = new Date(+noon - (noon.getUTCDay() + 6) % 7 * 86400000).toISOString().slice(0,10);
 try {
  const calendar = await (snapshot || loadPlannerAbsences());
  if (!calendar) throw Error('Abwesenheiten nicht erreichbar');
  return {calendarWeek:week,calendarBusy:absenceBusy(calendar.absentRules,data.people,week,reference ? calendar.absent : []),calendarError:false};
 } catch {
  return {calendarWeek:week,calendarBusy:data.calendarWeek===week ? data.calendarBusy : null,calendarError:true};
 }
}
async function generatePlan(data, focusResult = false, snapshot = null) {
const out = $('planOut');
if (!out||plannerRun) return;
if (!data.shows.length) {
 setPlanActivity(false);
 const emptyCopy = data.tab.list && !planTest
  ? `<p class="plan-empty-actions"><button type="button" class="pill plan-go" id="planCreateFromCopyEmpty">Leeren Guckplan-Tab „Guckplan ${esc(tabSeason(data.tab))}“ erstellen (Kopie)</button></p>`
  : '';
 out.innerHTML = (planTest ? testPanel(data) : '') + '<div class="status">In diesem Tab hat noch niemand eine Serie gewählt.' + emptyCopy + '</div>';
 if (planTest) bindTestPanel(data);
 if ($('planCreateFromCopyEmpty')) $('planCreateFromCopyEmpty').onclick = () => createSheetTab(data, 'copy');
 return;
}
const job={version:plannerLoadVersion,settings:plannerSettingsVersion,cancelled:false};
const previous=planOutcome?.tab===data.tab.gid ? planOutcome.plan : null, previousTitles=planOutcome?.titles;
const active=()=>plannerRun===job&&job.version===plannerLoadVersion;
plannerRun=job;
$('planSetup').inert=true;
setPlanActivity(true, 'Vorschlag wird berechnet …', 0);
out.innerHTML = '<div class="status plan-busy" role="status" aria-busy="true"><div class="plan-busy-head"><span class="plan-spinner" aria-hidden="true"></span><b>Vorschlag wird berechnet</b></div><div class="plan-progress-wrap"><progress id="planProgress" aria-label="Planberechnung" max="100" value="0"></progress><span id="planProgressPct" class="plan-progress-pct">0 %</span></div><button type="button" class="pill" id="planCancel">Abbrechen</button></div>';
$('planCancel').onclick=()=>{job.cancelled=true;};
if(focusResult)$('planCancel').focus();
try {
 const calendar = await plannerCalendar(data,snapshot);
 if (!active() || job.cancelled) {
  if (active()) {
   if (previous) showPlan(data, previous);
   else out.innerHTML='<div class="status" role="status">Berechnung abgebrochen.</div>';
  }
  return;
 }
 const preview={...data,...calendar};
 const ctx=planContext(preview);
 if(previous){
  // the last suggestion, by title (the show list may have changed since), as a seed and as what to keep (V5)
  const titleOf=i=>(previousTitles||data.shows.map(s=>s.sheetTitle))[i];
  ctx.previous=new Map();
  ctx.previousPlan=previous.map((day,d)=>day.map((slot,k)=>slot.flatMap(i=>{
   const j=data.shows.findIndex(s=>s.sheetTitle===titleOf(i));
   if(j<0||!ctx.active.includes(j)||ctx.previous.has(j))return [];
   ctx.previous.set(j,{d,k});
   return [j];
  })));
 }
 const plan=await findPlan(ctx,f=>{
  if(!active())return;
  const pct=Math.round(f*100);
  if($('planProgress'))$('planProgress').value=pct;
  if($('planProgressPct'))$('planProgressPct').textContent=pct+' %';
  setPlanActivity(true,`Vorschlag wird berechnet · ${pct} %`,f);
 },()=>active()&&!job.cancelled&&job.settings===plannerSettingsVersion);
 if(!active())return;
 if(!plan||job.cancelled||job.settings!==plannerSettingsVersion){
  if(previous)showPlan(data,previous);
  else out.innerHTML='<div class="status" role="status">Berechnung abgebrochen. Mit „Plan erstellen“ neu starten.</div>';
  if(focusResult&&previous)$('planResultTitle')?.focus();
  if(job.settings!==plannerSettingsVersion)markStale();
  return;
 }
 $('planRun').textContent='Neu erstellen';
 $('planRun').classList.remove('stale');
 $('planStale').hidden=true;
 planOutcome={tab:data.tab.gid,plan,titles:data.shows.map(s=>s.sheetTitle)};
 Object.assign(data,calendar);
 planHistory=[];
 showPlan(data,plan);
 if(focusResult)$('planResultTitle')?.focus();
}catch(error){
 if(active()){
  if(previous)showPlan(data,previous);
  else out.innerHTML='<div class="status">Der Vorschlag konnte nicht berechnet werden. Bitte nochmal versuchen.</div>';
  notice('Der Vorschlag konnte nicht berechnet werden.');
 }
}finally{
 if(active()){plannerRun=null;$('planSetup').inert=false;setPlanActivity(false);}
}
}
function showPlan(data, plan, keepDay = null) {
const anchorId = keepDay === null ? null : 'planDay' + keepDay;
const anchorTop = anchorId && $(anchorId)?.getBoundingClientRect().top;
const ctx = planContext(data);
const { shows, times } = ctx;
plan = plan.map(day => day.map(slot => mainFirst(slot, shows)));
const result = planCost(plan, ctx, true);
const variants = loadVariants()[data.tab.gid] || [];
const base = variants.find(v => v.id === compareWith) || null;
if (!base) compareWith = null;
const now = base ? variantNow(ctx, decodePlan(data, base.days)) : currentPlan(ctx);
const nowResult = planCost(now.days.map(day => day.map(slot => slot.shows)),
 { ...ctx, times: now.days.map(day => day.map(slot => slot.at)) }, true);
// a vote list (Abstimmung) has no plan yet: its "now" is only the release times
const baseName = base ? base.name : data.tab.list ? 'Release' : 'Aktuell', baseShort = base ? 'Variante' : data.tab.list ? 'Release' : 'jetzt';
const endOf = days => Math.max(0, ...days.filter(Boolean));
// V4: empty slots before a day's first show are no pauses: the evening simply starts later
const lead = d => Math.max(0, plan[d].findIndex(slot => slot.length));
const ends = plan.map((slots, d) => slots.length ? planSlotTime(times[d], slots.length - 1) + SLOT_LENGTH : 0);
const nowEnds = now.days.map(evening => evening.length ? evening[evening.length - 1].at + SLOT_LENGTH : 0);
const sideBySide = p => p.flat().filter(slot => slot.length > 1).length;
const nowMoved = base ? nowResult.moved : shows.filter(s => s.release && s.current && s.current.day !== s.release.day).length;
// where each show is now and in the suggestion: { d, at } (at null = day only)
const was = new Map(), will = new Map();
now.days.forEach((evening, d) => evening.forEach(({ at, shows: slot }) => slot.forEach(i => was.set(i, { d, at }))));
now.dayOnly.forEach((list, d) => list.forEach(i => was.set(i, { d, at: null })));
plan.forEach((slots, d) => slots.forEach((slot, k) => slot.forEach(i => will.set(i, { d, at: planSlotTime(times[d], k) }))));
ctx.dayOnly.forEach((list, d) => list.forEach(i => will.set(i, { d, at: null })));
const when = w => w ? `${PLAN_DAYS_SHORT[w.d]} ${w.at === null ? '(ohne Zeit)' : clock(w.at)}` : 'noch kein Tag';
const changes = [...will].filter(([i, w]) => { const o = was.get(i); return !o || o.d !== w.d || o.at !== w.at; })
.sort((a, b) => a[1].d - b[1].d || (a[1].at ?? 9999) - (b[1].at ?? 9999));
const changedSet = new Set(changes.map(([i]) => i));
const onlyChanges = planView === 'compare' && planOnlyChanges;
const slotSignature = ids => [...ids].sort((a,b)=>a-b).join(',');
const changedSlots = PLAN_DAYS.map((_,d)=>{
 const old = new Map(now.days[d].map(({at,shows})=>[at,slotSignature(shows)]));
 const proposed = new Map(plan[d].map((ids,k)=>[planSlotTime(times[d],k),slotSignature(ids)]).filter(([,ids])=>ids));
 return new Set([...old.keys(),...proposed.keys()].filter(at=>old.get(at)!==proposed.get(at)));
});
const changedDayOnly = (list, other, d) => onlyChanges ? list[d].filter(id=>!other[d].includes(id)) : list[d];
const visibleDays = PLAN_DAYS.map((_,d)=>{
 if (onlyChanges) return !!(changedSlots[d].size || changedDayOnly(now.dayOnly,ctx.dayOnly,d).length ||
  changedDayOnly(ctx.dayOnly,now.dayOnly,d).length);
 return planView !== 'now' || !!(now.days[d].length || now.dayOnly[d].length);
});
const tile = (value, label, before, better) => `<div class="plan-tile ${better}"><b>${value}</b><span>${label}</span><small>${baseShort} ${before}</small></div>`;
const cmp = (a, b) => a < b ? 'better' : a > b ? 'worse' : '';
const latest = endOf(ends), nowLatest = endOf(nowEnds);
const stats = `<div class="plan-stats">
    ${tile(result.breakMinutes + ' Min.', 'Pausen gesamt', nowResult.breakMinutes + ' Min.', cmp(result.breakMinutes, nowResult.breakMinutes))}
    ${tile(result.moved, 'nicht am Release-Tag', nowMoved, cmp(result.moved, nowMoved))}
    ${tile(sideBySide(plan), 'Slots parallel', sideBySide(now.plan), '')}
    ${tile(latest ? clock(latest) : '–', 'spätestes Ende', nowLatest ? clock(nowLatest) : '–', nowLatest ? cmp(latest, nowLatest) : '')}
  </div>`;
const problems = result.problems.length ? `<details class="warning"><summary>${result.problems.length} ${result.problems.length === 1 ? 'Planungskonflikt' : 'Planungskonflikte'} prüfen</summary>
    <ul>${result.problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul></details>` : '';
const slotConflicts = new Map();
for (const issue of result.conflicts) {
 const key = `${issue.day}:${issue.slot}`;
 if (!slotConflicts.has(key)) slotConflicts.set(key, []);
 slotConflicts.get(key).push(issue);
}
const slotWarnings = (d,k) => {
 const issues = slotConflicts.get(`${d}:${k}`);
 if (!issues) return '';
 const byShow = new Map();
 for (const {show,reason} of issues) {
  if (!byShow.has(show)) byShow.set(show, []);
  byShow.get(show).push(reason);
 }
 return `<ul class="plan-slot-warnings">${[...byShow].map(([show,reasons]) => {
  const title = shows[show]?.title;
  return `<li><span>${title ? `<b>${esc(title)}</b> · ` : ''}${esc(reasons.join(' · '))}</span>
   ${title && ctx.active.includes(show) ? `<button type="button" class="pill" data-plan-fix="${show}" aria-label="Passende Zeiten für ${esc(title)}">Passende Zeiten</button>` : ''}</li>`;
 }).join('')}</ul>`;
};
const calendarInfo = data.calendarError ? '<p class="warning">Abwesenheiten konnten nicht aktualisiert werden. Mit „Neu erstellen“ nochmal versuchen.</p>'
 : data.calendarBusy?.length ? `<details class="plan-changes"><summary><span>Abwesenheiten <span class="plan-count">${data.calendarBusy.length}</span></span></summary>
 <p class="ep">Woche ab ${esc(data.calendarWeek.split('-').reverse().join('.'))}</p>
 <div class="plan-calendar-items">${data.calendarBusy.map(e => `<div>${PLAN_DAYS_SHORT[e.day]} · ${esc(e.person)} · ${e.note.includes('wiederkehrend') ? 'wöchentlich' : 'einmalig'}${e.from && e.to==='05:59' ? ' · ab '+esc(e.from) : e.to ? ' · bis '+esc(e.to) : ' · ganztägig'}</div>`).join('')}</div></details>` : '';
const listInfo = data.listChanges?.length ? `<details class="plan-changes plan-list-votes" open><summary><span>Stimmen seit dem Guckplan geändert <span class="plan-count">${data.listChanges.length}</span></span></summary>
 <p class="ep">In der Liste „${esc(data.listTab.name)}“, z. B. beim Trailer Watch. ${useListVotes ? `Der Vorschlag nutzt schon die neuen Stimmen. Übernehmen: Mehr › „Neuen Guckplan-Tab aus Vorschlag erstellen“ legt „Guckplan ${esc(tabSeason(data.tab))} Vorschlag“ an, der bestehende Guckplan bleibt unverändert.` : 'Der Vorschlag nutzt noch die Stimmen aus dem Guckplan.'}</p>
 <ul>${data.listChanges.map(c => `<li><b>${esc(c.title)}</b><span>${esc(c.person)}: ${esc(c.from || 'leer')} → ${esc(c.to || 'leer')}</span></li>`).join('')}</ul>
 <button type="button" class="pill" id="planListVotes">${useListVotes ? 'Wieder mit den Guckplan-Stimmen planen' : 'Vorschlag mit den neuen Stimmen'}</button></details>` : '';
const chips = people => `<span class="who">${people.map(p => `<span data-css="${personStyle(p)}">${esc(p)}</span>`).join('')}</span>`;
const changesOpen = (() => { try { return localStorage.getItem('planChangesOpen') === 'true'; } catch { return false; } })();
const changeList = `<details class="plan-changes" id="planChanges"${changesOpen ? ' open' : ''}><summary><span>Auswertung <span class="plan-count">${changes.length} ${changes.length === 1 ? 'Änderung' : 'Änderungen'}</span></span></summary><div class="plan-review">${stats}<h3>${base ? `Unterschied zu ${esc(base.name)}` : 'Was sich ändert'}</h3>${changes.length
? `<ul>${changes.map(([i, w]) => { const o = was.get(i), otherDay = !o || o.d !== w.d;
return `<li class="${otherDay ? 'other-day' : ''}"><b>${esc(shows[i].title)}</b><span class="plan-from">${when(o)}</span><span class="plan-arrow" aria-label="wird zu">→</span><span class="plan-to">${when(w)}</span></li>`; }).join('')}</ul>`
: (base ? `<p class="ep">Der Vorschlag entspricht ${esc(base.name)}.</p>` : '<p class="ep">Der Vorschlag entspricht dem aktuellen Guckplan.</p>')}`;
const showInfo = (i, d, mark, k = null) => {
const s = shows[i];
const missing = k === null ? [] : ctx.people.filter((p, b) => s.mask & (ctx.away?.[d]?.[k] || 0) & (1 << b));
const notes = s.carry ? [`<span class="plan-carry">${esc(s.carry.season)}-Rest</span> ${carryText(s.carry)}`] : [];
if (s.release) {
notes.push(`Release ${PLAN_DAYS_SHORT[s.release.day]}${s.release.dateOnly ? '' : ' ' + clock(s.release.min)}`);
const delay = d < 0 ? 0 : (d - s.release.day + 7) % 7;
if (delay) notes.push(`<span class="plan-moved">+${delay} ${delay === 1 ? 'Tag' : 'Tage'}</span>`);
} else notes.push(s.releaseKnown ? 'kein wöchentlicher Release' : 'Release-Zeit offen');
if (s.short) notes.push('kurz');
if (s.episodes) notes.push(s.episodes === 1 ? 'Special · 1 Folge' : s.episodes + ' Folgen');
if (s.start && s.start > Date.now()) notes.push(`startet ${germanDate(new Date(s.start))}`);
if (missing.length) notes.push(`<span class="plan-moved">${esc(missing.join(', '))} ${missing.length === 1 ? 'ist' : 'sind'} weg, ${missing.length === 1 ? 'holt' : 'holen'} nach</span>`);
if (ctx.fixed[i]?.dayOnly) notes.push('nur Tag');
else if (ctx.fixed[i]) notes.push('festgelegt');
if (mark && changedSet.has(i)) notes.push(`<span class="plan-was">vorher ${when(was.get(i))}</span>`);
const drag = mark && !ctx.fixed[i]?.dayOnly ? ` draggable="true" data-show="${i}" tabindex="-1" title="Ziehen: auf eine Lücke = eigener Slot, auf eine Serie = parallel"` : '';
return `<div class="info"${drag}><div class="title">${esc(s.title)}</div><div class="ep">${notes.join(' · ')}${chips(s.people)}</div></div>`;
};
const row = (at, label, slot, d, mark, k, extra = '') => `
    <div class="row plan-row${mark && slot.some(i => changedSet.has(i)) ? ' changed' : ''}"${mark ? ` data-day="${d}" data-slot="${k}"` : ''}>
      <div class="time">${clock(at)}${label ? `<small>${label}</small>` : ''}</div>
      <div class="plan-slot${slot.length > 1 ? ' pair' : ''}">${slot.map(i => showInfo(i, d, mark, mark ? k : null)).join(shortPair(slot, shows) ? '<div class="plan-or" title="Nacheinander, je eine Viertelstunde">+</div>' : '<div class="plan-or">‖</div>')}</div>${extra}
    </div>`;
const dayOnlyRows = (list, d, mark) => list.map(i => `
    <div class="row plan-row${mark && changedSet.has(i) ? ' changed' : ''}">
      <div class="time">–<small>ohne Slot</small></div>
      <div class="plan-slot">${showInfo(i, d, mark)}</div>
    </div>`).join('');
const gap = (d, k) => `<div class="plan-drop" data-day="${d}" data-at="${k}" aria-hidden="true"></div>`;
const pauseRow = (d, k) => `
    <div class="row plan-row plan-pause" data-day="${d}" data-slot="${k}">
      <div class="time">${clock(planSlotTime(times[d], k))}<small>Slot ${k + 1}</small></div>
      <div class="plan-slot"><span class="plan-pause-label">Pause</span><button type="button" class="round" data-unpause="${d}:${k}" aria-label="Pause entfernen" title="Pause entfernen">×</button></div>
    </div>`;
const addPause = (d, k) => k < plan[d].length - 1 ? `<button type="button" class="plan-add-pause" data-pause="${d}:${k}" title="Nach diesem Slot 30 Minuten Pause">+ Pause</button>` : '';
const suggestionDay = d => {
 const untimed=dayOnlyRows(changedDayOnly(ctx.dayOnly,now.dayOnly,d),d,true);
 if (!plan[d].length && !ctx.dayOnly[d].length)
  return onlyChanges ? '' : `<div class="plan-drop empty" data-day="${d}" data-at="0">Keine Serien geplant</div>`;
 const rows = plan[d].map((slot, k) => {
  const at=planSlotTime(times[d],k);
  if (k < lead(d) || (onlyChanges && !changedSlots[d].has(at))) return '';
  return gap(d,k)+(slot.length ? row(at,`Slot ${k + 1}`,slot,d,true,k,addPause(d,k)) : pauseRow(d,k))+slotWarnings(d,k);
 });
 return rows.join('') + (onlyChanges ? '' : gap(d,plan[d].length)) + untimed;
};
const nowDay = d => now.days[d].filter(({at})=>!onlyChanges||changedSlots[d].has(at))
 .map(({ at, shows: slot }) => row(at, '', slot, d)).join('') + dayOnlyRows(changedDayOnly(now.dayOnly,ctx.dayOnly,d),d);
const span = (from, to) => from === null ? '' : `<span class="plan-span">${clock(from)}–${clock(to)}</span>`;
const days = PLAN_DAYS.map((day, d) => {
if (!visibleDays[d]) return '';
const shift = `<span class="plan-shift" role="group" aria-label="Start am ${day}"><button type="button" class="round" data-shift-day="${d}" data-shift="-30" title="${day}: 30 Minuten früher anfangen" aria-label="Früher anfangen">−</button><button type="button" class="round" data-shift-day="${d}" data-shift="30" title="${day}: 30 Minuten später anfangen" aria-label="Später anfangen">+</button></span>`;
const mine = (plan[d].length ? span(planSlotTime(times[d], lead(d)), ends[d]) : '') + (plan[d].length ? shift : '');
const theirs = now.days[d].length ? span(now.days[d][0].at, nowEnds[d]) : '';
const hasTheirs = now.days[d].length || now.dayOnly[d].length;
const section = `<section class="day" id="planDay${d}" tabindex="-1" aria-label="${day}">`;
if (planView === 'suggestion') return `${section}<h2><b>${day}</b> ${mine}</h2>${suggestionDay(d)}</section>`;
if (planView === 'now') return hasTheirs ? `${section}<h2><b>${day}</b> ${theirs}</h2>${nowDay(d)}</section>` : '';
return `${section}<h2><b>${day}</b></h2><div class="plan-compare">
      <div><div class="plan-side">${esc(baseName)} ${theirs}</div>${nowDay(d) || '<div class="ep plan-none">Nichts</div>'}</div>
      <div><div class="plan-side">Vorschlag ${mine}</div>${suggestionDay(d)}</div>
    </div></section>`;
}).join('');
const unplaced = planView !== 'suggestion' && now.unplaced.length
? `<section class="day"><h2><b>Noch ohne Tag im Guckplan</b></h2>${now.unplaced.map(i => `<div class="row plan-row"><div class="time">–</div><div class="plan-slot">${showInfo(i, -1)}</div></div>`).join('')}</section>` : '';
const breakList = (report, label) => {
 const rows = data.people.map((person, index) => {
  const pauses = report.personBreaks[index];
  const total = pauses.reduce((minutes, pause) => minutes + pause.minutes, 0);
  return `<li><div class="plan-break-person">${chips([person])}<span>${total ? `${total} Min.` : 'Keine Pause'}</span></div>
   ${pauses.length ? `<ul class="plan-break-times">${pauses.map(({day,from,to,minutes}) =>
    `<li>${PLAN_DAYS_SHORT[day]} ${clock(from)}–${clock(to)} <span>· ${minutes} Min.</span></li>`).join('')}</ul>` : ''}</li>`;
 });
 return `<section aria-label="${label}">${planView === 'compare' ? `<h3>${label}</h3>` : ''}
  <ul class="plan-break-people">${rows.join('')}</ul></section>`;
};
const breaksOpen = (() => { try { return localStorage.getItem('planBreaksOpen') === 'true'; } catch { return false; } })();
const breakTotal = planView === 'now' ? nowResult.breakMinutes : result.breakMinutes;
const breaks = `<details class="plan-changes plan-person-breaks" id="planPersonBreaks"${breaksOpen ? ' open' : ''}>
 <summary><span>Pausen pro Person <span class="plan-count">${breakTotal ? `${breakTotal} Min. gesamt` : 'Keine Pausen'}</span></span></summary>
 <div class="plan-break-columns${planView === 'compare' ? ' compare' : ''}">
  ${planView !== 'suggestion' ? breakList(nowResult, esc(baseName)) : ''}
  ${planView !== 'now' ? breakList(result, 'Vorschlag') : ''}
 </div></details>`;
const views = [['compare', 'Vergleich'], ['suggestion', 'Vorschlag'], ['now', baseName], ['table', 'Tabelle']];
const actions = `<div class="plan-actions plan-toolbar">
    <div class="segmented plan-views" role="group" aria-label="Ansicht">${views.map(([v, label]) =>
`<button data-plan-view="${v}" aria-pressed="${planView === v}">${label}</button>`).join('')}</div>
    <div class="plan-tools">
    ${planView === 'compare' ? `<button type="button" class="pill" id="planOnlyChanges" aria-pressed="${onlyChanges}">Nur Unterschiede</button>` : ''}
    ${planHistory.length ? '<button id="planUndo" class="pill">Rückgängig</button>' : ''}
    <button id="planSuggestSlots" class="pill" type="button" aria-haspopup="dialog" ${ctx.active.length?'':'disabled'}>Passende Zeiten</button>
    <div class="plan-export plan-variants"><button id="planVariants" class="pill" aria-expanded="false" aria-controls="planVariantMenu">Mehr</button>
      <div id="planVariantMenu" class="popover plan-export-menu" hidden>
        <button id="planAgain" title="Noch einmal rechnen: oft gibt es mehrere gleich gute Pläne"><b>Anderer Vorschlag</b></button>
        <button id="planDense" aria-pressed="${planDense}"><b>Kompakte Ansicht</b><span aria-hidden="true">${planDense ? '✓' : ''}</span></button>
        <details class="plan-season-links"><summary>Diese Season öffnen</summary>${[
         ['wrapped.html','Wrapped'],['awards.html','Awards'],['tierlist.html','Tier-Liste'],['troddl.html','Troddl'],['boerse.html','Börse'],
        ].map(([url,label])=>`<a href="${url}?season=${encodeURIComponent(tabSeason(data.tab))}">${label}</a>`).join('')}</details>
        <div class="plan-menu-label">Varianten${variants.length ? ` · ${variants.length}` : ''}</div>
        <button id="planVariantSave"><b>Diesen Vorschlag speichern</b><small>Als „Variante ${variants.length + 1}“, mit allen Änderungen von Hand</small></button>
        ${base ? '<button data-variant-compare=""><b>Wieder mit dem Guckplan vergleichen</b></button>' : ''}
        ${variants.map(v => `<div class="plan-variant-row"><button data-variant-compare="${esc(v.id)}"${v.id === compareWith ? ' aria-pressed="true"' : ''}><b>${esc(v.name)}</b><small>${v.id === compareWith ? 'wird verglichen' : 'vergleichen'} · ${esc(new Date(v.saved).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</small></button><button class="plan-variant-act" data-variant-load="${esc(v.id)}" title="Als Vorschlag laden">Laden</button><button class="plan-variant-act" data-variant-delete="${esc(v.id)}" title="Löschen" aria-label="${esc(v.name)} löschen">×</button></div>`).join('')}
      </div></div>
    ${planTest ? '<button class="pill" disabled title="Im Testmodus gesperrt: die Stimmen sind ausgedacht">Übernehmen gesperrt</button>' : ''}<div class="plan-export"${planTest ? ' hidden' : ''}><button id="planExport" class="pill plan-go" aria-haspopup="true" aria-expanded="false" aria-controls="planExportMenu">Übernehmen <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <div id="planExportMenu" class="popover plan-export-menu" hidden>
        <button id="planCreateFromPlan"><b>Neuen Guckplan-Tab aus Vorschlag erstellen</b><small>Erstellt direkt „Guckplan ${esc(tabSeason(data.tab))}“ im Google Sheet</small></button>
        <button id="planCreateFromCopy"><b>Leeren Guckplan-Tab erstellen (Kopie)</b><small>Kopiert „${esc(tabSeason(data.tab))}“ 1:1 als neuen Guckplan-Tab</small></button>
        <button id="planSheet"><b>Für den Season-Helfer kopieren</b><small>Im Sheet: Season-Helfer → „3. Watch-Plan einfügen“, dann einfügen</small></button>
        <button id="planXlsx"><b>Als .xlsx herunterladen</b><small>Im Sheet: Datei → Importieren → „Neue Tabellenblätter einfügen“</small></button>
        <button id="planLink"><b>Als Link kopieren</b><small>Wer ihn öffnet, sieht genau diesen Vorschlag (auch die Startzeiten)</small></button>
        <button id="planCopy"><b>Als Tabelle kopieren</b><small>Titel, Tag, Uhrzeit, Slot: zum Einfügen irgendwo</small></button>
        <button id="planDiscord"><b>Als Discord-Text kopieren</b><small>Pro Tag eine Zeile mit Uhrzeit und Titeln, zum Einfügen in Discord</small></button>
      </div></div></div></div>`;
$('planOut').classList.toggle('dense', planDense);
const dayLinks = PLAN_DAYS.map((day,d) => !visibleDays[d] ? ''
 : `<button type="button" class="pill" data-plan-jump="${d}" aria-label="${day}">${PLAN_DAYS_SHORT[d]}</button>`).join('');
const dayNavigation = dayLinks ? `<nav class="plan-day-nav" aria-label="Zu einem Wochentag springen">${dayLinks}</nav>` : '';
const count = planView === 'now' ? was.size + now.unplaced.length : will.size;
const overview = `<div class="plan-overview"><h2 id="planResultTitle" tabindex="-1">Wochenplan</h2><span>${count} ${count === 1 ? 'Serie' : 'Serien'}${data.soloRows?.size ? ' · ' + data.soloRows.size + ' einzeln' : ''}</span></div>`;
const specials = data.specials?.length ? `<details class="plan-changes plan-specials" open><summary><span>Specials · nur in der Release-Woche <span class="plan-count">${data.specials.length}</span></span></summary><ul>${data.specials.map(s => {
 const date = s.releaseAt ? new Date(s.releaseAt * 1000).toLocaleString('de-DE', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'})
  : s.start ? new Date(s.start).toLocaleDateString('de-DE', {timeZone:'Europe/Berlin'}) : 'Termin offen';
 return `<li><b>${esc(s.title)}</b> <span class="ep">1 Folge · ${esc(date)}</span> ${chips(s.people)}</li>`;
 }).join('')}</ul></details>` : '';
const tableMode = planView === 'table', tableScroll = document.querySelector('.plan-table-wrap')?.scrollTop;
document.querySelector('main.planner')?.classList.toggle('plan-table-mode', tableMode);
$('planOut').innerHTML = (planTest ? testPanel(data) : '') + '<div class="plan-command">' + overview + actions + (tableMode ? '' : dayNavigation) + '</div>' + backupNote(data) + specials + problems +
 listInfo + (tableMode ? planTableShell(data) : breaks + calendarInfo + changeList + '</div></details>' + days + unplaced);
if ($('planListVotes')) $('planListVotes').onclick = () => { useListVotes = !useListVotes; planOutcome = null; planHistory = []; loadPlanner(); };
if (tableMode) { drawPlanTable(data, plan, ctx, { was, changedSet, when }); if (tableScroll) document.querySelector('.plan-table-wrap').scrollTop = tableScroll; }
if (onlyChanges && !days && !unplaced)
 $('planOut').insertAdjacentHTML('beforeend','<p class="status">Die beiden Pläne haben dieselben Slots.</p>');
if ($('planOnlyChanges')) $('planOnlyChanges').onclick=()=>{
 planOnlyChanges=!planOnlyChanges;
 try { localStorage.setItem('planOnlyChanges',planOnlyChanges); } catch {}
 showPlan(data,plan);
 $('planOnlyChanges').focus({preventScroll:true});
};
for(const button of $('planOut').querySelectorAll('[data-plan-jump]')) button.onclick = () => {
 const day = $('planDay' + button.dataset.planJump);
 day.focus({preventScroll:true});
 const headerBottom = document.querySelector('header').getBoundingClientRect().bottom;
 window.scrollTo({top: window.scrollY + day.getBoundingClientRect().top - headerBottom - 8});
};
const cells = [...document.querySelectorAll('#planOut .time')];
document.body.style.setProperty('--time-width', Math.max(0, ...cells.map(t => t.scrollWidth)) + 'px');
$('planAgain').onclick = () => generatePlan(data, true);
const vmenu = $('planVariantMenu'), vtoggle = open => { vmenu.hidden = !open; $('planVariants').setAttribute('aria-expanded', open); };
$('planVariants').onclick = () => vtoggle(vmenu.hidden);
$('planVariantSave').onclick = () => {
const all = loadVariants(), list = all[data.tab.gid] || [];
const n = list.reduce((m, v) => Math.max(m, Number(v.name.match(/^Variante (\d+)$/)?.[1]) || 0), 0) + 1;
list.push({ id: String(Date.now()), name: `Variante ${n}`, saved: Date.now(), days: encodePlan(data, plan) });
all[data.tab.gid] = list.slice(-12);
saveVariants(all);
notice(`Variante ${n} gespeichert`);
showPlan(data, plan);
};
for (const b of vmenu.querySelectorAll('[data-variant-compare]'))
b.onclick = () => { compareWith = b.dataset.variantCompare || null; showPlan(data, plan); };
for (const b of vmenu.querySelectorAll('[data-variant-load]'))
b.onclick = () => {
const v = variants.find(x => x.id === b.dataset.variantLoad);
if (!v) return;
planHistory.push(plan);
const next = decodePlan(data, v.days);
planOutcome.plan = next;
notice(`${v.name} geladen`);
showPlan(data, next);
};
for (const b of vmenu.querySelectorAll('[data-variant-delete]'))
b.onclick = () => {
const all = loadVariants();
all[data.tab.gid] = (all[data.tab.gid] || []).filter(v => v.id !== b.dataset.variantDelete);
saveVariants(all);
if (compareWith === b.dataset.variantDelete) compareWith = null;
showPlan(data, plan);
};
$('planLink').onclick = async () => {
const url = location.origin + location.pathname + '#vorschlag=' + toLink({ v: 1, tab: data.tab.gid, w: planWeek, s: planStarts, d: encodePlan(data, plan) });
try { if ((await shareOrCopy(url)) === 'copied') notice('Link kopiert'); }
catch { notice('Kopieren ging nicht (der Browser hat es nicht erlaubt)'); }
};
if (planTest) bindTestPanel(data);
$('planDense').onclick = () => { planDense = !planDense; try { localStorage.setItem('planDense', planDense); } catch {} showPlan(data, plan); $('planVariants').focus(); };
if ($('planChanges')) $('planChanges').ontoggle = () => { try { localStorage.setItem('planChangesOpen', $('planChanges').open); } catch {} };
if ($('planPersonBreaks')) $('planPersonBreaks').ontoggle = e => { try { localStorage.setItem('planBreaksOpen', e.currentTarget.open); } catch {} };
for (const b of document.querySelectorAll('[data-shift-day]'))
b.onclick = () => {
// earlier / later start for that evening: the day's own start in the settings, the plan stays as it is
const d = Number(b.dataset.shiftDay);
const from = minutesOf(planStarts.days[d]) ?? minutesOf(planStarts.standard) ?? 19 * 60;
const to = Math.min(Math.max(from + Number(b.dataset.shift), 12 * 60), 26 * 60);
planStarts.days[d] = to === minutesOf(planStarts.standard) ? '' : clock(to);
const input = document.querySelector(`.avail-start[data-day="${d}"]`);
if (input) input.value = planStarts.days[d];
keepFresh = true; saveSettings(); keepFresh = false;
showPlan(data, plan, d);
document.querySelector(`[data-shift-day="${d}"][data-shift="${b.dataset.shift}"]`)?.focus({preventScroll:true});
};
const edit = (d, change) => {
 const next = plan.map(day => day.map(slot => slot.slice()));
 change(next[d]);
 commitPlannerEdit(data, plan, trimBreaks(next), d);
};
for (const b of document.querySelectorAll('[data-pause]'))
b.onclick = () => {
 const [d,k] = b.dataset.pause.split(':').map(Number);
 edit(d, day => day.splice(k + 1, 0, []));
 document.querySelector(`[data-unpause="${d}:${k + 1}"]`)?.focus({preventScroll:true});
};
for (const b of document.querySelectorAll('[data-unpause]'))
b.onclick = () => {
 const [d,k] = b.dataset.unpause.split(':').map(Number);
 edit(d, day => day.splice(k, 1));
 (document.querySelector(`[data-pause="${d}:${k - 1}"]`) || $('planDay'+d))?.focus({preventScroll:true});
};
if ($('planUndo')) $('planUndo').onclick = () => {
 const before = planHistory.pop();
 if (!before) return;
 const current = plannerPositions(plan,times);
 const changed = [...plannerPositions(before,times)].find(([id,slot])=>{
  const from = current.get(id);
  return from?.d !== slot.d || from?.k !== slot.k;
 });
 planOutcome.plan = before;
 showPlan(data, before);
 const row = changed && document.querySelector(`#planOut [data-show="${changed[0]}"]`);
 (row || $('planUndo') || $('planResultTitle'))?.focus();
};
planDrag = { data, plan };
tapped = null; document.body.classList.remove('plan-dragging', 'plan-tapping');
const suggestWithCurrentRules = (index = null, opener = $('planSuggestSlots')) => {
 const latest=planContext(data);
 openPlanSlotSuggestions(data,plan,latest,planCost(plan,latest,true),index,opener);
};
$('planSuggestSlots').onclick = () => suggestWithCurrentRules();
for (const button of $('planOut').querySelectorAll('[data-plan-fix]'))
 button.onclick = () => suggestWithCurrentRules(Number(button.dataset.planFix),button);
const menu = $('planExportMenu'), toggle = open => { menu.hidden = !open; $('planExport').setAttribute('aria-expanded', open); };
$('planExport').onclick = () => toggle(menu.hidden);
menu.onclick = () => toggle(false);
$('planCreateFromPlan').onclick = () => createSheetTab(data, 'plan', plan, times);
$('planCreateFromCopy').onclick = () => createSheetTab(data, 'copy');
$('planCopy').onclick = () => copyPlan(data, plan, times);
$('planDiscord').onclick = () => copyPlanDiscord(data, plan, times);
$('planXlsx').onclick = () => downloadXlsx(data, plan, times);
$('planSheet').onclick = () => copyForSheet(data, plan, times);
for (const b of document.querySelectorAll('[data-plan-view]'))
b.onclick = () => {
planView = b.dataset.planView;
try { localStorage.setItem('planView', planView); } catch {}
showPlan(data, plan);
document.querySelector(`[data-plan-view="${planView}"]`)?.focus();
};
if (Number.isFinite(anchorTop) && $(anchorId)) {
 const delta = $(anchorId).getBoundingClientRect().top - anchorTop;
 if (delta) window.scrollBy(0, delta);
}
}
// Google did not answer: the votes are the morning's copy (backup/sheet)
const backupNote = data => {
 const copy = data.real?.backup;
 if (!copy) return '';
 const at = copy.at ? ` von ${new Date(copy.at).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} Uhr` : '';
 return `<p class="warning">Google antwortet gerade nicht: die Stimmen sind die Sicherung${esc(at)}. Änderungen im Sheet seit der Sicherung fehlen noch.</p>`;
};
// Tabelle: the suggestion laid out like the Guckplan sheet, to filter and drag as a second way to place shows
const planTable = { gid: null, q: '', person: '', answer: 'jv', day: '', onlyPlan: true, sort: '', dir: 1, open: new Set() };
const TABLE_KEEP = ['q', 'person', 'answer', 'day', 'onlyPlan', 'sort', 'dir'];
// filters and sort stay per season tab across reloads
function loadPlanTable(gid) {
 if (planTable.gid === gid) return;
 let saved = {};
 try { saved = JSON.parse(localStorage.getItem('planTable:' + gid)) || {}; } catch {}
 Object.assign(planTable, { q: '', person: '', answer: 'jv', day: '', onlyPlan: true, sort: '', dir: 1 },
  Object.fromEntries(TABLE_KEEP.filter(k => k in saved).map(k => [k, saved[k]])), { gid, open: new Set() });
}
const savePlanTable = () => { try { localStorage.setItem('planTable:' + planTable.gid, JSON.stringify(Object.fromEntries(TABLE_KEEP.map(k => [k, planTable[k]])))); } catch {} };
const voteKind = (v, people) => {
 const who = /^wenn\s+(\S+)/i.exec(v)?.[1];
 const named = who && people.find(p => p.toLowerCase() === who.toLowerCase());
 if (named) return { kind: 'if', who: named };
 if (/^ja/i.test(v)) return { kind: 'yes' };
 if (/^(nein|allein)/i.test(v)) return { kind: 'no' };
 if (/^(vielleicht|maybe|wenn)/i.test(v)) return { kind: 'maybe' };
 if (/^okinawa/i.test(v)) return { kind: 'group' };
 return { kind: !v || /^default$/i.test(v) ? 'none' : 'other' };
};
const shortTitle = s => (s.row?.english || s.title || '').replace(/[:(].*$/, '').trim() || s.title;
function planTableShell(data) {
 loadPlanTable(data.tab.gid);
 const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
 if (planTable.person && !data.people.includes(planTable.person)) planTable.person = '';
 return `<div class="plan-table-bar">
  <input type="search" id="planTableQ" placeholder="Serie suchen" aria-label="Serie suchen" value="${esc(planTable.q)}">
  <select id="planTablePerson" aria-label="Person">${opt('', 'Alle Personen', planTable.person)}${data.people.map(p => opt(p, p, planTable.person)).join('')}</select>
  <select id="planTableAnswer" aria-label="Antwort">${[['jv', 'Ja oder Vielleicht'], ['ja', 'Nur Ja'], ['open', 'Noch offen'], ['all', 'Alle Antworten']].map(([v, l]) => opt(v, l, planTable.answer)).join('')}</select>
  <select id="planTableDay" aria-label="Tag">${opt('', 'Alle Tage', planTable.day)}${PLAN_DAYS.map((d, i) => opt(String(i), d, planTable.day)).join('')}</select>
  <label class="plan-table-check"><input type="checkbox" id="planTableOnly"${planTable.onlyPlan ? ' checked' : ''}> Nur Serien im Vorschlag</label>
  <span class="plan-table-hint">⠿ ziehen oder anklicken: zwischen Zeilen = eigener Slot, auf eine Serie = parallel</span></div>
  <div class="plan-table-wrap"><table class="plan-table" id="planTable"></table></div>`;
}
function drawPlanTable(data, plan, ctx, changes = null) {
 const { shows, times } = ctx, people = data.people;
 // every row: the show (index or null when it is not in the planner), where it sits now and the slot it shares
 const rows = [], placed = new Set();
 plan.forEach((slots, d) => slots.forEach((slot, k) => slot.forEach((i, n) =>
  rows.push({ i, row: shows[i].row, d, k, at: planSlotTime(times[d], k), slot, n }))));
 ctx.dayOnly.forEach((list, d) => list.forEach(i => rows.push({ i, row: shows[i].row, d, k: null, at: null, slot: [i], n: 0 })));
 for (const r of rows) placed.add(r.row);
 if (!planTable.onlyPlan)
  for (const row of data.sheet.shows) if (!row.hidden && !placed.has(row)) {
   const i = shows.findIndex(s => s.row === row);
   rows.push({ i: i < 0 ? null : i, row, d: null, k: null, at: null, slot: [], n: 0 });
  }
 const vote = (r, p) => (r.row.votes?.[p] || '').trim();
 const fits = v => planTable.answer === 'all' ? true : planTable.answer === 'open' ? !v : planTable.answer === 'ja' ? /^ja/i.test(v) : /^(ja|vielleicht|maybe|wenn)/i.test(v);
 const q = norm(planTable.q);
 const keep = r => (!q || norm(r.row.romaji).includes(q) || norm(r.row.english).includes(q)) &&
  (planTable.day === '' || r.d === Number(planTable.day)) &&
  // without a person: planned rows always count, the others only when someone answered that way
  (planTable.person ? fits(vote(r, planTable.person)) : planTable.answer === 'all' || r.d !== null && planTable.answer !== 'open' || people.some(p => fits(vote(r, p))));
 let list = rows.filter(keep);
 const sorted = !!planTable.sort;
 const yesCount = r => people.filter(p => /^ja/i.test(vote(r, p))).length;
 if (sorted) {
  const key = { slot: r => r.k ?? 99, title: r => r.row.romaji, eng: r => r.row.english, start: r => showStart(r.row) || 0, wo: r => r.row.wo,
   day: r => r.d ?? 9, time: r => r.d === null ? 1e5 : r.d * 1e4 + (r.at ?? 9999), count: yesCount }[planTable.sort] || (r => vote(r, planTable.sort));
  list = list.slice().sort((a, b) => { const x = key(a), y = key(b); return (typeof x === 'string' ? x.localeCompare(y, 'de') : x - y) * planTable.dir; });
 }
 const cell = (r, p) => {
  const own = vote(r, p);
  // in a shared slot: who says Ja to the other show gets that show's name, as in the sheet
  const other = r.i !== null && !/^ja/i.test(own) && r.slot.find(j => j !== r.i && shows[j].people.includes(p));
  const v = other !== undefined && other !== false ? shortTitle(shows[other]) : own;
  const { kind, who } = other !== undefined && other !== false ? { kind: 'other' } : voteKind(v, people);
  return `<td class="pt-v pt-${kind}" data-p="${esc(p)}"${who ? ` data-css="${personStyle(who)}"` : ''} title="${esc(p + ': ' + (v || 'leer'))}">${kind === 'none' ? '' : esc(v)}</td>`;
 };
 const head = [['', ''], ['slot', 'Slot'], ['title', 'Anime Titel'], ['eng', 'Eng Anime Titel'], ['start', 'Startdatum'], ['wo', 'Wo'], ['day', 'Tag'], ['time', 'Uhrzeit']];
 const th = (key, label, extra = '') => key ? `<th${extra} aria-sort="${planTable.sort === key ? planTable.dir > 0 ? 'ascending' : 'descending' : 'none'}"><button type="button" class="pt-sort" data-pt-sort="${esc(key)}">${label}</button></th>` : '<th></th>';
 const cols = head.length + people.length + 1;
 // the time cell of a show that sits elsewhere than in the plan it is compared with: a dot, the old place on hover
 const moved = r => {
  const time = r.at === null ? '' : clock(r.at);
  if (r.i === null || r.d === null || !changes?.changedSet.has(r.i)) return `<td>${time}</td>`;
  const before = 'vorher ' + changes.when(changes.was.get(r.i));
  return `<td class="pt-changed" title="${esc(before)}">${time || '–'}<span class="pt-vh"> (${esc(before)})</span></td>`;
 };
 const empty = p => data.sheet.shows.filter(row => !row.hidden && !(row.votes?.[p] || '').trim()).length;
 let body = '', lastDay;
 const firstShown = new Set(list.filter(r => !r.n).map(r => `${r.d}:${r.k}`));
 for (const r of list) {
  const day = r.d === null ? 'none' : r.d;
  if (!sorted && day !== lastDay) {
   lastDay = day;
   body += `<tr class="pt-day"${r.d === null ? '' : ` data-day="${r.d}" data-at="0"`}><th colspan="${cols}">${r.d === null ? 'Nicht im Vorschlag' : PLAN_DAYS[r.d]}</th></tr>`;
  }
  // a folded row stays visible when the filters dropped the first show of its slot
  const key = `${r.d}:${r.k}`, pair = r.slot.length > 1, open = sorted || planTable.open.has(key) || !firstShown.has(key);
  const drag = r.i !== null && r.d !== null && !ctx.fixed[r.i]?.dayOnly;
  const s = r.i === null ? null : shows[r.i];
  body += `<tr class="${pair ? 'pt-pair' : ''}${r.n ? ' pt-pair-more' : ''}"${r.n && !open ? ' hidden' : ''}${r.d !== null && r.k !== null ? ` data-day="${r.d}" data-slot="${r.k}"` : ''}${r.i !== null ? ` data-row="${r.i}"` : ''}>
   <td class="pt-grip"${drag ? ` draggable="true" data-show="${r.i}"` : ''}>${drag ? `<button type="button" class="pt-grip-btn" data-pt-move="${r.i}" title="Ziehen oder anklicken zum Verschieben" aria-label="${esc(s.title)} verschieben">⠿</button>` : ''}</td>
   <td class="pt-slot">${r.k === null || r.n && !sorted ? '' : r.k + 1}${pair && !r.n && !sorted ? ` <button type="button" class="pt-more" data-pt-open="${key}" aria-expanded="${open}" title="${open ? 'Weitere Serien im Slot ausblenden' : 'Weitere Serien im Slot zeigen'}">+${r.slot.length - 1}</button>` : ''}</td>
   <th><div>${esc(r.row.romaji)}</div></th><td class="pt-eng"><div>${esc(r.row.english)}</div></td>
   <td>${esc(r.row.start)}</td><td>${esc(r.row.wo)}</td><td>${r.d === null ? '' : SHEET_DAYS[r.d]}</td>${moved(r)}
   ${people.map(p => cell(r, p)).join('')}<td class="pt-count">${yesCount(r)}</td></tr>`;
 }
 $('planTable').innerHTML = `<thead><tr>${head.map(([k, l]) => th(k, l)).join('')}${people.map(p => `<th class="pt-person" data-css="${personStyle(p)}" aria-sort="${planTable.sort === p ? planTable.dir > 0 ? 'ascending' : 'descending' : 'none'}"><button type="button" class="pt-sort" data-pt-sort="${esc(p)}">${esc(p)}</button>${empty(p) ? `<button type="button" class="pt-empty-count" data-pt-empty="${esc(p)}" title="Serien ohne Antwort von ${esc(p)} zeigen">${empty(p)} leer</button>` : ''}</th>`).join('')}${th('count', 'Ja')}</tr></thead>
  <tbody>${body || `<tr><td colspan="${cols}" class="pt-empty">Keine Serie passt zu den Filtern.</td></tr>`}</tbody>`;
 const redraw = () => { savePlanTable(); drawPlanTable(data, plan, ctx, changes); };
 $('planTableQ').oninput = e => { planTable.q = e.target.value; redraw(); };
 $('planTablePerson').onchange = e => { planTable.person = e.target.value; redraw(); };
 $('planTableAnswer').onchange = e => { planTable.answer = e.target.value; redraw(); };
 $('planTableDay').onchange = e => { planTable.day = e.target.value; redraw(); };
 $('planTableOnly').onchange = e => { planTable.onlyPlan = e.target.checked; redraw(); };
 for (const b of $('planTable').querySelectorAll('[data-pt-sort]')) b.onclick = () => {
  const k = b.dataset.ptSort;
  // click: ascending, again: descending, a third time: back to the plan order
  if (planTable.sort !== k) { planTable.sort = k; planTable.dir = 1; } else if (planTable.dir > 0) planTable.dir = -1; else planTable.sort = '';
  redraw();
  $('planTable').querySelector(`[data-pt-sort="${CSS.escape(k)}"]`)?.focus();
 };
 for (const b of $('planTable').querySelectorAll('[data-pt-empty]')) b.onclick = () => {
  Object.assign(planTable, { person: b.dataset.ptEmpty, answer: 'open', onlyPlan: false, sort: '' });
  $('planTablePerson').value = planTable.person; $('planTableAnswer').value = 'open'; $('planTableOnly').checked = false;
  redraw();
 };
 for (const b of $('planTable').querySelectorAll('[data-pt-move]')) b.onclick = () => openTableMove(data, plan, ctx, Number(b.dataset.ptMove), b);
 for (const b of $('planTable').querySelectorAll('[data-pt-open]')) b.onclick = () => {
  const k = b.dataset.ptOpen;
  planTable.open.has(k) ? planTable.open.delete(k) : planTable.open.add(k);
  redraw();
  $('planTable').querySelector(`[data-pt-open="${k}"]`)?.focus();
 };
}
// without dragging: pick a day, then a gap (own slot) or a show (side by side); clashes can't be picked
function allowedPlannerMove(data,i,day) {
 const ctx=planContext(data);
 if(releaseDayAllowed(data.shows[i],day,ctx))return true;
 notice(data.shows[i].episodes===1 && day<data.shows[i].release.day ? 'Special erst ab Release-Tag verfügbar.' : `Nicht möglich: maximal ${maxReleaseDelay(ctx)} Tage nach dem Release.`);
 return false;
}
function openTableMove(data, plan, ctx, i, opener) {
 const dialog = $('planTableMove'), daySel = $('planTableMoveDay'), options = $('planTableMoveOptions');
 const from = plannerPositions(plan, ctx.times).get(i);
 $('planTableMoveTitle').textContent = `„${data.shows[i].title}“ verschieben`;
 daySel.replaceChildren(...PLAN_DAYS.map((d,n)=>{
  const option=new Option(d,String(n));
  option.disabled=!releaseDayAllowed(data.shows[i],n,planContext(data));
  return option;
 }));

 daySel.value = String(from?.d ?? 0);
 if(daySel.selectedOptions[0]?.disabled)daySel.value=Array.from(daySel.options).find(o=>!o.disabled)?.value??'';
 let moved = false;
 dialog.onclose = () => { if (!moved) opener?.focus({ preventScroll: true }); };
 const draw = () => {
  const d = Number(daySel.value), slots = plan[d];
  const apply = run => {
   if(!allowedPlannerMove(data,i,d))return;
   const next = run();
   if (!next || next.error) { if (next?.error) notice(next.error); return; }
   moved = true; dialog.close();
   commitPlannerEdit(data, plan, next, null);
   document.querySelector(`#planTable [data-pt-move="${i}"]`)?.focus({ preventScroll: true });
  };
  const button = (label, run, aria, disabled = false) => {
   const b = document.createElement('button');
   b.type = 'button'; b.className = 'pill'; b.textContent = label; b.disabled = disabled;
   b.setAttribute('aria-label', aria);
   b.onclick = () => apply(run);
   return b;
  };
  // one line per slot of the day: its time and shows, "Davor" = own slot before it, "Parallel" = side by side
  const line = (time, text, hint, buttons) => {
   const row = document.createElement('div');
   row.className = 'plan-move-row';
   const t = document.createElement('span'), what = document.createElement('span');
   t.className = 'plan-move-time'; t.textContent = time;
   what.className = 'plan-move-what'; what.textContent = text;
   if (hint) { const h = document.createElement('small'); h.textContent = hint; what.append(h); }
   const acts = document.createElement('span'); acts.className = 'plan-move-acts'; acts.append(...buttons);
   row.append(t, what, acts);
   options.append(row);
  };
  options.replaceChildren();
  const at = k => clock(planSlotTime(ctx.times[d], k));
  slots.forEach((slot, k) => {
   const self = slot.includes(i);
   const names = slot.length ? slot.map(j => data.shows[j].title).join(' ‖ ') : 'Pause';
   const both = self ? [] : data.shows[i].people.filter(p => slot.some(j => data.shows[j].people.includes(p)));
   const buttons = [];
   if (!(slot.length === 1 && self)) buttons.push(button('Davor', () => movedPlan(plan, data.shows, i, d, k), `Eigener Slot vor Slot ${k + 1}`));
   if (slot.length && !self) buttons.push(button('Parallel', () => movedPlan(plan, data.shows, i, d, k, slot[0]), `Parallel zu ${names}`, both.length > 0));
   line(at(k), names, self ? 'hier ist die Serie jetzt' : both.length ? `${both.join(', ')} ${both.length === 1 ? 'guckt' : 'gucken'} beide` : '', buttons);
  });
  line(slots.length ? at(slots.length) : at(0), slots.length ? 'Nach dem letzten Slot' : 'Noch nichts geplant', '',
   [button('Hier', () => movedPlan(plan, data.shows, i, d, slots.length), 'Neuer Slot am Ende des Tages')]);
 };
 daySel.onchange = draw;
 draw();
 dialog.showModal();
}
// where a drag over the table would put the show: between rows = own slot, onto a row = side by side
function tableDropTarget(e) {
 const tr = e.target.closest?.('#planTable tr[data-day]');
 if (!tr || dragged === null || !planDrag) return null;
 const d = Number(tr.dataset.day);
 if (tr.classList.contains('pt-day')) return { tr, d, at: 0, edge: 'after' };
 const k = Number(tr.dataset.slot), box = tr.getBoundingClientRect(), y = (e.clientY - box.top) / box.height;
 if (y < .3) return { tr, d, at: k, edge: 'before' };
 if (y > .7) return { tr, d, at: k + 1, edge: 'after' };
 const { data, plan } = planDrag, slot = plan[d][k] || [];
 if (slot.includes(dragged)) return null;
 const both = data.shows[dragged].people.filter(p => slot.some(j => data.shows[j].people.includes(p)));
 return { tr, d, pairWith: slot[0], both };
}
function markTableDrop(t) {
 for (const el of document.querySelectorAll('#planTable .pt-before, #planTable .pt-after, #planTable .pt-onto, #planTable .pt-clash, #planTable .pt-clash-cell'))
  el.classList.remove('pt-before', 'pt-after', 'pt-onto', 'pt-clash', 'pt-clash-cell');
 document.querySelector('#planTable [data-drop-label]')?.removeAttribute('data-drop-label');
 if (!t) return;
 if (t.edge) { t.tr.classList.add('pt-' + t.edge); return; }
 const title = t.tr.querySelector('th');
 if (t.both.length) {
  t.tr.classList.add('pt-clash');
  for (const p of t.both) t.tr.querySelector(`td[data-p="${CSS.escape(p)}"]`)?.classList.add('pt-clash-cell');
  title.dataset.dropLabel = `${t.both.join(', ')} ${t.both.length === 1 ? 'guckt' : 'gucken'} beide`;
 } else {
  t.tr.classList.add('pt-onto');
  title.dataset.dropLabel = `Parallel zu „${planDrag.data.shows[t.pairWith].title}“`;
 }
}
// Drag and drop in the suggestion: onto a gap = own slot there, onto a show = side by side with it
const trimBreaks = plan => { for (const day of plan) while (day.length && !day.at(-1).length) day.pop(); return plan; };
function movedPlan(plan, shows, i, d, at, pairWith, allowGap = false) {
const next = plan.map(day => day.map(slot => slot.slice()));
for (let dd = 0; dd < 7; dd++)
for (let k = 0; k < next[dd].length; k++) {
const j = next[dd][k].indexOf(i);
if (j < 0) continue;
next[dd][k].splice(j, 1);
if (!next[dd][k].length) {
next[dd].splice(k, 1);
if (dd === d && at > k) at--;
}
dd = 7; break;
}
if (pairWith === undefined) {
 if(allowGap)while(next[d].length<at)next[d].push([]);
 next[d].splice(Math.min(at,next[d].length),0,[i]);
 return trimBreaks(next);
}
const slot = next[d].find(slot => slot.includes(pairWith));
if (!slot) return null;
const both = shows[i].people.filter(p => slot.some(j => shows[j].people.includes(p)));
if (both.length) return { error: `${both.join(', ')} ${both.length === 1 ? 'guckt' : 'gucken'} beide: nicht parallel möglich` };
slot.push(i);
return trimBreaks(next);
}

function plannerPositions(plan, times) {
 const positions = new Map();
 plan.forEach((day,d)=>day.forEach((slot,k)=>slot.forEach(i=>positions.set(i,{d,k,at:planSlotTime(times[d], k)}))));
 return positions;
}
function plannerSlotSuggestions(plan, ctx, index, baseline = planCost(plan,ctx,true)) {
 if(!ctx.active.includes(index))return [];
 const show=ctx.shows[index], before=plannerPositions(plan,ctx.times), current=before.get(index);
 const candidates=[], seen=new Set([JSON.stringify(plan)]);
 // C6: every slot left out, with why (the first reason per day and time)
 const rejected=new Map(), reject=(d,at,why)=>{const key=d*1440+(at??-1);if(!rejected.has(key))rejected.set(key,{d,at,why});};
 for(let day=0;day<7;day++){
  if(!releaseDayAllowed(show,day,ctx)){
   const delay=(day-show.release.day+7)%7;
   reject(day,null,show.episodes===1&&day<show.release.day?'Special erst am '+PLAN_DAYS_SHORT[show.release.day]+' verfügbar'
    :ctx.keepReleaseDay?'nur am Release-Tag ('+PLAN_DAYS_SHORT[show.release.day]+') · „Nie verschieben“'
    :delay+' Tage nach Release · maximal '+maxReleaseDelay(ctx)+' erlaubt');
   continue;
  }
  const slots=plan[day];
  const targets=slots.filter(slot=>slot.length<MAX_SIDE_BY_SIDE).map(slot=>slot.find(other=>other!==index)).filter(other=>other!==undefined);
  const available=Math.min(ctx.times[day].length+1,slots.length+5);
  const attempts=[...Array.from({length:available},(_,k)=>[k,undefined]),...targets.map(other=>[0,other])];
  for(const [k,partner] of attempts){
   const next=movedPlan(plan,ctx.shows,index,day,k,partner,true);
   if(!Array.isArray(next)||next[day].length>ctx.times[day].length)continue;
   const stamp=JSON.stringify(next);
   if(seen.has(stamp))continue;
   seen.add(stamp);
   const after=plannerPositions(next,ctx.times), slot=after.get(index);
   if(!slot || !Number.isFinite(slot.at))continue;
   if(slot.d===current?.d&&slot.at===current.at){
    const oldGroup=plan[current.d][current.k],newGroup=next[slot.d][slot.k];
    if(oldGroup.length===newGroup.length&&oldGroup.every(entry=>newGroup.includes(entry)))continue;
   }
   const pinned=ctx.fixed.findIndex((pin,i)=>{
    if(!pin||pin.dayOnly)return false;
    const fits=position=>position&&(pin.day===null||position.d===pin.day)&&(pin.slot===null||position.k===pin.slot);
    return (i===index||fits(before.get(i)))&&!fits(after.get(i));
   });
   if(pinned>=0){
    reject(day,slot.at,pinned===index?'passt nicht zur festen Vorgabe dieser Serie':'würde '+ctx.shows[pinned].title+' aus dem festen Slot schieben');
    continue;
   }
   const releaseDay=show.release?.day;
   const wait=releaseDay==null ? day*1440+slot.at : (day-releaseDay+7)%7*1440+slot.at-show.release.min;
   if(wait<0 || (show.episodes===1 && show.release && day<show.release.day)){
    reject(day,slot.at,'vor dem Release ('+PLAN_DAYS_SHORT[releaseDay]+' '+clock(show.release.min)+')');
    continue;
   }
   const result=planCost(next,ctx,true);
   const warnings=result.problems;
   const span=ctx.times[day][next[day].length-1]+SLOT_LENGTH-ctx.times[day][0];
   candidates.push({plan:next,slot,after,result,warnings,wait,span,parallel:next[day][slot.k].length>1});
  }
 }
 const byConflict=(a,b)=>a.warnings.length-b.warnings.length;
 const chosen=[];
 for(const [label,compare] of [
  ['Am nächsten zum Release',(a,b)=>a.wait-b.wait],
  ['Wenigste Konflikte',(a,b)=>a.result.cost-b.result.cost],
  ['Kürzester Abend',(a,b)=>a.span-b.span]
 ]){
  const available=candidates.filter(option=>!chosen.some(pick=>pick.slot.d===option.slot.d&&pick.slot.at===option.slot.at));
  const best=available.sort((a,b)=>byConflict(a,b)||compare(a,b)||a.result.cost-b.result.cost)[0];
  if(best)chosen.push({...best,label});
 }
 // offered slots aren't "left out"; one with conflicts names the first that is new against the plan as it is
 const offered=new Set(chosen.map(c=>c.slot.d*1440+c.slot.at));
 const known=new Set(baseline.problems||[]);
 for(const c of candidates){
  if(!c.warnings.length||offered.has(c.slot.d*1440+c.slot.at))continue;
  const own=c.result.conflicts.find(x=>x.show===index);
  reject(c.slot.d,c.slot.at,own?own.reason:c.warnings.find(w=>!known.has(w))||c.warnings[0]);
 }
 for(const key of offered)rejected.delete(key);
 chosen.rejected=[...rejected.values()].sort((a,b)=>a.d-b.d||(a.at??-1)-(b.at??-1));
 return chosen;
}
// C8: how many of a plan's conflicts concern each person. A clash names its people ("Belly kann 20:00 nicht",
// "MaRyo, Rei schauen …"); any other conflict of a show (release, fixed slot, delay) counts for all who watch it.
function conflictsByPerson(result,ctx){
 const counts=ctx.people.map(()=>0);
 for(const c of result.conflicts||[]){
  const named=/^(.+?) (?:kann|können|schaut|schauen) /.exec(c.reason||'');
  const names=named?named[1].split(', '):null;
  ctx.people.forEach((p,b)=>{
   if(names?names.includes(p):c.show!=null&&ctx.shows[c.show].mask&(1<<b))counts[b]++;
  });
 }
 return ctx.people.map((p,b)=>({person:p,count:counts[b]}));
}

function openPlanSlotSuggestions(data, plan, ctx, baseline, selected = null, opener = $('planSuggestSlots')) {
 const dialog=$('planSlotSuggest'), picker=$('planSlotShow'), options=$('planSlotOptions');
 const review=$('planSlotReview'), apply=$('planSlotApply');
 const before=plannerPositions(plan,ctx.times);
 let applied = false;
 dialog.onclose = () => { ++searchVersion; if (!applied) opener?.focus({preventScroll:true}); };
 const label=slot=>slot ? PLAN_DAYS_SHORT[slot.d]+' '+clock(slot.at) : 'ohne Slot';
 let searchVersion=0;
 const draw=()=>{
  const version=++searchVersion;
  options.replaceChildren();review.replaceChildren();apply.disabled=true;apply.onclick=null;
  const index=Number(picker.value), suggestions=plannerSlotSuggestions(plan,ctx,index,baseline);
  const appendSuggestion=suggestion=>{
   const button=document.createElement('button');button.type='button';button.className='pill';
   button.setAttribute('aria-pressed','false');
   const time=document.createElement('b'), hint=document.createElement('small');
   time.textContent=label(suggestion.slot)+(suggestion.parallel?' · parallel':'');
   const count=suggestion.warnings.length;
   hint.textContent=suggestion.label+(count?' · '+count+(count===1?' Konflikt':' Konflikte'):' · Konfliktfrei');
   button.append(time,hint);
   if(ctx.people.length>1){
    const who=document.createElement('span');who.className='plan-slot-who';
    for(const {person,count:n} of conflictsByPerson(suggestion.result,ctx)){
     const chip=document.createElement('span');chip.textContent=person+' '+n;if(n)chip.className='bad';who.append(chip);
    }
    who.setAttribute('aria-label','Konflikte je Person: '+[...who.children].map(c=>c.textContent).join(', '));
    button.append(who);
   }
   options.append(button);
   button.onclick=()=>{
    for(const choice of options.querySelectorAll('button[aria-pressed]'))choice.setAttribute('aria-pressed',String(choice===button));
    const changes=[index,...[...suggestion.after.keys()].filter(key=>key!==index&&label(before.get(key))!==label(suggestion.after.get(key)))];
    review.innerHTML='<ul>'+changes.map(key=>'<li><b>'+esc(ctx.shows[key].title)+'</b> · '+esc(label(before.get(key))+' → '+label(suggestion.after.get(key)))+'</li>').join('')+'</ul>'+
     (count?'<ul class="warning">'+suggestion.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul>':'');
    apply.disabled=false;
    apply.onclick=()=>{
     if(planDrag?.plan!==plan||!dialog.open)return;
     applied = true;
     ++searchVersion;
     dialog.close();
     if(planView==='now')planView='suggestion';
     commitPlannerEdit(data,plan,suggestion.plan);
     (document.querySelector(`#planOut [data-show="${index}"]`) || $('planSuggestSlots'))?.focus();
    };
   };
  };
  const why=$('planSlotWhy'),left=suggestions.rejected||[];
  why.hidden=!left.length;
  why.querySelector('summary').textContent='Warum nicht andere Zeiten? ('+left.length+')';
  why.querySelector('ul').replaceChildren(...left.map(r=>{
   const li=document.createElement('li'),when=document.createElement('b'),what=document.createElement('span');
   when.textContent=PLAN_DAYS_SHORT[r.d]+(r.at==null?'':' '+clock(r.at));what.textContent=r.why;li.append(when,what);return li;
  }));
  if(!suggestions.length)review.textContent='Keine andere Zeit durch Verschieben einer einzelnen Serie gefunden.';
  for(const suggestion of suggestions)appendSuggestion(suggestion);
  if(suggestions.some(s=>!s.warnings.length))return;
  // A single move might not be enough. Reuse the full optimizer with all existing rules.
  const search=document.createElement('button');search.type='button';search.className='pill';
  search.textContent='Konfliktfreien Gesamtplan suchen';
  options.append(search);
  search.onclick=async()=>{
   search.disabled=true;
   const active=()=>dialog.open&&searchVersion===version;
   try {
    const next=await findPlan(ctx,f=>{if(active())search.textContent='Gesamtplan wird gesucht · '+Math.round(f*100)+' %';},active);
    if(!active()||!next)return;
    const result=planCost(next,ctx,true),after=plannerPositions(next,ctx.times),slot=after.get(index);
    if(slot && !result.problems.length && !ctx.fixed.some((pin,i)=>pin&&!pin.dayOnly&&after.get(i)&&(pin.day!==null&&after.get(i).d!==pin.day||pin.slot!==null&&after.get(i).k!==pin.slot))){
     search.remove();
     appendSuggestion({plan:next,slot,after,result,warnings:[],parallel:next[slot.d][slot.k].length>1,label:'Gesamtplan neu angeordnet'});
     options.prepend(options.lastElementChild);
    }else{
     search.textContent='Erneut nach konfliktfreiem Plan suchen';
     search.disabled=false;
     if(!options.querySelector('[aria-pressed=true]'))review.textContent='Kein vollständig konfliktfreier Plan gefunden. Prüfe feste Slots, Release-Tage und Verfügbarkeiten.';
    }
   }catch{
    if(!active())return;
    search.textContent='Gesamtplan erneut suchen';search.disabled=false;
    if(!options.querySelector('[aria-pressed=true]'))review.textContent='Die Suche konnte nicht abgeschlossen werden.';
   }
  };
 };
 picker.replaceChildren(...ctx.active.slice().sort((a,b)=>ctx.shows[a].title.localeCompare(ctx.shows[b].title,'de')).map(i=>new Option(ctx.shows[i].title,String(i))));
 if (selected !== null && ctx.active.includes(selected)) picker.value = String(selected);
 picker.onchange=draw;draw();
 dialog.showModal();
}
function commitPlannerEdit(data,before,next,day = null) {
 planHistory.push(before);
 planOutcome.plan=next;
 showPlan(data,next,day);
}
let dragged = null;
const clearDrop = () => document.querySelectorAll('#planOut .over').forEach(el => el.classList.remove('over'));
const dropTarget = e => {
const show = e.target.closest('#planOut .plan-slot .info[data-show]');
if (show && Number(show.dataset.show) !== dragged) return show;
return e.target.closest('#planOut .plan-drop');
};
addEventListener('dragstart', e => {
const el = e.target.closest?.('#planOut [data-show]');
if (!el || !planDrag) return;
dragged = Number(el.dataset.show);
e.dataTransfer.effectAllowed = 'move';
e.dataTransfer.setData('text/plain', planDrag.data.shows[dragged].title);
requestAnimationFrame(() => { document.body.classList.add('plan-dragging'); el.classList.add('dragging'); });
});
addEventListener('dragover', e => {
if (dragged === null) return;
if (e.target.closest?.('#planTable')) {
 const t = tableDropTarget(e);
 markTableDrop(t);
 if (t) { e.preventDefault(); e.dataTransfer.dropEffect = t.both?.length ? 'none' : 'move'; }
 return;
}
const target = dropTarget(e);
clearDrop();
if (!target) return;
e.preventDefault();
e.dataTransfer.dropEffect = 'move';
target.classList.add('over');
});
// one move, from dragging or from tapping: show i onto a gap (own slot) or onto another show (side by side)
function applyMove(i, target) {
const { data, plan } = planDrag;
const pair = target.dataset.show !== undefined;
const d = Number(pair ? target.closest('.plan-row').dataset.day : target.dataset.day);
if(!allowedPlannerMove(data,i,d))return;
const next = movedPlan(plan, data.shows, i, d, Number(target.dataset.at), pair ? Number(target.dataset.show) : undefined);
if (!next) return;
if (next.error) { notice(next.error); return; }
commitPlannerEdit(data,plan,next,d);
}
addEventListener('drop', e => {
if (dragged === null) return;
if (e.target.closest?.('#planTable')) {
 const t = tableDropTarget(e), i = dragged;
 markTableDrop(null);
 if (!t) return;
 e.preventDefault();
 dragged = null;
 if (t.both?.length) { notice(`${t.both.join(', ')} ${t.both.length === 1 ? 'guckt' : 'gucken'} beide: nicht parallel möglich`); return; }
 const { data, plan } = planDrag;
 if(!allowedPlannerMove(data,i,t.d))return;
 const next = movedPlan(plan, data.shows, i, t.d, t.at ?? 0, t.pairWith);
 if (!next || next.error) { if (next?.error) notice(next.error); return; }
 commitPlannerEdit(data, plan, next, null);
 return;
}
const target = dropTarget(e);
if (!target) return;
e.preventDefault();
const i = dragged;
dragged = null;
applyMove(i, target);
});
// Without dragging (phones, or by choice): tap a show, then tap a gap or another show; tap it again or Esc cancels
let tapped = null;
const endTap = () => { tapped = null; document.body.classList.remove('plan-dragging', 'plan-tapping'); document.querySelector('#planOut .info.picked')?.classList.remove('picked'); };
addEventListener('click', e => {
if (!planDrag || !e.target.closest('#planOut') || e.target.closest('button, a')) return;
const show = e.target.closest('#planOut .plan-slot .info[data-show]');
const gap = e.target.closest('#planOut .plan-drop');
if (tapped === null) {
if (!show) return;
tapped = Number(show.dataset.show);
show.classList.add('picked');
document.body.classList.add('plan-dragging', 'plan-tapping');
notice('Ziel antippen: Lücke = eigener Slot, andere Serie = parallel');
return;
}
const i = tapped;
if (show && Number(show.dataset.show) === i) { endTap(); return; }
endTap();
if (show || gap) applyMove(i, show || gap);
});
addEventListener('keydown', e => { if (e.key === 'Escape' && tapped !== null) endTap(); });
addEventListener('dragend', () => { dragged = null; clearDrop(); markTableDrop(null); document.body.classList.remove('plan-dragging'); document.querySelector('#planOut .dragging')?.classList.remove('dragging'); });
addEventListener('click', e => { if (!e.target.closest('.plan-variants')) { const m = $('planVariantMenu'); if (m && !m.hidden) { m.hidden = true; $('planVariants').setAttribute('aria-expanded', 'false'); } } });
addEventListener('click', e => { if (!e.target.closest('.plan-export:not(.plan-variants)')) { const m = $('planExportMenu'); if (m && !m.hidden) { m.hidden = true; $('planExport').setAttribute('aria-expanded', 'false'); } } });
addEventListener('keydown', e => {
 if(e.key !== 'Escape') return;
 for(const [menuId, buttonId] of [['planExportMenu','planExport'], ['planVariantMenu','planVariants']]){
  const menu = $(menuId);
  if(menu && !menu.hidden){
   menu.hidden = true;
   $(buttonId).setAttribute('aria-expanded','false');
   $(buttonId).focus();
  }
 }
});
// S9: the suggestion as Discord text, one line per day: "**Mo.** 20:00 Titel · 20:30 Titel + Titel"
function planDiscordText(data, plan, times) {
const { dayOnly } = planContext(data);
return plan.map((slots, d) => {
const parts = slots.map((slot, k) => slot.length ? clock(planSlotTime(times[d], k)) + ' ' + slot.map(i => data.shows[i].sheetTitle).join(' + ') : '').filter(Boolean);
for (const i of dayOnly[d]) parts.push(data.shows[i].sheetTitle);
return parts.length ? `**${SHEET_DAYS[d]}** ${parts.join(' · ')}` : '';
}).filter(Boolean).join('\n');
}
async function copyPlanDiscord(data, plan, times) {
try {
if ((await shareOrCopy(planDiscordText(data, plan, times))) === 'copied') notice('Plan als Discord-Text kopiert');
} catch {
notice('Kopieren ging nicht (der Browser hat es nicht erlaubt)');
}
}
async function copyPlan(data, plan, times) {
const lines = [['Anime Titel', 'Tag', 'Uhrzeit', 'Slot', 'Parallel mit'].join('\t')];
const { dayOnly } = planContext(data);
plan.forEach((slots, d) => {
slots.forEach((slot, k) => slot.forEach((i, n) => {
const pair = shortPair(slot, data.shows);
lines.push([data.shows[i].sheetTitle, SHEET_DAYS[d], clock(planSlotTime(times[d], k) + (pair ? n * SLOT_LENGTH / 2 : 0)), k + 1,
pair ? '' : slot.filter(j => j !== i).map(j => data.shows[j].sheetTitle).join(', ')].join('\t'));
}));
for (const i of dayOnly[d]) lines.push([data.shows[i].sheetTitle, SHEET_DAYS[d], '', '', ''].join('\t'));
});
try {
await navigator.clipboard.writeText(lines.join('\n'));
notice('Plan als Tabelle kopiert');
} catch {
notice('Kopieren ging nicht (der Browser hat es nicht erlaubt)');
}
}
function guckplanRows(data, plan, times) {
const { sheet, shows } = data;
const columns = sheet.columns || sheet.people.map(name => ({ name, hidden: false }));
const people = columns.map(c => c.name);
const names = v => v && !WATCHES_ROW.test(v) && !/^(nein|default|allein)$/i.test(v) && resolveName(sheet, v);
const ownVotes = s => Object.fromEntries(people.map(p => {
const own = s.row.votes?.[p] || '';
return [p, s.people.includes(p) ? (WATCHES_ROW.test(own) ? own : 'Ja') : names(own) ? 'Nein' : own || 'Default'];
}));
const rows = [];
const placed = new Set();
const { dayOnly } = planContext(data);
plan.forEach((slots, d) => {
slots.forEach((all, k) => {
const slot = all.filter(i => !shows[i].carry);
if (!slot.length) return;
const when = { tag: SHEET_DAYS[d], time: clock(planSlotTime(times[d], k)), slot: k + 1 };
// V2: two short shows one after the other: two visible rows, the second a quarter of an hour later
if (shortPair(slot, shows)) {
 slot.forEach((i, n) => { rows.push({ s: shows[i], ...when, time: clock(planSlotTime(times[d], k) + n * SLOT_LENGTH / 2), votes: ownVotes(shows[i]), hidden: false }); placed.add(shows[i].row); });
 return;
}
const [main, ...others] = mainFirst(slot, shows).map(i => shows[i]);
const votes = ownVotes(main);
for (const o of others) for (const p of o.people) votes[p] = o.row.english || o.row.romaji;
rows.push({ s: main, ...when, votes, hidden: false });
for (const o of others) rows.push({ s: o, ...when, votes: ownVotes(o), hidden: !!o.row.hiddenInSheet });
for (const i of slot) placed.add(shows[i].row);
});
for (const i of dayOnly[d]) {
rows.push({ s: shows[i], tag: SHEET_DAYS[d], time: '', slot: '', votes: ownVotes(shows[i]), hidden: false });
placed.add(shows[i].row);
}
});
for (const r of sheet.shows)
if (!placed.has(r)) {
  // rows are only ever hidden by hand: a mark in "Slot" keeps these off the weekly plan instead
  const mark = data.soloRows?.has(r) ? 'Solo' : data.specials?.some(s => s.row === r) ? 'Special' : OFF_PLAN.test(r.slot) ? r.slot : '';
  rows.push({ s: { row: r, mal: '' }, tag: mark ? '' : r.tag, time: mark ? '' : r.time, slot: mark, votes: { ...r.votes }, hidden: !!r.hiddenInSheet });
 }
const title = data.tab.list ? `Guckplan ${data.tab.name}` : data.tab.name;
return { title, columns, people, rows };
}
async function downloadXlsx(data, plan, times) {
setButtonBusy(['planExport'], true);
setPlanActivity(true, 'Erstelle .xlsx-Datei …');
try {
await nextPaint();
const { title, columns, people, rows } = guckplanRows(data, plan, times);
const blob = xlsxBlob({
name: `${title} Vorschlag`,
widths: [2, 5, 6, 32, 32, 11, 5, 6, 8, ...columns.map(c => c.hidden ? { width: 12, hidden: true } : 12)],
headerRow: 2,
header: [{ text: '' }, ...['Sort', 'Slot', 'Anime Titel', 'Eng Anime Titel', 'Startdatum', 'Wo', 'Tag', 'Uhrzeit'].map(text => ({ text })),
...people.map(p => ({ text: p, fill: personColor.get(p) }))],
rows: rows.map(({ s, tag, time, slot, votes, hidden }) => ({
hidden,
cells: ['', s.row.sort || '', slot, { text: s.row.romaji || s.row.english, link: s.mal }, { text: s.row.english || s.row.romaji, link: s.mal },
s.row.start || '', s.row.wo || '', tag || '', time || '', ...people.map(p => votes[p] || '')],
})),
});
const a = document.createElement('a');
a.href = URL.createObjectURL(blob);
a.download = `${title} Vorschlag.xlsx`;
document.body.append(a);
a.click();
a.remove();
setTimeout(() => URL.revokeObjectURL(a.href), 5000);
notice('Heruntergeladen. Im Sheet: Datei → Importieren → Hochladen → „Neue Tabellenblätter einfügen“');
} finally {
setButtonBusy(['planExport'], false);
setPlanActivity(false);
}
}
async function copyForSheet(data, plan, times) {
setButtonBusy(['planExport'], true);
setPlanActivity(true, 'Bereite Daten für den Season-Helfer vor …');
try {
await nextPaint();
const { title, people, rows } = guckplanRows(data, plan, times);
const code = 'GUCKPLAN1:' + JSON.stringify({
name: `${title} Vorschlag`, people,
rows: rows.map(({ s, tag, time, slot, votes, hidden }) => [s.row.sort || '', slot, s.row.romaji || s.row.english,
s.row.english || s.row.romaji, s.mal || '', s.row.start || '', s.row.wo || '', tag || '', time || '', hidden ? 1 : 0,
...people.map(p => votes[p] || '')]),
});
await navigator.clipboard.writeText(code);
notice('Plan-Code kopiert. Im Sheet: Season-Helfer → „3. Watch-Plan einfügen“ und einfügen');
} catch {
notice('Kopieren ging nicht (der Browser hat es nicht erlaubt)');
} finally {
setButtonBusy(['planExport'], false);
setPlanActivity(false);
}
}
let planCreatingTab = false;
async function createSheetTab(data, mode, plan = null, times = null) {
 if (planCreatingTab) return;
 const season = tabSeason(data.tab);
 if (!/^(Winter|Frühling|Sommer|Herbst)\s+20\d{2}$/i.test(season)) {
  notice('Für diesen Tab ist keine eindeutige Season erkennbar.', 5000);
  return;
 }
 if (typeof Identity !== 'undefined' && Identity.ready) await Identity.ready;
 if (!isMember()) {
  notice('Nicht angemeldet: auf der Hauptseite AniList oder MyAnimeList verbinden.', 6000);
  return;
 }
 if (typeof Identity === 'undefined' || !Identity.canAct('Ryo')) {
  notice('Nur Ryo kann neue Guckplan-Tabs direkt erstellen (auf der Hauptseite mit AniList/MAL anmelden).', 6000);
  return;
 }
 const api = typeof votesApi === 'function' ? await votesApi() : '';
 if (!api) {
  notice('Google-Sheets-Verbindung ist noch nicht eingerichtet.', 5000);
  return;
 }
 const question = mode === 'plan'
  ? `Neuen Tab „Guckplan ${season}“ aus diesem Vorschlag direkt im Google Sheet erstellen?`
  : `Neuen Tab „Guckplan ${season}“ als 1:1-Kopie der Liste „${season}“ direkt im Google Sheet erstellen?`;
 if (!(await askConfirm(question, 'Erstellen'))) return;
 const payload = { mode, season, sourceGid: data.tab.gid, asProposal: false };
 if (mode === 'plan') {
  const built = guckplanRows(data, plan, times);
  payload.people = built.people;
  payload.rows = built.rows.map(({ s, tag, time, slot, votes, hidden }) => ({
   sort: s.row.sort || '',
   slot: slot === '' || slot === null || slot === undefined ? '' : String(slot),
   romaji: s.row.romaji || s.row.english || '',
   english: s.row.english || s.row.romaji || '',
   mal: s.mal || '',
   start: s.row.start || '',
   wo: s.row.wo || '',
   tag: tag || '',
   time: time || '',
   hidden: !!hidden,
   votes,
  }));
 }
 const send = async body => {
  const res = await fetch(api + '/planner/create-tab', {
   method: 'POST',
   headers: memberHeaders({ 'Content-Type': 'application/json', ...Identity.headers('Ryo') }),
   body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, out };
 };
 planCreatingTab = true;
 setButtonBusy(['planExport', 'planCreateFromCopyEmpty'], true);
 setPlanActivity(true, `Synchronisiere „Guckplan ${season}“ mit Google Sheets …`);
 notice('Erstelle Guckplan-Tab im Google Sheet …', 0, { busy: true });
 try {
  let reply = await send(payload);
  if (reply.status === 409 && reply.out?.exists) {
   const existingName = reply.out.title || `Guckplan ${season}`;
   setPlanActivity(false);
   hideNotice();
   const proceed = await confirmDialog({
    title: `„${existingName}“ existiert schon`,
    text: `Dieser Tab ist im Google Sheet bereits vorhanden. Stattdessen einen neuen Tab „Guckplan ${season} Vorschlag“ erstellen? Der bestehende Guckplan bleibt unverändert.`,
    confirmLabel: 'Vorschlag-Tab erstellen',
   });
   if (!proceed) {
    notice('Abgebrochen. Der Guckplan ist unverändert.', 4000);
    return;
   }
   setPlanActivity(true, `Erstelle „Guckplan ${season} Vorschlag“ im Google Sheet …`);
   notice('Erstelle Vorschlag-Tab im Google Sheet …', 0, { busy: true });
   reply = await send({ ...payload, asProposal: true });
  }
  if (!reply.ok) {
   notice(reply.out?.error || `Guckplan-Tab konnte nicht erstellt werden (HTTP ${reply.status}).`, 6000);
   return;
  }
  setPlanActivity(true, 'Aktualisiere Tab-Liste …');
  if (typeof invalidatePlanCache === 'function') invalidatePlanCache();
  sheetCache.clear();
  try {
   const [guckplans, lists] = await Promise.all([guckplanTabs({ fresh: true }), seasonListTabs().catch(() => [])]);
   tabs = [...guckplans, ...lists];
   const select = $('planTab');
   if (select) {
    select.innerHTML = (tabs.length ? tabs : [FALLBACK_TAB]).map(t =>
     `<option value="${esc(t.gid)}"${t.gid === data.tab.gid ? ' selected' : ''}>${esc(t.name)}${t.list ? ' (Abstimmung)' : ''}</option>`).join('');
   }
  } catch {}
  const createdGid = reply.out?.sheetId != null ? String(reply.out.sheetId) : '';
  const actions = [];
  if (reply.out?.url) actions.push({ label: 'Im Sheet öffnen', href: reply.out.url });
  if (createdGid && tabs.some(t => String(t.gid) === createdGid)) {
   actions.push({
    label: 'Im Planer öffnen',
    onClick: () => {
     planTabGid = createdGid;
     try { sessionStorage.setItem('planner.seasonTab', createdGid); } catch {}
     if ($('planTab')) $('planTab').value = createdGid;
     loadPlanner();
    },
   });
  }
  notice(`„${reply.out.title}“ wurde im Google Sheet erstellt.`, actions.length ? 12000 : 7000, { actions });
 } catch {
  notice('Google Sheet konnte gerade nicht erreicht werden.', 6000);
 } finally {
  planCreatingTab = false;
  setButtonBusy(['planExport', 'planCreateFromCopyEmpty'], false);
  setPlanActivity(false);
 }
}
loadPlanner();

