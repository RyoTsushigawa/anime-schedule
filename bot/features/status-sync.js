// Read-only metadata for the site's daily schedule.  No token or Discord permissions needed.
// The original /montag … /sonntag commands stay the source of the basic timetable.
const SITE = 'https://ryotsushigawa.github.io/anime-schedule/';
const META_EVERY_MS = 60 * 60_000;
let nextFetch = 0;
let snapshot = { status: {}, streams: {}, names: {} };
let fetching = null;
let lastSuccess = 0;
let lastError = null;
let streamsEtag = null;
let nicksEtag = null;
const listeners = new Set();

export const onStatusMetadataChange = fn => listeners.add(fn);
export const metadata = () => snapshot;
export const metadataSyncHealth = () => ({ lastSuccess, lastError });
export async function loadStatusMetadata(force = false) {
  if (fetching) return fetching;
  if (!force && Date.now() < nextFetch) return snapshot;
  nextFetch = Date.now() + META_EVERY_MS;
  fetching = (async () => {
    const fetchOpts = etag => ({
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
      ...(etag ? { headers: { 'If-None-Match': etag } } : {})
    });
    const [streams, nicks] = await Promise.all([
      fetch(SITE + 'streams-de.json', fetchOpts(streamsEtag)),
      fetch(SITE + 'nicknames.json', fetchOpts(nicksEtag))
    ]);
    if (streams.status === 304 && nicks.status === 304) {
      lastSuccess = Date.now();
      lastError = null;
      return snapshot;
    }
    const streamsOk = streams.ok || streams.status === 304;
    const nicksOk = nicks.ok || nicks.status === 304;
    if (!streamsOk || !nicksOk) throw Error(`Website metadata HTTP ${streams.status}/${nicks.status}`);
    const [a, b] = await Promise.all([
      streams.status === 304 ? null : streams.json(),
      nicks.status === 304 ? null : nicks.json()
    ]);
    if ((a && typeof a.status !== 'object') || (a === null && streams.status !== 304)
      || (b && typeof b.names !== 'object') || (b === null && nicks.status !== 304)) {
      throw Error('Invalid metadata response');
    }
    const nextStreamsEtag = streams.headers?.get?.('etag');
    const nextNicksEtag = nicks.headers?.get?.('etag');
    if (nextStreamsEtag) streamsEtag = nextStreamsEtag;
    if (nextNicksEtag) nicksEtag = nextNicksEtag;
    const next = {
      status: a ? a.status : snapshot.status,
      streams: a ? (a.byAnilist && typeof a.byAnilist === 'object' ? a.byAnilist : {}) : snapshot.streams,
      names: b ? b.names : snapshot.names
    };
    lastSuccess = Date.now();
    lastError = null;
    if (JSON.stringify(next) !== JSON.stringify(snapshot)) {
      snapshot = next;
      for (const fn of listeners) fn();
    }
    return snapshot;
  })().catch(e => {
    lastError = e.message;
    console.error('Reading anime schedule metadata failed:', e.message);
    // Keep last good data; retry sooner after a transient outage.
    nextFetch = Date.now() + 5 * 60_000;
    return snapshot;
  }).finally(() => { fetching = null; });
  return fetching;
}

