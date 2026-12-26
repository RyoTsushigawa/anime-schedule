// The shows, characters and songs the Awards offer → awards/*.json, one file per season, one for the year's films and
// one for the Guckplan's shows outside AniList's lists. Before, every voter's browser asked AniList for all of it
// (about 28 requests for a year, 30 a minute are allowed), and films and characters were missing when it said no.
// The queries are the page's own (awards-core.js); a part that doesn't come whole keeps its last file.
// Runs in the Morgenlauf (morning.yml), by hand with awards-data.yml.
//   node tools/awards-data.mjs          in a season's last month and the week after it: once a week, and what is missing
//   node tools/awards-data.mjs --force  now
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { anilist } from './boerse-prices.mjs';

const path = file => fileURLToPath(new URL('../' + file, import.meta.url));
const SEASONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];

// Only while people vote: the last month of a season and the week after it, once a week. A season's file then stays as
// it is and is used on, also for the year. Null: nothing to do now. force: by hand, whatever the date.
export function partsFor(now = Date.now(), force = false) {
  const last = t => new Date(t).getUTCMonth() % 3 === 2,
    weekAgo = now - 7 * 864e5;
  if (!force && !last(now) && !last(weekAgo)) return null;
  const day = new Date(!last(now) && last(weekAgo) ? weekAgo : now), year = day.getUTCFullYear(), current = Math.floor(day.getUTCMonth() / 3);
  const weekly = force || new Date(now).getUTCDate() % 7 === 1;
  return [
    // the Herbst before the year: shows that ran on into Winter
    { name: 'FALL' + (year - 1), ask: { season: 'FALL', year: year - 1 }, fresh: false },
    ...SEASONS.slice(0, current + 1).map((season, i) => ({ name: season + year, ask: { season, year }, fresh: weekly && i === current })),
    { name: 'films' + year, ask: { from: year * 10000 + 100, to: year * 10000 + 1232 }, fresh: weekly }
  ];
}
// far fewer shows than last time: AniList answered only in part
export function checkPart(name, list, old) {
  if (!list.length || list.length < (old?.length || 0) / 2)
    throw new Error(`${name}: nur ${list.length} statt ${old?.length || 0} Anime`);
}
// one show a line, always in the same order: a morning without news changes nothing
export const pack = list => '[\n' + [...list].sort((a, b) => a.id - b.id).map(m => JSON.stringify(m)).join(',\n') + '\n]\n';

const read = name => {
  try { return JSON.parse(readFileSync(path(`awards/${name}.json`), 'utf8')); } catch { return null; }
};
async function main() {
  const parts = partsFor(Date.now(), process.argv.includes('--force'));
  if (!parts) return console.log('Awards-Daten: nur im letzten Monat einer Season und in der Woche danach.');
  if (!parts.some(p => p.fresh || !read(p.name)) && read('more')) return console.log('Awards-Daten: noch aktuell.');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const core = vm.runInNewContext(readFileSync(path('awards-core.js'), 'utf8') + '\n;({ askPart, askChars, themesFrom, themesById, THEME_SOURCES })', {
    norm: String, fetch, AbortSignal,
    // 30 requests a minute are allowed
    anilist: async (query, variables) => { await wait(1500); return anilist(query, variables); }
  });
  if (!existsSync(path('awards'))) mkdirSync(path('awards'));
  const failed = [], files = new Map(), asked = new Set();
  const load = async (name, ask, merge) => {
    const old = read(name);
    try {
      const list = await core.askPart(ask);
      if (!merge) checkPart(name, list, old);
      await core.askChars(list);
      // not listed any more (a season later), but still in the year's Guckpläne
      if (merge) list.push(...(old || []).filter(m => !list.some(x => x.id === m.id) && !merge.has(m.id)));
      files.set(name, { list, old });
      for (const m of list) asked.add(m.id);
    } catch (e) {
      failed.push(name);
      console.log(`${name}: ${e.message}${old ? ', die letzte Datei bleibt' : ''}`);
      if (old) files.set(name, { list: old, old });
    }
  };
  for (const { name, ask, fresh } of parts) {
    const old = fresh ? null : read(name);
    if (old) files.set(name, { list: old, old });
    else await load(name, ask);
  }
  const known = new Set([...files.values()].flatMap(f => f.list.map(m => m.id)));
  const streams = JSON.parse(readFileSync(path('streams-de.json'), 'utf8'));
  await load('more', { ids: Object.keys(streams.status || {}).map(Number).filter(id => !known.has(id)) }, known);

  // the songs by AniList id; where AnimeThemes doesn't answer, the ones from last time stay
  const shows = new Map([...files.values()].flatMap(f => f.list.map(m => [m.id, m])));
  for (const { old } of files.values()) for (const m of old || []) if (m.songs && shows.get(m.id)) shows.get(m.id).songs ??= m.songs;
  const ids = [...shows.keys()].filter(id => asked.has(id) || !shows.get(id).songs);
  let sources = core.THEME_SOURCES;
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    let list = null;
    for (const source of sources) try { list = await core.themesById(source, part); sources = [source]; break; } catch (e) { console.log(`Songs: ${e.message}`); }
    if (!list) { failed.push('Songs'); break; }
    const songs = new Map();
    for (const anime of list) for (const r of anime.resources?.nodes || [])
      if (r.site === 'ANILIST') songs.set(Number(r.externalId), core.themesFrom(anime));
    for (const id of part) shows.get(id).songs = songs.get(id) || [];
    await wait(1000);
  }
  for (const [name, { list }] of files) {
    // the same show in two lists: its songs went to one of the copies
    for (const m of list) m.songs = shows.get(m.id).songs;
    writeFileSync(path(`awards/${name}.json`), pack(list));
    console.log(`${name}: ${list.length} Anime, ${list.reduce((n, m) => n + m.chars.length, 0)} Figuren, ${list.filter(m => m.songs?.length).length} mit Songs`);
  }
  if (failed.length) throw new Error('nicht vollständig: ' + failed.join(', '));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
