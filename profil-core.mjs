// Profiles (profil.html): the rules, without the page, so they can be tested.
// A profile belongs to a person, never to a shared Guckplan column: MaRyo is Ryo and Marvin. Shared data (the
// column's shows) is shown on both and labelled as shared; everything else (accounts, Börse, Club, Awards) is
// the person's own. Troddl stays out: its reviews are written under pen names.

export const SHARED_COLUMNS = { MaRyo: ['Ryo', 'Marvin'] };
// the four who started it all (before the Season Chronicle's first season with names)
export const OG = ['Ryo', 'Marvin', 'Belly', 'Marius'];
// the accounts in "Wer ist wer" that belong to one of the people sharing a column
export const ACCOUNT_PERSON = {
  'anilist:ryotsushigawa': 'Ryo',
  'anilist:milkyway95': 'Marvin',
  'mal:ryotsushigawa': 'Ryo'
};

// people from the Guckplan columns and "Wer ist wer", shared columns split into their people
export function peopleOf(columns, profiles = {}) {
  const set = new Set();
  for (const name of [...columns, ...Object.keys(profiles)])
    for (const p of SHARED_COLUMNS[name] || [name]) if (p) set.add(p);
  return [...set].sort((a, b) => a.localeCompare(b, 'de'));
}
// the Guckplan column a person watches in (their own, or the shared one)
export function columnOf(person, columns = []) {
  for (const [column, people] of Object.entries(SHARED_COLUMNS))
    if (people.includes(person) && columns.includes(column)) return column;
  return person;
}
export const partnersOf = person =>
  Object.values(SHARED_COLUMNS)
    .find(people => people.includes(person))
    ?.filter(p => p !== person) || [];
// the person's own accounts: in a shared column only the ones that are theirs
export function accountsOf(person, profiles = {}) {
  const column = Object.entries(SHARED_COLUMNS).find(([, people]) => people.includes(person))?.[0];
  if (column)
    return (profiles[column] || []).filter(
      a => ACCOUNT_PERSON[a.provider + ':' + String(a.name).toLowerCase()] === person
    );
  return profiles[person] || [];
}

// episodes behind on a list: aired but not watched, for what someone is watching
export function behindOf(entries = []) {
  let behind = 0;
  for (const e of entries) {
    const m = e.media || {};
    const aired =
      m.status === 'FINISHED'
        ? m.episodes
        : m.nextAiringEpisode?.episode
          ? m.nextAiringEpisode.episode - 1
          : m.episodes;
    if (Number.isFinite(aired)) behind += Math.max(0, aired - (Number(e.progress) || 0));
  }
  return behind;
}
export const moodOf = behind =>
  behind === 0
    ? 'Alles aufgeholt'
    : behind <= 4
      ? 'Fast aufgeholt'
      : behind <= 12
        ? 'Ein kleiner Stapel'
        : 'Der Stapel wächst';

// Awards: the winner per category (12/10/8 points, ties by more 12s, then 10s, then as
// decided at Auflösen: ties, which can name several) and how often a person's 12 won
const POINTS = [12, 10, 8];
export function awardWinners(ballots = [], ties) {
  const won = new Map(),
    cats = new Set(ballots.flatMap(b => Object.keys(b.picks || {})));
  for (const id of cats) {
    const score = new Map();
    for (const b of ballots)
      (Array.isArray(b.picks[id]) ? b.picks[id] : [b.picks[id]]).forEach((t, i) => {
        if (!t || i > 2) return;
        const s = score.get(t) || { p: 0, c: [0, 0, 0] };
        s.p += POINTS[i];
        s.c[i]++;
        score.set(t, s);
      });
    const best = [...score].sort(
      (a, b) => b[1].p - a[1].p || b[1].c[0] - a[1].c[0] || b[1].c[1] - a[1].c[1] || a[0].localeCompare(b[0], 'de')
    )[0];
    if (best) won.set(id, ties?.[id]?.winners || [best[0]]);
  }
  return won;
}
export function awardHits(ballots, person, ties) {
  const mine = ballots?.find(b => b.person === person);
  if (!mine) return null;
  const won = awardWinners(ballots, ties);
  return Object.entries(mine.picks || {}).filter(([id, v]) => {
    const top = Array.isArray(v) ? v[0] : v;
    return top && won.get(id).includes(top);
  }).length;
}

