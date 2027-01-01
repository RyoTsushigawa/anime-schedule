// Builds ../streams-de.json: where each Guckplan show streams in Germany, according to LiveChart.me,
// and how much later than Japanese TV each episode comes out on our services.
// LiveChart shows the streams for the visitor's region, so run this from Germany.
// The Google Sheet is only read (CSV export), never written.
//
// Also writes ../seasons.json: each of those seasons' LiveChart list, for the Season-Helfer script.
// Usage: node tools/build-streams.mjs [--seasons-only | --status-only] [season ...]   (default: the current season, and the next one in the current season's last month; see season-window.mjs)
// --status-only (the daily GitHub run, outside Germany): everything except the German streams and
// release offsets, which stay as the last run from home left them: next episodes, break news and
// timetable notes, and seasons.json.
import { seasonWindow, markLate } from './season-window.mjs';
import { reconcileRegionalLag, applyConfirmedReleaseLag, isDubOnly, keepAiredDates } from './release-lag.mjs';
import { parseCsv, tabsFromHtml } from './sheet-backup.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseSubsPlease, matchSubsPlease, parseAniWorld, matchAniWorld } from './fallback-links.mjs';
// The cover step is its own file; a copy of this script without it (the PC's updater fetching only this file)
// keeps the covers it already has instead of stopping here.
const { addCovers } = await import('./season-covers.mjs').catch(() => {
  console.log('Covers: season-covers.mjs is missing here; keeping the covers already known');
  return { addCovers: async (cards, old = {}) => { for (const c of cards) if (old[c.list.livechartId]) c.list.cover = old[c.list.livechartId]; } };
});
import { parseSeason, seasonExtras, firstPremieres, parseStreams, parseSchedules, parseHeadlines, parseTimetableNotes, norm, titleScore, searchVariants, pickCard, parseYouTube, episodeStem, newestEpisode } from './livechart-pages.mjs';

const SHEET = 'https://docs.google.com/spreadsheets/d/1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ';
const FALLBACK_TAB = { name: 'Guckplan Herbst 2026', gid: '488548700' };
const SEASON_MONTH = { winter: 0, frühling: 3, fruehling: 3, frühjahr: 3, sommer: 6, herbst: 9, spring: 3, summer: 6, fall: 9, autumn: 9 };
const OUT = fileURLToPath(new URL('../streams-de.json', import.meta.url));
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (personal Guckplan schedule; one request every 5s)' };
const CRAWL_DELAY = 5000; // LiveChart's robots.txt asks for 5 seconds between requests

