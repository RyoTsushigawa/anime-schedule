// Trailer playlists: for every season list in the Google Sheet ("Winter 2027", "Frühling 2027", …) that
// hasn't started yet, an unlisted YouTube playlist "Trailer Winter 2027" with one trailer per NEW show, in the
// list's order. Sequels (AniList lists a prequel, or "Season 2" etc. in the title) and shows already in the
// previous season's list get none. Runs daily on GitHub (.github/workflows/trailers.yml); the Season Preview links
// the playlist and the Season Preview page (season-preview.html) shows the trailers (season-trailers.json).
//
//   node tools/trailers.mjs             pick trailers for new shows, then bring the playlist in line
//   node tools/trailers.mjs --dry-run   only print the picks (still uses search quota, writes nothing)
//   node tools/trailers.mjs --refresh   also search again now for teasers, missing trailers and trailers without subtitles
//
// Secrets (GitHub): YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN (docs/SETUP.md, "Trailer-Playlist").
// Without them the run says so and stops without an error.
//
// Picking: AniList's trailer plus a YouTube search per show. Full trailers ("Trailer", "Main Trailer", "PV 2")
// beat teasers; 1–4 minutes; official channels; German/English subtitle tracks; blocked in Germany or not
// embeddable = out. A show is searched once; its pick is kept in trailers.json.
// A wrong pick: trailer-picks.json {"Winter 2027": {"<title as in the list>": "<YouTube video ID>"}} ("" = no trailer,
// "auto" = a new show although it looks like a sequel: its trailer is picked automatically,
// {"channel": "Team ONIBE"} = like "auto", and videos from that channel are searched for and preferred).
//
// Quota: YouTube allows 10,000 units a day; a search costs 100, a playlist change 50. The run stops before the
// limit and the next day's run carries on.
import { readFile, writeFile } from 'node:fs/promises';
import vm from 'node:vm';
import { tabsFromHtml } from './sheet-backup.mjs';
import { subtitleEvidence, verifiedLanguages, subtitleBonus } from './trailer-subtitles.mjs';

const dry = process.argv.includes('--dry-run');
// --refresh: search again now for every teaser, missing trailer and trailer without subtitles (not only weekly)
const refresh = process.argv.includes('--refresh');
const onlySeason = (() => { const i = process.argv.indexOf('--season'); return i > 0 ? process.argv[i + 1] : ''; })();
const BUDGET = Number(process.env.TRAILER_BUDGET || 9000);
const STATE = 'trailers.json', PICKS = 'trailer-picks.json';
const DAY = 86400000;
const log = (...a) => console.log(...a);

// the site's own sheet code (CSV, columns, title matching)
const ctx = { location: { search: '' }, fetch, URLSearchParams, console, setTimeout };
vm.createContext(ctx);
vm.runInContext(await readFile(new URL('../common.js', import.meta.url), 'utf8') + '\n;Object.assign(globalThis, { SHEET, SEASON_MONTH, parseCsv, sheetFromRows, norm });', ctx);
const { SHEET, SEASON_MONTH, parseCsv, sheetFromRows, norm } = ctx;

const readJson = async (file, fallback) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; } };
const state = await readJson(STATE, { seasons: {} });
state.seasons ||= {};
const fixed = await readJson(PICKS, {});

