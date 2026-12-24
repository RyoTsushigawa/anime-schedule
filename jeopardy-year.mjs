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
// how the two readers of "Die Synchronsprecher sind krank" have to sound: {r} in a clue, drawn anew for each board
const VOICES = [
  'wie ein Fußballkommentator',
  'wie ein enttäuschter Vater',
  'beleidigter Kundenservice',
  'müder Nachrichtensprecher',
  'wie ein Navi',
  'wie eine Märchentante',
  'Popstar mit 40 Fieber',
  'wie auf dem Fischmarkt',
  'Pfarrer bei der Predigt',
  'Pilot bei Turbulenzen',
  'Teenager, gerade geweckt',
  'geflüstert, als schliefe ein Baby',
  'Wahrsagerin vom Jahrmarkt',
  'Verkäufer im Teleshopping',
  'Detektiv im Regen',
  'Roboter, der Gefühle übt'
];

// "Medalist" → "M·······": the title's letters, for the clue worth half the points
const letters = t =>
  words(base(t))
    .slice(0, 9)
    .map(w => w.replace(/[\p{L}\p{N}]/gu, (x, i) => (i ? '·' : x)))
    .join('  ');

// The fields of a ready board: the last one is meant to hurt
export const YEAR_VALUES = [...DEFAULT_VALUES, 1000];