const sleep = ms => new Promise(r => setTimeout(r, ms));
let lastRequest = 0;
// a request that hangs is given up after 30 seconds and tried once more (a hang stopped the whole run, 1 Jan 2027)
async function livechart(path, retry = true) {
  await sleep(Math.max(0, lastRequest + CRAWL_DELAY - Date.now()));
  lastRequest = Date.now();
  let res;
  try {
    res = await fetch('https://www.livechart.me' + path, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
  } catch (e) {
    if (retry && e.name === 'TimeoutError') return livechart(path, false);
    throw e;
  }
  if (!res.ok) throw new Error(`LiveChart ${path} returned ${res.status}`);
  return res.text();
}

// A show on a YouTube channel: link its newest (subtitled) episode instead of the whole playlist.
// The playlist page names the series' uploads; a search sorted by upload date finds the newest,
// since the playlist page only lists its first videos.
async function youtube(url) {
  await sleep(CRAWL_DELAY);
  const res = await fetch(url, { headers: { ...HEADERS, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`YouTube returned ${res.status}`);
  return res.text();
}
async function newestVideo(playlistUrl) {
  const list = new URL(playlistUrl).searchParams.get('list');
  const listed = parseYouTube(await youtube(playlistUrl));
  if (!listed.length) return null;
  const stem = episodeStem(listed[0].title);
  const searched = parseYouTube(await youtube('https://www.youtube.com/results?sp=CAI%253D&search_query=' + encodeURIComponent(stem)));
  const v = newestEpisode([...listed, ...searched], stem);
  return v && { episode: v.episode, title: v.title, url: `https://www.youtube.com/watch?v=${v.id}&list=${list}` };
}

// the season before too: its Guckplan tab stays active for the shows running on, and without its LiveChart list
// each of them was looked for by title on AniList, minutes per show (1 Jan 2027: the run hit its time limit)
function seasons() {
  if (process.argv.length > 2) return process.argv.slice(2);
  const w = seasonWindow();
  return [w.prev, ...w.active];
}

// ---------- Sheet (same rules as the page) ----------

// The Guckplan tabs that can be active now (same rule as the page): the tab for today's season
// plus the ones next to it, for shows running on from the last plan or premiering early.
async function activeTabs() {
  const html = await (await fetch(SHEET + '/htmlview')).text();
  // a tab someone hid once its season was over: Google's list leaves it out, the morning's copy knows it (rule: common.js)
  let saved = [];
  try { saved = JSON.parse(await readFile(new URL('../backup/sheet/index.json', import.meta.url), 'utf8')).tabs; } catch {}
  const listed = tabsFromHtml(html), tabs = [], keepFrom = new Date(2026, 9, 1);
  const hidden = saved.filter(t => !listed.some(l => l.gid === t.gid)).map(t => ({ ...t, gone: true }));
  for (const { name, gid, gone } of [...listed, ...hidden]) {
    const m = name.match(/^Guckplan\s+(\S+)\s+(\d{4})/i);
    const month = m && SEASON_MONTH[m[1].toLowerCase()];
    if (month === undefined || month === null) continue;
    const start = new Date(Number(m[2]), month, 1);
    if (gone && (start < keepFrom || start > Date.now() || tabs.some(t => +t.start === +start))) continue;
    tabs.push({ name, gid, start });
  }
  tabs.sort((a, b) => b.start - a.start);
  const tab = tabs.find(t => t.start <= Date.now()) || tabs.at(-1) || FALLBACK_TAB;
  const i = tabs.indexOf(tab);
  return i < 0 ? [tab] : [tab, tabs[i - 1], tabs[i + 1]].filter(Boolean);
}

// The MyAnimeList links on the sheet's titles, by title. The CSV export drops links, so they come
// from the read-only Sheets API with the page's key (limited to the site, hence its Referer).
async function sheetMalIds(tabName) {
  try {
    const { sheetsKey } = JSON.parse(await readFile(new URL('../config.json', import.meta.url), 'utf8'));
    if (!sheetsKey) return new Map();
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET.split('/d/')[1]}?ranges=${encodeURIComponent(`'${tabName}'!A1:Z200`)}` +
      `&fields=sheets(data(rowData(values(formattedValue,hyperlink))))&key=${encodeURIComponent(sheetsKey)}`,
      { headers: { Referer: 'https://ryotsushigawa.github.io/anime-schedule/' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Sheets API returned ${res.status}`);
    const ids = new Map();
    for (const row of (await res.json()).sheets?.[0]?.data?.[0]?.rowData || [])
      for (const cell of row.values || []) {
        const id = cell.hyperlink?.match(/myanimelist\.net\/anime\/(\d+)/)?.[1];
        if (id && cell.formattedValue) ids.set(cell.formattedValue.trim(), id);
      }
    return ids;
  } catch (e) { console.log(`MAL links not read: ${e.message}`); return new Map(); }
}

// Each show as [romaji, English], with .mal: its MyAnimeList id from the sheet's link, if any
async function sheetTitles(tabs) {
  const shows = [];
  for (const tab of tabs) {
    console.log(`Sheet tab: ${tab.name}`);
    const rows = parseCsv(await (await fetch(`${SHEET}/export?format=csv&gid=${tab.gid}`)).text());
    const mal = await sheetMalIds(tab.name);
    const headerIndex = rows.findIndex(r => r.some(c => c.trim() === 'Anime Titel'));
    const header = rows[headerIndex].map(c => c.trim());
    for (const r of rows.slice(headerIndex + 1)) {
      const romaji = (r[header.indexOf('Anime Titel')] || '').trim();
      if (!romaji) break;
      const english = (r[header.indexOf('Eng Anime Titel')] || '').trim();
      shows.push(Object.assign([romaji, english], { mal: mal.get(romaji) || mal.get(english) || '', planGid: String(tab.gid) }));
    }
  }
  return shows;
}

// ---------- LiveChart ----------

// A season's shows from its LiveChart page (TV; LiveChart sends the ONA page there too). The season
// list in the sheet reads part of each card from seasons.json, since LiveChart doesn't answer Google's servers.
const seasonCards = async season => parseSeason(await livechart(`/${season}/tv`));

// The Season-Helfer's tick list (seasonExtras in livechart-pages.mjs): the season's "All" and movie lists from LiveChart,
// AniList's format and related anime, and what the group has on its AniList lists (wrapped-profiles.json).
const ANILIST = (query, variables) => fetch('https://graphql.anilist.co', { method: 'POST', signal: AbortSignal.timeout(20000),
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }) })
  .then(r => { if (!r.ok) throw new Error(`AniList answered ${r.status}`); return r.json(); }).then(j => j.data);
const NOT_RELATED = new Set(['CHARACTER', 'OTHER']);
async function extraCards(season, tv) {
  const all = parseSeason(await livechart(`/${season}/all`)), movies = parseSeason(await livechart(`/${season}/movies`));
  const tvIds = new Set(tv.map(c => c.id)), movieIds = new Set(movies.map(c => c.id));
  const ids = all.filter(c => c.anilist && !tvIds.has(c.id) && !movieIds.has(c.id) && !c.list.short).map(c => Number(c.anilist));
  if (!ids.length) return [];
  const media = {};
  for (const m of (await ANILIST('query($ids:[Int]){Page(perPage:50){media(id_in:$ids){id format relations{edges{relationType node{id type}}}}}}', { ids })).Page.media)
    media[m.id] = { format: m.format, related: m.relations.edges.filter(e => e.node.type === 'ANIME' && !NOT_RELATED.has(e.relationType)).map(e => e.node.id) };
  const relatedIds = [...new Set(Object.values(media).flatMap(m => m.related))], watched = new Set();
  const profiles = JSON.parse(await readFile(new URL('../wrapped-profiles.json', import.meta.url), 'utf8'));
  const users = Object.values(profiles).flat().filter(a => a?.provider === 'anilist' && a.name).map(a => a.name);
  for (const user of users) for (let i = 0; i < relatedIds.length; i += 50) {
    const list = (await ANILIST('query($u:String,$ids:[Int]){Page(perPage:50){mediaList(userName:$u,mediaId_in:$ids){mediaId status}}}', { u: user, ids: relatedIds.slice(i, i + 50) })).Page.mediaList;
    for (const e of list) if (e.status !== 'PLANNING') watched.add(e.mediaId);
    await sleep(700);
  }
  return seasonExtras(all, tv, movies, media, watched);
}

