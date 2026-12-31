// Anime-Börse: one closing price per show and day, for every season whose trading is open
// (boerse-prices.json). Shows from the Guckplan (the Sheet backup in backup/sheet/, up to Herbst 2026 without hidden rows);
// AniList's community score, members and trending; the group's own ratings and drops from every AniList
// account in wrapped-profiles.json. The close is set after the market closes (midnight German time); a run earlier
// in the day only fills in yesterday if the evening run was missed, so prices never change during trading
// hours. Running again for the same day recomputes it from the day before. Rules: boerse-core.mjs.
//   node tools/boerse-prices.mjs            update boerse-prices.json
//   node tools/boerse-prices.mjs --dry-run  only print today's closes
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './sheet-backup.mjs';
import { PRICE, tradingWindow, tradesHidden, earlyFreezeDay, berlinDay, prevDay, nextDay, groupScore, fairValue, closeParts, halted, dividendRate, isSunday } from '../boerse-core.mjs';

const root = new URL('../', import.meta.url);
const path = file => fileURLToPath(new URL(file, root));
export const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

// the season's shows: rows under the header with an anime title, not hidden (dropped from the plan), up to the
// first empty row (below it the Sheet has its counts: "Trailer Liste", the services and ",,,Amount,65")
export function seasonShows(csv, hiddenRows = []) {
  const rows = parseCsv(csv);
  const head = rows.findIndex(r => r.some(c => c.trim() === 'Anime Titel'));
  if (head < 0) return [];
  const col = name => rows[head].findIndex(c => c.trim() === name);
  const ro = col('Anime Titel'), en = col('Eng Anime Titel'), hidden = new Set(hiddenRows);
  const end = rows.findIndex((r, i) => i > head && !(r[ro] || '').trim());
  return rows.slice(head + 1, end < 0 ? undefined : end).flatMap((r, i) => {
    const romaji = (r[ro] || '').trim(), english = en >= 0 ? (r[en] || '').trim() : '';
    return romaji && !hidden.has(head + 2 + i) ? [{ romaji, english, title: english || romaji }] : [];
  }).filter((s, i, all) => all.findIndex(x => x.title === s.title) === i);
}

export async function anilist(query, variables) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }) });
    if (res.status === 429) { await new Promise(r => setTimeout(r, (Number(res.headers.get('Retry-After')) || 30) * 1000)); continue; }
    if (!res.ok) throw new Error('AniList ' + res.status);
    const body = await res.json();
    if (body.errors?.length) throw new Error('AniList: ' + body.errors[0].message);
    await new Promise(r => setTimeout(r, 800)); // gentle: ~70 requests a minute at most
    return body.data;
  }
  throw new Error('AniList: zu viele Anfragen');
}
// AniList returns at most 50 entries a page: ask for longer lists in several calls
export const inFifties = list => Array.from({ length: Math.ceil(list.length / 50) }, (_, i) => list.slice(i * 50, i * 50 + 50));
async function anilistIds(shows) {
  const ids = new Map();
  const streams = JSON.parse(await readFile(path('streams-de.json'), 'utf8'));
  const byTitle = new Map();
  for (const [id, s] of Object.entries(streams.status || {})) for (const t of s.titles || []) byTitle.set(norm(t), Number(id));
  for (const s of shows) { const id = byTitle.get(norm(s.romaji)) || byTitle.get(norm(s.english)); if (id) ids.set(s.title, id); }
  const missing = shows.filter(s => !ids.has(s.title));
  if (missing.length) {
    const catalog = JSON.parse(await readFile(path('seasons.json'), 'utf8'));
    const mal = new Map();
    for (const list of Object.values(catalog.seasons || {})) for (const s of list || []) if (s.mal) for (const t of [s.romaji, s.english]) if (t) mal.set(norm(t), Number(s.mal));
    const wanted = new Map(missing.map(s => [mal.get(norm(s.romaji)) || mal.get(norm(s.english)), s.title]).filter(([m]) => m));
    for (const mal of inFifties([...wanted.keys()])) {
      const data = await anilist('query ($mal: [Int]) { Page(perPage: 50) { media(idMal_in: $mal, type: ANIME) { id idMal } } }', { mal });
      for (const m of data.Page.media) ids.set(wanted.get(m.idMal), m.id);
    }
  }
  return ids;
}

