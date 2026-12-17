// Season Chronicle: the one shared foundation for the group's history (chronicle.json), built from the nightly
// backup of the whole Google Sheet (backup/sheet, tools/sheet-backup.mjs). Read-only towards the sheet.
//
// Per season it keeps two different things apart:
//   plan     the group's watch plan. source 'plan': the tab with group watch times or a watch order (Guckplan /
//            Aniplan / Wochenplan …); 'grid': the weekday grid next to the list (2020/21: weekdays, no times, no
//            people); 'list': seasons that had only their list with the votes (2021 to spring 2024), so there
//            "planned" means what the votes say. timed:false when no times were recorded.
//   catalog  the season list: every new anime with its release time and everyone's votes (Herbst 2026, Liste …).
// Everything is "planned" or "voted", never "watched". Entries stay exactly as written (Ja, Vielleicht, Allein,
// Default, TRUE …); MEANINGS says what the known ones mean, anything else is shown as written.
// Left out, with the reason: drafts and copies, another group's tabs (MAG), unrelated tabs, helper tabs.
// Cases that need a person's decision go into chronicle-overrides.json (role per tab), never guessed here.
//   node tools/chronicle.mjs        writes chronicle.json
import { readFile, writeFile } from 'node:fs/promises';

const SEASON = /^(?:(?:Guckplan|Aniplan|Wochenplan|Liste)\s+)?(Winter|Frühling|Fruehling|Frühjahr|Spring|Sommer|Summer|Herbst|Fall)\s+(20\d{2})\b(.*)$/i;
const QUARTER = { winter: 0, frühling: 1, fruehling: 1, frühjahr: 1, spring: 1, sommer: 2, summer: 2, herbst: 3, fall: 3 };
const SEASON_DE = ['Winter', 'Frühling', 'Sommer', 'Herbst'], SEASON_KEY = ['winter', 'spring', 'summer', 'fall'];
const UNRELATED = /^(?:waifu|waifus|spring waifus|winter waifus|.*husbando|datasource_|ost\b|anime top 100|game zeug|pokemon|mythical island|mh rise|insanity|belly copium|ami liga|tabellenblatt)/i;
const SUPPORTING = /^(?:seasonpläne\d*|der wochenplan|nachhol\+maybe liste|rewatches etc)$/i;
const DRAFT = /^(?:kopie von|scuff)\b/i;
const OTHER_GROUP = /\bMAG\b/;
// what the entries mean; everything else stays "other" (shown as written, never guessed). Until 2022 people wrote
// free text ("YESSSSS", "Joa", "try", "nah"); the common answers are recognised, comments like "Yuigahama noises" not.
export const MEANINGS = {
  yes: 'Ja, TRUE, Yes, Jo, Joa, Jupp, Yeah, Si, Aye …',
  try: 'try, Test, „give it a try“: die erste Folge ausprobieren',
  maybe: 'Vielleicht, maybe, maybe later',
  alone: 'Allein, Alleine: schaut es für sich',
  no: 'Nein, FALSE, no, nope, nah, ne, nö, pass, out',
  default: 'Default: die Spalte wurde nicht ausgefüllt',
  if: '„Wenn Belly dabei ist“: Ja, wenn Belly es schaut (zählt, wenn Bellys Eintrag zusagt)',
  group: 'Okinawa 3: schaut es in der eigenen Runde von Rei, Terra und Quecks',
  present: 'Demons: ist dabei, macht aber etwas anderes',
  elsewhere: 'Name eines anderen Anime: schaut in dem Slot stattdessen diesen',
};
// what counts as wanting to watch a show (Vielleicht is shown in the Museum, but not counted here)
export const WATCHING = ['yes', 'alone', 'try', 'group'];
const ANSWERS = [
  ['yes', /^(?:ja+|true|x|✓|ye+s+|yeah+|yep|yup|yo|jo+|joa|jupp|jup|si|ya|aye|yay|big yes|fuck ?yea+h?|less go+)!*\.?$/],
  ['try', /^(?:try|test|testo|give it a try|try i guess|try\?|jo\. try)$/],
  ['maybe', /^(?:vielleicht|v|maybe|maybe later|evtl\.?)$/],
  ['alone', /^(?:allein|alleine)$/],
  ['no', /^(?:nein\.?|false|no+|nope|nah|ne+|nö|ney|pass|out)!*$/],
  ['default', /^default$/],
  ['if', /^wenn .+ dabei ist$/],
  ['group', /^okinawa ?3$/],
  ['present', /^demons?$/],
];
export const meaning = raw => { const v = String(raw ?? '').trim().toLowerCase(); return v ? (ANSWERS.find(([, re]) => re.test(v)) || ['other'])[0] : 'blank'; };