// What each quarter does on its own, on top of its written categories. silly: a round of "Lustigste Antwort gewinnt", every
// field another task, the last one for the dearest field; mixed: the category made from data; word: what sneaks into titles;
// photos: the pictures (coverCategory), [kind (jeopardy-photos.mjs), question] from the easiest to the hardest
const QUARTERS = {
  winter: {
    silly: [
      'Knapp daneben',
      'Fasst „{t}“ in einem Satz zusammen. So falsch wie möglich.',
      'Was wünscht sich die Hauptfigur aus „{t}“ zu Weihnachten, und was bekommt sie stattdessen?',
      'Ein Nachbar beschwert sich schriftlich über die Figuren aus „{t}“. Was steht im Brief?',
      '„{t}“ wird ein Brettspiel. Welche Regel führt garantiert zum Streit?',
      'Mit welcher Ausrede sagt jemand aus „{t}“ das große Finale ab?',
      'Welche Lebensweisheit aus „{t}“ steht im Glückskeks?',
      'Fasst „{t}“ in genau fünf Wörtern zusammen, die alle mit demselben Buchstaben anfangen.'
    ],
    mixed: 'Schrottwichteln',
    word: 'Glühwein',
    photos: [
      'Fotos der Weihnachtsfeier',
      ['polaroid', 'Von der Weihnachtsfeier. Der Chef hat fotografiert.'],
      ['pass', 'Bewerbung als Weihnachtsmann. „Bart nicht erkennbar.“'],
      ['radar', 'Zu schnell mit dem Firmenschlitten.'],
      ['call', 'Wollte sich nur kurz zuschalten.'],
      ['sketch', 'Hat das ganze Buffet allein leergegessen.'],
      ['xray', 'Christbaumkugel verschluckt. Der Arzt sagt: „Hübsch.“']
    ]
  },
  spring: {
    silly: [
      'Das hat keiner bestellt',
      '„{t}“ bekommt einen Kinofilm, den niemand bestellt hat. Wie heißt er?',
      'Eure Oma hat fünf Minuten „{t}“ gesehen. Was erzählt sie beim Kaffee?',
      'Für welche Ordnungswidrigkeit bekommt jemand aus „{t}“ einen Bußgeldbescheid?',
      'Es gibt eine Selbsthilfegruppe zu „{t}“. Wie stellt sich das erste Mitglied vor?',
      'Das Opening von „{t}“ wird ein Schlager. Wie geht die erste Zeile?',
      'Was steht auf dem Autoaufkleber der Hauptfigur aus „{t}“?',
      '„{t}“ als Haiku: fünf, sieben, fünf Silben. Ein Dönerspieß muss vorkommen.'
    ],
    mixed: 'Kuddelmuddel',
    word: 'Spargel',
    photos: [
      'Fotos vom Amt',
      ['pass', 'Neuer Personalausweis, neuer Versuch. Das Amt sagt nein.'],
      ['polaroid', 'Das Gesicht muss laut Amt „überwiegend sichtbar“ sein.'],
      ['call', 'Termin aus Personalmangel online.'],
      ['radar', 'Ausrede: „Ich war spät dran für die Handlung.“'],
      ['sketch', 'Hat im Wartezimmer alle Nummern gezogen.'],
      ['xray', 'Das Amt verlangt jetzt auch ein Bild „von innen“.']
    ]
  },
  summer: {
    silly: [
      'Sommerloch',
      '„{t}“ macht jetzt Werbung. Wofür, und mit welchem Spruch?',
      'Die Hauptfigur aus „{t}“ schreibt eine Postkarte aus dem Urlaub. Was steht drauf?',
      'Die Figuren aus „{t}“ kommen ins Freibad. Was ruft der Bademeister?',
      '„{t}“ wird eine Eissorte. Wie heißt sie, und wonach schmeckt sie?',
      '„{t}“ wird wegen einer einzigen Szene abgesetzt. Was ist passiert?',
      'Welche Frage zu „{t}“ kommt in der Abiturprüfung dran?',
      'Vier Zeilen über „{t}“, und jede reimt sich auf „Sonnenbrand“.'
    ],
    mixed: 'Wundertüte',
    word: 'Bratwurst',
    photos: [
      'Urlaubsfotos',
      ['polaroid', '„Machen Sie bitte ein Foto von uns?“ Er hat eins gemacht.'],
      ['radar', 'Erinnerung an die Anreise. Kam per Post.'],
      ['pass', 'Am Flughafen aussortiert. Der Beamte hat lange gelacht.'],
      ['call', 'Das Hotel wirbt mit „WLAN fast überall“.'],
      ['sketch', 'Reserviert um fünf Uhr früh alle Liegen.'],
      ['xray', 'Vom Klippenspringen. Es war das Nichtschwimmerbecken.']
    ]
  },
  fall: {
    silly: [
      'Wrong Answers Only',
      'Worum ging es in „{t}“ wirklich?',
      'Die Hauptfigur aus „{t}“ bekommt ihr Arbeitszeugnis. Was steht drin?',
      '„{t}“ läuft jetzt im Vorabendprogramm vom ZDF. Wie heißt die Serie dort?',
      'Jemand aus „{t}“ ruft beim Kundendienst an. Mit welchem Problem?',
      'Die Figuren aus „{t}“ sitzen in der Bahn. Welche Durchsage kommt?',
      '„{t}“ wird ein Gericht im Dönerladen. Wie heißt es, und was ist drin?',
      'Erklärt „{t}“ in einem Satz, in dem kein einziges E vorkommt.'
    ],
    mixed: 'Süßes oder Saures',
    word: 'Kürbis',
    photos: [
      'Beweisfotos',
      ['radar', 'Zu schnell mit dem Einkaufswagen.'],
      ['polaroid', 'Vom Tatort. Der Daumen ist inzwischen verhaftet.'],
      ['pass', 'Nicht einmal der Fälscher wollte ihn zurück.'],
      ['call', 'Zeugenaussage. Mehr kam leider nicht an.'],
      ['sketch', 'Der Zeuge zeichnet sonst nur Pferde.'],
      ['xray', 'Hat laut Zeugen „alle Süßigkeiten auf einmal“ gegessen.']
    ]
  }
};