const SEASONS_OUT = fileURLToPath(new URL('../seasons.json', import.meta.url));
// A season LiveChart now lists with less than half the shows of last time (empty during its
// maintenance, a changed page) keeps last time's list, as streams-de.json does.
async function writeSeasons(bySeason) {
  let old = {};
  try { old = JSON.parse(await readFile(SEASONS_OUT, 'utf8')).seasons || {}; } catch {}
  // (not "seasons": that is the function that lists which seasons to read)
  const lists = {}, extras = {};
  // the tick list keeps last time's when this run couldn't read it
  let oldExtras = {};
  try { oldExtras = JSON.parse(await readFile(SEASONS_OUT, 'utf8')).extras || {}; } catch {}
  for (const season of Object.keys(bySeason)) {
    try {
      extras[season] = await extraCards(season, bySeason[season]);
      console.log(`${season}: ${extras[season].length} more shows to ask about (${extras[season].map(e => e.english || e.romaji).join(', ') || 'none'})`);
    } catch (error) {
      console.log(`${season}: shows beyond the TV list not read (${error.message})`);
      if (oldExtras[season]) extras[season] = oldExtras[season];
    }
  }
  // seasons not read this time (the previous one, the next one before its month) keep their last list
  for (const season of seasonWindow().kept) if (!bySeason[season] && Array.isArray(old[season])) lists[season] = old[season];
  // covers already found: this copy's and the published one's (a PC copy without covers must not drop them)
  let published = {};
  try { published = (await (await fetch('https://ryotsushigawa.github.io/anime-schedule/seasons.json?' + Date.now(), { signal: AbortSignal.timeout(20000) })).json()).seasons || {}; } catch {}
  const known = Object.fromEntries([...Object.values(published), ...Object.values(old)].flat().filter(x => x?.cover).map(x => [x.livechartId, x.cover]));
  // Preserve German provider choices across GitHub runs (which may run outside Germany).
  // The home-PC run refreshes the upcoming season at most once every 28 days, and from the 15th of a season's
  // last month (mid Dec, Mar, Jun, Sep) every weekly run, since the services announce their lineups then.
  const knownById = Object.fromEntries([...Object.values(old), ...Object.values(published)].flat()
    .filter(x => x?.livechartId).map(x => [String(x.livechartId), x]));
  // German providers: for the next season, once it is being planned (or the last season named on the command line)
  const win = seasonWindow();
  const providerSeason = process.argv.length > 2 ? seasons().at(-1) : win.nextActive ? win.next : null;
  const refreshProviders = !seasonsOnly && !statusOnly && !fallbackOnly;
  // 6, not 7: a weekly run that starts a little earlier than last week's still reads them again
  const recheckDays = win.nextActive && new Date().getUTCDate() >= 15 ? 6 : 28;
  const checkedBefore = Date.now() - recheckDays * 86400 * 1000;
  const all = Object.values(bySeason).flat();
  await addCovers(all, known);
  const bare = all.filter(c => !c.list.cover).map(c => c.list.english || c.list.romaji);
  console.log(`Covers: ${all.length - bare.length}/${all.length}${bare.length ? ' (none for ' + bare.join(', ') + ')' : ''}`);
  for (const [season, cards] of Object.entries(bySeason)) {
    const before = old[season]?.length || 0;
    if (cards.length * 2 < before) {
      console.log(`WARNING: ${season} has only ${cards.length} LiveChart entries (last time ${before}); kept the old list.`);
      lists[season] = old[season];
    } else {
      // Every season keeps the provider data already published (a --seasons-only run on GitHub included);
      // only a full home-PC run reads the upcoming season's providers again (every 28 days, weekly from mid-month).
      for (const card of cards) {
        const prior = knownById[String(card.list.livechartId)];
        if (prior && Object.hasOwn(prior, 'wo')) {
          card.list.wo = prior.wo;
          card.list.woChecked = prior.woChecked || '';
        }
      }
      if (refreshProviders && season === providerSeason) for (const card of cards) {
        if (Date.parse(card.list.woChecked || 0) > checkedBefore) continue;
        try {
          card.list.wo = preferredWo(await streams(card.id));
          card.list.woChecked = new Date().toISOString();
        } catch (error) {
          console.log(`German streams not read for ${card.list.romaji}: ${error.message}`);
        }
      }
      lists[season] = cards.map(c => c.list);
      markLate(season, lists[season], [...Object.entries(old), ...Object.entries(published)]);
    }
  }
  firstPremieres(lists);
  await writeFile(SEASONS_OUT, JSON.stringify({ generated: new Date().toISOString(), seasons: lists, extras }) + '\n');
  console.log(`Wrote ${Object.keys(bySeason).join(', ')} to seasons.json`);
}