// carry: shows that go on from the season before (a 2-cour) start at their last close there instead of the listing price
export async function updateSeason(entry, shows, today, { media, ratings, flow = {}, troddl = new Map(), freezeDay = null, carry = new Map() }) {
  const season = { days: [], shows: {}, ...entry };
  // the Sheet's "Amount" count was once read as a show ("60", "65"): such entries go
  for (const title of Object.keys(season.shows)) if (/^\d+$/.test(title)) delete season.shows[title];
  const at = season.days.indexOf(today);
  const index = at >= 0 ? at : season.days.length;
  if (at < 0) season.days.push(today);
  for (const show of shows) {
    const s = season.shows[show.title] ||= { closes: [], pops: [], droppedBy: {} };
    const listing = carry.get(show.title) ?? PRICE;
    while (s.closes.length < index) { s.closes.push(s.closes.at(-1) ?? listing); s.pops.push(s.pops.at(-1) ?? 0); }
    const m = media.get(show.title) || {};
    const list = ratings.get(show.title) || [];
    // a drop counts as new on the day it is first seen
    for (const r of list) if (r.status === 'DROPPED' && !s.droppedBy[r.user]) s.droppedBy[r.user] = today;
    const newDrops = list.filter(r => r.status === 'DROPPED' && s.droppedBy[r.user] === today);
    const g = groupScore(list);
    const prev = index ? s.closes[index - 1] : listing;
    const t = troddl.get(show.title) ?? null;
    const day = index ? closeParts({ prev, fair: fairValue({ community: m.averageScore, group: g.score, groupCount: g.count, troddl: t }),
      popNow: m.popularity || 0, popBefore: s.pops[index - 1] || 0, trending: m.trending || 0, newDrops, seed: today + ':' + show.title, flow: flow[show.title] || 0 }) : null;
    const close = day ? day.close : listing;
    // why: the last close's parts for the Börse page (only the newest day is kept)
    if (day) s.why = { day: today, ...day.parts, newDrops: newDrops.map(r => r.user) }; else delete s.why;
    s.closes[index] = close; s.pops[index] = m.popularity || 0;
    s.closes.length = s.pops.length = index + 1;
    // Freeze the 3-week perception score once freezeDay (3 weeks after season start) is reached
    const avgScore = m.averageScore ?? null;
    const currentScore = avgScore ?? s.score ?? null;
    const canFreeze = !freezeDay || today >= freezeDay;
    if (canFreeze && currentScore != null && s.earlyScore == null) {
      s.earlyScore = s.startScore = currentScore;
      s.earlyScoreDay = s.startScoreDay = today;
    }
    Object.assign(s, { id: m.id || s.id, score: currentScore, members: m.popularity ?? null, ratings: g.count, group: g.count ? Math.round(g.score) : null, troddl: t,
      drops: Object.keys(s.droppedBy).length, halted: halted(close, prev) ? nextDay(today) : undefined });
    if (!s.halted) delete s.halted;
  }
  // Sunday's close: the week's dividends, as a rate per show (the votes helper pays them to the holders)
  if (isSunday(today)) {
    const rates = Object.fromEntries(Object.entries(season.shows).map(([t, x]) => [t, dividendRate(x.group, x.ratings)]).filter(([, r]) => r > 0));
    season.dividends = [...(season.dividends || []).filter(d => d.day !== today), { day: today, rates }];
  }
  return season;
}

