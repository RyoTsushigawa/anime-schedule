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
  writeFileSync(path('airings.json'), JSON.stringify(pack(items, ids, span)) + '\n');
  console.log(`${items.length} airings of ${ids.length} shows saved.`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