// How the categories made from data are played, in one sentence
const HOW = {
  silly: 'Alle schreiben die lustigste Antwort, dann stimmt ihr ab.',
  mixed: 'Jedes Feld ist ein anderes Rätsel aus eurem Guckplan.',
  crash: 'Zwei Titel sind zusammengestoßen. Nennt beide.',
  swap: 'In den Titel hat sich ein falsches Wort geschlichen. Wie heißt er richtig?',
  fan: 'Eine Person liebt den Anime, der Rest nicht. Wer ist es?',
  fake: 'Ein Titel ist erfunden. Findet ihn.',
  photos: 'Auf jedem Foto steckt ein Cover. Von welchem Anime?'
};

// jeopardy-jokes.json: { seasons: { 'fall-2026': base64 of [{ name, kind, how, steps, clues: [[title, question, { why, fake }]] }] } }, the cheapest
// clue first, the dearest last; kind: a board takes different ones; steps: the question appears line by line; how: the category in one
// sentence; why: for the answer, [words of the question, why they fit], the decisive one last; fake: a
// fake-out shown before the question; {r} in a question: a voice for the reader.
// boards: { name: base64 of a finished board }, offered as they are (READY in jeopardy.mjs).
// Not a secret, only so nobody who wants to play reads the answers in passing (tools/jeopardy-jokes.mjs)
export const readJokes = text =>
  JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text), c => c.charCodeAt(0))));

