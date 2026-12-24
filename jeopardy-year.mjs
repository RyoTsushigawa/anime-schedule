// @ts-check
// A ready Jeopardy board from the group's own year or season: written jokes for the shows they watched
// (jeopardy-jokes.json), and categories made from the Guckpläne (chronicle-lite.json) and their own scores (quiz-scores.json).
import { DEFAULT_VALUES } from './jeopardy-core.mjs';
import { hashSeed, shuffle } from './cover-core.mjs';
import { BOARD_FAKES } from './fake-titles.mjs';

const YES = ['yes', 'alone'];
const plain = t =>
  String(t || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
// "Dr. Stone S4" and "Dr. Stone Season 3" are the same series
const series = t => plain(String(t).replace(/^the\s+/i, '')).slice(0, 7);
// a title without its subtitle and season: "Medalist Season 2" → "Medalist"
const base = t =>
  t
    .replace(/\s*[:(~].*$/, '')
    .replace(/\s+(S\d+|Season|Cour|Part|act|\d+(st|nd|rd|th)|\d+|[ⅡⅢ]+|II+)\b.*$/iu, '')
    .replace(/[\s.,!?]+$/, '');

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
        year: Number(s.key.split('-')[1]),
        people: who.filter((_, i) => YES.includes(x.m[i]) && !hidden(i))
      });
    }
  }
  return out;
}

const points = n => (n / 10).toLocaleString('de-DE');
const words = t => t.split(/\s+/);

// What each quarter does on its own, on top of its written categories: a round of "Lustigste Antwort gewinnt", the word that
// sneaks into titles, and which of the categories made from data (yearBoard) comes with it
const QUARTERS = {
  winter: {
    silly: ['So war das nicht', t => `Fasst „${t}“ in einem Satz zusammen. So falsch wie möglich.`],
    word: 'Glühwein',
    extra: 'crash'
  },
  spring: {
    silly: [
      'Der Film, den keiner wollte',
      t => `„${t}“ bekommt einen Kinofilm, den niemand bestellt hat. Wie heißt er?`
    ],
    word: 'Spargel',
    extra: 'swap'
  },
  summer: {
    silly: ['Werbepause', t => `„${t}“ macht jetzt Werbung. Wofür, und mit welchem Spruch?`],
    word: 'Bratwurst',
    extra: 'fan'
  },
  fall: {
    silly: ['Wrong Answers Only', t => `Worum ging es in „${t}“ wirklich?`],
    word: 'Kürbis',
    extra: 'accused'
  }
};

// jeopardy-jokes.json: { seasons: { 'fall-2026': base64 of [{ name, clues: [[title, question]] }] } }, the cheapest clue first.
// Not a secret, only so nobody who wants to play reads the answers in passing (tools/jeopardy-jokes.mjs)
export const readJokes = text =>
  JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text), c => c.charCodeAt(0))));