const DAYS = {
  'Mo.': 'montags',
  'Di.': 'dienstags',
  'Mi.': 'mittwochs',
  'Do.': 'donnerstags',
  'Fr.': 'freitags',
  'Sa.': 'samstags',
  'So.': 'sonntags'
};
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
  if (minutes > 0) {
    const d = minutes / 1440;
    facts.push(
      d >= 1
        ? `${d.toLocaleString('de-DE', { maximumFractionDigits: 1 })} Tage Anime laut AniList`
        : `${Math.round(minutes / 60)} Stunden Anime laut AniList`
    );
  }
  if (day) facts.push(`Die meisten Anime laufen ${day.day} (${day.count})`);
  if (bestBoerse && bestBoerse.profit > 0)
    facts.push(
      `Bestes Börsen-Ergebnis: +${Math.round(bestBoerse.profit).toLocaleString('de-DE')} Taler (${bestBoerse.season})`
    );
  if (seasons > 1) facts.push(`In ${seasons} Guckplan-Seasons dabei`);
  return facts;
}

// ── Career: what a person did over all seasons of the Season Chronicle (chronicle.json) ──
// Planned, not confirmed watched: "Ja" in a column counts. A shared column counts for each of its people; a
// column like "Rei (feat Rene)" counts for Rei.
const personOfColumn = name =>
  String(name || '')
    .replace(/\s*\(feat\.?[^)]*\)\s*$/i, '')
    .trim();
export function careerOf(chronicle) {
  const out = {};
  const YES = new Set(['yes', 'alone', 'if', 'group']);
  const get = p =>
    (out[p] ||= {
      seasons: new Set(),
      perSeason: {},
      yes: 0,
      no: 0,
      maybe: 0,
      try: 0,
      alone: 0,
      late: 0,
      weekend: 0,
      elsewhere: 0,
      answers: 0,
      contrarian: 0,
      consensus: 0,
      shared: 0
    });
  for (const season of chronicle?.seasons || []) {
    const plan = season.plan;
    if (!plan?.shows) continue;
    const hidden = new Set(plan.hiddenPeople || []);
    const columns = plan.people.map((column, i) => ({
      i,
      people: SHARED_COLUMNS[column] || [personOfColumn(column)],
      hidden: hidden.has(column)
    }));
    for (const show of plan.shows) {
      const answers = columns
        .map(c => ({ ...c, m: show.m?.[c.i] }))
        .filter(c => c.m && c.m !== 'default' && c.m !== 'blank');
      const yesCols = answers.filter(c => YES.has(c.m)).length,
        noCols = answers.filter(c => c.m === 'no').length;
      for (const c of answers) {
        const said = YES.has(c.m) ? 'yes' : c.m === 'no' ? 'no' : null;
        // the others: everyone else who answered this show
        const othersYes = yesCols - (said === 'yes' ? 1 : 0),
          othersNo = noCols - (said === 'no' ? 1 : 0);
        for (const p of c.people) {
          const x = get(p);
          x.answers++;
          x.seasons.add(season.key);
          if (c.m === 'elsewhere') x.elsewhere++;
          if (c.m === 'no') x.no++;
          else if (c.m === 'maybe') x.maybe++;
          else if (c.m === 'try') x.try++;
          if (said && othersYes !== othersNo) x.consensus += (said === 'yes') === othersYes > othersNo ? 1 : 0;
          if (said !== 'yes') continue;
          x.yes++;
          x.words += String(show.title || '')
            .split(/\s+/)
            .filter(Boolean).length;
          x.perSeason[season.key] = (x.perSeason[season.key] || 0) + 1;
          if (c.m === 'alone') x.alone++;
          if (othersNo > othersYes && othersNo >= 2) x.contrarian++;
          if (othersYes >= 3) x.shared++;
          const h = parseInt(show.time, 10);
          if (h >= 22 || h < 4) x.late++;
          if (/^(sa|so)$/.test(show.weekday)) x.weekend++;
        }
      }
    }
  }
  for (const c of Object.values(out)) c.seasons = c.seasons.size;
  return out;
}