// ---- season lists in the sheet that haven't started yet (or started less than three weeks ago)
let allLists = [];
async function seasonLists() {
  const html = await (await fetch(SHEET + '/htmlview')).text();
  allLists = tabsFromHtml(html)
    .map(t => ({ ...t, m: t.name.match(/^(Winter|Frühling|Sommer|Herbst)\s+(\d{4})$/i) }))
    .filter(t => t.m)
    .map(({ name, gid, m }) => ({ name, gid, start: new Date(Number(m[2]), SEASON_MONTH[m[1].toLowerCase()], 1).getTime() }));
  return allLists.filter(t => t.start + 21 * DAY > Date.now() && (!onlySeason || t.name.toLowerCase() === onlySeason.toLowerCase()));
}
const SEASON_KEY = { winter: 'winter', frühling: 'spring', sommer: 'summer', herbst: 'fall' };
const seasonId = name => { const m = name.match(/^(Winter|Frühling|Sommer|Herbst)\s+(\d{4})$/i); return m ? `${SEASON_KEY[m[1].toLowerCase()]}-${m[2]}` : null; };
// the list three months earlier ("Herbst 2026" for "Winter 2027"), if it is in the sheet
const previousList = tab => allLists.find(t => { const d = new Date(tab.start); d.setMonth(d.getMonth() - 3); return t.start === d.getTime(); });
const SEQUEL_TITLE = /\b(?:season\s*[2-9]\d*|[2-9]\d*(?:st|nd|rd|th)\s+season|part\s*[2-9]|cour\s*[2-9]|s[2-9]|ii|iii|iv|final season|arc|hen)\b|\(sequel\)|編/i; // a named arc ("… Arc", "-hen") continues a show
// a trailer whose own title names a later season gives a sequel away even when AniList and the list don't
const SEQUEL_VIDEO = /\b(?:season\s*[2-9]\d*|[2-9]\d*(?:nd|rd|th)\s+season|cour\s*[2-9]|part\s*[2-9]|final season)\b|第[2-9二三四五]期|[2-9]期/i;
async function listShows(gid) {
  const res = await fetch(`${SHEET}/export?format=csv&gid=${gid}`);
  if (!res.ok) throw new Error('Google Sheet answered ' + res.status);
  return sheetFromRows(parseCsv(await res.text())).shows.filter(s => !s.hidden).map(s => ({ romaji: s.romaji, english: s.english, start: s.start }));
}

// ---- YouTube
let units = 0;
class Quota extends Error {}
// YouTube's separate daily limit for searches (about 100): picking stops, the playlist can still be changed
class SearchQuota extends Quota {}
let searchBlocked = '';
let access = '';
async function login() {
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    client_id: process.env.YOUTUBE_CLIENT_ID, client_secret: process.env.YOUTUBE_CLIENT_SECRET,
    refresh_token: process.env.YOUTUBE_REFRESH_TOKEN, grant_type: 'refresh_token' }) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`Google login failed (${res.status} ${json.error || ''} ${json.error_description || ''}). Is the consent screen "In production"? Otherwise the key expires after 7 days.`);
  access = json.access_token;
}
async function yt(path, params, cost, method = 'GET', body = null, apiKey = '') {
  if (units + cost > BUDGET) throw new Quota('own budget reached');
  units += cost;
  const url = `https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, ...(apiKey && { key: apiKey }) })}`;
  const res = await fetch(url, { method, headers: { ...(!apiKey && { Authorization: `Bearer ${access}` }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) });
  if (res.status === 204) return {};
  const json = await res.json().catch(() => ({}));
  if ((res.status === 403 || res.status === 429) && /quota/i.test(JSON.stringify(json.error || '')))
    throw /search quer/i.test(JSON.stringify(json.error || '')) ? new SearchQuota('YouTube search limit for today reached') : new Quota('YouTube quota for today used up');
  if (!res.ok) throw new Error(`YouTube ${method} ${path}: ${res.status} ${json.error?.message || ''}`);
  return json;
}

// ---- AniList: titles and the listed trailer
async function anilist(show, start) {
  const d = new Date(start), season = ['WINTER', 'SPRING', 'SUMMER', 'FALL'][Math.floor(d.getMonth() / 3)];
  const q = `query ($s: String, $season: MediaSeason, $year: Int) { a: Page(perPage: 1) { media(search: $s, type: ANIME, season: $season, seasonYear: $year, sort: SEARCH_MATCH) { ...f } }
    b: Page(perPage: 1) { media(search: $s, type: ANIME, status_in: [NOT_YET_RELEASED, RELEASING], sort: SEARCH_MATCH) { ...f } } }
    fragment f on Media { id title { romaji english native } synonyms trailer { id site } relations { edges { relationType } } }`;
  for (let tries = 0; tries < 3; tries++) {
    const res = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: q, variables: { s: show.romaji || show.english, season, year: d.getFullYear() } }) });
    if (res.status === 429) { await new Promise(r => setTimeout(r, 30000)); continue; }
    const json = await res.json().catch(() => ({}));
    return json.data?.a?.media?.[0] || json.data?.b?.media?.[0] || null;
  }
  return null;
}

