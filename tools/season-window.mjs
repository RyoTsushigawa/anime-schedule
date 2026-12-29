// Which seasons the LiveChart runs look at: the current one, and the next one only in the current season's
// last month (about four weeks before its end, when the group starts planning it). Never more than two.
// The previous season's list stays in seasons.json as it was (Awards, Wrapped and the Season Club still read it),
// but is no longer asked for again.
const NAMES = ['winter', 'spring', 'summer', 'fall'];
export function seasonWindow(now = new Date()) {
  const i = Math.floor(now.getUTCMonth() / 3), year = now.getUTCFullYear();
  const current = `${NAMES[i]}-${year}`;
  const prev = i === 0 ? `fall-${year - 1}` : `${NAMES[i - 1]}-${year}`;
  const next = i === 3 ? `winter-${year + 1}` : `${NAMES[i + 1]}-${year}`;
  const nextActive = now.getUTCMonth() % 3 === 2;
  return { current, prev, next, nextActive, active: nextActive ? [current, next] : [current], kept: [prev, current, next] };
}
// From the 15th of a season's last month the next season's German services are read every week
// (tools/build-streams.mjs): due when more than half of its shows were last read `days` ago or never
// (half, so a few new or unreadable shows don't start a run every day).
export function providersDue(catalog, days, now = new Date()) {
  const w = seasonWindow(now);
  if (!w.nextActive || now.getUTCDate() < 15) return false;
  const shows = (catalog?.seasons?.[w.next] || []).filter(s => !s.short);
  const stale = shows.filter(s => !(now - Date.parse(s.woChecked || '') < days * 86400000)).length;
  return !shows.length || stale * 2 > shows.length;
}
// A show LiveChart lists only after its season has started gets the day it was first seen (`added`); the bell and the
// Plan offer it for planning. `known`: every entry of the earlier copies of seasons.json; without one of this season
// (its first read) nothing counts as new. The day stays once set.
export function markLate(season, entries, known, now = new Date()) {
  const [name, year] = season.split('-');
  const started = now.getTime() >= Date.UTC(Number(year), NAMES.indexOf(name) * 3, 1);
  const added = new Map(), seen = new Set();
  let readBefore = false;
  for (const [key, list] of known) {
    if (key === season && list.length) readBefore = true;
    for (const x of list) {
      seen.add(String(x.livechartId));
      if (key === season && x.added) added.set(String(x.livechartId), x.added);
    }
  }
  for (const x of entries) {
    const id = String(x.livechartId);
    if (added.has(id)) x.added = added.get(id);
    else if (started && readBefore && !seen.has(id)) x.added = now.toISOString().slice(0, 10);
  }
}
// The PC takes GitHub's seasons.json when that is newer (tools/publish.mjs), but only the PC reads where shows stream in
// Germany: what it read later than GitHub's copy knows goes into that copy (23 Dec 2026: a whole run's checks were lost)
export function keepProviders(remote, local) {
  const read = new Map(Object.values(local?.seasons || {}).flat().map(x => [String(x.livechartId), x]));
  for (const x of Object.values(remote.seasons || {}).flat()) {
    const mine = read.get(String(x.livechartId));
    if (Date.parse(mine?.woChecked || 0) > Date.parse(x.woChecked || 0)) { x.wo = mine.wo; x.woChecked = mine.woChecked; }
  }
  return remote;
}