// ── Tarot: one card per person, worked out from what they do (the Season Chronicle, public AniList statistics) ──
// Each card goes to the person it fits most clearly compared with the group (their place for that measure), and
// every card goes to one person only. Inside a card a rank grows with an absolute amount: E, D, C, B, A, S.
// value: how strongly it fits (compared across people); level: the amount the rank counts; at: from D up to S.
export const RANKS = ['E', 'D', 'C', 'B', 'A', 'S'];
const share = (a, b) => (b > 0 && a != null ? a / b : null);
const finished = a => (a?.statuses ? (a.statuses.COMPLETED || 0) + (a.statuses.DROPPED || 0) : 0);
function steadiness(c) {
  const counts = Object.values(c?.perSeason || {});
  if (counts.length < 3) return null;
  const mean = counts.reduce((x, y) => x + y, 0) / counts.length;
  const sd = Math.sqrt(counts.reduce((x, y) => x + (y - mean) ** 2, 0) / counts.length);
  return mean > 0 ? 1 - sd / mean : null;
}
export const TAROT = [
  {
    id: 'fool',
    no: 0,
    name: 'The Fool',
    why: 'Sagt Ja, wo die anderen Nein sagen.',
    unit: '„Ja“ gegen die Mehrheit',
    at: [3, 10, 25, 50, 90],
    value: c => share(c?.contrarian, c?.yes),
    level: c => c?.contrarian
  },
  {
    id: 'magician',
    no: 1,
    name: 'The Magician',
    why: 'Probiert jede erste Folge.',
    unit: 'Anime zum Ausprobieren',
    at: [2, 5, 12, 25, 45],
    value: c => share(c?.try, c?.answers),
    level: c => c?.try
  },
  // only by choice: the card of the one who founded and runs the plan
  {
    id: 'emperor',
    no: 4,
    name: 'The Emperor',
    why: 'Hat den Simulcast-Plan gegründet und hält ihn zusammen.',
    unit: 'Guckplan-Seasons',
    at: [2, 4, 8, 14, 20],
    reserved: true,
    level: c => c?.seasons
  },
  // these three only when chosen on the tarot page (they have no measure of their own)
  {
    id: 'priestess',
    no: 2,
    name: 'The High Priestess',
    why: 'Sieht, was andere übersehen.',
    unit: 'Guckplan-Seasons',
    at: [2, 4, 8, 14, 20],
    reserved: true,
    level: c => c?.seasons
  },
  {
    id: 'empress',
    no: 3,
    name: 'The Empress',
    why: 'Lässt jede Season aufblühen.',
    unit: 'Guckplan-Seasons',
    at: [2, 4, 8, 14, 20],
    reserved: true,
    level: c => c?.seasons
  },
  {
    id: 'hanged',
    no: 12,
    name: 'The Hanged Man',
    why: 'Sieht jeden Anime aus einem anderen Blickwinkel.',
    unit: 'Guckplan-Seasons',
    at: [2, 4, 8, 14, 20],
    reserved: true,
    level: c => c?.seasons
  },
  {
    id: 'hierophant',
    no: 5,
    name: 'The Hierophant',
    why: 'Seit den meisten Seasons dabei.',
    unit: 'Guckplan-Seasons',
    at: [2, 4, 8, 14, 20],
    value: c => c?.seasons,
    level: c => c?.seasons
  },
  {
    id: 'lovers',
    no: 6,
    name: 'The Lovers',
    why: 'Guckt am liebsten gemeinsam.',
    unit: 'Anime mit mindestens drei anderen',
    at: [20, 60, 150, 300, 500],
    value: c => share(c?.shared, c?.yes),
    level: c => c?.shared
  },
  {
    id: 'chariot',
    no: 7,
    name: 'The Chariot',
    why: 'Bringt fast alles zu Ende.',
    unit: 'beendete Anime auf AniList',
    at: [50, 200, 500, 900, 1400],
    value: (c, a) => share(a?.statuses?.COMPLETED, finished(a)),
    level: (c, a) => a?.statuses?.COMPLETED
  },
  {
    id: 'strength',
    no: 8,
    name: 'Strength',
    why: 'Trägt die schwerste Season.',
    unit: 'Anime in deiner vollsten Season',
    at: [6, 10, 15, 22, 30],
    value: c => (c ? Math.max(0, ...Object.values(c.perSeason)) : null),
    level: c => (c ? Math.max(0, ...Object.values(c.perSeason)) : null)
  },
  {
    id: 'hermit',
    no: 9,
    name: 'The Hermit',
    why: 'Geht gern allein auf Reisen.',
    unit: 'Anime „Allein“',
    at: [2, 5, 15, 35, 70],
    value: c => share(c?.alone, c?.yes),
    level: c => c?.alone
  },
  {
    id: 'wheel',
    no: 10,
    name: 'Wheel of Fortune',
    why: 'Lässt es oft offen.',
    unit: '„Vielleicht“',
    at: [5, 15, 35, 70, 120],
    value: c => share(c?.maybe, c?.answers),
    level: c => c?.maybe
  },
  {
    id: 'justice',
    no: 11,
    name: 'Justice',
    why: 'Entscheidet fast immer wie die Gruppe.',
    unit: 'Antworten wie die Mehrheit',
    at: [50, 150, 350, 650, 1000],
    value: c => share(c?.consensus, c?.answers),
    level: c => c?.consensus
  },
  {
    id: 'death',
    no: 13,
    name: 'Death',
    why: 'Bricht ab, was nicht trägt.',
    unit: 'abgebrochene Anime auf AniList',
    at: [5, 15, 40, 80, 150],
    value: (c, a) => share(a?.statuses?.DROPPED, finished(a)),
    level: (c, a) => a?.statuses?.DROPPED
  },
  {
    id: 'temperance',
    no: 14,
    name: 'Temperance',
    why: 'Jede Season im gleichen Maß.',
    unit: 'Guckplan-Seasons',
    at: [3, 5, 8, 12, 18],
    value: steadiness,
    level: c => c?.seasons
  },
  {
    id: 'devil',
    no: 15,
    name: 'The Devil',
    why: 'Lässt sich vom anderen Anime im Slot verführen.',
    unit: 'Slots mit einem anderen Anime',
    at: [1, 3, 8, 15, 25],
    value: c => share(c?.elsewhere, c?.answers),
    level: c => c?.elsewhere
  },
  {
    id: 'tower',
    no: 16,
    name: 'The Tower',
    why: 'Der höchste Stapel im Plan.',
    unit: '„Ja“ insgesamt',
    at: [30, 100, 250, 450, 700],
    value: c => c?.yes,
    level: c => c?.yes
  },
  {
    id: 'star',
    no: 17,
    name: 'The Star',
    why: 'Sieht in fast allem etwas Gutes.',
    unit: 'Anime auf AniList',
    at: [50, 150, 400, 800, 1500],
    value: (c, a) => a?.meanScore || null,
    level: (c, a) => a?.count
  },
  {
    id: 'moon',
    no: 18,
    name: 'The Moon',
    why: 'Fühlt jede Folge mit: Romance und Drama.',
    unit: 'Romance- und Drama-Anime auf AniList',
    at: [100, 250, 450, 700, 1000],
    value: (c, a) => (a?.genres && a.count ? ((a.genres.Romance || 0) + (a.genres.Drama || 0)) / a.count : null),
    level: (c, a) => (a?.genres ? (a.genres.Romance || 0) + (a.genres.Drama || 0) : null)
  },
  {
    id: 'sun',
    no: 19,
    name: 'The Sun',
    why: 'Lebt fürs Wochenende.',
    unit: 'Anime am Wochenende',
    at: [10, 30, 80, 150, 250],
    value: c => share(c?.weekend, c?.yes),
    level: c => c?.weekend
  },
  {
    id: 'judgement',
    no: 20,
    name: 'Judgement',
    why: 'Wertet streng.',
    unit: 'Anime auf AniList',
    at: [50, 150, 400, 800, 1500],
    value: (c, a) => (a?.meanScore ? 100 - a.meanScore : null),
    level: (c, a) => a?.count
  },
  {
    id: 'world',
    no: 21,
    name: 'The World',
    why: 'Zu Hause in anderen Welten.',
    unit: 'Isekai-Anime auf AniList',
    at: [5, 15, 40, 80, 150],
    value: (c, a) => share(a?.tags?.Isekai, a?.count),
    level: (c, a) => a?.tags?.Isekai
  }
];
// the cards some people hold by choice (and that no one else can get)
export const RESERVED = { Ryo: 'emperor', Marvin: 'moon' };
// the rank for an amount, and what is missing to the next one
export function rankOf(at, level) {
  const n = Number(level) || 0,
    i = at.filter(x => n >= x).length;
  return { rank: RANKS[i], next: i < at.length ? { rank: RANKS[i + 1], need: at[i] - n } : null };
}
// a stable pseudo-random order for ties, so no one wins them just by the alphabet
const tie = s => [...s].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
// data: { person: { career, anilist } } → { person: { id, no, name, why, unit, level, rank, next } }
export function assignTarot(data, reserved = RESERVED) {
  const people = Object.keys(data),
    out = {},
    used = new Set();
  const give = (p, card) => {
    const d = data[p],
      level = card.level(d.career, d.anilist);
    out[p] = {
      id: card.id,
      no: card.no,
      name: card.name,
      why: card.why,
      unit: card.unit,
      level: level ?? 0,
      ...rankOf(card.at, level)
    };
    used.add(card.id);
  };
  for (const [p, id] of Object.entries(reserved)) {
    const card = TAROT.find(c => c.id === id);
    if (p in data && card && !used.has(id)) give(p, card);
  }
  const fits = [];
  for (const card of TAROT.filter(c => !c.reserved && !used.has(c.id))) {
    const values = people
      .filter(p => !(p in out))
      .map(p => [p, card.value(data[p].career, data[p].anilist)])
      .filter(([, v]) => v != null && Number.isFinite(v));
    if (values.length < 2) continue;
    for (const [p, v] of values) {
      const below = values.filter(([, w]) => w < v).length,
        same = values.filter(([, w]) => w === v).length - 1;
      fits.push({ p, card, fit: (below + same / 2) / (values.length - 1), key: tie(p + ':' + card.id) });
    }
  }
  fits.sort((a, b) => b.fit - a.fit || a.key - b.key);
  for (const f of fits) if (!(f.p in out) && !used.has(f.card.id)) give(f.p, f.card);
  return out;
}

