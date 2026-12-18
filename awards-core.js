'use strict';
// Seasonal Anime Awards, part 1 of 2: the categories and the rules (points, ties, the reveal order, the deadline
// text, the seeded order), without the page; awards.js (loaded after it) holds the page. Both share one global scope.

// Categories like the Crunchyroll Anime Awards, in groups. The kind decides what can be picked: a show from
// the Guckplan (genre or new/sequel filters when AniList knows the show), a character of the season's shows
// ("Name (Anime)"), a couple of two characters, an opening or ending (AnimeThemes; the show itself while its
// songs aren't known), or a Ceddl candidate collected over the season.
const AWARD_GROUPS = [
  [
    'Hauptpreise',
    [
      ['best', 'Anime der Season'],
      ['new', 'Beste neue Serie', 'new'],
      ['sequel', 'Beste Fortsetzung', 'sequel'],
      ['surprise', 'Größte Überraschung', 'start'],
      ['finale', 'Bestes Finale', 'end']
    ]
  ],
  [
    'Genres',
    [
      ['action', 'Bester Action-Anime', 'genre:Action'],
      ['comedy', 'Beste Comedy', 'genre:Comedy'],
      ['romance', 'Beste Romanze', 'genre:Romance'],
      ['drama', 'Bestes Drama', 'genre:Drama'],
      ['fantasy', 'Bestes Fantasy / Isekai', 'genre:Fantasy'],
      ['sliceoflife', 'Bestes Slice of Life', 'genre:Slice of Life']
    ]
  ],
  [
    'Figuren',
    [
      ['protagonist', 'Beste Hauptfigur', 'char:MAIN'],
      ['supporting', 'Beste Nebenfigur', 'char:SUPPORTING'],
      ['villain', 'Bester Bösewicht', 'char'],
      ['couple', 'Bestes Paar', 'couple'],
      ['waifu', 'Best Waifu', 'char:Female']
    ]
  ],
  [
    'Handwerk',
    [
      ['animation', 'Beste Animation'],
      ['soundtrack', 'Bester Soundtrack'],
      ['design', 'Bestes Charakterdesign'],
      ['fight', 'Beste Kampfszene'],
      ['opening', 'Bestes Opening', 'theme:OP'],
      ['ending', 'Bestes Ending', 'theme:ED']
    ]
  ],
  ['Ceddl of the Year', [['ceddl', 'Ceddl of the Year', 'ceddl']]]
];
// Eurovision style: three places per category
const POINTS = [12, 10, 8];
const CUSTOM_KIND_LABEL = { show: 'Anime', char: 'Figur', free: 'Freitext' };

// A Guckplan column shared by two people still gives each of them a ballot of their own
const BALLOT_PEOPLE = { MaRyo: ['Marvin', 'Ryo'] };
const voters = names => names.flatMap(name => BALLOT_PEOPLE[name] || [name]);

const yearlySeason = name => /^Jahr 20\d{2}$/.test(name);
const picksOf = value => (Array.isArray(value) ? value : value ? [value] : []).map(v => String(v || ''));

// The category groups of a season: the fixed ones, "Anime des Jahres" in a year, then the group's own
function awardCategories(custom, yearly) {
  const base = AWARD_GROUPS.map(([group, list]) => [
    group,
    list.map(([id, label, kind]) => [id, id === 'best' && yearly ? 'Anime des Jahres' : label, kind])
  ]);
  if (custom?.length)
    base.push([
      'Eigene Kategorien',
      custom.map(c => [c.id, c.name || c.label, c.kind === 'show' ? undefined : c.kind])
    ]);
  return base;
}

// the show after "Auflösen": the big ones last
function revealOrderOf(cats) {
  return [
    ...cats.filter(([id]) => id !== 'best' && id !== 'ceddl'),
    ...cats.filter(([id]) => id === 'ceddl'),
    ...cats.filter(([id]) => id === 'best')
  ];
}

// Points per category: 12 / 10 / 8 by place; ties go to more 12s, then more 10s (as at the Eurovision)
function awardsResults(ballots, cats) {
  return cats.map(([id, label]) => {
    const score = new Map();
    for (const b of ballots || [])
      picksOf(b.picks?.[id]).forEach((title, i) => {
        if (!title || i >= POINTS.length) return;
        const s = score.get(title) || { points: 0, places: [0, 0, 0] };
        s.points += POINTS[i];
        s.places[i]++;
        score.set(title, s);
      });
    const ranked = [...score]
      .sort(
        (a, b) =>
          b[1].points - a[1].points ||
          b[1].places[0] - a[1].places[0] ||
          b[1].places[1] - a[1].places[1] ||
          a[0].localeCompare(b[0], 'de')
      )
      .map(([title, s]) => [title, s.points]);
    return { id, label, ranked, top: ranked[0]?.[1] || 0 };
  });
}
const winnersOf = r => (r.ranked.length ? [r.ranked[0][0]] : []);

function deadlineText(state) {
  const at = Date.parse(state?.closesAt || '');
  if (!at) return '';
  const day = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
  return state.closed
    ? 'Abstimmung geschlossen seit ' + day.format(at) + ' · Auflösen geht weiter'
    : 'Abstimmen bis ' + day.format(at - 1);
}

function seededOrder(names, seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return names
    .map(n => {
      let x = h;
      for (const c of n) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
      return [x >>> 0, n];
    })
    .sort((a, b) => a[0] - b[0])
    .map(([, n]) => n);
}
