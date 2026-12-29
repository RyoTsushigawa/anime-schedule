// Part of the weekly run: lists the Guckplan shows whose AniList English title looks off, into
// tools/last-run.log. It only reads and prints; it changes no file and never stops the run.
//   auto:  the page already shows LiveChart's cleaner spelling by itself (nothing to do)
//   check: a title that would need a word change: add it to TITLE_FIXES in common.js if you like it,
//          or its ID to TITLE_KEEP below if it is fine as it is
// Uses the same rules as the page (common.js from GitHub, since this PC's copy isn't updated), so the list matches what visitors see.
// Usage: node tools/title-check.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const TITLE_KEEP = new Set([204011, 209562]);
const COMMON = 'https://raw.githubusercontent.com/RyoTsushigawa/anime-schedule/main/common.js';
const here = path => fileURLToPath(new URL(path, import.meta.url));
try {
  const page = await fetch(COMMON, { signal: AbortSignal.timeout(20000) });
  if (!page.ok) throw new Error(`common.js: GitHub answered ${page.status}`);
  const ctx = vm.createContext({ console, AbortSignal, fetch, URL, URLSearchParams, setTimeout, navigator: { onLine: true },
    location: { href: 'https://example.invalid/', search: '', hash: '' }, localStorage: { getItem: () => null, setItem() {} },
    document: { querySelector: () => null, documentElement: { dataset: {} } } });
  vm.runInContext((await page.text()) + '\n;globalThis.titles = { TITLE_FIXES, betterTitle, titleFlaws };', ctx);
  const { TITLE_FIXES, betterTitle, titleFlaws } = ctx.titles;
  const status = JSON.parse(readFileSync(here('../streams-de.json'), 'utf8')).status || {};
  const ids = Object.keys(status).map(Number);
  const media = [];
  for (let i = 0; i < ids.length; i += 50) {
    if (i) await new Promise(r => setTimeout(r, 2000));
    const res = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: 'query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id title { english romaji } } } }', variables: { ids: ids.slice(i, i + 50) } }) });
    media.push(...(await res.json()).data.Page.media);
  }
  const lines = [];
  for (const m of media) {
    const title = m.title.english || m.title.romaji, liveChart = status[m.id]?.titles || [];
    if (TITLE_FIXES[m.id] || TITLE_KEEP.has(m.id)) continue;
    const auto = betterTitle(m.title.english, liveChart);
    if (auto) lines.push(`  auto:  ${title}  ->  ${auto}`);
    else if (titleFlaws(title) > 0) lines.push(`  check: ${m.id}  ${title}  (LiveChart: ${liveChart.join(' / ') || '-'})`);
  }
  console.log(`Title check: ${media.length} shows${lines.length ? '' : ', nothing odd'}`);
  for (const line of lines) console.log(line);
} catch (e) {
  console.log(`Title check skipped: ${e.message}`);
}