// ---- picking
const OFFICIAL = /crunchyroll|aniplex|toho ?animation|muse ?asia|muse ?communication|ani-?one|kadokawa|pony ?canyon|avex|bandai ?namco|netflix|hidive|mappa|sentai|funimation|tms|king ?amuse|lantis|nbcuniversal|warner|shueisha|kodansha|square ?enix|bilibili|ufotable|toei|sunrise|cloverworks|a-1|frontier ?works|mbs|shopro|dmm|abc ?animation|公式|株式会社/i;
// channels that only collect or re-upload trailers: no official bonus, even with "Official" in the name
const COLLECTOR = /anime officials? trailer|animevibe|anime ?mojo|anime ?tenkai|geek realm|anime overview|tr anime|miracustream|anime update|a-ronin|anime web|ign\b/i;
// first choice: official English-language channels (the group picks trailers from Crunchyroll, Netflix & co.)
const ENGLISH_OFFICIAL = /^(crunchyroll|netflix( anime)?|hidive|aniplex usa|muse asia|ani-one asia|ani-one|medialink|toho animation|sentai|funimation|gkids|viz)$/i;
// an official channel: a known name, or a Japanese studio/publisher channel (Japanese name, "公式", "チャンネル", "Inc", "Channel")
const official = name => !COLLECTOR.test(name) && (OFFICIAL.test(name) || ENGLISH_OFFICIAL.test(name.trim()) || /[\u3040-\u30ff\u4e00-\u9fff]|\binc\b|channel/i.test(name));
const tokens = s => new Set(String(s || '').normalize('NFKD').toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 1 && !/^(the|no|wa|ga|wo|to|ni|de|of|a|an|season|part|cour|2nd|3rd|\d+th)$/.test(t)));
function matches(titles, text) {
  const have = tokens(text);
  return titles.filter(Boolean).some(t => { const want = [...tokens(t)]; return want.length && want.filter(w => have.has(w)).length / want.length >= 0.6; });
}
const seconds = iso => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || []; return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0); };
function score(v, titles, fromAniList, start, channelPref) {
  const t = v.snippet.title, len = seconds(v.contentDetails.duration);
  const preferred = channelPref && norm(v.snippet.channelTitle).includes(norm(channelPref));
  // from a preferred channel one distinctive word of the title is enough ("Hasunosora")
  const loose = preferred && titles.filter(Boolean).some(x => [...tokens(x)].filter(w => w.length >= 6 && !/^(school|season|anime)$/.test(w)).some(w => norm(t).includes(w)));  // norm drops spaces: "Hasu No Sora" = "hasunosora"
  if (!fromAniList && !loose && !matches(titles, t)) return -99;
  // the show's own name is no hint: "Love Live! Hasunosora …" is no live stream or concert (U: its trailer was
  // thrown out for the "Live" in its name)
  const own = titles.filter(Boolean).join(' '), plain = t
    .replace(/love ?live[!！]?\s*(sunshine|superstar|nijigasaki|hasunosora)?/gi, ' ').replace(/ラブライブ[!！]?/g, ' ')
    .replace(/\blive\b/gi, w => /\blive\b/i.test(own) ? ' ' : w);
  if (/\b(op|ed|opening|ending|creditless|non-?credit|reaction|review|episode|ep\.? ?\d|clip|amv|music video|mv|cm|commercial|preview|予告|ncop|nced|live|stream|interview)\b/i.test(plain) && !/trailer|pv/i.test(t)) return -50;
  let s = 0;
  if (/main (trailer|pv)|official trailer|本pv|メインpv/i.test(t)) s += 5;
  else if (/trailer|\bpv\b|pv ?\d/i.test(t)) s += 3;
  if (/teaser|ティザー|特報|announcement|first look/i.test(t)) s -= 3;
  if (/pv ?[2-9]|trailer ?[2-9]|第[2-9]弾/i.test(t)) s += 1;
  if (len >= 60 && len <= 240) s += 2; else if (len < 40) s -= 4; else if (len > 360) s -= 6;
  const ch = v.snippet.channelTitle || '';
  if (ENGLISH_OFFICIAL.test(ch.trim())) s += 6; else if (official(ch)) s += 3; else s -= 3;
  if (preferred) s += 8;
  // a film or concert of the franchise is not this show's trailer (unless the show itself is a film)
  if (/\bmovie\b|\bfilm\b|劇場版|concert|ライブ|\blive\b(?! action)/i.test(plain) && !titles.some(x => /movie|film|劇場版/i.test(x || ''))) return -50;
  // subtitles in another language than German or English
  if (/vostfr|legendado|sub(titulado)? español|sub ita|\bfr\b|crunchyroll (fr|br|es|de dub)|latino/i.test(t + ' ' + v.snippet.channelTitle)) s -= 5;
  if (fromAniList) s += 2;
  if (v.contentDetails.caption === 'true') s += 2;
  if (SUBS_TITLE.test(t)) s += 2;
  if (/english sub|eng ?sub|english subtitles/i.test(t)) s += 2;
  if (/german|deutsch/i.test(t + ' ' + v.snippet.channelTitle) && !/dub/i.test(t)) s += 1;
  if (/\bdub\b|吹替/i.test(t)) s -= 1;
  // a trailer for this season is new: much older videos are usually from an earlier season
  const age = start - Date.parse(v.snippet.publishedAt || 0);
  if (age > 400 * DAY) s -= 5; else if (age < 270 * DAY) s += 1;
  return s;
}
const playable = v => v && v.status?.embeddable !== false && v.status?.privacyStatus === 'public'
  && !(v.contentDetails?.regionRestriction?.blocked || []).includes('DE')
  && !(v.contentDetails?.regionRestriction?.allowed && !v.contentDetails.regionRestriction.allowed.includes('DE'));

