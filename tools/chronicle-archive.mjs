// Season Chronicle › the seasonal archive: one file per season (chronicle/<season>.json) with its final plan, its
// season list and how the plan changed over the season. Built every night after the sheet backup.
//   - The changes come from the backup's history in git: every night's saved version of the season's plan tab
//     (found by its gid, so a renamed tab keeps its history), compared with the one before. Recorded since the
//     backup began (12 Nov 2026); older seasons have their final plan only, and say so.
//   - The running season is updated every night (status "laufend"). Two weeks after a season ends its file is
//     frozen (status "abgeschlossen", frozen) and never written again: later renames or deletions in the sheet
//     can't change the history. Seasons over before the backup began are "abgeschlossen" but not frozen: they
//     only have their final plan and follow corrections of the Chronicle. A season file is never deleted.
// Planned, not watched: like chronicle.json, nothing here says what was actually seen.
//   node tools/chronicle-archive.mjs      (needs the git history of backup/sheet; after tools/chronicle.mjs)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { readTab, seasonOf } from './chronicle.mjs';

const ROOT = new URL('../', import.meta.url);
const DAY = 86400000, GRACE = 14 * DAY;
const norm = s => String(s || '').trim().normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const seasonEnd = start => { const d = new Date(start + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 3); return d.getTime(); };

// what changed between two versions of a plan (each: {people, hiddenPeople, shows})
export function planChanges(before, after) {
  const byTitle = list => new Map(list.map(s => [norm(s.title), s]));
  const a = byTitle(before.shows), b = byTitle(after.shows);
  const slot = s => ({ ...(s.weekday && { weekday: s.weekday }), ...(s.time && { time: s.time }), ...(s.slot && { slot: s.slot }), ...(s.order && { order: s.order }) });
  const change = { added: [], removed: [], dropped: [], returned: [], moved: [], entries: [], people: {} };
  for (const [k, s] of b) if (!a.has(k)) change.added.push(s.title);
  for (const [k, s] of a) if (!b.has(k)) change.removed.push(s.title);
  for (const [k, now] of b) {
    const old = a.get(k);
    if (!old) continue;
    if (!old.dropped && now.dropped) change.dropped.push(now.title);
    if (old.dropped && !now.dropped) change.returned.push(now.title);
    if (JSON.stringify(slot(old)) !== JSON.stringify(slot(now))) change.moved.push({ title: now.title, from: slot(old), to: slot(now) });
    after.people.forEach((person, i) => {
      const j = before.people.indexOf(person);
      if (j < 0) return;
      const from = old.e?.[j] ?? '', to = now.e?.[i] ?? '';
      if (from !== to) change.entries.push({ title: now.title, person, from, to });
    });
  }
  const added = after.people.filter(p => !before.people.includes(p)), removed = before.people.filter(p => !after.people.includes(p));
  const hidden = after.hiddenPeople.filter(p => !before.hiddenPeople.includes(p)), shown = before.hiddenPeople.filter(p => !after.hiddenPeople.includes(p) && after.people.includes(p));
  change.people = { ...(added.length && { added }), ...(removed.length && { removed }), ...(hidden.length && { hidden }), ...(shown.length && { shown }) };
  for (const key of Object.keys(change)) if (key !== 'people' && !change[key].length) delete change[key];
  if (!Object.keys(change.people).length) delete change.people;
  return Object.keys(change).length ? change : null;
}

// every saved version of one tab (by gid) in the backup's git history, oldest first, each only when it differs
export function planVersions(gid, season, git = gitReader()) {
  const versions = [];
  for (const { sha, at } of git.commits()) {
    let index;
    try { index = JSON.parse(git.show(sha, 'backup/sheet/index.json')); } catch { continue; }
    const tab = index.tabs?.find(t => String(t.gid) === String(gid));
    if (!tab) continue;
    let text;
    try { text = git.show(sha, 'backup/sheet/' + tab.file); } catch { continue; }
    const read = readTab(tab, text, season);
    if (!read) continue;
    const version = { at, tab: tab.name, people: read.people, hiddenPeople: read.hiddenPeople, shows: read.shows };
    const last = versions.at(-1);
    if (last && JSON.stringify({ ...last, at: 0, tab: 0 }) === JSON.stringify({ ...version, at: 0, tab: 0 })) continue;
    versions.push(version);
  }
  return versions;
}
function gitReader(cwd = ROOT.pathname) {
  const run = args => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  return {
    commits: () => run(['log', '--reverse', '--format=%H %cI', '--', 'backup/sheet']).trim().split('\n').filter(Boolean).map(l => { const [sha, at] = l.split(' '); return { sha, at }; }),
    show: (sha, path) => run(['show', `${sha}:${path}`]),
  };
}

export function seasonArchive(season, versions, now = Date.now(), existing = null) {
  if (existing?.frozen) return existing; // frozen: never written again
  const end = seasonEnd(season.start), closed = now > end + GRACE;
  // the season's own time: a few weeks before it starts (the plan is made then) to two weeks after it ends
  const from = Date.parse(season.start) - 42 * DAY, to = end + GRACE;
  const inSeason = versions.filter(v => { const t = Date.parse(v.at); return t >= from && t <= to; });
  const changes = [];
  for (let i = 1; i < inSeason.length; i++) {
    const c = planChanges(inSeason[i - 1], inSeason[i]);
    if (c) changes.push({ at: inSeason[i].at, ...c });
  }
  const since = versions[0]?.at || null;
  // frozen for good: a finished season whose running time was recorded. Seasons that were over before the backup
  // began only have their final plan; they stay correctable from the Chronicle (and are never deleted).
  const frozen = closed && !!since && Date.parse(since) <= end;
  return {
    key: season.key, name: season.name, start: season.start, end: new Date(end).toISOString().slice(0, 10),
    status: closed ? 'abgeschlossen' : 'laufend', ...(frozen && { frozen: true, frozenAt: new Date(now).toISOString() }),
    plan: season.plan, catalog: season.catalog,
    history: { recordedSince: since, versions: inSeason.length,
      note: !since || Date.parse(since) > from ? 'Änderungen werden erst seit Beginn der nächtlichen Sicherung erfasst' + (since ? ' (' + since.slice(0, 10) + ')' : '') + '; davor ist nur der letzte Stand bekannt.' : '' },
    changes,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const chronicle = JSON.parse(await readFile(new URL('chronicle.json', ROOT), 'utf8'));
  await mkdir(new URL('chronicle/', ROOT), { recursive: true });
  const git = gitReader();
  let written = 0, frozen = 0;
  for (const s of chronicle.seasons) {
    if (!s.plan && !s.catalog) continue;
    const file = new URL(`chronicle/${s.key}.json`, ROOT);
    const existing = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
    if (existing?.frozen) { frozen++; continue; }
    const season = { ...s, ...seasonOf(s.plan?.tab || s.catalog.tab), key: s.key, name: s.name, start: s.start };
    const versions = s.plan ? planVersions(s.plan.gid, season, git) : [];
    const archive = seasonArchive(s, versions, Date.now(), existing);
    // only a real change is written
    if (existing && JSON.stringify({ ...existing, frozenAt: 0 }) === JSON.stringify({ ...archive, frozenAt: 0 })) continue;
    await writeFile(file, JSON.stringify(archive, null, 1) + '\n');written++;
  }
  console.log(`chronicle/: ${written} Season-Dateien geschrieben, ${frozen} abgeschlossen (unverändert)`);
}