// → a game for normalizeGame(), or null when there is too little. seed: another board each time;
// only: a season's key ('fall-2026') for a board about that season instead of the whole year;
// values: one per row, five or more, the last one the dearest; jokes: jeopardy-jokes.json; rated: the items of quiz-scores.json;
// before: the board of round 1, whose shows and categories don't come again
export function yearBoard(
  chronicle,
  year,
  seed,
  only = '',
  values = YEAR_VALUES,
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
  // per shows for each row, the first row from the best known ones (most people had them), the last from the least known
  // on the year's board every season gets its turn, turn: which one is first
  const seasons = only ? [] : mix([...new Set(inYear.map(x => x.seasonKey))], 'seasons');
  const ladder = (per, name, fits, pool, more, turn = 0) => {
    const open = [],
      add = list => {
        for (const x of mix(list, name))
          if (fresh(x.title) && fits(x) && !open.some(y => y.key === x.key)) open.push(x);
      };
    add(pool);
    if (open.length < rows * per) add(more);
    if (open.length < rows * per) return [];
    open.sort((a, b) => b.people.length - a.people.length);
    return values.map((_, r) => {
      const from = Math.floor((r * open.length) / rows),
        tier = open.slice(from, Math.floor(((r + 1) * open.length) / rows));
      const now = seasons.length ? seasons[(r + turn) % seasons.length] : '',
        left = list => list.filter(x => !used.has(x.key)),
        ofNow = list => left(list).filter(x => !now || x.seasonKey === now),
        near = [
          ...ofNow(mix(tier, name + r)),
          ...(r < rows / 2 ? ofNow(open) : ofNow(open).reverse()),
          ...left(tier),
          ...left(open)
        ];
      const picked = [...new Set(near)].slice(0, per);
      for (const x of picked) used.add(x.key);
      return picked;
    });
  };
  const season = only ? inYear[0].season : String(year),
    when = only ? `im ${season}` : `im Jahr ${season}`,
    planned = inYear.filter((x, i) => x.people.length && inYear.findIndex(y => y.title === x.title) === i);
  const popular = inYear.filter(x => x.people.length >= 3),
    others = all.filter(x => x.people.length >= 4);

  // the written categories: three of the season, or one of each season of the year. Of a few mixes the one with the most
  // different kinds: a police report next to an insurance claim is the same joke twice
  const written = Object.entries(jokes?.seasons || {})
    .filter(([key]) => (only ? key === only : key.endsWith(`-${year}`)))
    .flatMap(([key, text]) => readJokes(text).map(c => ({ ...c, key })));
  const pick = name => {
    const picked = [],
      gone = new Set();
    for (const c of mix(written, name)) {
      if (picked.length === (only ? 3 : 4)) break;
      if (old.includes(c.name) || picked.some(x => x.name === c.name || (!only && x.key === c.key))) continue;
      const left = c.clues.filter(([title]) => fresh(title) && !gone.has(series(title)));
      if (left.length < rows) continue;
      // from the easiest to the hardest, whatever is over falls out in between
      const open = values.map((_, r) => left[Math.ceil((r * (left.length - 1)) / (rows - 1))]);
      for (const [title] of open) gone.add(series(title));
      picked.push({ ...c, open });
    }
    return picked;
  };
  const sorts = list => list.length * 10 + new Set(list.map(c => c.kind || c.name)).size;
  const voices = mix(VOICES, 'voices');
  const cats = Array.from({ length: 16 }, (_, i) => pick('written' + i))
    .reduce((best, x) => (sorts(x) > sorts(best) ? x : best))
    .map(({ name, open, steps, key, how }) => {
      for (const [title] of open) used.add(series(title));
      let turn = 0;
      const from = inYear.find(x => x.seasonKey === key).season;
      return [
        name,
        open.map(([a, q, more], r) => ({
          q: q.replace(/\{r\}/g, () => voices[turn++ % voices.length]),
          a,
          ...(steps && { steps }),
          ask: `Gesucht: ein Anime aus eurem ${from}`,
          ...(r > 1 && { hint: letters(a) }),
          ...(more?.why && { why: more.why }),
          ...(more?.fake && { fake: more.fake })
        })),
        how
      ];
    });
  // for coverCategory(): twice as many as fit, AniList won't know every one; one of each row first
  const pairs = ladder(2, 'covers', () => true, popular, others, 2);
  const covers = [0, 1]
    .flatMap(i => pairs.map(p => p[i]))
    .map(x => ({
      title: x.title,
      names: x.names,
      people: x.people.length
    }));

  const make = {
    silly: () => {
      const tasks = [...mix(quarter.silly.slice(1, -1), 'tasks').slice(0, rows - 1), quarter.silly.at(-1)];
      return ladder(1, 'silly', () => true, popular, others).map(([x], r) => ({
        q: tasks[r % tasks.length].replace('{t}', () => x.title),
        a: 'Das habt ihr entschieden.',
        funny: true
      }));
    },
    // the beginning of one title and the end of another, less of both when it is worth more
    crash: () =>
      ladder(2, 'crash', x => words(base(x.title)).length >= 2 && base(x.title).length <= 60, popular, others).map(
        ([a, b], r) => {
          const part = (x, cut) => {
            const list = words(base(x.title));
            let n = Math.max(1, Math.round(list.length * (0.75 - Math.min(r, 4) * 0.1)));
            // "The" or "of a" alone says nothing
            while (n < list.length && plain(cut(list, n).join('')).length < 5) n++;
            return cut(list, n);
          };
          const title = [...part(a, (l, n) => l.slice(0, n)), ...part(b, (l, n) => l.slice(-n))].join(' ');
          return {
            q: `Zwei Serien sind zusammengestoßen. Welche?\n„${title}“`,
            a: `${a.title}\n${b.title}`,
            parts: [a.title, b.title]
          };
        }
      ),
    // the longest word of a title replaced, two or three of them when it is worth more
    swap: () =>
      ladder(1, 'swap', x => words(base(x.title)).length >= 3 && base(x.title).length <= 80, popular, others).map(
        ([x], r) => {
          const list = words(base(x.title)),
            gone = [...list.keys()]
              .sort((a, b) => list[b].length - list[a].length)
              .slice(0, Math.min(1 + Math.floor(r / 2), Math.floor(list.length / 2)));
          return {
            q: `Wie heißt die Serie richtig?\n„${list.map((w, i) => (gone.includes(i) ? w.replace(/[\p{L}\p{N}'’-]+/u, quarter.word) : w)).join(' ')}“`,
            a: x.title
          };
        }
      ),
    // someone alone with their score, 1.5 points or more above the others' average and 1 above the next
    fan: () => {
      const count = {},
        here = new Set(inYear.map(x => x.key));
      const cases = rated.flatMap(m => {
        const list = Object.entries(m.scores).sort((a, b) => b[1] - a[1]),
          [[who, score], ...rest] = list,
          mean = rest.reduce((sum, [, n]) => sum + n, 0) / rest.length,
          gap = score - mean;
        // nobody else near it, or the question has two answers
        return rest.length >= 3 && gap >= 15 && score - rest[0][1] >= 10
          ? [{ title: m.title, who, score, rest, mean, gap }]
          : [];
      });
      return take(
        rows,
        'fan',
        x => (count[x.who] || 0) < 2 && (count[x.who] = (count[x.who] || 0) + 1),
        cases.filter(x => here.has(series(x.title))),
        cases
      )
        .sort((a, b) => b.gap - a.gap)
        .map((x, r) => {
          // the suspects: two, three, four, then everyone who scored it, at last no names at all
          const others = mix(
              x.rest.map(([p]) => p),
              'fan' + x.title
            ),
            list = r > 3 ? [] : mix([x.who, ...(r < 3 ? others.slice(0, r + 1) : others)], 'fan' + r);
          return {
            q:
              `Der Rest gibt „${x.title}“ im Schnitt ${points(Math.round(x.mean))} von 10. Wer sitzt mit ${points(x.score)} ganz allein im Fanclub?` +
              (list.length ? `\n${list.join(' · ')}` : ''),
            a: `${x.who}\n${x.rest.map(([p, n]) => `${p} ${points(n)}`).join(' · ')}`
          };
        });
    },
    // one invented title among real ones: two to choose from at first, one more with each row
    fake: () => {
      const real = mix(
          inYear.filter(x => x.title.length >= 30 && x.title.length <= 80),
          'real'
        ),
        fakes = mix(BOARD_FAKES, 'fake');
      return real.length < rows + 1 || fakes.length < rows
        ? []
        : values.map((_, r) => ({
            q: `Welcher Titel ist erfunden?\n${mix(
              [fakes[r], ...Array.from({ length: r + 1 }, (_, i) => real[((r * (r + 1)) / 2 + i) % real.length].title)],
              'truth' + r
            )
              .map(t => `„${t}“`)
              .join('\n')}`,
            a: fakes[r]
          }));
    },
    // something counted from the plan: whoever is closest gets the points
    guess: () =>
      mix(
        [
          [`Wie viele Serien standen ${when} auf eurem Plan?`, planned.length],
          [
            `Wie viele Zusagen habt ihr alle zusammen ${when} in den Plan eingetragen?`,
            planned.reduce((n, x) => n + x.people.length, 0)
          ],
          [
            `Wie oft steht das Wort „the“ in den Titeln, die ${when} auf eurem Plan standen?`,
            planned.reduce((n, x) => n + words(x.title).filter(w => plain(w) === 'the').length, 0)
          ]
        ],
        'guess'
      ).map(([q, n]) => ({ q, a: String(n), guess: true })),
    // three titles and only one short word of each, found in no other title
    three: () => {
      const all = inYear.map(x => words(x.title).map(plain));
      const word = x =>
        words(base(x.title))
          .filter(w => plain(w).length > 3 && all.filter(list => list.includes(plain(w))).length === 1)
          .sort((a, b) => a.length - b.length)[0];
      const picked = take(3, 'three', x => words(base(x.title)).length > 1 && word(x), popular, others);
      return picked.length < 3
        ? []
        : [
            {
              q: `Drei Serien, von jeder ist nur ein Wort übrig. Welche drei?\n„${picked.map(word).join(' … ')}“`,
              a: picked.map(x => x.title).join('\n'),
              parts: picked.map(x => x.title)
            }
          ];
    },
    // every field another puzzle: one of each from above, as hard as its row
    mixed: () => {
      const clues = [];
      const add = (kind, r) => {
        const before = new Set(used),
          made = make[kind](),
          clue = made[Math.min(r, made.length - 1)];
        // only the shows of this one field are gone
        for (const key of [...used])
          if (!before.has(key) && !(clue && all.some(x => x.key === key && `${clue.q}\n${clue.a}`.includes(x.title))))
            used.delete(key);
        if (clue) clues.push(clue);
      };
      add('fake', 0);
      for (const kind of mix(['swap', 'guess', 'fan', 'crash'], 'mixed'))
        if (clues.length < rows - 1) add(kind, clues.length);
      add('three', rows - 1);
      return clues;
    }
  };
  const names = {
    silly: quarter.silly[0],
    mixed: quarter.mixed,
    crash: 'Titel-Unfall',
    swap: `Alles mit ${quarter.word}`,
    fan: 'Fanclub mit einem Mitglied',
    fake: 'Echt oder erfunden?'
  };
  // the whole categories made from data only stand in where something is missing
  const kinds = ['silly', 'mixed', ...mix(['crash', 'swap', 'fan', 'fake'], 'kinds')];
  // what round 1 had already comes last
  for (const kind of kinds.sort((a, b) => Number(old.includes(names[a])) - Number(old.includes(names[b])))) {
    if (cats.length === 5) break;
    const clues = make[kind]();
    if (clues.length === rows) cats.push([names[kind], clues, HOW[kind]]);
  }
  if (cats.length < 5) return null;

  // one person alone answers a Daily Double: no vote, no estimate, no names to share
  const doubles = mix(
    cats.flatMap(([, clues], c) => {
      const open = [...clues.keys()].filter(r => r > 1 && !clues[r].funny && !clues[r].parts && !clues[r].guess);
      return open.length ? [`${c}-${mix(open, 'row' + c)[0]}`] : [];
    }),
    'dd'
  ).slice(0, 2);
  return {
    title: `Euer ${season}`,
    covers,
    categories: mix(cats, 'order').map(([name, clues, how]) => ({
      name,
      how,
      clues: clues.map((k, r) => ({
        value: values[r],
        ...k,
        dd: doubles.includes(`${cats.findIndex(c => c[0] === name)}-${r}`)
      }))
    })),
    photos: quarter.photos,
    final: silliestFinal(inYear, when, hashSeed(seed + ':final'))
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

// The board's sixth category: a cover on six different, equally useless photos (jeopardy-photos.mjs), the whole one as the
// answer. ask: anilist() of common.js; photos: the board's; draw(kind, cover, row): the photo as a data: link, '' when it
// can't be drawn: then a blurred part of the cover. null when there are fewer covers than rows; the board works without it.
export async function coverCategory(covers, ask, loads, values = YEAR_VALUES, photos = QUARTERS.fall.photos, draw) {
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
  // the second one of a row stands in for its first, so the seasons stay even
  const rows = values.length,
    first = values.map((_, r) => found[r] || found[r + rows]),
    rest = found.filter(x => x && !first.includes(x)),
    picked = first
      .map(x => x || rest.shift())
      .filter(Boolean)
      .sort((a, b) => b.people - a.people),
    bait = rest[0]; // one cover more than needed: the fake-out
  if (picked.length < rows) return null;
  const [name, ...kinds] = photos;
  const clues = await Promise.all(
    picked.map(async (x, r) => {
      const [kind, text] = kinds[r === rows - 1 ? kinds.length - 1 : r % kinds.length],
        photo = (await draw?.(kind, x.image, r)) || '';
      return {
        value: values[r],
        q: `${text}\nAus welchem Anime ist das?`,
        a: x.title,
        qImg: photo || x.image,
        aImg: x.image,
        ...(!photo && { crop: Math.min(5, r + 1) }),
        ...(r > 1 && { hint: letters(x.title) }),
        ...(r === 3 && bait && { fake: 'Aus welchem Anime ist das?', fakeImg: bait.image })
      };
    })
  );
  if (clues[3]?.fake) clues[3].q = 'Das war nur die Deko. ' + clues[3].q;
  return { name, how: HOW.photos, clues };
}
