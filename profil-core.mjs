// Profiles (profil.html): the rules, without the page, so they can be tested.
// A profile belongs to a person, never to a shared Guckplan column: MaRyo is Ryo and Marvin. Shared data (the
// column's shows) is shown on both and labelled as shared; everything else (accounts, Börse, Club, Awards) is
// the person's own. Troddl stays out: its reviews are written under pen names.

export const SHARED_COLUMNS = { MaRyo: ['Ryo', 'Marvin'] };
// the four who started it all (before the Season Chronicle's first season with names)
export const OG = ['Ryo', 'Marvin', 'Marius', 'Belly'];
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

// ── Career: what a person did over all seasons of the Season Chronicle (chronicle.json) ──
// Planned, not confirmed watched: "Ja" in a column counts. A shared column counts for each of its people; a
// column like "Rei (feat Rene)" counts for Rei.
const personOfColumn = name => String(name || '').replace(/\s*\(feat\.?[^)]*\)\s*$/i, '').trim();
export function careerOf(chronicle) {
  const out = {};
  for (const season of chronicle?.seasons || []) {
    const plan = season.plan;
    if (!plan?.shows) continue;
    plan.people.forEach((column, i) => {
      const people = SHARED_COLUMNS[column] || [personOfColumn(column)];
      let counted = false;
      for (const show of plan.shows) {
        const m = show.m?.[i];
        if (!m || m === 'default' || m === 'blank') continue;
        counted = true;
        for (const p of people) {
          const c = out[p] ||= { seasons: new Set(), yes: 0, no: 0, maybe: 0, try: 0, alone: 0, late: 0, weekend: 0, elsewhere: 0, answers: 0 };
          c.answers++;
          if (m === 'elsewhere') c.elsewhere++;
          if (m === 'no') c.no++; else if (m === 'maybe') c.maybe++; else if (m === 'try') c.try++;
          if (m === 'yes' || m === 'alone' || m === 'if' || m === 'group') {
            c.yes++;
            if (m === 'alone') c.alone++;
            const h = parseInt(show.time, 10);
            if (h >= 22 || h < 4) c.late++;
            if (/^(sa|so)$/.test(show.weekday)) c.weekend++;
          }
        }
      }
      if (counted) for (const p of people) out[p].seasons.add(season.key);
    });
  }
  for (const c of Object.values(out)) c.seasons = c.seasons.size;
  return out;
}

// ── Guck-Typen: worked out from data, every type at most once in the group, two per person ──
// Each type grows in three stages by an absolute amount (more shows, more seasons …), so it develops over time;
// who gets it is decided relative to the group (the person it fits most clearly).
// value: how strongly it fits (compared across people); level: the amount the stages count; unit: what is counted.
const share = (a, b) => b > 0 ? a / b : null;
const genre = (stats, ...names) => stats ? names.reduce((n, g) => n + (stats.genres?.[g] || 0), 0) : null;
const genreType = (id, names, stages, ...genres) => ({ id, stages: names, at: stages, unit: 'Anime aus ' + genres.join('/') + ' auf AniList',
  value: (c, a) => a?.count ? share(genre(a, ...genres), a.count) : null, level: (c, a) => genre(a, ...genres) });
