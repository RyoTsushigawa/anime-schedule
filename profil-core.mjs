// Profiles (profil.html): the rules, without the page, so they can be tested.
// A profile belongs to a person, never to a shared Guckplan column: MaRyo is Ryo and Marvin. Shared data (the
// column's shows) is shown on both and labelled as shared; everything else (accounts, Börse, Club, Awards) is
// the person's own. Troddl stays out: its reviews are written under pen names.

export const SHARED_COLUMNS = { MaRyo: ['Ryo', 'Marvin'] };
// the accounts in "Wer ist wer" that belong to one of the people sharing a column
const ACCOUNT_PERSON = { 'anilist:ryotsushigawa': 'Ryo', 'anilist:milkyway95': 'Marvin', 'mal:ryotsushigawa': 'Ryo' };

// people from the Guckplan columns and "Wer ist wer", shared columns split into their people
export function peopleOf(columns, profiles = {}) {
  const set = new Set();
  for (const name of [...columns, ...Object.keys(profiles)]) for (const p of SHARED_COLUMNS[name] || [name]) if (p) set.add(p);
  return [...set].sort((a, b) => a.localeCompare(b, 'de'));
}
// the Guckplan column a person watches in (their own, or the shared one)
export function columnOf(person, columns = []) {
  for (const [column, people] of Object.entries(SHARED_COLUMNS)) if (people.includes(person) && columns.includes(column)) return column;
  return person;
}
export const partnersOf = person => Object.values(SHARED_COLUMNS).find(people => people.includes(person))?.filter(p => p !== person) || [];
// the person's own accounts: in a shared column only the ones that are theirs
export function accountsOf(person, profiles = {}) {
  const column = Object.entries(SHARED_COLUMNS).find(([, people]) => people.includes(person))?.[0];
  if (column) return (profiles[column] || []).filter(a => ACCOUNT_PERSON[a.provider + ':' + String(a.name).toLowerCase()] === person);
  return profiles[person] || [];
}

// episodes behind on a list: aired but not watched, for what someone is watching
export function behindOf(entries = []) {
  let behind = 0;
  for (const e of entries) {
    const m = e.media || {};
    const aired = m.status === 'FINISHED' ? m.episodes : m.nextAiringEpisode?.episode ? m.nextAiringEpisode.episode - 1 : m.episodes;
    if (Number.isFinite(aired)) behind += Math.max(0, aired - (Number(e.progress) || 0));
  }
  return behind;
}
export const moodOf = behind => behind === 0 ? 'Alles aufgeholt' : behind <= 4 ? 'Fast aufgeholt' : behind <= 12 ? 'Ein kleiner Stapel' : 'Der Stapel wächst';

// Awards: the winner per category (12/10/8 points, ties by more 12s, then 10s) and how often a person's 12 won
const POINTS = [12, 10, 8];
export function awardWinners(ballots = []) {
  const won = new Map(), cats = new Set(ballots.flatMap(b => Object.keys(b.picks || {})));
  for (const id of cats) {
    const score = new Map();
    for (const b of ballots) (Array.isArray(b.picks[id]) ? b.picks[id] : [b.picks[id]]).forEach((t, i) => {
      if (!t || i > 2) return;
      const s = score.get(t) || { p: 0, c: [0, 0, 0] };
      s.p += POINTS[i]; s.c[i]++; score.set(t, s);
    });
    const best = [...score].sort((a, b) => b[1].p - a[1].p || b[1].c[0] - a[1].c[0] || b[1].c[1] - a[1].c[1] || a[0].localeCompare(b[0], 'de'))[0];
    if (best) won.set(id, best[0]);
  }
  return won;
}
export function awardHits(ballots, person) {
  const mine = ballots?.find(b => b.person === person);
  if (!mine) return null;
  const won = awardWinners(ballots);
  return Object.entries(mine.picks || {}).filter(([id, v]) => { const top = Array.isArray(v) ? v[0] : v; return top && won.get(id) === top; }).length;
}

const DAYS = { 'Mo.': 'montags', 'Di.': 'dienstags', 'Mi.': 'mittwochs', 'Do.': 'donnerstags', 'Fr.': 'freitags', 'Sa.': 'samstags', 'So.': 'sonntags' };
// the weekday most of someone's shows air on (only when it's clearly the most)
export function favouriteDay(shows = []) {
  const count = new Map();
  for (const s of shows) if (DAYS[s.tag]) count.set(s.tag, (count.get(s.tag) || 0) + 1);
  const [first, second] = [...count].sort((a, b) => b[1] - a[1]);
  return first && first[1] >= 2 && (!second || first[1] > second[1]) ? { day: DAYS[first[0]], count: first[1] } : null;
}

// fun facts: only from real data, the most interesting first; two are shown
export function funFacts({ minutes, day, seasons, bestBoerse } = {}) {
  const facts = [];
  if (minutes > 0) { const d = minutes / 1440; facts.push(d >= 1 ? `${d.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Tage Anime laut AniList` : `${Math.round(minutes / 60)} Stunden Anime laut AniList`); }
  if (day) facts.push(`Die meisten Anime laufen ${day.day} (${day.count})`);
  if (bestBoerse && bestBoerse.profit > 0) facts.push(`Bestes Börsen-Ergebnis: +${Math.round(bestBoerse.profit).toLocaleString('de-DE')} Taler (${bestBoerse.season})`);
  if (seasons > 1) facts.push(`In ${seasons} Guckplan-Seasons dabei`);
  return facts;
}

// watch types worked out from data (the person picks their own later)
export function watchTypes({ shows = 0, day, boersePlace, draft, shared } = {}) {
  const types = [];
  if (shows >= 15) types.push('Serienjunkie'); else if (shows > 0 && shows <= 5) types.push('Wählerisch');
  if (boersePlace && boersePlace <= 3) types.push('Börsen-Profi');
  if (draft) types.push('Draft-Fan');
  if (day) types.push(day.day[0].toUpperCase() + day.day.slice(1, -1) + '-Mensch');
  if (shared) types.push('Duo-Gucker');
  return types.slice(0, 2);
}

// a calm colour per person, the same everywhere (until people choose their own)
const PALETTE = ['#e8853a', '#5aa9e6', '#7cc58a', '#c98ad8', '#e6c25a', '#e07a7a', '#5ac2b8', '#a99be6', '#d99a6c', '#8fb3d9'];
export const colourOf = (person, people) => PALETTE[Math.max(0, people.indexOf(person)) % PALETTE.length];
export const memberNo = (person, people) => String(Math.max(0, people.indexOf(person)) + 1).padStart(3, '0');

// the seasons before one, by the names the Börse and the Awards use ("Sommer 2026")
const ORDER = ['Winter', 'Frühling', 'Sommer', 'Herbst'];
export function seasonsBefore(name, count = 4) {
  const [s, y] = String(name).split(/\s+/), map = { spring: 'Frühling', summer: 'Sommer', fall: 'Herbst', fruehling: 'Frühling' };
  let i = ORDER.indexOf(map[s?.toLowerCase()] || s), year = Number(y);
  if (i < 0 || !year) return [];
  const out = [];
  while (out.length < count) { i--; if (i < 0) { i = 3; year--; } out.push(ORDER[i] + ' ' + year); }
  return out;
}
