// The group's airing times for the weeks around today → airings.json, so the Plan reads them from the site
// instead of every visitor asking AniList the same thing (AniList allows 30 requests a minute). The shows are
// the Guckplan's (streams-de.json, the same list the Plan asks AniList for); the query is the Plan's own (app.js),
// so the answer has the same shape. Weeks outside the window and personal shows still come from AniList.
// Runs in the Morgenlauf (morning.yml) after the LiveChart status.
//   node tools/airings.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = file => fileURLToPath(new URL('../' + file, import.meta.url));
const DAY = 86400;
// two weeks back, four ahead: covers last, this and the next weeks in any time zone
export const window = (now = Date.now()) => ({ from: Math.floor(now / 1000) - 14 * DAY, to: Math.floor(now / 1000) + 28 * DAY });
const QUERY = readFileSync(path('app.js'), 'utf8').match(/^const QUERY = `([\s\S]*?)`;/m)[1]
  .replace('$to: Int)', '$to: Int, $ids: [Int])').replace('sort: TIME)', 'mediaId_in: $ids, sort: TIME)');

async function page(variables) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: QUERY, variables }), signal: AbortSignal.timeout(20000) });
    if (res.status === 429) { await new Promise(r => setTimeout(r, 30000)); continue; }
    if (!res.ok) throw new Error('AniList ' + res.status);
    const data = (await res.json()).data;
    if (!data?.Page) throw new Error('AniList: no answer');
    return data.Page;
  }
  throw new Error('AniList: too many requests');
}
// media once, airings as [media id, airingAt, episode]: a fraction of the size of AniList's answer
export function pack(items, ids, { from, to }, now = Date.now()) {
  const media = {};
  for (const item of items) media[item.media.id] = item.media;
  return { about: 'Airing times of the Guckplan shows from AniList (tools/airings.mjs); the Plan reads them before asking AniList', generated: now, from, to, ids,
    media, airings: items.map(item => [item.media.id, item.airingAt, item.episode]) };
}
// AniList sometimes answers without an error but (nearly) empty: the run stops and the last file stays, as in
// build-streams.mjs. The Plan uses it for 36 hours, then asks AniList itself. After three days a smaller answer counts:
// then the list really is shorter.
export function checkComplete(count, last, now = Date.now()) {
  const before = now - last?.generated < 3 * DAY * 1000 ? last.airings?.length : 0;
  if (!count || count < before / 2) throw new Error(`AniList: only ${count} airings (last time ${before}); kept the old airings.json`);
}
const readAirings = () => { try { return JSON.parse(readFileSync(path('airings.json'), 'utf8')); } catch { return null; } };
export async function main() {
  const ids = Object.keys(JSON.parse(readFileSync(path('streams-de.json'), 'utf8')).status || {}).filter(id => /^\d+$/.test(id)).map(Number).sort((a, b) => a - b);
  if (!ids.length) throw new Error('streams-de.json has no shows');
  const span = window(), items = [];
  for (let n = 1; ; n++) {
    const result = await page({ page: n, from: span.from, to: span.to, ids });
    items.push(...result.airingSchedules);
    if (!result.pageInfo.hasNextPage) break;
    await new Promise(r => setTimeout(r, 2500));
  }
  checkComplete(items.length, readAirings());
  const file = pack(items, ids, span);
  const uploads = await youtubeUploads().catch(e => (console.log('YouTube uploads:', e.message), {}));
  if (Object.keys(uploads).length) file.uploads = uploads;
  writeFileSync(path('airings.json'), JSON.stringify(file) + '\n');
  console.log(`${items.length} airings of ${ids.length} shows saved.`);
}
// "Anime hinzufügen" shows with a YouTube link (moves.json "addedShows"): the episodes the channel's or playlist's
// feed has, as uploads { title: [[episode, unix seconds]] }; the Plan uses them instead of its weekly estimate
const NOT_EPISODE = /trailer|teaser|titelsong|opening|making[- ]of|behind|interview|shorts?\b/i;
const looseText = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, ' ').trim();
export function feedUploads(feed, title) {
  const name = looseText(title), word = name.split(' ').sort((a, b) => b.length - a.length)[0] || '';
  const out = new Map();
  for (const [, entry] of String(feed || '').matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const video = looseText((/<title>([^<]*)<\/title>/.exec(entry)?.[1] || '').replace(/&amp;/g, '&'));
    const at = Date.parse(/<published>([^<]+)<\/published>/.exec(entry)?.[1]);
    const ep = Number(/(?:folge|episode|ep|teil)\s*(\d+)/.exec(video)?.[1]);
    if (!Number.isFinite(at) || !ep || NOT_EPISODE.test(video) || !(video.includes(name) || (word.length >= 6 && video.includes(word)))) continue;
    if (!out.has(ep) || out.get(ep) > at) out.set(ep, at);
  }
  return [...out].sort((a, b) => a[0] - b[0]).map(([ep, at]) => [ep, Math.floor(at / 1000)]);
}
export function feedUrl(link, page = '') {
  const playlist = /[?&]list=([\w-]+)/.exec(link)?.[1];
  if (playlist) return 'https://www.youtube.com/feeds/videos.xml?playlist_id=' + playlist;
  const channel = /\/channel\/(UC[\w-]{22})/.exec(link)?.[1] || /"(?:externalId|channelId)":"(UC[\w-]{22})"/.exec(page)?.[1];
  return channel ? 'https://www.youtube.com/feeds/videos.xml?channel_id=' + channel : null;
}
async function youtubeUploads() {
  const shows = (JSON.parse(readFileSync(path('moves.json'), 'utf8')).addedShows || []).filter(s => !s.anilist && /^https:\/\/(www\.|m\.)?youtube\.com\//.test(s.link || ''));
  const get = url => fetch(url, { signal: AbortSignal.timeout(20000) }).then(r => (r.ok ? r.text() : ''));
  const out = {};
  for (const s of shows) {
    // an @name or /c/ address: the channel's id is in its page
    const url = feedUrl(s.link) || feedUrl(s.link, await get(s.link));
    const found = url ? feedUploads(await get(url), s.title) : [];
    if (found.length) out[s.title] = found;
  }
  return out;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