// one person per column: "Rei (feat Rene)" is Rei's column
export const personOf = column => String(column).replace(/\s*\(feat\.?[^)]*\)\s*$/i, '').trim();
const words = s => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
// an entry that names another show of the plan ("Clevatess", "Slime 300"): every word starts a word of its title
function namesShow(raw, show, shows) {
  const w = words(raw);
  if (!w.length || w.join('').length < 4) return false;
  return shows.some(o => o !== show && [o.title, o.alt].some(t => { const tw = words(t); return t && w.every(x => tw.some(y => y.startsWith(x))); }));
}
// each entry's meaning in its plan: the condition of "Wenn Belly dabei ist" looked up in Belly's entry for the same show
export function planMeanings(plan) {
  const who = plan.people.map(personOf);
  for (const show of plan.shows) {
    const base = (show.e || []).map(v => { const m = meaning(v); return m === 'other' && namesShow(v, show, plan.shows) ? 'elsewhere' : m; });
    show.m = base.map((m, i) => {
      if (m !== 'if') return m;
      const name = String(show.e[i]).trim().match(/^wenn (.+) dabei ist$/i)[1].toLowerCase(), j = who.findIndex(p => p.toLowerCase() === name);
      // the person in the condition wrote it themselves: they are there
      return j === i || (j >= 0 && WATCHING.includes(base[j])) ? 'yes' : 'if';
    });
  }
  plan.who = who;
  return plan;
}

const norm = s => String(s || '').trim().normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const COL = {
  title: ['animetitel', 'titel', 'anime', 'werwaseps'],
  alt: ['enganimetitel', 'animetiteljp', 'englishtitel', 'englischertitel'],
  start: ['startdatum', 'airdate', 'tagfurstart', 'startdate', 'start'],
  weekday: ['tag', 'wochentag'],
  time: ['uhrzeit', 'watchzeit', 'zeit', 'uhrzeitfurep'],
  order: ['sort', 'watchorder', 'watchfolge', 'reihenfolge'],
  slot: ['slot'],
  platform: ['wo', 'platform', 'crunchpirat', 'crunchwaka', 'crunch'],
};
const META = new Set([...Object.values(COL).flat(), 'pirat', 'waka', 'dropped', 'coverimage', 'myanimelistid', 'beschreibung', 'genres', 'studios', 'id', 'anilisturl', 'f', 'status', 'folge', 'episode']);
const ORDER_COLS = new Set(['watchorder', 'watchfolge', 'reihenfolge']);

