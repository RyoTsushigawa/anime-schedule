// Dress rehearsal for a season change: the real page with the saved data of this repository (sheet backup, moves.json,
// airings.json, streams-de.json) and the clock set forward, week by week. Prints what the plan, the Daily Post and the
// bot would say on each day, and names what looks wrong. Nothing is sent or saved.
//   npm ci --prefix tests                                   once
//   node tools/season-rehearsal.mjs                         the week of the newest plan's start and the two after it
//   node tools/season-rehearsal.mjs 2026-12-30 2027-01-04   these days (09:05 German time)
// airings.json reaches about four weeks ahead, so run it in the last days before the change.
import { readFileSync } from 'node:fs';
import { openPage } from '../tests/harness.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const sheet = name => { try { return read(`backup/sheet/${name}.csv`); } catch { return ''; } };
const DAY = 86400000;
const tabs = JSON.parse(read('tabs.json')), saved = JSON.parse(read('airings.json'));
const airings = saved.airings.map(([id, airingAt, episode]) => ({ airingAt, episode, media: saved.media[id] }));
const csv = Object.fromEntries(tabs.flatMap(t => [[t.gid, sheet(t.name)], [t.catalogGid, sheet(t.name.replace('Guckplan ', ''))]]));
const start = Math.max(...tabs.map(t => t.start));
// 09:05 in Germany (the harness runs in that time zone)
const morning = at => new Date(new Date(at).setHours(9, 5, 0, 0)).getTime();
const dates = process.argv.slice(2).length ? process.argv.slice(2).map(d => morning(d + 'T12:00:00')) : [start, start + 7 * DAY, start + 14 * DAY].map(morning);

const problems = [], known = new Map();
for (const now of dates.sort((a, b) => a - b)) {
  const page = await openPage({ now, airings, tabsFile: tabs.map(t => [t.name, t.gid, t.catalogGid, t.start]), sheets: { tabs: tabs.map(t => [t.name, t.gid]), csv },
    movesFile: JSON.parse(read('moves.json')), streams: JSON.parse(read('streams-de.json')) });
  await page.settle(900);
  const week = JSON.parse(page.run(`(() => { const out = { tab: document.getElementById('tabName').textContent, days: {} };
    for (let i = 0; i < 7; i++) { const d = new Date(lastWeekRender[1]); d.setDate(d.getDate() + i); const day = discordDay(isoDay(d));
      if (day) out.days[isoDay(d)] = { text: discordMessage(day), shows: day.groups.flat().map(r => ({ id: r.m?.id, name: r.show?.english || r.show?.romaji, hour: new Date(r.watchAt).getHours() })), off: day.skipped.map(r => r.m?.id) }; }
    return JSON.stringify(out); })()`));
  page.close();
  const label = new Date(now).toLocaleDateString('de-DE');
  console.log(`\n### Stand ${label}: ${week.tab}`);
  const days = Object.entries(week.days), shows = days.flatMap(([, d]) => d.shows);
  if (days.length < 7) problems.push(`${label}: nur ${days.length} von 7 Tagen gezeichnet`);
  for (const [iso, d] of days) console.log(`\n${iso}\n${d.text.replace(/\n+/g, '\n')}`);
  for (const s of shows) if (shows.filter(x => x.name === s.name).length > 1 && !problems.some(p => p.includes(s.name))) problems.push(`${label}: ${s.name} steht mehrmals in der Woche`);
  // a show seen in an earlier week that airs in this one must be somewhere: planned, skipped or paused
  const from = Date.parse(days[0]?.[0] + 'T00:00:00') / 1000, here = new Set([...shows.map(s => s.id), ...days.flatMap(([, d]) => d.off)]);
  for (const [id, name] of known) if (!here.has(id) && airings.some(a => a.media.id === id && a.airingAt >= from && a.airingAt < from + 6 * DAY / 1000)) problems.push(`${label}: ${name} hat eine neue Folge, fehlt aber im Plan`);
  for (const s of shows) if (s.id) known.set(s.id, s.name);
  const early = shows.filter(s => s.hour >= 6 && s.hour < 17);
  if (early.length) problems.push(`${label}: ${early.length} von ${shows.length} Serien stehen vor 17:00, also wohl noch mit der Sendezeit statt einer Uhrzeit am Abend`);
}
console.log('\n### Auffällig\n' + (problems.length ? problems.map(p => '- ' + p).join('\n') : 'nichts'));