export const TYPES = [
  { id: 'junkie', stages: ['Binge Watcher', 'Marathon Runner', 'Anime Machine'], at: [100, 250, 500], unit: '„Ja“ im Guckplan',
    value: c => c?.seasons ? c.yes / c.seasons : null, level: c => c?.yes },
  { id: 'veteran', stages: ['Regular', 'Seasoned', 'Veteran'], at: [3, 10, 18], unit: 'Guckplan-Seasons', value: c => c?.seasons, level: c => c?.seasons },
  { id: 'owl', stages: ['Night Owl', 'Midnight Oil', 'Creature of the Night'], at: [5, 20, 45], unit: 'Anime ab 22 Uhr', value: c => share(c?.late, c?.yes), level: c => c?.late },
  { id: 'weekend', stages: ['Weekend Watcher', 'Weekend Binger', 'Sunday Legend'], at: [20, 80, 160], unit: 'Anime am Wochenende', value: c => share(c?.weekend, c?.yes), level: c => c?.weekend },
  { id: 'solo', stages: ['Solo Queue', 'Solo Player', 'Lone Wolf'], at: [5, 20, 50], unit: 'Anime „Allein“', value: c => share(c?.alone, c?.yes), level: c => c?.alone },
  { id: 'open', stages: ['Open Mind', 'Yes Machine', 'Omnivore'], at: [0.4, 0.55, 0.7], unit: 'Anteil „Ja“', percent: true,
    value: c => share(c?.yes, c?.answers), level: c => share(c?.yes, c?.answers) },
  { id: 'picky', stages: ['Selective', 'Connoisseur', 'Gatekeeper'], at: [40, 200, 450], unit: '„Nein“ im Guckplan', value: c => share(c?.no, c?.answers), level: c => c?.no },
  { id: 'maybe', stages: ['Undecided', 'Gut Feeling', 'Schrödinger\'s Viewer'], at: [10, 40, 80], unit: '„Vielleicht“', value: c => share(c?.maybe, c?.answers), level: c => c?.maybe },
  { id: 'tester', stages: ['Taste Tester', 'Pilot Hunter', 'Episode One Sommelier'], at: [5, 15, 30], unit: 'Anime zum Ausprobieren', value: c => share(c?.try, c?.answers), level: c => c?.try },
  { id: 'hopper', stages: ['Slot Swapper', 'Channel Hopper', 'Multiverse Traveller'], at: [3, 10, 18], unit: 'Slots mit anderem Anime', value: c => share(c?.elsewhere, c?.answers), level: c => c?.elsewhere },
  genreType('romance', ['Romcom Heart', 'Shipping Captain', 'Heartbreaker'], [100, 250, 450], 'Romance'),
  genreType('action', ['Shōnen Soul', 'Fighting Spirit', 'Power-Up Legend'], [150, 400, 700], 'Action'),
  genreType('fantasy', ['Isekai Traveller', 'World Walker', 'Dimension Breaker'], [150, 300, 500], 'Fantasy'),
  genreType('comedy', ['Gag Reel', 'Comic Relief', 'Comedy Legend'], [150, 400, 750], 'Comedy'),
  genreType('cozy', ['Cozy Vibes', 'Tea Time', 'Slice-of-Life Sage'], [100, 250, 500], 'Slice of Life'),
  genreType('mystery', ['Sleuth', 'Plot Twist Hunter', 'Master Detective'], [60, 180, 320], 'Mystery', 'Thriller'),
  genreType('scifi', ['Space Cadet', 'Mecha Pilot', 'Galaxy Admiral'], [80, 200, 400], 'Sci-Fi', 'Mecha'),
  genreType('drama', ['Tissue Box', 'Feels Collector', 'Tearjerker Survivor'], [150, 400, 750], 'Drama', 'Psychological'),
  genreType('sports', ['Bench Warmer', 'Starting Lineup', 'Team Captain'], [30, 80, 150], 'Sports'),
  genreType('spooky', ['Ghost Seer', 'Yōkai Whisperer', 'Exorcist'], [80, 200, 400], 'Supernatural', 'Horror'),
  genreType('music', ['Earworm Collector', 'Idol Fan', 'Center Stage'], [30, 60, 100], 'Music'),
  { id: 'critic', stages: ['Sharp Eye', 'Tough Crowd', 'Ruthless Jury'], at: [300, 800, 1500], unit: 'bewertete Anime auf AniList (Schnitt unter der Gruppe)',
    value: (c, a) => a?.meanScore ? 100 - a.meanScore : null, level: (c, a) => a?.count },
  { id: 'fan', stages: ['Easy to Please', 'Good Vibes Only', 'Ray of Sunshine'], at: [300, 800, 1500], unit: 'bewertete Anime auf AniList (Schnitt über der Gruppe)',
    value: (c, a) => a?.meanScore || null, level: (c, a) => a?.count },
  { id: 'hours', stages: ['Heavy Watcher', 'Hour Eater', 'Time Traveller'], at: [100, 300, 600], unit: 'Tage Anime laut AniList',
    value: (c, a) => a?.minutes ? a.minutes / 1440 : null, level: (c, a) => a?.minutes ? Math.round(a.minutes / 1440) : null },
  { id: 'boerse', stages: ['Small Investor', 'Market Shark', 'Stonks Legend'], at: [50, 300, 1000], unit: 'Taler Gewinn in der Börse',
    value: (c, a, b) => b?.profit ?? null, level: (c, a, b) => b?.profit > 0 ? Math.round(b.profit) : 0 },
];
// the stage (1–3) of a type for an amount; below the first step it still counts as stage 1 (the type fits already)
export function stageOf(type, level) {
  const n = Number(level) || 0;
  const stage = Math.max(1, type.at.filter(x => n >= x).length);
  const next = type.at[stage];
  return { stage, name: type.stages[stage - 1], next: next != null ? { name: type.stages[stage], need: next - n } : null };
}
// a stable pseudo-random order for ties, so no one wins them just by the alphabet
const tie = s => [...s].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
// data: { person: { career, anilist, boerse } } → { person: [{ id, name, stage, next, level, unit, percent }] }
// Round one gives everyone their clearest type, round two the second: the strongest fit (the person's place in
// the group for that type, 1 = the most of all) goes first, and each type goes to one person only.
export function assignTypes(data, perPerson = 2) {
  const people = Object.keys(data), ranks = [];
  for (const type of TYPES) {
    const values = people.map(p => [p, type.value(data[p].career, data[p].anilist, data[p].boerse)]).filter(([, v]) => v != null && Number.isFinite(v));
    if (values.length < 2) continue;
    values.forEach(([p, v]) => {
      const below = values.filter(([, w]) => w < v).length, same = values.filter(([, w]) => w === v).length - 1;
      ranks.push({ person: p, type, fit: (below + same / 2) / (values.length - 1), key: tie(p + ':' + type.id) });
    });
  }
  ranks.sort((a, b) => b.fit - a.fit || a.key - b.key);
  const out = Object.fromEntries(people.map(p => [p, []])), used = new Set();
  for (let round = 1; round <= perPerson; round++) {
    for (const r of ranks) {
      if (used.has(r.type.id) || out[r.person].length >= round) continue;
      used.add(r.type.id);
      const d = data[r.person], level = r.type.level(d.career, d.anilist, d.boerse);
      out[r.person].push({ id: r.type.id, ...stageOf(r.type, level), level, unit: r.type.unit, percent: !!r.type.percent });
    }
  }
  return out;
}