const streams = async livechartId => parseStreams(await livechart(`/anime/${livechartId}/streams`));
const WO_SERVICES = [[/crunchyroll/i, 'C'], [/netflix/i, 'N'], [/amazon|prime video/i, 'AM'],
  [/disney/i, 'D+'], [/youtube/i, 'Y'], [/hidive/i, 'H']];
function preferredWo(streamList) {
  const names = streamList.filter(item => !item.extra).map(item => item.name);
  return WO_SERVICES.find(([pattern]) => names.some(name => pattern.test(name)))?.[1] || '';
}

// From LiveChart's release schedules: `release`, how much later (in seconds) an episode comes out
// on one of our services than on Japanese TV (a subbed simulcast with German or English subtitles
// preferred, equally, and among those the earliest), and `next`, when the next episode is due
// (no `next` = nothing scheduled, e.g. finished). A show with no simulcast of ours that one of its
// German services streams weeks behind Japan (YouTube) gets that service's time and a `lag`: its
// episode N comes out in the week Japan airs episode N + lag, `offset` after the Japanese time.
const OUR_SERVICES = /crunchyroll|netflix|prime video|amazon|youtube|disney/i;
async function schedules(livechartId, services = []) {
  const all = parseSchedules(await livechart(`/anime/${livechartId}/schedules`));
  // Prefer an explicitly Japanese broadcast/stream over a regional service.
  // Some pages only retain the regional schedule after Japan has finished.
  const ours = all.filter(s => /^(streaming|simulcast)\b/i.test(s.title) &&
    !/\bJapan\b/i.test(s.title) && !isDubOnly(s) && OUR_SERVICES.test(s.service) &&
    services.some(n => norm(n) === norm(s.service)));
  const japan = all.find(s => /^(broadcast|streaming)\b/i.test(s.title) && /\bJapan\b/i.test(s.title)) ||
    all.find(s => /^broadcast$/i.test(s.title.trim()) && !ours.includes(s));
  if (!japan) {
    const first = [...ours].sort((a, b) => a.time - b.time)[0] || all.sort((a, b) => a.time - b.time)[0];
    const next = first ? { episode: first.episode, at: first.time } : null;
    return { release: null, next, local: first && ours.includes(first) ? {...next, service: first.service} : null };
  }
  const picked = pickRelease(all, japan, services);
  const {local, ...release} = picked || {};
  const alternative = [...ours].sort((a, b) => a.time - b.time)[0];
  const regional = local && services.some(n => norm(n) === norm(local.service)) ? local :
    alternative ? {episode: alternative.episode, at: alternative.time, service: alternative.service} : null;
  return { release: picked ? release : null, next: { episode: japan.episode, at: japan.time + (release.offset || 0) }, local: regional };
}

function pickRelease(schedules, japan, services = []) {
  // Both count down to their own next episode; line them up on the same episode (weekly).
  const offsetOf = s => s.time - japan.time - (s.episode - japan.episode) * 7 * 86400;
  const ours = schedules.filter(s => /simulcast/i.test(s.title) && !isDubOnly(s) && OUR_SERVICES.test(s.service))
    // Up to a day early (pre-streaming) or three days late; anything else means the episode
    // numbers don't line up, and the Japanese time is the better guess.
    .map(s => ({ ...s, offset: offsetOf(s) })).filter(s => s.offset > -86400 && s.offset < 3 * 86400)
    .sort((a, b) => a.offset - b.offset);
  const pick = ours.find(s => /subbed/i.test(s.title) && s.readable) || ours.find(s => /subbed/i.test(s.title)) || ours[0];
  if (pick) return { offset: pick.offset, service: pick.service, local: {episode: pick.episode, at: pick.time, service: pick.service} };
  // No simulcast: a later release on a German service of this show, up to 12 weeks behind.
  const later = schedules.filter(s => s !== japan && !/\bJapan\b/i.test(s.title) && /^streaming\b/i.test(s.title) && !isDubOnly(s) && OUR_SERVICES.test(s.service)
      && services.some(n => norm(n) === norm(s.service)))
    .map(s => { const all = offsetOf(s), lag = Math.floor((all + 86400) / (7 * 86400)); return { ...s, lag, offset: all - lag * 7 * 86400 }; })
    .filter(s => s.lag >= 0 && s.lag <= 12 && s.offset < 3 * 86400)
    .sort((a, b) => a.lag - b.lag || a.offset - b.offset)[0];
  return later ? { offset: later.offset, service: later.service, ...(later.lag && { lag: later.lag }), local: {episode: later.episode, at: later.time, service: later.service} } : null;
}