// ── Stats: eight traits on the wheel, each E to S ──
// Not amounts that only grow: the letter is a place in the group (S: the most of everyone, E: the least), so every
// watcher has their own shape, and it can move both ways. The Guckplan traits are compared season by season, only
// with the people in that season, and then averaged: newer seasons have more late slots, more "allein" and more
// people, so whoever joined later would otherwise look extreme just for when they joined.
const SEASONAL = {
  night: c => (c.yes >= 5 ? c.late / c.yes : null),
  solo: c => (c.yes >= 5 ? c.alone / c.yes : null),
  explorer: c => (c.answers >= 10 ? (c.try + c.maybe) / c.answers : null),
  rebel: c => (c.yes >= 5 ? c.contrarian / c.yes : null),
  picky: c => (c.answers >= 10 ? c.no / c.answers : null),
  wordy: c => (c.yes >= 5 ? c.words / c.yes : null)
};
// a place for each value: 0 (the least) … 1 (the most); ties share the middle
function placesOf(values) {
  return values.map(([p, v]) => {
    const below = values.filter(([, w]) => w < v).length,
      same = values.filter(([, w]) => w === v).length - 1;
    return [p, (below + same / 2) / (values.length - 1)];
  });
}
// chronicle → { person: { night, solo, explorer, rebel, picky, wordy } }: the average place over their seasons
export function seasonalOf(chronicle) {
  const sum = {},
    count = {};
  for (const season of chronicle?.seasons || []) {
    const careers = Object.entries(careerOf({ seasons: [season] }));
    for (const [id, f] of Object.entries(SEASONAL)) {
      const values = careers.map(([p, c]) => [p, f(c)]).filter(([, v]) => v != null);
      if (values.length < 3) continue;
      for (const [p, place] of placesOf(values)) {
        (sum[p] ||= {})[id] = (sum[p][id] || 0) + place;
        (count[p] ||= {})[id] = (count[p][id] || 0) + 1;
      }
    }
  }
  return Object.fromEntries(
    Object.entries(sum).map(([p, x]) => [
      p,
      Object.fromEntries(Object.entries(x).map(([id, v]) => [id, v / count[p][id]]))
    ])
  );
}
export const STATS = [
  { id: 'night', name: 'NIGHT OWL', hint: 'Wie viele deiner „Ja“ ab 22 Uhr laufen', value: (c, a, s) => s?.night },
  { id: 'solo', name: 'SOLO', hint: 'Wie viele deiner „Ja“ du allein schaust', value: (c, a, s) => s?.solo },
  {
    id: 'explorer',
    name: 'EXPLORER',
    hint: 'Wie oft du eine erste Folge ausprobierst oder „Vielleicht“ sagst',
    value: (c, a, s) => s?.explorer
  },
  {
    id: 'rebel',
    name: 'REBEL',
    hint: 'Wie oft du „Ja“ sagst, wo die Mehrheit „Nein“ sagt',
    value: (c, a, s) => s?.rebel
  },
  { id: 'picky', name: 'PICKY', hint: 'Wie oft du „Nein“ sagst', value: (c, a, s) => s?.picky },
  {
    id: 'wordy',
    name: 'WORDY',
    hint: 'Wie viele Wörter die Titel deiner „Ja“-Anime im Schnitt haben (Light-Novel-Titel lassen grüßen)',
    value: (c, a, s) => s?.wordy
  },
  {
    id: 'stamina',
    name: 'STAMINA',
    hint: 'Wie viele Minuten Anime du auf AniList geschaut hast',
    value: (c, a) => a?.minutes || null
  },
  {
    id: 'finisher',
    name: 'FINISHER',
    hint: 'Wie viele deiner Anime auf AniList du beendet statt abgebrochen hast',
    value: (c, a) => share(a?.statuses?.COMPLETED, finished(a))
  }
];
const valuesOf = (st, data) =>
  Object.keys(data)
    .map(p => [p, st.value(data[p].career, data[p].anilist, data[p].seasonal)])
    .filter(([, v]) => v != null && Number.isFinite(v));