// Channel origin and generic CC flags are not language verification.
const SUBS_TITLE = /eng(lish)?[ .-]?sub|english subtitles?|\bsubbed\b|\bsub(titles)?\b.*\b(en|eng|english|de|deutsch|german)\b|untertitel|\[eng?\]/i;
const hasSubs = s => verifiedLanguages(s.subtitleEvidence).length > 0;
async function videos(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50)
    out.push(...(await yt('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(',') }, 1)).items || []);
  return out;
}
// Read each selected video's caption list once per run; public API key is optional.
const captionCache = new Map();
let captionsBlocked = false;
async function inspectSubtitles(v, previous) {
  if (!captionCache.has(v.id) && !captionsBlocked && units + 50 <= BUDGET - 500) {
    try {
      const params = { part: 'snippet', videoId: v.id };
      let result;
      if (process.env.YOUTUBE_API_KEY) {
        try { result = await yt('captions', params, 50, 'GET', null, process.env.YOUTUBE_API_KEY); }
        catch (e) { if (e instanceof Quota) throw e; result = await yt('captions', params, 50); }
      } else result = await yt('captions', params, 50);
      captionCache.set(v.id, Array.isArray(result.items) ? result.items : null);
    } catch (e) {
      if (e instanceof Quota) captionsBlocked = true;
      if (/insufficient authentication scopes|insufficientPermissions/i.test(e.message)) captionsBlocked = true;
      log(`  (caption list unavailable for ${v.id}: ${e.message})`);
      captionCache.set(v.id, null);
    }
  }
  const evidence = subtitleEvidence(v, captionCache.get(v.id), previous);
  // A transient failure must never erase a recent successful result for the same video.
  if (evidence.status === 'unavailable' && previous?.videoId === v.id && previous.status === 'checked') return previous;
  return evidence;
}
function withEvidence(v, evidence) {
  return { video: v.id, videoTitle: v.snippet.title, seconds: seconds(v.contentDetails.duration),
    channel: v.snippet.channelTitle, caption: v.contentDetails.caption === 'true',
    subs: verifiedLanguages(evidence), subtitleEvidence: evidence };
}
async function pick(show, start) {
  const al = await anilist(show, start);
  // only PREQUEL, not PARENT: a spin-off (Mera × Death of Monster Strike) is a new show
  if (!show.notSequel && (al?.relations?.edges?.some(e => e.relationType === 'PREQUEL') || SEQUEL_TITLE.test(`${show.romaji} ${show.english}`)))
    return { anilist: al?.id || null, video: null, skip: 'sequel', searched: new Date().toISOString() };
  const titles = [show.romaji, show.english, al?.title?.romaji, al?.title?.english, ...(al?.synonyms || [])];
  const alTrailer = al?.trailer?.site === 'youtube' ? al.trailer.id : '';
  const name = al?.title?.english || show.english || al?.title?.romaji || show.romaji;
  // AniList's own trailer is enough when it is clearly a full official trailer with subtitles: no search needed
  // (a video lookup costs 1 unit and doesn't count toward the daily search limit)
  if (alTrailer && !show.channelPref) {
    const [v] = (await videos([alTrailer])).filter(playable);
    const t = v?.snippet.title || '';
    if (v && !show.notSequel && SEQUEL_VIDEO.test(t)) return { anilist: al?.id || null, video: null, skip: 'sequel', videoTitle: t, searched: new Date().toISOString() };
    if (v && score(v, titles, true, start) >= 9 && !/teaser|ティザー|特報|announcement/i.test(t)) {
      const evidence = await inspectSubtitles(v, show.subtitleEvidence);
      if (verifiedLanguages(evidence).length)
        return { anilist: al?.id || null, skip: null, ...withEvidence(v, evidence), via: 'anilist', searched: new Date().toISOString() };
    }
  }
  const found = await yt('search', { part: 'snippet', type: 'video', maxResults: 10, q: `${name} ${show.channelPref || 'anime'} trailer`, relevanceLanguage: 'en' }, 100);
  const ids = [...new Set([alTrailer, ...(found.items || []).map(i => i.id.videoId)].filter(Boolean))];
  const all = await videos(ids);
  const ranked = all.filter(playable).map(v => ({ v, s: score(v, titles, v.id === alTrailer, start, show.channelPref) })).filter(x => x.s > -10).sort((a, b) => b.s - a.s);
  // Check close candidates, with a bounded cost; the final selection is always inspected.
  const topScore = ranked[0]?.s;
  for (const x of ranked.slice(0, 3)) if (x.s >= topScore - 7) {
    x.evidence = await inspectSubtitles(x.v, show.subtitleEvidence);
    x.s += subtitleBonus(x.evidence);
  }
  ranked.sort((a, b) => b.s - a.s);
  const best = ranked[0];
  if (!best && show.channelPref) for (const v of all) log(`    candidate: ${v.snippet.title} · ${v.snippet.channelTitle} (${score(v, titles, v.id === alTrailer, start, show.channelPref)})`);
  if (best && !show.notSequel && SEQUEL_VIDEO.test(best.v.snippet.title))
    return { anilist: al?.id || null, video: null, skip: 'sequel', videoTitle: best.v.snippet.title, searched: new Date().toISOString() };
  return { anilist: al?.id || null, skip: null,
    ...(best ? withEvidence(best.v, best.evidence || await inspectSubtitles(best.v, show.subtitleEvidence))
      : { video: null, videoTitle: '', channel: '', caption: false, subs: [], subtitleEvidence: null }),
    searched: new Date().toISOString() };
}

// ---- the playlist, in the list's order
async function playlistItems(id) {
  const items = [];
  let page = '';
  do {
    const res = await yt('playlistItems', { part: 'snippet', playlistId: id, maxResults: 50, ...(page && { pageToken: page }) }, 1);
    items.push(...(res.items || []).map(i => ({ item: i.id, video: i.snippet.resourceId.videoId })));
    page = res.nextPageToken || '';
  } while (page);
  return items;
}
async function sync(name, season) {
  let have = null;
  if (season.playlist) {
    // a playlist made moments ago can still be "not found" for a while; one deleted on YouTube stays so
    for (let i = 0; i < 3 && !have; i++) {
      try { have = await playlistItems(season.playlist); }
      catch (e) { if (!/cannot be found|playlistNotFound|404/.test(e.message)) throw e; log(`  Playlist not found yet (${i + 1}/3)`); await new Promise(r => setTimeout(r, 20000)); }
    }
    // never make a new one by itself (that could add a playlist every day): to start over, delete the
    // season's "playlist" and "url" in trailers.json
    if (!have) throw new Error(`Playlist ${season.playlist} not found on YouTube. If it was deleted, remove "playlist" and "url" for ${name} in trailers.json.`);
  }
  if (!season.playlist) {
    const made = await yt('playlists', { part: 'snippet,status' }, 50, 'POST', {
      snippet: { title: `Trailer ${name}`, description: `Trailer zur Liste „${name}“, in der Reihenfolge der Liste. Wird automatisch aktualisiert.` },
      status: { privacyStatus: 'unlisted' } });
    season.playlist = made.id;
    season.url = `https://www.youtube.com/playlist?list=${made.id}`;
    log(`Playlist made: ${season.url}`);
    have = [];
  }
  const want = [...new Set(season.shows.map(s => s.video).filter(Boolean))];
  // gone from the list (or another pick): out
  for (const x of have.filter(x => !want.includes(x.video) || have.findIndex(y => y.video === x.video) !== have.indexOf(x))) {
    await yt('playlistItems', { id: x.item }, 50, 'DELETE');
    have = have.filter(y => y !== x);
  }
  // then place every wanted video at its position
  for (const [pos, video] of want.entries()) {
    const at = have.findIndex(x => x.video === video);
    if (at === pos) continue;
    if (at < 0) {
      const added = await yt('playlistItems', { part: 'snippet' }, 50, 'POST', { snippet: { playlistId: season.playlist, position: pos, resourceId: { kind: 'youtube#video', videoId: video } } });
      have.splice(pos, 0, { item: added.id, video });
    } else {
      const [x] = have.splice(at, 1);
      await yt('playlistItems', { part: 'snippet' }, 50, 'PUT', { id: x.item, snippet: { playlistId: season.playlist, position: pos, resourceId: { kind: 'youtube#video', videoId: video } } });
      have.splice(pos, 0, x);
    }
  }
  season.synced = new Date().toISOString();
}

// ---- run
const lists = await seasonLists();
if (!lists.length) { log('No season list that is still ahead; nothing to do.'); process.exit(0); }
if (!process.env.YOUTUBE_REFRESH_TOKEN || !process.env.YOUTUBE_CLIENT_ID || !process.env.YOUTUBE_CLIENT_SECRET) {
  log(`Lists ahead: ${lists.map(t => t.name).join(', ')}. The YouTube secrets are not set yet (docs/SETUP.md, "Trailer-Playlist"); nothing done.`);
  process.exit(0);
}
await login();
let stopped = '', failure = null;
const save = async () => {
  if (dry) return;
  // seasons gone from the sheet's "ahead" lists are dropped four months after their last update
  for (const name of Object.keys(state.seasons)) if (!lists.some(t => t.name === name) && Date.now() - Date.parse(state.seasons[name].synced || 0) > 120 * DAY) delete state.seasons[name];
  // U52: the trailer length, for picks saved before it was kept (one video lookup per 50, 1 unit each)
  const noLength = Object.values(state.seasons).flatMap(x => x.shows).filter(s => s.video && !s.skip && !s.seconds);
  if (noLength.length) try {
    const lengths = new Map((await videos([...new Set(noLength.map(s => s.video))])).map(v => [v.id, seconds(v.contentDetails.duration)]));
    for (const s of noLength) if (lengths.get(s.video)) s.seconds = lengths.get(s.video);
  } catch (e) { log(`  (trailer lengths not read: ${e.message})`); }
  state.updated = new Date().toISOString();
  await writeFile(STATE, JSON.stringify(state, null, 1) + '\n');
  // the Season Preview page's file: one automatic trailer per new show, sequels marked
  const page = await readJson('season-trailers.json', {});
  page.seasons ||= {};
  for (const [name, season] of Object.entries(state.seasons)) {
    const id = seasonId(name);
    if (!id) continue;
    const trailers = {};
    for (const s of season.shows) {
      const key = String(s.romaji || '').trim().toLocaleLowerCase();
      if (!key || s.skip === 'carryover') continue;
      if (s.skip === 'sequel') trailers[key] = { sequelStatus: 'sequel' };
      else if (s.video) trailers[key] = { auto: true, type: 'full_trailer', sequelStatus: 'not_sequel', youtubeId: s.video, title: s.videoTitle || '', ...(s.seconds && { seconds: s.seconds }),
        ...(s.subtitleEvidence?.videoId === s.video && { subtitleEvidence: s.subtitleEvidence }),
        ...(s.subtitleEvidence?.videoId === s.video && (s.subs?.includes('de') ? { subtitles: 'de' } : s.subs?.includes('en') ? { subtitles: 'en' } : {})) };
      else if (s.searched || s.fixed) trailers[key] = { sequelStatus: 'not_sequel', youtubeStatus: 'not_found' };
    }
    page.seasons[id] = { title: name, ...(season.playlist && { youtubePlaylistId: season.playlist }), trailers };
  }
  for (const id of Object.keys(page.seasons)) if (!Object.keys(state.seasons).some(n => seasonId(n) === id)) delete page.seasons[id];
  page.description = 'Written by tools/trailers.mjs: one automatic trailer per new show of each season list ahead; sequels marked. A wrong pick goes into trailer-picks.json.';
  await writeFile('season-trailers.json', JSON.stringify(page, null, 1) + '\n');
};
try { for (const tab of lists) {
  const season = state.seasons[tab.name] ||= { gid: tab.gid, shows: [] };
  const known = new Map(season.shows.map(s => [norm(s.romaji || s.english), s]));
  const own = Object.fromEntries(Object.entries(fixed[tab.name] || {}).map(([k, v]) => [norm(k), v]));
  season.gid = tab.gid;
  season.shows = (await listShows(tab.gid)).map(s => ({ ...known.get(norm(s.romaji || s.english)), ...s }));
  const prev = previousList(tab);
  const before = prev ? new Set((await listShows(prev.gid)).flatMap(s => [s.romaji, s.english]).filter(Boolean).map(norm)) : null;
  for (const s of season.shows) {
    // also a show that started more than a month before the season (Startdatum, DD.MM.YYYY): it runs on from an earlier season
    const d = String(s.start || '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/), started = d ? new Date(+d[3], d[2] - 1, +d[1]).getTime() : NaN;
    delete s.start;
    if ((before && [s.romaji, s.english].filter(Boolean).some(t => before.has(norm(t)))) || started < tab.start - 30 * DAY) Object.assign(s, { video: null, skip: 'carryover' });
    else if (s.skip === 'carryover') { delete s.skip; delete s.searched; }
  }
  log(`${tab.name}: ${season.shows.length} shows in the list${prev ? `, ${season.shows.filter(s => s.skip === 'carryover').length} running on (in ${prev.name} or started over a month earlier)` : ' (no previous list to compare)'}.`);
  try {
    for (const s of season.shows) {
      const key = norm(s.romaji || s.english);
      const auto = own[key] === 'auto' || (own[key] && typeof own[key] === 'object');
      const channel = typeof own[key]?.channel === 'string' ? own[key].channel : undefined;
      if (auto) {
        // counted as new by hand: forget an earlier "sequel" (or another preferred channel) and pick normally
        if (!s.notSequel || s.channelPref !== channel) { delete s.skip; delete s.searched; delete s.fixed; s.notSequel = true; s.channelPref = channel; }
      } else if (s.notSequel) { delete s.notSequel; delete s.channelPref; delete s.searched; }
      if (key in own && !auto) {
        if (s.video !== own[key] || !s.fixed) { delete s.subs; delete s.seconds; delete s.subtitleEvidence; s.videoTitle = own[key] ? 'by hand' : ''; s.channel = ''; }
        Object.assign(s, { video: own[key] || null, fixed: true, skip: null });
        if (s.video && (!s.subtitleEvidence || Date.now() - Date.parse(s.subtitleEvidence.checkedAt) > 7 * DAY || s.subtitleEvidence.status !== 'checked')) {
          const [v] = await videos([s.video]);
          if (v) Object.assign(s, withEvidence(v, await inspectSubtitles(v, s.subtitleEvidence)));
        }
        continue;
      }
      if (s.fixed) { delete s.fixed; delete s.searched; }
      // picked from a re-upload channel before official channels ranked first: search once more
      if (s.video && !s.fixed && !s.channelPref && s.searched && !s.officialCheck && !official(s.channel || '')) { delete s.searched; s.officialCheck = true; }
      if (s.video && !s.skip && (s.subtitleEvidence?.videoId !== s.video || s.subtitleEvidence.status !== 'checked' || Date.now() - Date.parse(s.subtitleEvidence.checkedAt) > 7 * DAY)) {
        const [v] = await videos([s.video]);
        if (v) Object.assign(s, withEvidence(v, await inspectSubtitles(v, s.subtitleEvidence)));
      }
      // a teaser or nothing yet: look again once a week until the season starts (main trailers come later)
      // and the same for trailers without English or German subtitles, so a subtitled version can replace them
      if (s.video && !s.fixed && !s.channelPref && s.searched && !s.subsCheck && s.subtitleEvidence?.status === 'checked' && !hasSubs(s)) { delete s.searched; s.subsCheck = true; }
      const again = s.searched && s.skip !== 'sequel' && !s.fixed && (refresh || (Date.now() - Date.parse(s.searched) > 7 * DAY && Date.now() < tab.start))
        && (!s.video || /teaser|ティザー|特報|super ?teaser|announcement/i.test(s.videoTitle || '') || !hasSubs(s));
      if (!s.fixed && !s.notSequel && s.video && (SEQUEL_VIDEO.test(s.videoTitle || '') || SEQUEL_TITLE.test(`${s.romaji} ${s.english}`))) { Object.assign(s, { video: null, skip: 'sequel' }); log(`  ${s.english || s.romaji}: title or trailer names a later season or an arc, counted as a sequel now`); continue; }
      if ((s.searched && !again) || s.skip === 'carryover' || searchBlocked) continue;
      try {
        const next = await pick(s, tab.start);
        // a re-search that finds nothing keeps the trailer the show already has, so it stays represented
        Object.assign(s, !next.video && !next.skip && s.video ? { searched: next.searched } : next);
      }
      catch (e) { if (!(e instanceof SearchQuota)) throw e; searchBlocked = e.message; log(`  ${e.message}; the remaining shows follow tomorrow.`); continue; }
      log(`  ${s.english || s.romaji}: ${s.skip === 'sequel' ? 'sequel, no trailer' : s.video ? `${s.videoTitle} · ${s.channel}${s.subs?.length ? ' · subs ' + s.subs.join('/') : ''}` : 'no trailer found'}`);
    }
    if (!dry) await sync(tab.name, season);
  } catch (e) {
    if (!(e instanceof Quota)) throw e;
    stopped = e.message;
    break;
  }
} } catch (e) { failure = e; }
// whatever was picked or changed so far is kept, also when something failed
await save();
log(`YouTube units used: ${units}.${stopped || searchBlocked ? ` Stopped: ${stopped || searchBlocked}; the next run carries on.` : ''}`);
if (failure) throw failure;