// Recent (6 weeks) LiveChart headlines about a break or delay, newest first; the page shows the
// newest one's title as the reason.
const BREAK_NEWS = /\b(delay(ed|s)?|postpone[sd]?|break|hiatus|pushed back|suspend(ed|s)?|on hold|resum(e|es|ed|ing)|recap(s)?( episode)?|will not air|won'?t air|not air(ing)?|skip(s|ped|ping)?|special (program|broadcast)|preempt(ed|s)?|reschedul(e|ed|es)|production (issues?|reasons|circumstances)|cancel(l)?ed)\b/i;
async function breakNews(livechartId) {
  const since = Date.now() - 42 * 86400 * 1000;
  return parseHeadlines(await livechart(`/anime/${livechartId}/headlines`))
    .filter(n => BREAK_NEWS.test(n.title) && Date.parse(n.date) > since);
}

// Notes on LiveChart's timetable ("There will be no broadcast today due to sports coverage."),
// for this week and next: LiveChart id → [{at, text}] (at = the slot's time).
const LONG_EPISODE = /\b(?:double[- ]length|extended|expanded|special[- ]length|(?:one|1)[- ]hour|hour[- ]long|(?:4[5-9]|[5-9]\d|1[0-2]\d)[- ]?min(?:ute)?s?\b)/i;
const NOT_LONG = /\b(?:delay(?:ed|s)?|later|earlier|postpone[sd]?|pushed|moved|break|hiatus|no (?:episode|broadcast)|will not air|won'?t air|recap|compilation)\b/i;
// An extended broadcast is not necessarily an extended episode.
const NON_EPISODE_BROADCAST = /\b(?:recap|compilation|cast special|voice actor|talk show|behind[- ]the[- ]scenes|interview|special (?:program(?:me)?|broadcast|event)|variety show)\b/i;
const REGULAR_EPISODE_NOTE = /\b(?:episode|premiere|finale)\b|\bep\.?\s*\d+\b/i;
// Unqualified "one-hour special" describes a broadcast, not necessarily a main episode.
const isReplacementBroadcast = text => NON_EPISODE_BROADCAST.test(text)
  || (/\b(?:one|1)[- ]hour special\b/i.test(text) && !REGULAR_EPISODE_NOTE.test(text));
const confirmedLongNote = text => LONG_EPISODE.test(text) && !NOT_LONG.test(text)
  && !isReplacementBroadcast(text) && REGULAR_EPISODE_NOTE.test(text);
async function timetableNotes() {
  const notes = {};
  for (const days of [0, 7]) {
    const date = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    for (const { id, at, text } of parseTimetableNotes(await livechart(`/timetable?date=${date}`)))
      if (!(notes[id] || []).some(n => n.at === at)) (notes[id] ||= []).push({ at, text });
  }
  return notes;
}

// --seasons-only: just the season lists (seasons.json), without the streams.
const seasonsOnly = process.argv.includes('--seasons-only');
const statusOnly = process.argv.includes('--status-only');
const fallbackOnly = process.argv.includes('--fallback-links-only');
// --no-fallback-links: the backup run on the bot's host leaves the SubsPlease/AniWorld links to the daily GitHub run
const noFallback = process.argv.includes('--no-fallback-links');
process.argv = process.argv.filter(a => !['--seasons-only', '--status-only', '--fallback-links-only', '--no-fallback-links'].includes(a));

const cards = [];
const bySeason = {};
for (const season of seasons()) {
  const found = await seasonCards(season);
  console.log(`${season}: ${found.length} LiveChart entries`);
  cards.push(...found);
  bySeason[season] = found;
}
await writeSeasons(bySeason);
if (seasonsOnly) process.exit(0);
if (!noFallback) try {
  const res = await fetch('https://subsplease.org/shows/', { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Show index returned ${res.status}`);
  const index = parseSubsPlease(await res.text());
  if (index.length < 100) throw new Error('Show index incomplete; kept previous links');
  let aniWorld = [];
  try {
    const response = await fetch('https://aniworld.to/animes', { headers: HEADERS, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('AniWorld index unavailable');
    aniWorld = parseAniWorld(await response.text());
    if (aniWorld.length < 100) throw new Error('AniWorld index incomplete');
  } catch (error) { console.log(error.message); aniWorld = []; }
  const output = fileURLToPath(new URL('../fallback-links.json', import.meta.url));
  let old;
  try { old = JSON.parse(await readFile(output, 'utf8')); } catch {}
  const byAnilist = {};
  for (const card of cards) {
    if (!card.anilist) continue;
    const show = matchSubsPlease(card.titles, index);
    const alternate = matchAniWorld(card.titles, aniWorld);
    byAnilist[card.anilist] = { title: card.titles[0], malId: Number(card.list.mal?.match(/\/anime\/(\d+)/)?.[1]) || null,
      ...(show && { subsplease: show.url }),
      ...(alternate ? { aniworld: alternate.url } : !aniWorld.length && old?.byAnilist?.[card.anilist]?.aniworld ? { aniworld: old.byAnilist[card.anilist].aniworld } : {}) };
  }
  if (old && Object.keys(byAnilist).length < Object.keys(old.byAnilist || {}).length / 2) throw new Error('Too few matches; kept previous links');
  await writeFile(output, JSON.stringify({ generated: new Date().toISOString(), byAnilist }, null, 1) + '\n');
  console.log(`Verified show links: ${Object.values(byAnilist).filter(s => s.subsplease).length} SubsPlease, ${Object.values(byAnilist).filter(s => s.aniworld).length} AniWorld`);
} catch (error) {
  console.log(`Fallback links not updated: ${error.message}`);
  if (fallbackOnly) process.exit(1);
}
if (fallbackOnly) process.exit(0);

const planTabs = await activeTabs();
const titles = await sheetTitles(planTabs);
console.log(`Guckplan: ${titles.length} shows`);

// When the titles don't line up ("Part 2" vs "2nd Cour"), ask AniList which show is meant and
// find its LiveChart entry by the AniList link on the card.
async function anilistIds(title) {
  try {
  const res = await fetch('https://graphql.anilist.co', {
    signal: AbortSignal.timeout(8000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: 'query ($s: String) { Page(perPage: 10) { media(search: $s, type: ANIME) { id } } }', variables: { s: title } }),
  });
  return res.ok ? ((await res.json()).data?.Page?.media || []).map(m => String(m.id)) : null;
  } catch { return null; } // Optional title matching must not stop LiveChart updates during an outage (null: not asked).
}
// AniList's search misses some spellings ("Lulutto Lilly" is "LuluttoLilly" there), so try the
// variants one by one, slowly, until one leads to a card of these seasons.
// A show AniList answered for every spelling without a single hit is not on AniList at all (ANLEGION, made for a
// German savings bank): it gets `notOnAniList`, since asking AniList more broadly on the page can't find it either.
async function cardByAnilist(t) {
  let nowhere = true;
  for (const v of [...new Set(t.filter(Boolean).flatMap(searchVariants))]) {
    const ids = await anilistIds(v.search);
    if (!ids || ids.length) nowhere = false;
    const card = pickCard(t, v, ids || [], cards);
    if (card) return card;
    await new Promise(r => setTimeout(r, 2500));
  }
  return nowhere ? { notOnAniList: true } : null;
}

let slotNotes = {};
try { slotNotes = await timetableNotes(); } catch (e) { console.log(`Timetable notes not read: ${e.message}`); }

let previous = null;
try { previous = JSON.parse(await readFile(OUT, 'utf8')); } catch {}
// GitHub's daily run adds to the status there (recaps, long episodes, observed releases), and so does a
// correction made on GitHub. A full build on the PC starts from the newer of the two copies, and in any
// case keeps GitHub's recap and long-episode marks, so nothing added since the last publish is lost.
if (!statusOnly && previous) try {
  const live = await (await fetch('https://ryotsushigawa.github.io/anime-schedule/streams-de.json?' + Date.now(), { signal: AbortSignal.timeout(20000) })).json();
  const stamp = s => Date.parse(s?.statusUpdated || s?.generated || 0) || 0;
  if (live?.status && stamp(live) > stamp(previous)) {
    previous.status = live.status;
    console.log("Show status: starting from GitHub's newer copy");
  } else for (const [id, s] of Object.entries(live?.status || {})) for (const key of ['recaps', 'long']) {
    const mine = previous.status?.[id];
    if (!mine || !s[key]?.length) continue;
    const have = new Set((mine[key] || []).map(x => JSON.stringify(x)));
    mine[key] = [...(mine[key] || []), ...s[key].filter(x => !have.has(JSON.stringify(x)))];
  }
} catch (e) { console.log(`GitHub's copy of the show status not read (${e.message}); starting from this PC's`); }

const byAnilist = {};
const release = {};
// Per show, for marking breaks on the page: its sheet titles, next episode and break news.
const status = {};
const regionalNext = {}, reportedRelease = {}, aniListNext = {};
const unmatched = [];
const incompletePlanGids = new Set();
// At the end of the log, one per line: these shows are missing from the page until fixed
// (a typo in the sheet, or a show LiveChart lists under another season).
const reportUnmatched = () => unmatched.length && console.log(
  `\nNOT FOUND on LiveChart (${unmatched.length}), so not on the page:\n${unmatched.map(s => `  - ${s}`).join('\n')}`);
const malOf = card => card.list?.mal?.match(/\/anime\/(\d+)/)?.[1];
for (const t of titles) {
  // The sheet's MyAnimeList link names the show exactly; titles are only the fallback
  let card = t.mal && cards.find(c => c.anilist && malOf(c) === t.mal);
  if (!card) {
    const scored = cards.map(c => ({ c, s: titleScore(t, c.titles) })).filter(x => x.s);
    const best = Math.max(0, ...scored.map(x => x.s));
    card = scored.find(x => x.s === best)?.c;
  }
  if (!card?.anilist) {
    const known = Object.entries(previous?.status || {}).find(([, s]) => titleScore(t, s.titles || []) === 2)?.[0];
    if (known) card = cards.find(c => c.anilist === known) || card;
  }
  if (!card?.anilist) card = await cardByAnilist(t);
  if (!card?.anilist) {
    if (!card?.notOnAniList) incompletePlanGids.add(t.planGid);
    unmatched.push(t.filter(Boolean).join(' / ') + (card?.notOnAniList ? ' (not on AniList either)' : t.mal ? ` (MAL ${t.mal})` : ' (no MAL link in the sheet)'));
    continue;
  }
  if (status[card.anilist]) continue;
  // Streams and offsets depend on the region: only from home (Germany)
  byAnilist[card.anilist] = statusOnly ? [] : await streams(card.id);
  const { release: offset, next, local } = await schedules(card.id, (statusOnly ? previous?.byAnilist?.[card.anilist] || [] : byAnilist[card.anilist]).map(s => s.name));
  if (offset && !statusOnly) release[card.anilist] = offset;
  regionalNext[card.anilist] = local;
  reportedRelease[card.anilist] = offset;
  // From outside Germany the next episode keeps the offset found from home (not a foreign service's)
  if (statusOnly && next) next.at += (previous?.release?.[card.anilist]?.offset || 0) - (offset?.offset || 0);
  const news = await breakNews(card.id);
  const playlist = (statusOnly ? previous?.byAnilist?.[card.anilist] || [] : byAnilist[card.anilist]).find(s => /youtube\.com\/playlist\?list=/.test(s.url));
  let video = null;
  if (playlist) try { video = await newestVideo(playlist.url); } catch (e) { console.log(`    YouTube not read: ${e.message}`); }
  video ||= playlist && previous?.status?.[card.anilist]?.video || null;
  const notes = slotNotes[card.id] || [];
  // A recap is a broadcast, but not a regular episode. Preserve confirmed
  // annotations across daily builds because timetable notes are short-lived.
  const oldRecaps = previous?.status?.[card.anilist]?.recaps || [];
  const recapNotes = notes.filter(n => /\brecap(?: episode)?\b/i.test(n.text));
  const recaps = [...oldRecaps];
  for (const note of recapNotes) {
    const episode = next && Math.abs(next.at - note.at) < 2 * 86400 ? next.episode : null;
    if (episode && !recaps.some(r => r.episode === episode))
      recaps.push({ episode, at: next.at });
  }
  // Replacement programming is a break, not an extended main episode.
  const breaks = [...(previous?.status?.[card.anilist]?.broadcastBreaks || [])];
  for (const note of notes.filter(n => isReplacementBroadcast(n.text) && !/\brecap\b/i.test(n.text))) {
    const episode = next && Math.abs(next.at - note.at) < 2 * 86400 ? next.episode : null;
    if (episode && !breaks.some(r => r.episode === episode && r.at === next.at))
      breaks.push({ episode, at: next.at, text: note.text });
  }
  // Only confirmed long regular episodes consume two slots.
  const long = [...(previous?.status?.[card.anilist]?.long || [])];
  for (const note of notes.filter(n => confirmedLongNote(n.text))) {
    const episode = next && Math.abs(next.at - note.at) < 2 * 86400 ? next.episode : null;
    if (episode && !long.some(r => r.episode === episode)) long.push({ episode, at: next.at });
  }
  // LiveChart's card notes identify extended premieres and finales.
  for (const note of (card.list?.notes || []).filter(confirmedLongNote)) {
    const mark = /premiere|first episode|\bep(?:isode)?\.? ?1\b/i.test(note) ? { episode: 1 }
      : /finale|final episode|last episode/i.test(note) ? { finale: true } : null;
    if (mark && !long.some(r => mark.finale ? r.finale : r.episode === 1)) long.push(mark);
  }
  // Keep observed releases, not extrapolated weekly dates: delays and batches must stay exact.
  // New observations replace the old date for that episode if LiveChart reschedules it (not once it is out: keepAiredDates).
  const old = previous?.status?.[card.anilist];
  const observed = new Map([...(old?.airings || []), ...(old?.next ? [old.next] : []), ...(next ? [next] : [])]
    .filter(a => Number.isInteger(a.episode) && a.at > Date.now() / 1000 - 42 * 86400)
    .map(a => [a.episode, a]));
  status[card.anilist] = { titles: t, url: `https://www.livechart.me/anime/${card.id}`, next,
    airings: [...observed.values()].sort((a, b) => a.at - b.at).slice(-200), news, ...(recaps.length && { recaps }), ...(breaks.length && { broadcastBreaks: breaks }), ...(long.length && { long }), ...(notes.length && { notes }), ...(video && { video }) };
  console.log(`${t[1] || t[0]}: ${byAnilist[card.anilist].map(s => s.name + (s.extra ? ` (+${s.extra})` : '')).join(', ') || '(none)'}` +
    (offset ? ` · ${offset.service} ${offset.offset >= 0 ? '+' : ''}${Math.round(offset.offset / 60)} min${offset.lag ? `, ${offset.lag} weeks behind` : ''}` : '') +
    (next ? '' : ' · nothing scheduled') + (video ? `\n    newest on YouTube: Episode ${video.episode}` : '') + news.map(n => `\n    news: ${n.title}`).join('') + notes.map(n => `\n    note: ${n.text}`).join(''));
}

// Explicit media status is independent of a missing next-episode date. Keep the last confirmed
// status on API failure; never turn a blank schedule into FINISHED.
const statusIds = Object.keys(status);
for (let i = 0; i < statusIds.length; i += 50) {
  const ids = statusIds.slice(i, i + 50);
  for (const id of ids) if (previous?.status?.[id]?.airingStatus) status[id].airingStatus = previous.status[id].airingStatus;
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST', signal: AbortSignal.timeout(8000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id status episodes nextAiringEpisode { episode airingAt } startDate { year month day } endDate { year month day } } } }', variables: { ids: ids.map(Number) } }),
    });
    if (!res.ok) throw new Error('Status API unavailable');
    const data = await res.json();
    if (!Array.isArray(data.data?.Page?.media)) throw new Error('Status response incomplete');
    for (const m of data.data.Page.media) if (m.nextAiringEpisode) aniListNext[m.id] = m.nextAiringEpisode;
    for (const m of data.data.Page.media) if (status[m.id] && m.status) status[m.id].airingStatus = { status: m.status,
      startDate: m.startDate, endDate: m.endDate, ...(m.episodes && { episodes: m.episodes }), checked: new Date().toISOString() };
  } catch { console.log('Airing status lookup unavailable; kept previously confirmed status.'); }
}