// ── Titles: picked by the person; most of them are earned first ──
// need(m): whether it is unlocked; hint: what it takes. m = { seasons, yes, late, minutes, genres, boerseTop, boerseBest, awardHits }
// English: it sounds more epic and needs no he/she forms. The first ones are free for everyone.
export const TITLES = [
  { id: 'main', name: 'Main Character' },
  { id: 'nakama', name: 'Nakama' },
  { id: 'abspann', name: 'End Credits Enjoyer' },
  { id: 'opening', name: 'Never Skips the OP' },
  { id: 'tsundere', name: 'Tsundere at Heart' },
  // earned, from easy to hard (the last one earned is shown until the person picks one)
  { id: 'samurai', name: 'Simulcast Samurai', need: m => m.seasons >= 3, hint: '3 Guckplan-Seasons' },
  { id: 'arc', name: 'Arc Survivor', need: m => m.yes >= 100, hint: '100× „Ja“ im Guckplan' },
  { id: 'thousand', name: 'Thousand Hours Club', need: m => m.minutes >= 60000, hint: '1.000 Stunden Anime auf AniList' },
  { id: 'filler', name: 'Filler Arc Veteran', need: m => m.seasons >= 8, hint: '8 Guckplan-Seasons' },
  { id: 'night', name: 'Ruler of the Night', need: m => m.late >= 40, hint: '40 Anime ab 22 Uhr' },
  { id: 'truck', name: 'Truck-kun Survivor', need: m => (m.genres?.Fantasy || 0) >= 400, hint: '400 Fantasy-Anime auf AniList' },
  { id: 'waifu', name: 'Waifu Curator', need: m => (m.genres?.Romance || 0) >= 350, hint: '350 Romance-Anime auf AniList' },
  { id: 'shark', name: 'Wolf of Taler Street', need: m => m.boerseTop, hint: 'Einmal Top 3 am Ende einer Börsen-Season' },
  { id: 'prophet', name: 'Plot Twist Prophet', need: m => m.awardHits >= 3, hint: '3 Award-Sieger mit deinen 12 Punkten' },
  { id: 'sensei', name: 'Sensei', need: m => m.seasons >= 15, hint: '15 Guckplan-Seasons' },
  { id: 'boss', name: 'Final Boss', need: m => m.yes >= 400, hint: '400× „Ja“ im Guckplan' },
  { id: 'tycoon', name: 'Taler Tycoon', need: m => m.boerseBest >= 1000, hint: '+1.000 Taler in einer Börsen-Season' },
  // only the four who started the Guckplan
  { id: 'og', name: 'OG', need: m => !!m.og, hint: 'Von Anfang an dabei (die ersten vier)' },
];
export const titlesFor = (m = {}) => TITLES.map(t => ({ ...t, open: !t.need || !!t.need(m) }));
// without a choice: the highest title earned so far (later in the list = harder)
export function autoTitle(m = {}) {
  const open = titlesFor(m).filter(t => t.open && t.need);
  return open.length ? open[open.length - 1] : null;
}

// a calm colour per person, the same everywhere (until people choose their own)
export const PALETTE = ['#e8853a', '#5aa9e6', '#7cc58a', '#c98ad8', '#e6c25a', '#e07a7a', '#5ac2b8', '#a99be6', '#d99a6c', '#8fb3d9'];
export const colourOf = (person, people, chosen) => PALETTE.includes(chosen) ? chosen : PALETTE[Math.max(0, people.indexOf(person)) % PALETTE.length];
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