// The day's net shares per show from the votes helper (buying pushes the close up, selling down, at most ±5 %).
// Needs the group code (GROUP_CODE, the repository secret SEASON_GROUP_ACCESS_CODE); without it, or if the helper
// can't be reached, the close is computed without demand, as before.
async function dayFlow(season, day) {
  try {
    const config = JSON.parse(await readFile(path('config.json'), 'utf8'));
    const api = String(config.previewVotesUrl || 'https://anime-season-preview-votes.shigeruhagano.workers.dev').replace(/\/$/, '');
    const code = process.env.GROUP_CODE || '';
    const res = await fetch(`${api}/stocks/flow?season=${encodeURIComponent(season)}&day=${day}`, { headers: { Origin: 'https://ryotsushigawa.github.io', ...(code && { 'X-Group-Code': code }) } });
    if (!res.ok) throw new Error('Antwort ' + res.status);
    const flow = (await res.json()).flow || {};
    console.log(`${season} · ${day}: Nachfrage ${Object.entries(flow).map(([t, n]) => `${t} ${n > 0 ? '+' : ''}${n}`).join(' · ') || 'keine Käufe oder Verkäufe'}`);
    return flow;
  } catch (e) { console.log(`${season}: Nachfrage nicht verfügbar (${e.message}); Schlusskurs ohne Nachfrage.`); return {}; }
}

// The group's review score per show: the average of the reviews the votes helper counts (their author watched the
// show, see hasWatched), from the first review on (the Troddlrating elsewhere on the site still needs two), by
// AniList id → title. Same group code as the demand; without it the close is computed without Troddl, as before.
export function troddlRatings(reviews, byId) {
  const scores = new Map();
  for (const r of reviews || []) if (byId.has(r.mediaId) && Number.isFinite(r.score)) scores.set(byId.get(r.mediaId), [...(scores.get(byId.get(r.mediaId)) || []), r.score]);
  return new Map([...scores].map(([t, l]) => [t, Math.round(l.reduce((a, b) => a + b, 0) / l.length)]));
}
// Who watched which show on AniList, for the votes helper: 3 episodes, or finished, rewatching or dropped. Only these
// people's reviews move the price (the helper reads troddl-watched.json and hands out just those reviews).
export const WATCHED_EPISODES = 3;
export const hasWatched = r => (r.progress || 0) >= WATCHED_EPISODES || ['COMPLETED', 'REPEATING', 'DROPPED'].includes(r.status);
export function watchedUsers(ratings, ids) {
  const users = {};
  for (const [title, list] of ratings) for (const r of list) if (ids.has(title) && hasWatched(r)) (users[r.user.toLowerCase()] ||= []).push(ids.get(title));
  for (const u of Object.keys(users)) users[u] = [...new Set(users[u])].sort((a, b) => a - b);
  return users;
}
async function troddlReviews() {
  try {
    const config = JSON.parse(await readFile(path('config.json'), 'utf8'));
    const api = String(config.previewVotesUrl || 'https://anime-season-preview-votes.shigeruhagano.workers.dev').replace(/\/$/, '');
    const code = process.env.GROUP_CODE || '';
    const res = await fetch(`${api}/troddl/market`, { headers: { Origin: 'https://ryotsushigawa.github.io', ...(code && { 'X-Group-Code': code }) } });
    if (!res.ok) throw new Error('Antwort ' + res.status);
    return (await res.json()).reviews || [];
  } catch (e) { console.log(`Troddl nicht verfügbar (${e.message}); Schlusskurs ohne Troddlrating.`); return []; }
}

// Midnight belongs to the new calendar day; the close always belongs to the previous day.
export const closingDay = (now = Date.now()) => prevDay(berlinDay(now));