// the letter for a place in the group: 0 (the least) … 1 (the most)
const gradeOf = place =>
  place >= 0.9 ? 'S' : place >= 0.7 ? 'A' : place >= 0.5 ? 'B' : place >= 0.3 ? 'C' : place >= 0.1 ? 'D' : 'E';
// data: { person: { career, anilist, seasonal } } → { person: { night: 'B', … } } (null where the data is missing)
export function statsOf(data) {
  const out = Object.fromEntries(Object.keys(data).map(p => [p, Object.fromEntries(STATS.map(st => [st.id, null]))]));
  for (const st of STATS) {
    const values = valuesOf(st, data);
    if (values.length >= 2) for (const [p, place] of placesOf(values)) out[p][st.id] = gradeOf(place);
  }
  return out;
}
// data → { statId: person }: who alone has the most of a trait right now (a tie at the top: no one)
export function recordsOf(data) {
  const out = {};
  for (const st of STATS) {
    const values = valuesOf(st, data).sort((x, y) => y[1] - x[1]);
    if (values.length >= 2 && values[0][1] > values[1][1]) out[st.id] = values[0][0];
  }
  return out;
}

// ── Titles: picked by the person; most of them are earned first ──
// need(m): whether it is unlocked; hint: what it takes.
// m = { person, seasons, yes, minutes, genres, boerseTop, boerseBest, awardHits, records: [statId the person holds] }
// English: it sounds more epic and needs no he/she forms. The first ones are free for everyone.
const record = (id, stat, name) => ({
  id,
  name,
  record: stat,
  need: m => !!m.records?.includes(stat),
  hint:
    'Nur für die Person mit dem höchsten ' +
    STATS.find(s => s.id === stat).name +
    ' der Gruppe (wandert weiter, wenn jemand vorbeizieht)'
});
export const TITLES = [
  { id: 'main', name: 'Main Character' },
  { id: 'nakama', name: 'Nakama' },
  { id: 'abspann', name: 'End Credits Enjoyer' },
  { id: 'opening', name: 'Never Skips the OP' },
  { id: 'tsundere', name: 'Tsundere at Heart' },
  // earned, from easy to hard (the last one earned is shown when the person holds no record and picks nothing)
  { id: 'samurai', name: 'Simulcast Samurai', need: m => m.seasons >= 3, hint: '3 Guckplan-Seasons' },
  { id: 'arc', name: 'Arc Survivor', need: m => m.yes >= 100, hint: '100× „Ja“ im Guckplan' },
  {
    id: 'thousand',
    name: 'Thousand Hours Club',
    need: m => m.minutes >= 60000,
    hint: '1.000 Stunden Anime auf AniList'
  },
  { id: 'filler', name: 'Filler Arc Veteran', need: m => m.seasons >= 8, hint: '8 Guckplan-Seasons' },
  {
    id: 'truck',
    name: 'Truck-kun Survivor',
    need: m => (m.genres?.Fantasy || 0) >= 400,
    hint: '400 Fantasy-Anime auf AniList'
  },
  {
    id: 'waifu',
    name: 'Waifu Curator',
    need: m => (m.genres?.Romance || 0) >= 350,
    hint: '350 Romance-Anime auf AniList'
  },
  {
    id: 'shark',
    name: 'Wolf of Taler Street',
    need: m => m.boerseTop,
    hint: 'Einmal Top 3 am Ende einer Börsen-Season'
  },
  {
    id: 'prophet',
    name: 'Plot Twist Prophet',
    need: m => m.awardHits >= 3,
    hint: '3 Award-Sieger mit deinen 12 Punkten'
  },
  { id: 'sensei', name: 'Sensei', need: m => m.seasons >= 15, hint: '15 Guckplan-Seasons' },
  { id: 'tycoon', name: 'Taler Tycoon', need: m => m.boerseBest >= 1000, hint: '+1.000 Taler in einer Börsen-Season' },
  // records: one person each, the one with the most of a stat right now
  record('night', 'night', 'Ruler of the Night'),
  record('lone-wolf', 'solo', 'Lone Wolf'),
  record('episode-one', 'explorer', 'Episode One Hunter'),
  record('chaos', 'rebel', 'Agent of Chaos'),
  record('gatekeeper', 'picky', 'Gatekeeper'),
  record('boss', 'stamina', 'Final Boss'),
  record('completionist', 'finisher', 'Completionist'),
  record('wordy', 'wordy', 'Reads the Whole Title'),
  // one-of-a-kind titles: only that person sees and has them
  {
    id: 'isekai-truck',
    name: 'Isekai-Truck-Fahrer',
    only: 'Rei',
    need: m => m.person === 'Rei',
    hint: 'Einzigartig: die meisten Isekai der Crew'
  }
];
export const titlesFor = (m = {}) =>
  TITLES.filter(t => !t.only || t.only === m.person).map(t => ({ ...t, open: !t.need || !!t.need(m) }));