// Keep the last genuine Japanese finale as an anchor, even when AniList no
// longer offers a next airing. The saved schedule is optional on PC refreshes.
const japanFinals = {}, japaneseAirings = {};
try {
  const saved = JSON.parse(await readFile(new URL('../airings.json', import.meta.url), 'utf8'));
  for (const [id, airingAt, episode] of saved.airings || []) {
    (japaneseAirings[id] ||= []).push({episode,airingAt});
    if (episode !== status[id]?.airingStatus?.episodes) continue;
    if (!japanFinals[id] || airingAt > japanFinals[id].airingAt)
      japanFinals[id] = {episode, airingAt};
  }
} catch { /* No snapshot: confirmed regional lags still survive. */ }

const lagged = {};
for (const [id, s] of Object.entries(status)) {
  keepAiredDates(s, previous?.status?.[id], japaneseAirings[id]);
  const confirmed = applyConfirmedReleaseLag(id, s, {
    local: regionalNext[id], japanNext: aniListNext[id], japaneseAirings: japaneseAirings[id],
    previousRelease: previous?.release?.[id], previousStatus: previous?.status?.[id]
  });
  if (confirmed) { lagged[id] = confirmed; continue; }
  const found = reconcileRegionalLag({
    status: s, previousStatus: previous?.status?.[id], previousRelease: previous?.release?.[id],
    local: regionalNext[id], reported: reportedRelease[id], japanNext: aniListNext[id], japanFinal: japanFinals[id]
  });
  if (!found) continue;
  lagged[id] = found;
  console.log(`${s.titles[1] || s.titles[0]}: ${found.service} ${found.lag} weeks behind${s.next ? ` · local episode ${s.next.episode - found.lag}` : ' · next regional date unknown'}`);
}
Object.assign(release, lagged);

