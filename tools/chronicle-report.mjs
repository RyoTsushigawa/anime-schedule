// A short, readable report on the Season Chronicle (chronicle/README.md, shown by GitHub when the folder opens):
// what each season's plan is built from, what was left out and why, entries nobody could read, and the state of
// the seasonal archive. Replaces the old tab-by-tab archive audit; built every night after the archive.
//   node tools/chronicle-report.mjs      (after tools/chronicle.mjs and tools/chronicle-archive.mjs)
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { meaning } from './chronicle.mjs';

const SOURCE = { plan: 'Guckplan', list: 'Season-Liste mit Stimmen', grid: 'Wochenraster' };
const date = iso => iso ? new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Berlin' }) : '–';
const cell = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function report(chronicle, archives = []) {
  const seasons = chronicle.seasons, plans = seasons.filter(s => s.plan);
  const byKey = new Map(archives.map(a => [a.key, a]));
  const unread = new Map();
  for (const s of plans) for (const show of s.plan.shows) for (const v of show.e || []) {
    if (meaning(v) !== 'other') continue;
    const key = String(v).trim(), seen = unread.get(key) || { n: 0, seasons: new Set() };
    seen.n++; seen.seasons.add(s.name); unread.set(key, seen);
  }
  const count = src => plans.filter(s => s.plan.source === src).length;
  const lines = [
    '# Season Chronicle · Bericht',
    '',
    `Stand ${date(chronicle.generated)} · automatisch erzeugt aus \`chronicle.json\` und \`chronicle/\` (tools/chronicle-report.mjs). Geplant, nicht bestätigt gesehen.`,
    '',
    `**${seasons.length} Seasons** (${seasons[0]?.name} bis ${seasons.at(-1)?.name}) · **${plans.length} mit Plan**: ${count('plan')} Guckpläne, ${count('list')} nur Season-Liste mit Stimmen, ${count('grid')} Wochenraster · ${plans.filter(s => !s.plan.timed).length} ohne Zeiten · ${chronicle.excluded.length} Tabs bewusst ausgelassen.`,
    '',
    '## Seasons',
    '',
    '| Season | Plan aus | Anime | Gedroppt | Personen | Archiv | Hinweis |',
    '|---|---|---:|---:|---|---|---|',
  ];
  for (const s of [...seasons].reverse()) {
    const p = s.plan, a = byKey.get(s.key);
    const archive = !a ? '–' : a.status === 'laufend' ? `laufend, ${a.changes.length} Änderungen` : a.frozen ? `abgeschlossen, ${a.changes.length} Änderungen` : 'abgeschlossen (nur letzter Stand)';
    const people = p ? p.people.filter(x => !p.hiddenPeople.includes(x)) : [];
    lines.push(`| ${s.name} | ${p ? `${SOURCE[p.source]}: ${cell(p.tab)}` : '–'} | ${p ? p.shows.length : '–'} | ${p ? p.shows.filter(x => x.dropped).length || '' : ''} | ${p ? (people.length ? people.length + (p.hiddenPeople.length ? ` (+${p.hiddenPeople.length} inaktiv)` : '') : 'keine') : '–'} | ${archive} | ${cell((s.notes || []).join('; '))} |`);
  }
  lines.push('', '## Ausgelassen', '', 'Tabs, die nicht zur Chronik gehören. Wenn einer falsch eingeordnet ist: in `chronicle-overrides.json` festlegen.', '');
  const reasons = new Map();
  for (const x of chronicle.excluded) reasons.set(x.reason, [...(reasons.get(x.reason) || []), x.tab]);
  for (const [reason, tabs] of [...reasons].sort((a, b) => b[1].length - a[1].length)) lines.push(`- **${reason}** (${tabs.length}): ${tabs.join(', ')}`);
  lines.push('', '## Nicht gedeutete Einträge', '');
  if (!unread.size) lines.push('Keine: jeder Eintrag hat eine Bedeutung.');
  else {
    lines.push('Bleiben wie geschrieben erhalten, zählen aber weder als Zusage noch als Absage. Häufige gehören in die Bedeutungen (tools/chronicle.mjs).', '');
    const top = [...unread].sort((a, b) => b[1].n - a[1].n);
    for (const [v, x] of top.slice(0, 12)) lines.push(`- „${cell(v)}“ ×${x.n} (${[...x.seasons].join(', ')})`);
    if (top.length > 12) lines.push(`- und ${top.length - 12} weitere, je selten`);
  }
  const recorded = archives.map(a => a.history?.recordedSince).filter(Boolean).sort()[0];
  lines.push('', '## Archiv', '', `Eine Datei pro Season in diesem Ordner. Änderungen am Plan werden seit ${date(recorded)} jede Nacht erfasst; zwei Wochen nach Season-Ende wird die Datei eingefroren. ${archives.filter(a => a.frozen).length} eingefroren, ${archives.filter(a => a.status === 'laufend').length} laufend.`, '');
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = new URL('../', import.meta.url), dir = new URL('chronicle/', root);
  const chronicle = JSON.parse(await readFile(new URL('chronicle.json', root), 'utf8'));
  const archives = [];
  for (const f of (await readdir(dir).catch(() => [])).filter(f => f.endsWith('.json'))) archives.push(JSON.parse(await readFile(new URL(f, dir), 'utf8')));
  const text = report(chronicle, archives) + '\n', file = new URL('README.md', dir);
  // only a real change is written (the date line alone is no change)
  const old = await readFile(file, 'utf8').catch(() => '');
  const body = t => t.split('\n').slice(3).join('\n');
  if (body(old) !== body(text)) await writeFile(file, text);
  console.log(`chronicle/README.md${body(old) === body(text) ? ' (unverändert)' : ' geschrieben'}`);
}