export function csvRows(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (ch === '"') { if (quoted && next === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (ch === ',' && !quoted) { row.push(cell); cell = ''; }
    else if ((ch === '\n' || ch === '\r') && !quoted) { if (ch === '\r' && next === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows; // empty rows kept: row numbers must match the sheet's (hidden rows are counted by sheet row)
}
export const seasonOf = name => {
  const m = String(name).trim().match(SEASON); if (!m) return null;
  const q = QUARTER[m[1].toLowerCase()], year = Number(m[2]);
  return { key: SEASON_KEY[q] + '-' + year, name: SEASON_DE[q] + ' ' + year, year, quarter: q, start: `${year}-${String(q * 3 + 1).padStart(2, '0')}-01`, rest: m[3].trim() };
};
const weekdayOf = s => { const d = norm(s).slice(0, 2); return ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'].includes(d) ? d : ''; };
const timeOf = s => (String(s || '').trim().match(/^(\d{1,2})[:.](\d{2})$/) || []).slice(1).map((v, i) => i ? v : v.padStart(2, '0')).join(':');
function dateOf(raw, season) {
  const s = String(raw || '').trim();
  let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})?$/);
  if (m) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : season.year - (season.quarter === 0 && Number(m[2]) >= 10 ? 1 : 0);
    return `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : '';
}

// one tab: its header, columns, people and shows (row numbers as in the sheet, for hidden = dropped)
export function readTab(tab, text, season) {
  const rows = csvRows(text);
  const hi = rows.slice(0, 12).findIndex(r => r.some(c => COL.title.includes(norm(c))));
  if (hi < 0) return null;
  const header = rows[hi].map(c => String(c).trim()), keys = header.map(norm);
  const col = name => keys.findIndex(k => COL[name].includes(k));
  const idx = Object.fromEntries(Object.keys(COL).map(k => [k, col(k)]));
  // a title column that is the Japanese one when an English one is missing (2022: Anime Titel / Anime Titel JP)
  const hiddenCols = new Set((tab.hiddenColumns || []).map(n => n - 1)), hiddenRows = new Set(tab.hiddenRows || []);
  const people = [];
  header.forEach((h, i) => {
    const k = keys[i];
    if (!h || META.has(k) || /[:\d]/.test(h) || h.length > 30 || i <= idx.title) return;
    if (/^dropped$/i.test(h)) return;
    people.push({ name: h, col: i, hidden: hiddenCols.has(i) });
  });
  const shows = [];
  rows.slice(hi + 1).forEach((r, n) => {
    // many rows fill only the English title (Herbst 2025): then that is the title
    const title = String(r[idx.title] || '').trim() || (idx.alt >= 0 ? String(r[idx.alt] || '').trim() : '');
    // not the header again, and not the count rows at the bottom (a number, or a label like "Amount")
    if (!title || /^(anime titel|titel)$/i.test(title) || /^\d+$/.test(title) || /^(amount|anzahl|summe|total|gesamt|trailer:?)$/i.test(title)) return;
    const sheetRow = hi + 2 + n;
    const start = idx.start >= 0 ? String(r[idx.start] || '').trim() : '';
    shows.push({
      title, ...(idx.alt >= 0 && String(r[idx.alt] || '').trim() && String(r[idx.alt]).trim() !== title && { alt: String(r[idx.alt]).trim() }),
      ...(start && { start: dateOf(start, season) || start }),
      ...(idx.weekday >= 0 && weekdayOf(r[idx.weekday]) && { weekday: weekdayOf(r[idx.weekday]) }),
      ...(idx.time >= 0 && timeOf(r[idx.time]) && { time: timeOf(r[idx.time]) }),
      ...(idx.order >= 0 && String(r[idx.order] || '').trim() && { order: String(r[idx.order]).trim() }),
      ...(idx.slot >= 0 && String(r[idx.slot] || '').trim() && { slot: String(r[idx.slot]).trim() }),
      ...(idx.platform >= 0 && String(r[idx.platform] || '').trim() && { platform: String(r[idx.platform]).trim() }),
      ...(hiddenRows.has(sheetRow) && { dropped: true }),
      e: people.map(p => String(r[p.col] ?? '').trim()),
    });
  });
  const ordered = keys.some(k => ORDER_COLS.has(k));
  const grid = weekdayGrid(rows);
  const timed = shows.filter(s => s.time).length;
  return { tab: tab.name, gid: String(tab.gid), people: people.map(p => p.name), hiddenPeople: people.filter(p => p.hidden).map(p => p.name),
    shows, ordered, timedShows: timed, header: header.filter(Boolean), modern: keys.includes('slot'), ...(grid && { grid }) };
}
// 2020/21: next to the list, the week as a grid (a column per weekday, the shows watched that day below it).
// That grid is the plan of those seasons: weekdays, no times, no people.
const DAY = /^(mon|montag|mo|die|di|dienstag|chienstag|mi|mittwoch|do|donnerstag|fr|freitag|sa|samstag|so|sonntag)\b/i;
function weekdayGrid(rows) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const cols = rows[i].flatMap((c, j) => { const v = String(c).trim(); return DAY.test(v) && v.length <= 10 ? [[j, weekdayOf(v.replace(/^chienstag/i, 'di').replace(/^die\b/i, 'di'))]] : []; });
    if (cols.length < 5) continue;
    const shows = [];let empty = 0;
    for (const r of rows.slice(i + 1, i + 40)) {
      const cells = cols.map(([j, day]) => [String(r[j] ?? '').trim(), day]).filter(([v]) => v && !/^\d{1,2}\.\d{1,2}\.?(\d{2,4})?$/.test(v));
      if (!cells.length) { if (++empty >= 2 && shows.length) break; continue; }
      if (cells.some(([v]) => /^filme\b|^nachholen/i.test(v))) break;
      empty = 0;
      for (const [title, weekday] of cells) shows.push({ title, weekday });
    }
    return shows.length ? { shows } : null;
  }
  return null;
}

// sort every tab: excluded (with reason), or a season's plan / catalogue
export function classify(tabs, overrides = {}) {
  const excluded = [], bySeason = new Map();
  for (const t of tabs) {
    const o = overrides[String(t.gid)];
    const season = seasonOf(t.name);
    const reason = o?.role === 'excluded' ? o.reason || 'von Hand ausgeschlossen'
      : UNRELATED.test(t.name) ? 'kein Guckplan (Ranking, Figuren, Musik, Spiele oder Hilfsdaten)'
      : SUPPORTING.test(t.name) ? 'Hilfstabelle ohne eigene Season'
      : DRAFT.test(t.name) ? 'Entwurf oder Kopie'
      : OTHER_GROUP.test(t.name) ? 'andere Gruppe (MAG)'
      : !season ? 'keine Season im Namen'
      : !t.read ? 'keine Anime-Tabelle erkannt' : '';
    if (reason) { excluded.push({ tab: t.name, gid: String(t.gid), reason }); continue; }
    if (!bySeason.has(season.key)) bySeason.set(season.key, { season, tabs: [] });
    bySeason.get(season.key).tabs.push({ ...t, season, role: o?.role || '' });
  }
  const seasons = [];
  for (const { season, tabs: list } of bySeason.values()) {
    const prefixed = list.filter(t => /^(guckplan|aniplan|wochenplan)\b/i.test(t.name));
    for (const t of list) {
      if (t.role) continue;
      if (t.read.grid) t.role = 'grid';
      else if (/^liste\b/i.test(t.name)) t.role = 'catalog';
      // since 2025 the plan's name says so (Aniplan / Guckplan); a tab in that layout without it is the season list
      else if (t.read.modern && !prefixed.length) t.role = 'catalog';
      else if (prefixed.length) t.role = prefixed.includes(t) ? 'plan' : 'catalog';
      else if (t.read.ordered) t.role = 'plan';
      if (t.role === 'plan') t.source = 'plan';
    }
    // still open: the only tab of a season, or the one of two that is not a vote list
    const open = list.filter(t => !t.role);
    // a season with only its list (2021 to spring 2024): that list, with who wanted to watch what, is all there is
    // (with a separate vote list next to it, as in 2022/23, it is the decision after the vote: a plan without times)
    if (open.length === 1 && !list.some(t => t.role === 'plan')) { open[0].role = 'plan'; open[0].source = list.some(t => t.role === 'catalog') ? 'plan' : 'list'; }
    for (const t of list.filter(x => !x.role)) t.role = 'catalog';
    for (const t of list.filter(x => x.role === 'grid')) {
      list.push({ ...t, role: 'catalog' });
      t.role = 'plan';t.source = 'grid';t.read = { ...t.read, shows: t.read.grid.shows, people: [], hiddenPeople: [], timedShows: 0 };
    }
    const plans = list.filter(t => t.role === 'plan'), catalogs = list.filter(t => t.role === 'catalog');
    const notes = [];
    if (plans.length > 1) notes.push('mehrere Pläne: ' + plans.map(t => t.name).join(', ') + ' (in chronicle-overrides.json festlegen)');
    if (catalogs.length > 1) notes.push('mehrere Season-Listen: ' + catalogs.map(t => t.name).join(', '));
    const pack = (t, role) => { if (!t) return null; const { grid, modern, ...read } = t.read; return { ...read, tab: t.name, gid: String(t.gid), ...(role === 'plan' && { source: t.source || 'plan' }), timed: read.timedShows > 0 }; };
    const plan = pack(plans[0], 'plan'), catalog = pack(catalogs[0], 'catalog');
    if (plan?.source === 'grid') notes.push('Plan aus dem Wochenraster: Wochentage, keine Zeiten, keine Personen');
    else if (plan?.source === 'list') notes.push('kein eigener Guckplan: nur die Season-Liste mit den Stimmen, wer was schauen wollte' + (plan.timed ? '' : ' (ohne Zeiten)'));
    else if (plan && !plan.timed) notes.push('ohne Guck-Zeiten');
    if (!plan) notes.push('noch kein Guckplan (nur die Season-Liste)');
    seasons.push({ key: season.key, name: season.name, start: season.start, plan, catalog, ...(notes.length && { notes }) });
  }
  seasons.sort((a, b) => a.start.localeCompare(b.start));
  return { seasons, excluded };
}

export async function build(root = new URL('../', import.meta.url)) {
  const backup = new URL('backup/sheet/', root);
  const index = JSON.parse(await readFile(new URL('index.json', backup), 'utf8'));
  let overrides = {};
  try { overrides = JSON.parse(await readFile(new URL('chronicle-overrides.json', root), 'utf8')).tabs || {}; } catch {}
  const tabs = [];
  for (const t of index.tabs) {
    const text = await readFile(new URL(t.file, backup), 'utf8').catch(() => '');
    const season = seasonOf(t.name);
    tabs.push({ name: t.name, gid: t.gid, hidden: !!t.hidden, read: text && season ? readTab(t, text, season) : null });
  }
  const { seasons, excluded } = classify(tabs, overrides);
  for (const s of seasons) for (const part of [s.plan, s.catalog]) if (part) { delete part.ordered; delete part.timedShows; }
  for (const s of seasons) if (s.plan) planMeanings(s.plan);
  return { about: 'Season Chronicle: pro Season der Guckplan (geplant, nicht bestätigt gesehen) und die Season-Liste, getrennt. Einträge wie geschrieben (e), ihre Bedeutung im Plan daneben (m, erklärt in meanings); who = die Person je Spalte.',
    source: index.sheet, generated: new Date().toISOString(), meanings: MEANINGS, seasons, excluded };
}

// chronicle-lite.json: only what Profile and Museum read (V42/V43), a third of chronicle.json; the detail of a
// season comes from chronicle/<season>.json when it is opened
export function chronicleLite(chronicle) {
  const keep = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]));
  return {
    generated: chronicle.generated,
    seasons: chronicle.seasons.map(s => ({
      ...keep(s, ['key', 'name', 'start', 'notes']),
      ...(s.plan && { plan: { ...keep(s.plan, ['gid', 'source', 'timed', 'who', 'people', 'hiddenPeople']),
        shows: (s.plan.shows || []).map(x => keep(x, ['title', 'alt', 'weekday', 'start', 'time', 'dropped', 'm'])) } })
    }))
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const chronicle = await build(), file = new URL('../chronicle.json', import.meta.url);
  // only a real change is written (the time alone would make a new commit every night)
  const same = await readFile(file, 'utf8').then(old => { const o = JSON.parse(old); return JSON.stringify({ ...o, generated: '' }) === JSON.stringify({ ...chronicle, generated: '' }); }).catch(() => false);
  if (!same) {
    await writeFile(file, JSON.stringify(chronicle) + '\n');
    await writeFile(new URL('../chronicle-lite.json', import.meta.url), JSON.stringify(chronicleLite(chronicle)) + '\n');
  }
  console.log(same ? 'chronicle.json: unverändert' : 'chronicle.json: neu geschrieben');
  const plans = chronicle.seasons.filter(s => s.plan);
  console.log(`${chronicle.seasons.length} Seasons · ${plans.length} mit Guckplan (${plans.filter(s => !s.plan.timed).length} ohne Zeiten) · ${chronicle.seasons.filter(s => s.catalog).length} mit Season-Liste · ${chronicle.excluded.length} Tabs ausgelassen`);
  for (const s of chronicle.seasons) console.log(`  ${s.name.padEnd(14)} Plan: ${(s.plan?.tab || '–').padEnd(28)} ${String(s.plan?.shows.length ?? '').padStart(3)}${s.plan && !s.plan.timed ? ' (ohne Zeiten)' : ''}  Liste: ${s.catalog?.tab || '–'}${s.notes ? '  ⚠ ' + s.notes.join(' · ') : ''}`);
}