// Emotes in a site nickname ("Blue Box <:bocchi:123>" or ":bocchi:") aren't part of the name.
const norm = v => String(v || '').replace(/<a?:\w+:\d+>|:\w{2,32}:/g, '').normalize('NFKD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/[^a-z0-9]/g, '');
const localDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit'
});
const localDate = epoch => localDateFmt.format(new Date(epoch * 1000));
const shiftDate = (key, delta) => {
  const date = new Date(key + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
};
export const mondayOf = key => {
  const d = new Date(key + 'T12:00:00Z');
  return shiftDate(key, -((d.getUTCDay() + 6) % 7));
};
const clock = minutes => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const weekdayTag = key => ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'][new Date(key + 'T12:00:00Z').getUTCDay()];

function identities(show, status, names) {
  const ids = new Set([norm(show.name)]);
  for (const [id, entry] of Object.entries(status)) {
    if (!/^[0-9]+$/.test(id)) continue;
    const titles = Array.isArray(entry?.titles) ? entry.titles : [];
    const aliases = [...titles, names[id], ...titles.map(title => names['t:' + title.toLowerCase()])].filter(Boolean);
    if (!aliases.some(a => norm(a) === norm(show.name))) continue;
    ids.add(id);
    for (const a of aliases) ids.add(norm(a));
  }
  return ids;
}
function matchingMove(move, show, aliases) {
  const keys = [move?.show, move?.title].map(norm).filter(Boolean);
  return keys.some(k => aliases.has(k) || k === norm(show.name));
}
const inWeek = (epoch, monday) => {
  if (!Number.isFinite(epoch)) return false;
  const day = localDate(epoch);
  return day >= monday && day < shiftDate(monday, 7);
};

/** Apply a week's published manual skips and confirmed LiveChart breaks to the bot's
 * fixed weekday commands. Keep the weekday commands as fallback for unrecognized shows.
 * Delays are applied against their ORIGINAL slot after compaction, as on the website.
 */
export function syncedShows(shows, key, moves = [], delays = [], meta = metadata()) {
  const status = meta?.status || {}, names = meta?.names || {};
  const monday = mondayOf(key), tag = weekdayTag(key);
  const candidates = (Array.isArray(moves) ? moves : []).filter(m => !m.week || m.week === monday);
  const allShows = shows.map(s => {
    const aliases = identities(s, status, names);
    const relevantMoves = candidates.filter(m => matchingMove(m, s, aliases));
    const move = relevantMoves.find(m => m.week === monday) || relevantMoves.find(m => !m.week);
    const movedDay = move?.tag && norm(move.tag).slice(0, 2) !== tag;
    // Prefer the matching AniList ID, never identify an unknown title by guessing.
    const entry = [...aliases].filter(x => /^[0-9]+$/.test(x)).map(id => status[id]).find(Boolean);
    const recap = (entry?.recaps || []).some(r => inWeek(Number(r.at), monday));
    const notes = (entry?.notes || []).some(n => inWeek(Number(n.at), monday));
    const nextAfterWeek = Number(entry?.next?.at) && localDate(Number(entry.next.at)) >= shiftDate(monday, 7);
    const pause = recap || (notes && nextAfterWeek);
    return { ...s, skip: !!move?.skip || !!movedDay || !!pause, manual: !!move?.skip || !!movedDay, keepTime: !!move?.keepTime, pause };
  });
  // A free slot exists only when all shows sharing it are skipped/paused and none
  // reserves the time. Never collapse a slot containing a still-running show.
  const grouped = new Map();
  for (const s of allShows) {
    const group = grouped.get(s.minutes) || [];
    group.push(s);
    grouped.set(s.minutes, group);
  }
  // "Pause überspringen" switched off for this day on the site ({ show: '@pauses', day }): a break alone frees no slot
  const pausesKept = candidates.some(m => m.show === '@pauses' && m.day === key);
  const free = [...grouped]
    .filter(([, group]) => group.every(s => s.skip && !s.keepTime) && (!pausesKept || group.some(s => s.manual)))
    .map(([at]) => at);
  // a skip with "Zeiten beibehalten" frees nothing, but slots freed before it still move the later shows up (as on the site)
  return allShows.filter(s => !s.skip).map(s => {
    const earlier = free.filter(at => at < s.minutes).length * 30;
    const extra = delays.filter(d => s.minutes >= d.start).reduce((sum, d) => sum + d.minutes, 0);
    const minutes = s.minutes + extra - earlier;
    return { ...s, minutes, time: clock(minutes) };
  }).sort((a, b) => a.minutes - b.minutes);
}