// without a choice: a one-of-a-kind title, else a record, else the hardest title earned so far
export function autoTitle(m = {}) {
  const open = titlesFor(m).filter(t => t.open && t.need);
  return open.find(t => t.only) || open.find(t => t.record) || open.filter(t => !t.record).pop() || null;
}

// a calm colour per person, the same everywhere (until people choose their own)
// "Wie du guckst": up to TYPES_MAX of these on the card, chosen by the person (votes helper /profile keeps the ids)
export const WATCH_TYPES = [
  ['weekly', 'Jede Woche live'],
  ['binge', 'Bingt am Stück'],
  ['late', 'Holt nach'],
  ['sub', 'Nur Sub'],
  ['dub', 'Auch Dub'],
  ['manga', 'Kennt den Manga'],
  ['nospoil', 'Spoilerfrei bitte']
];
export const TYPES_MAX = 3;
export const cleanTypes = list =>
  Array.isArray(list) ? [...new Set(list.filter(id => WATCH_TYPES.some(([t]) => t === id)))].slice(0, TYPES_MAX) : [];
export const PALETTE = [
  '#e8853a',
  '#5aa9e6',
  '#7cc58a',
  '#c98ad8',
  '#e6c25a',
  '#e07a7a',
  '#5ac2b8',
  '#a99be6',
  '#d99a6c',
  '#8fb3d9'
];
export const colourOf = (person, people, chosen) =>
  PALETTE.includes(chosen) ? chosen : PALETTE[Math.max(0, people.indexOf(person)) % PALETTE.length];