// Only advertise plan tabs whose rows all matched; otherwise the page must ask AniList broadly.
const planTabGids = planTabs.map(t => String(t.gid)).filter(gid =>
  !incompletePlanGids.has(gid) && titles.some(t => t.planGid === gid));

// Status only: the streams and offsets (and their date) stay as they were
if (statusOnly) {
  if (Object.keys(status).length < Object.keys(previous?.status || {}).length / 2) {
    console.log(`\nWARNING: only ${Object.keys(status).length} shows found (last time ${Object.keys(previous.status).length}); streams-de.json was NOT updated.`);
    process.exit(1);
  }
  await writeFile(OUT, JSON.stringify({ generated: previous?.generated || null, byAnilist: previous?.byAnilist || {}, release: { ...previous?.release, ...lagged },
    pcRefresh: previous?.pcRefresh, status, planTabGids, statusUpdated: new Date().toISOString() }, null, 1) + '\n');
  console.log(`\nWrote the status of ${Object.keys(status).length} shows to streams-de.json (streams unchanged)`);
  reportUnmatched();
  process.exit(0);
}

// If LiveChart changed its layout, far fewer streams come back: keep the previous file (and
// skip the upload, which only runs after a successful build) instead of overwriting it.
const streamCount = data => Object.values(data?.byAnilist || {}).filter(s => s.length).length;
if (previous && streamCount({ byAnilist }) < streamCount(previous) / 2) {
  console.log(`\nWARNING: only ${streamCount({ byAnilist })} shows with streams (last time ${streamCount(previous)}). ` +
    'LiveChart may have changed its pages; streams-de.json was NOT updated.');
  process.exit(1);
}

const generated = new Date().toISOString();
const providerSeason = seasons().at(-1);
const providerCards = bySeason[providerSeason] || [];
const providerChecked = providerCards.filter(card => {
  const t = Date.parse(card.list.woChecked || '');
  return Number.isFinite(t) && t <= Date.now() + 5 * 60000 && Date.now() - t <= 28 * 86400000;
});
const supportedWo = new Set(WO_SERVICES.map(([, code]) => code));
const pcRefresh = {
  sheetShows: titles.length,
  matchedShows: Object.keys(byAnilist).length,
  withGermanStream: Object.values(byAnilist).filter(services => services.length).length,
  releaseTimings: Object.keys(release).length,
  upcomingSeason: {
    key: providerSeason,
    shows: providerCards.length,
    checked: providerChecked.length,
    withService: providerChecked.filter(card => supportedWo.has(String(card.list.wo || '').trim())).length,
  },
};
await writeFile(OUT, JSON.stringify({ generated, pcRefresh, byAnilist, release, status, planTabGids }, null, 1) + '\n');
console.log(`\nWrote ${Object.keys(byAnilist).length} shows to streams-de.json`);
reportUnmatched();
