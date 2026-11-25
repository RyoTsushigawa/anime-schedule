// Sequels per season for the Season Club's Anime Draft (season-sequels.json), so the page leaves them out from the
// start instead of asking AniList from every visitor's browser. A sequel is an anime with a PREQUEL on AniList.
// Runs with the LiveChart season refresh on GitHub (.github/workflows/season-livechart-refresh.yml); the votes
// helper still checks every saved team itself.
//
//   node tools/season-sequels.mjs     reads seasons.json, writes season-sequels.json
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEASONS = fileURLToPath(new URL('../seasons.json', import.meta.url));
const OUT = fileURLToPath(new URL('../season-sequels.json', import.meta.url));
const QUERY = 'query($ids:[Int]){ Page(perPage:50){ media(id_in:$ids,type:ANIME){ id relations { edges { relationType } } } } }';
const idOf = item => Number(String(item?.cover || '').match(/\/cover\/(?:small|medium|large)\/bx?(\d+)-/)?.[1]) || 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function sequels(ids) {
  const found = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    let data = null;
    for (let attempt = 1; attempt <= 3 && !data; attempt++) {
      try {
        const res = await fetch('https://graphql.anilist.co', { method: 'POST', signal: AbortSignal.timeout(20000),
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'anime-schedule season-sequels (GitHub Actions)' },
          body: JSON.stringify({ query: QUERY, variables: { ids: batch } }) });
        if (res.ok) data = (await res.json())?.data?.Page?.media;
      } catch {}
      if (!data) await sleep(attempt * 3000);
    }
    // incomplete answer: stop rather than publish a list that misses sequels
    const missing = Array.isArray(data) ? batch.filter(id => !data.some(m => m?.id === id)) : batch;
    if (missing.length) throw new Error('AniList answered incompletely: ' + missing.join(', '));
    for (const m of data) if (m.relations?.edges?.some(e => e.relationType === 'PREQUEL')) found.push(m.id);
    await sleep(1200);
  }
  return found.sort((a, b) => a - b);
}

const seasons = JSON.parse(readFileSync(SEASONS, 'utf8')).seasons || {};
const out = { generated: new Date().toISOString(), seasons: {} };
for (const [key, list] of Object.entries(seasons)) {
  if (!/^(winter|spring|summer|fall)-\d{4}$/.test(key) || !Array.isArray(list)) continue;
  const ids = [...new Set(list.map(idOf).filter(Boolean))];
  out.seasons[key] = await sequels(ids);
  console.log(`${key}: ${out.seasons[key].length} sequels among ${ids.length} anime`);
}
writeFileSync(OUT, JSON.stringify(out) + '\n');