// → a game for normalizeGame(), or null when there is too little. seed: another board each time;
// only: a season's key ('fall-2026') for a board about that season instead of the whole year;
// values: one per row, five or more; jokes: jeopardy-jokes.json; rated: the items of quiz-scores.json;
// before: the board of round 1, whose shows and categories don't come again
export function yearBoard(
  chronicle,
  year,
  seed,
  only = '',
  values = DEFAULT_VALUES,
  { jokes = null, rated = [], before = null } = {}
) {
  const rows = values.length;
  if (only) year = Number(only.split('-')[1]);
  const all = showsOf(chronicle),
    mix = (items, name) => shuffle(items, hashSeed(seed + ':' + name));
  const inYear = all.filter(x => (only ? x.seasonKey === only : x.year === year));
  if (inYear.length < rows * 2) return null;
  const quarter = QUARTERS[only ? only.split('-')[0] : mix(Object.keys(QUARTERS), 'quarter')[0]];
  const old = (before?.categories || []).map(c => c.name),
    seen = plain((before?.categories || []).flatMap(c => c.clues.map(k => `${k.q} ${k.a}`)).join(' '));
  const used = new Set();
  const fresh = title => !used.has(series(title)) && !(seen && seen.includes(plain(base(title))));
  // pools: the first one that still has something; each series only once on the board
  const take = (count, name, fits, ...pools) => {
    const out = [];
    for (const [i, pool] of pools.entries())
      for (const x of mix(pool, name + i)) {
        if (out.length === count) break;
        if (!fresh(x.title) || !fits(x)) continue;
        used.add(series(x.title));
        out.push(x);
      }
    return out;
  };
  // the best known first: more people had it, so it is worth less
  const known = items => [...items].sort((a, b) => b.people.length - a.people.length);
  const popular = inYear.filter(x => x.people.length >= 3),
    others = all.filter(x => x.people.length >= 4);

  // the written categories: three of the season, or of three different seasons of the year
  const written = mix(
    Object.entries(jokes?.seasons || {})
      .filter(([key]) => (only ? key === only : key.endsWith(`-${year}`)))
      .flatMap(([key, text]) => mix(readJokes(text), key).map((c, i) => ({ ...c, turn: only ? 0 : i }))),
    'written'
  ).sort((a, b) => a.turn - b.turn);
  const cats = [];
  for (const { name, clues } of written) {
    if (cats.length === 3) break;
    const open = clues.filter(([title]) => fresh(title)).slice(0, rows);
    if (open.length < rows || old.includes(name)) continue;
    for (const [title] of open) used.add(series(title));
    cats.push([name, open.map(([a, q]) => ({ q, a }))]);
  }
  // for coverCategory(): twice as many as fit, AniList won't know every one
  const covers = take(rows * 2, 'covers', () => true, popular, others).map(x => ({
    title: x.title,
    names: x.names,
    people: x.people.length
  }));

  // someone alone with their score, 1.5 points or more below (sign -1) or above (1) the others' average, 1 from the next
  const alone = (sign, name, ask) => {
    const count = {},
      here = new Set(inYear.map(x => x.key));
    const cases = rated.flatMap(m => {
      const list = Object.entries(m.scores).sort((a, b) => sign * (b[1] - a[1])),
        [[who, score], ...rest] = list,
        mean = rest.reduce((sum, [, n]) => sum + n, 0) / rest.length,
        gap = sign * (score - mean);
      // nobody else near it, or the question has two answers
      return rest.length >= 3 && gap >= 15 && sign * (score - rest[0][1]) >= 10
        ? [{ title: m.title, who, score, rest, mean, gap }]
        : [];
    });
    return take(
      rows,
      name,
      x => (count[x.who] || 0) < 2 && (count[x.who] = (count[x.who] || 0) + 1),
      cases.filter(x => here.has(series(x.title))),
      cases
    )
      .sort((a, b) => b.gap - a.gap)
      .map(x => ({
        q: ask(x.title, points(x.score), points(Math.round(x.mean))),
        a: `${x.who}\n${x.rest.map(([p, n]) => `${p} ${points(n)}`).join(' · ')}`
      }));
  };
  const make = {
    silly: () =>
      take(rows, 'silly', () => true, popular, others).map(x => ({
        q: quarter.silly[1](x.title),
        a: 'Das habt ihr entschieden.',
        funny: true
      })),
    // the first half of one title and the second half of another
    crash: () => {
      const half = x => Math.ceil(words(base(x.title)).length / 2),
        fits = x => words(base(x.title)).length >= 2 && base(x.title).length <= 60;
      const picked = known(take(rows * 2, 'crash', fits, popular, others));
      return picked.length < rows * 2
        ? []
        : values.map((_, r) => {
            const [a, b] = [picked[r * 2], picked[r * 2 + 1]];
            const title = [...words(base(a.title)).slice(0, half(a)), ...words(base(b.title)).slice(-half(b))].join(
              ' '
            );
            return {
              q: `Zwei Serien sind zusammengestoßen. Welche?\n„${title}“`,
              a: `${a.title}\n${b.title}`,
              parts: [a.title, b.title]
            };
          });
    },
    // the longest word of a title replaced, two of them when it is worth more
    swap: () =>
      known(
        take(rows, 'swap', x => words(base(x.title)).length >= 3 && base(x.title).length <= 80, popular, others)
      ).map((x, r) => {
        const list = words(base(x.title)),
          gone = [...list.keys()]
            .sort((a, b) => list[b].length - list[a].length)
            .slice(0, r > 1 && list.length > 4 ? 2 : 1);
        return {
          q: `Wie heißt die Serie richtig?\n„${list.map((w, i) => (gone.includes(i) ? w.replace(/[\p{L}\p{N}'’-]+/u, quarter.word) : w)).join(' ')}“`,
          a: x.title
        };
      }),
    accused: () =>
      alone(
        -1,
        'accused',
        (t, n, mean) =>
          `Angeklagt wegen schlechten Geschmacks: Wer gab „${t}“ nur ${n} von 10?\nDer Rest gibt im Schnitt ${mean}.`
      ),
    fan: () =>
      alone(
        1,
        'fan',
        (t, n, mean) => `Der Rest gibt „${t}“ im Schnitt ${mean} von 10. Wer sitzt mit ${n} ganz allein im Fanclub?`
      ),
    fake: () => {
      const real = take(rows - 2, 'real', x => x.title.length >= 38 && x.title.length <= 110, inYear, all);
      return mix(
        [
          ...real.map(x => ({ q: `„${x.title}“`, a: `Echt. Lief bei euch im ${x.season}.` })),
          ...mix(BOARD_FAKES, 'fake')
            .slice(0, 2)
            .map(t => ({ q: `„${t}“`, a: 'Erfunden!' }))
        ],
        'truth'
      );
    }
  };
  const names = {
    silly: quarter.silly[0],
    crash: 'Titel-Unfall',
    swap: `Alles mit ${quarter.word}`,
    accused: 'Unter Anklage',
    fan: 'Fanclub mit einem Mitglied',
    fake: 'Echt oder erfunden?'
  };
  const kinds = ['silly', ...new Set([...(only ? [quarter.extra] : []), ...mix(Object.keys(make).slice(1), 'kinds')])];
  // what round 1 had already comes last
  for (const kind of kinds.sort((a, b) => Number(old.includes(names[a])) - Number(old.includes(names[b])))) {
    if (cats.length === 5) break;
    const clues = make[kind]();
    if (clues.length === rows) cats.push([names[kind], clues]);
  }
  if (cats.length < 5) return null;

  // one person alone answers a Daily Double: no vote, no names to share
  const doubles = mix(
    cats.flatMap(([, clues], c) => (clues[0].funny || clues[0].parts ? [] : [c])),
    'dd'
  )
    .slice(0, 2)
    .map((c, i) => `${c}-${2 + (hashSeed(seed + ':row' + i) % (rows - 2))}`);
  const season = only ? inYear[0].season : String(year);
  return {
    title: `Euer ${season}`,
    covers,
    categories: mix(cats, 'order').map(([name, clues]) => ({
      name,
      clues: clues.map((k, r) => ({
        value: values[r],
        ...k,
        dd: doubles.includes(`${cats.findIndex(c => c[0] === name)}-${r}`)
      }))
    })),
    final: silliestFinal(inYear, only ? `im ${season}` : `im Jahr ${season}`, hashSeed(seed + ':final'))
  };
}