// Guckplan tabs are named in German or English; the Börse season is the German name ("Summer 2026" → "Sommer 2026")
const GERMAN = { spring: 'Frühling', summer: 'Sommer', fall: 'Herbst', autumn: 'Herbst', fruehling: 'Frühling', frühjahr: 'Frühling' };
const ORDER = ['Winter', 'Frühling', 'Sommer', 'Herbst'];
const seasonBefore = season => { const [n, y] = season.split(' '), i = ORDER.indexOf(n); return i < 0 ? null : i ? ORDER[i - 1] + ' ' + y : 'Herbst ' + (Number(y) - 1); };
const germanSeason = name => name.replace(/^(\S+)(?=\s+\d{4})/, w => GERMAN[w.toLowerCase()] || w[0].toUpperCase() + w.slice(1).toLowerCase());
async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const now = Date.now();
  // Publish the last completed trading day; never overwrite an already published close.
  const today = closingDay(now);
  const index = JSON.parse(await readFile(path('backup/sheet/index.json'), 'utf8'));
  const tabs = index.tabs.filter(t => /^Guckplan\s+\S+\s+\d{4}$/i.test(t.name)).map(t => ({ ...t, season: germanSeason(t.name.replace(/^Guckplan\s+/i, '')) }))
    .filter(t => tradingWindow(t.season, Date.parse(today + 'T12:00:00Z'))?.open);
  let file = { seasons: {} };
  try { file = JSON.parse(await readFile(path('boerse-prices.json'), 'utf8')); } catch {}
  const profiles = JSON.parse(await readFile(path('wrapped-profiles.json'), 'utf8'));
  const accounts = [...new Set(Object.values(profiles).flat().filter(a => a?.provider === 'anilist' && /^[\w-]{2,40}$/.test(a.name)).map(a => a.name))];
  const reviews = tabs.length ? await troddlReviews() : [];
  const watched = {};
  for (const tab of tabs) {
    const closed = file.seasons[tab.season]?.days?.includes(today);
    const shows = seasonShows(await readFile(path('backup/sheet/' + tab.file), 'utf8'), tradesHidden(tab.season) ? [] : tab.hiddenRows);
    const ids = await anilistIds(shows);
    const byId = new Map([...ids].map(([t, id]) => [id, t]));
    const media = new Map(), ratings = new Map();
    for (const some of inFifties([...byId.keys()])) {
      const data = await anilist('query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { id averageScore popularity trending } } }', { ids: some });
      for (const m of data.Page.media) media.set(byId.get(m.id), m);
      for (const user of accounts) {
        try {
          const d = await anilist('query ($user: String, $ids: [Int]) { Page(perPage: 50) { mediaList(userName: $user, mediaId_in: $ids, type: ANIME) { mediaId status progress score(format: POINT_100) media { episodes } } } }', { user, ids: some });
          for (const e of d.Page.mediaList) { const t = byId.get(e.mediaId); ratings.set(t, [...(ratings.get(t) || []), { user, status: e.status, progress: e.progress, score: e.score, episodes: e.media?.episodes }]); }
        } catch (e) { console.log(`${user}: ${e.message}`); }
      }
    }
    for (const [user, list] of Object.entries(watchedUsers(ratings, ids))) watched[user] = [...new Set([...(watched[user] || []), ...list])].sort((a, b) => a - b);
    if (closed) { console.log(`${tab.season}: ${today} already closed; prices stay during trading hours.`); continue; }
    const flow = await dayFlow(tab.season, today);
    const troddl = troddlRatings(reviews, byId);
    if (troddl.size) console.log(`${tab.season}: Troddl ${[...troddl].map(([t, r]) => `${t} ${r}`).join(' · ')}`);
    const before = file.seasons[seasonBefore(tab.season)]?.shows || {};
    const carry = new Map(Object.entries(before).filter(([, x]) => x.closes?.length).map(([t, x]) => [t, x.closes.at(-1)]));
    file.seasons[tab.season] = await updateSeason(file.seasons[tab.season], shows, today, { media, ratings, flow, troddl, freezeDay: earlyFreezeDay(tab.season), carry });
    console.log(`${tab.season} · ${today}: ` + shows.map(s => `${s.title} ${file.seasons[tab.season].shows[s.title].closes.at(-1)}`).join(' · '));
  }
  file.updated = new Date(now).toISOString();
  if (!dryRun) await save('boerse-prices.json', file);
  if (!dryRun && tabs.length) await save('troddl-watched.json', { about: 'Written by tools/boerse-prices.mjs, read by the votes helper', updated: file.updated, users: watched });
}
// A new "updated" time alone is no change: otherwise every run commits (GitHub flagged the repo for too many commits)
export const onlyTimeChanged = (old, data) => !!old && JSON.stringify({ ...old, updated: data.updated }) === JSON.stringify(data);
async function save(name, data) {
  let old; try { old = JSON.parse(await readFile(path(name), 'utf8')); } catch {}
  if (!onlyTimeChanged(old, data)) await writeFile(path(name), JSON.stringify(data) + '\n');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

