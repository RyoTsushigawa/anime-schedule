// The Hub's compact history index (hub-archive.json: Zeitmaschine, An diesem Tag, Wochenradar), from the Season
// Chronicle (chronicle.json, tools/chronicle.mjs), so the Hub, the Museum and Wrapped read the history the same way.
// Only each season's plan (never the season list, another group's tab or a draft); dropped shows left out.
// "people" are who wanted to watch it: the entries the Chronicle reads as Ja, Allein, try, Okinawa 3 or a fulfilled
// "Wenn Belly dabei ist" (not Vielleicht), active columns only, one name per column ("Rei (feat Rene)" is Rei). For seasons that only
// had their list with the votes (source 'list', 2021 to spring 2024) only shows someone said Ja / Allein / try to count.
// Never infers attendance from an unmarked cell, or exact dates from an undated weekday grid.
//   node tools/hub-archive.mjs        (after tools/chronicle.mjs)
import { readFile, writeFile } from 'node:fs/promises';
import { WATCHING } from './chronicle.mjs';

const DAY = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };
const QUARTER = { winter: 0, spring: 1, summer: 2, fall: 3 };

export function hubArchive(chronicle) {
  const seasons = [];
  for (const s of chronicle.seasons) {
    const plan = s.plan;
    if (!plan) continue;
    const [season, year] = s.key.split('-');
    const active = plan.people.map(p => !plan.hiddenPeople.includes(p));
    const shows = plan.shows.filter(x => !x.dropped).map(x => {
      const people = [...new Set((x.m || []).flatMap((m, i) => active[i] && WATCHING.includes(m) ? [plan.who[i]] : []))];
      return { title: x.title, english: x.alt || '', start: /^\d{4}-\d{2}-\d{2}$/.test(x.start || '') ? x.start : null,
        weekday: x.weekday ? DAY[x.weekday] : null, time: x.time || null, people };
    }).filter(x => plan.source !== 'list' || x.people.length);
    if (!shows.length) continue;
    seasons.push({ name: s.name, year: Number(year), quarter: QUARTER[season], gid: plan.gid, source: plan.source, timed: plan.timed, shows, grid: null });
  }
  return { source: 'chronicle.json', generatedAt: chronicle.generated, seasons };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const chronicle = JSON.parse(await readFile(new URL('../chronicle.json', import.meta.url), 'utf8'));
  const archive = hubArchive(chronicle), file = new URL('../hub-archive.json', import.meta.url);
  const same = await readFile(file, 'utf8').then(old => JSON.stringify({ ...JSON.parse(old), generatedAt: '' }) === JSON.stringify({ ...archive, generatedAt: '' })).catch(() => false);
  if (!same) await writeFile(file, JSON.stringify(archive) + '\n');
  console.log(`hub-archive.json: ${archive.seasons.length} Seasons, ${archive.seasons.reduce((n, s) => n + s.shows.length, 0)} Anime${same ? ' (unverändert)' : ''}`);
}