// The final: something nobody can know, counted from the plan's own titles. The host gives the stake to whoever is closest
function silliestFinal(shows, when, pick) {
  const titles = [...new Set(shows.filter(x => x.people.length).map(x => x.title))],
    count = (t, letters) => t.match(letters)?.length || 0,
    sum = letters => titles.reduce((n, t) => n + count(t, letters), 0),
    longest = [...titles].sort((a, b) => count(b, /\p{L}/gu) - count(a, /\p{L}/gu))[0];
  const [q, n, more] = [
    [
      'Wie viele Buchstaben haben alle Titel zusammen, die {when} auf eurem Plan standen?',
      sum(/\p{L}/gu),
      `${titles.length} Titel`
    ],
    [
      'Wie oft kommt der Buchstabe E in den Titeln vor, die {when} auf eurem Plan standen?',
      sum(/e/giu),
      `${titles.length} Titel`
    ],
    ['Wie viele Buchstaben hat der längste Titel, der {when} auf eurem Plan stand?', count(longest, /\p{L}/gu), longest]
  ][pick % 3];
  return {
    category: 'Das kann keiner wissen',
    q: `${q.replace('{when}', when)}\nAm nächsten dran gewinnt den Einsatz.`,
    a: `${n.toLocaleString('de-DE')}\n${more}`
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