// member numbers: the first four in their order, then everyone by when they first appear in a Guckplan
// (Season Chronicle, oldest season first; within a season by column), then anyone not there yet by name.
// Only the current crew (people) is numbered: former members leave no gaps.
export function memberOrder(chronicle, people = []) {
  const order = [...OG];
  for (const season of chronicle?.seasons || [])
    for (const column of season.plan?.people || [])
      for (const p of SHARED_COLUMNS[column] || [personOfColumn(column)]) if (p && !order.includes(p)) order.push(p);
  for (const p of [...people].sort((a, b) => a.localeCompare(b, 'de'))) if (!order.includes(p)) order.push(p);
  return order.filter(p => people.includes(p));
}
export const memberNo = (person, order) => String(Math.max(0, order.indexOf(person)) + 1).padStart(3, '0');

// the seasons before one, by the names the Börse and the Awards use ("Sommer 2026")
const ORDER = ['Winter', 'Frühling', 'Sommer', 'Herbst'];
export function seasonsBefore(name, count = 4) {
  const [s, y] = String(name).split(/\s+/),
    map = { spring: 'Frühling', summer: 'Sommer', fall: 'Herbst', fruehling: 'Frühling' };
  let i = ORDER.indexOf(map[s?.toLowerCase()] || s),
    year = Number(y);
  if (i < 0 || !year) return [];
  const out = [];
  while (out.length < count) {
    i--;
    if (i < 0) {
      i = 3;
      year--;
    }
    out.push(ORDER[i] + ' ' + year);
  }
  return out;
}

// Geschmacks-Match: two people's AniList scores (0–100) on the anime both rated. 100 % = always the same score;
// every point apart on average takes one off. The pair with the biggest gap is the "Streitfall", the closest of the
// highest-rated ones "Einig". Fewer than 5 shared ratings say too little: null.
export function tasteMatch(a = [], b = []) {
  const other = new Map(b.filter(e => e.score > 0).map(e => [e.id, e.score]));
  const shared = a
    .filter(e => e.score > 0 && other.has(e.id))
    .map(e => ({ title: e.title, a: e.score, b: other.get(e.id), gap: Math.abs(e.score - other.get(e.id)) }));
  if (shared.length < 5) return null;
  const percent = Math.round(100 - shared.reduce((n, x) => n + x.gap, 0) / shared.length);
  const disagree = [...shared].sort((x, y) => y.gap - x.gap || x.title.localeCompare(y.title, 'de'))[0];
  const agree = [...shared].sort(
    (x, y) => x.gap - y.gap || y.a + y.b - x.a - x.b || x.title.localeCompare(y.title, 'de')
  )[0];
  return { count: shared.length, percent, agree, disagree };
}
