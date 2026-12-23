// @ts-check
// A ready Jeopardy board from the group's own year or season: the Guckpläne in chronicle-lite.json, nothing else. Only questions
// with one clear answer: unclear entries ("Vielleicht", other shows, notes) leave a show out where people are the answer.
import { DEFAULT_VALUES } from './jeopardy-core.mjs';
import { hashSeed, shuffle } from './cover-core.mjs';
import { BOARD_FAKES } from './fake-titles.mjs';

const YES = ['yes', 'alone'],
  NO = ['no', 'default', 'blank'];
const plain = t =>
  String(t || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
// "Dr. Stone S4" and "Dr. Stone Season 3" are the same series for a question about when something ran
const series = t => plain(String(t).replace(/^the\s+/i, '')).slice(0, 7);

// the year the board is about: until March still the one that just ended
export const boardYear = (now = new Date()) => now.getFullYear() - (now.getMonth() < 3 ? 1 : 0);

// the boards to choose from: the year, then the last four seasons, the running one first
const SEASONS = [
  ['winter', 'Winter'],
  ['spring', 'Frühling'],
  ['summer', 'Sommer'],
  ['fall', 'Herbst']
];
export function boardChoices(now = new Date()) {
  const running = now.getFullYear() * 4 + Math.floor(now.getMonth() / 3);
  return [
    { value: '', label: `Euer Jahr ${boardYear(now)}` },
    ...[0, 1, 2, 3].map(back => {
      const [key, name] = SEASONS[(running - back) % 4],
        year = Math.floor((running - back) / 4);
      return { value: `${key}-${year}`, label: `${name} ${year}` };
    })
  ];
}

const DAYS = {
  mo: 'Montag',
  di: 'Dienstag',
  mi: 'Mittwoch',
  do: 'Donnerstag',
  fr: 'Freitag',
  sa: 'Samstag',
  so: 'Sonntag'
};

export function showsOf(chronicle) {
  const out = [];
  for (const s of chronicle?.seasons || []) {
    const plan = s.plan;
    if (plan?.source !== 'plan') continue; // older grids and vote lists don't say who had a show in the plan
    const who = plan.who?.length ? plan.who : plan.people || [];
    for (const x of plan.shows || []) {
      const title = String(x.alt || x.title || '').trim();
      if (!title || x.dropped || !x.m?.length) continue;
      const hidden = i => (plan.hiddenPeople || []).includes(plan.people?.[i]);
      out.push({
        title,
        names: [...new Set([x.alt, x.title].filter(Boolean).map(String))],
        key: series(title),
        season: s.name,
        seasonKey: s.key,
        day: DAYS[x.weekday] || '',
        year: Number(s.key.split('-')[1]),
        people: who.filter((_, i) => YES.includes(x.m[i]) && !hidden(i)),
        clear: x.m.every((m, i) => (hidden(i) ? !YES.includes(m) : YES.includes(m) || NO.includes(m)))
      });
    }
  }
  return out;
}

const list = names =>
  names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' und ' + names[names.length - 1];
const consonants = t => t.toUpperCase().replace(/[AEIOUÄÖÜ]/g, '');

// → a game for normalizeGame(), or null when there is too little. seed: another board each time;
// only: a season's key ('fall-2026') for a board about that season instead of the whole year;
// values: one per row, five or more
export function yearBoard(chronicle, year, seed, only = '', values = DEFAULT_VALUES) {
  const rows = values.length;
  if (only) year = Number(only.split('-')[1]);
  const all = showsOf(chronicle),
    mix = (items, name) => shuffle(items, hashSeed(seed + ':' + name));
  const inYear = all.filter(x => (only ? x.seasonKey === only : x.year === year));
  // a series that ran in one season of the year only, and one that ran in one year only
  // (every season counts here, the old grids and lists too, with both names a show was written under)
  const seasons = new Map(),
    years = new Map();
  for (const s of chronicle?.seasons || [])
    for (const x of s.plan?.shows || [])
      for (const key of new Set([x.title, x.alt].filter(Boolean).map(series))) {
        const y = s.key.split('-')[1];
        if (Number(y) === year) seasons.set(key, (seasons.get(key) || new Set()).add(s.key));
        years.set(key, (years.get(key) || new Set()).add(y));
      }
  const oneSeason = x => seasons.get(x.key)?.size === 1,
    oneYear = x => years.get(x.key)?.size === 1;
  const used = new Set();
  const take = (pool, count, name) => {
    const out = mix(pool, name)
      .filter((x, i, a) => !used.has(x.key) && a.findIndex(y => y.key === x.key) === i)
      .slice(0, count);
    for (const x of out) used.add(x.key);
    return out;
  };
  // the best known last to be guessed: more people had it, so it is worth less
  const known = items => [...items].sort((a, b) => b.people.length - a.people.length);

  const whoCount = [2, 2, 3, 3, ...Array(rows - 4).fill(4)];
  const who = only
    ? take(
        inYear.filter(x => x.clear && x.people.length >= 2 && x.people.length <= 5),
        rows,
        'who'
      ).sort((a, b) => a.people.length - b.people.length)
    : whoCount.map(
        (n, i) =>
          take(
            inYear.filter(x => x.clear && x.people.length === n && oneSeason(x)),
            1,
            'who' + i
          )[0]
      );
  const popular = inYear.filter(x => x.people.length >= 3);
  const salad = known(
    take(
      popular.filter(x => /^[\x20-\x7e]{8,38}$/.test(x.title) && consonants(x.title).length >= 5),
      rows,
      'salad'
    )
  );
  const when = known(
    take(
      popular.filter(x => (only ? x.day : oneSeason(x))),
      rows,
      'when'
    )
  );
  const back = known(
    take(
      all.filter(x => x.year < year && x.people.length >= 4 && oneYear(x)),
      rows,
      'back'
    )
  );
  const real = take(
    inYear.filter(x => x.people.length && x.title.length >= 38 && x.title.length <= 110),
    rows - 2,
    'real'
  );
  if ([who.filter(Boolean), salad, when, back].some(x => x.length < rows) || real.length < rows - 2) return null;
  const fakes = mix(BOARD_FAKES, 'fake').slice(0, 2);
  const truth = mix(
    [
      ...real.map(x => ({ t: x.title, a: `Echt. Lief bei euch im ${x.season}.` })),
      ...fakes.map(t => ({ t, a: 'Erfunden!' }))
    ],
    'truth'
  );

  const names = [
    [
      'Wer war dabei?',
      who.map(x => ({
        q: `„${x.title}“ stand auf genau ${{ 2: 'zwei', 3: 'drei', 4: 'vier', 5: 'fünf' }[x.people.length]} Plänen. Auf welchen?`,
        a: `${list(x.people)} (${x.season})`
      }))
    ],
    ['Echt oder erfunden?', truth.map(x => ({ q: `„${x.t}“`, a: x.a }))],
    [
      'Ohne Vokale',
      // from 400 on without the gaps as well
      salad.map((x, i) => ({ q: i < 3 ? consonants(x.title) : consonants(x.title).replace(/\s+/g, ''), a: x.title }))
    ],
    only
      ? [
          'Welcher Tag?',
          when.map(x => ({ q: `An welchem Wochentag stand „${x.title}“ im ${x.season} auf eurem Plan?`, a: x.day }))
        ]
      : [
          'Welche Season?',
          when.map(x => ({ q: `In welcher Season ${year} stand „${x.title}“ auf eurem Plan?`, a: x.season }))
        ],
    [
      'Weißt du noch?',
      back.map(x => ({ q: `In welchem Jahr stand „${x.title}“ auf eurem Plan?`, a: `${x.year} (${x.season})` }))
    ]
  ];
  // for coverCategory(): twice as many as fit, AniList won't know every one
  const covers = take(popular, rows * 2, 'covers').map(x => ({
    title: x.title,
    names: x.names,
    people: x.people.length
  }));
  const doubles = [0, 1].map(i => `${mix([0, 1, 2, 3, 4], 'dd')[i]}-${2 + (hashSeed(seed + ':row' + i) % (rows - 2))}`);
  // the final: the most planned shows of the season itself, or of one a year earlier; everyone tied with third place counts too
  const past = only ? inYear : all.filter(x => x.year === year - 1),
    season = mix([...new Set(past.map(x => x.season))], 'final')[0];
  const ranked = known(past.filter(x => x.season === season)),
    third = ranked[2]?.people.length;
  return {
    title: `Euer ${only ? season : year}`,
    covers,
    categories: names.map(([name, clues], c) => ({
      name,
      clues: clues.map((k, r) => ({ value: values[r], ...k, dd: doubles.includes(`${c}-${r}`) }))
    })),
    final: third
      ? {
          category: only ? 'Eure Lieblinge' : `Zurück in den ${season}`,
          q: `Nennt eine Serie, die im ${season} zu euren meistgeplanten gehörte (Top 3).`,
          a: ranked
            .filter(x => x.people.length >= third)
            .map(x => `${x.title} (${x.people.length})`)
            .join('\n')
        }
      : null
  };
}

// The board's sixth category: a blurred part of the cover, the whole one as the answer. ask: anilist() of common.js.
// null when there are fewer covers than rows; the board works without it.
export async function coverCategory(covers, ask, loads, values = DEFAULT_VALUES) {
  const vars = Object.fromEntries(covers.map((x, i) => ['s' + i, x.names[0]]));
  const data = await ask(
    `query (${covers.map((_, i) => `$s${i}: String`).join(', ')}) { ${covers
      .map(
        (_, i) =>
          `c${i}: Page(perPage: 5) { media(search: $s${i}, type: ANIME) { title { romaji english } synonyms coverImage { extraLarge } } }`
      )
      .join(' ')} }`,
    vars
  );
  const found = await Promise.all(
    covers.map(async (x, i) => {
      const names = x.names.map(plain);
      // only the show itself, never a similar one: a wrong cover would make the answer wrong
      const hit = data[`c${i}`]?.media?.find(m =>
        [m.title.romaji, m.title.english, ...(m.synonyms || [])].some(t => t && names.includes(plain(t)))
      );
      const image = hit?.coverImage?.extraLarge || '';
      return image && (await loads(image)) ? { ...x, image } : null;
    })
  );
  const picked = found.filter(Boolean).slice(0, values.length);
  if (picked.length < values.length) return null;
  return {
    name: 'Cover-Ausschnitt',
    clues: picked
      .sort((a, b) => b.people - a.people)
      .map((x, r) => ({
        value: values[r],
        q: 'Zu welcher Serie gehört dieses Cover?',
        a: x.title,
        qImg: x.image,
        aImg: x.image,
        crop: Math.min(5, r + 1)
      }))
  };
}
