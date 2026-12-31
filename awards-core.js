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
      ['disappointment', 'Größte Enttäuschung'],
      ['underdog', 'Bester Geheimtipp'],
      ['finale', 'Bestes Finale', 'end'],
      ['worst', 'Schlechtester Anime der Season']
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
      ['waifu', 'Best Waifu', 'char:Female'],
      ['husbando', 'Best Husbando', 'char:Male'],
      ['group', 'Beste Gruppe'] // picked by its anime, so equal votes add up
    ]
  ],
  [
    'Handwerk',
    [
      ['animation', 'Beste Animation'],
      ['soundtrack', 'Bester Soundtrack'],
      ['voicecast', 'Best Voice Cast'],
      ['design', 'Bestes Charakterdesign'],
      ['fight', 'Beste Kampfszene'],
      ['opening', 'Bestes Opening', 'theme:OP'],
      ['ending', 'Bestes Ending', 'theme:ED']
    ]
  ],
  ['Ceddl of the Year', [['ceddl', 'Ceddl of the Year', 'ceddl']]]
];
// two casts of a show, told apart on the ballot
const CATEGORY_HINTS = {
  group: 'Alle Figuren eines Anime zusammen',
  voicecast: 'Alle Stimmen eines Anime zusammen'
};
// Eurovision style: three places per category
const POINTS = [12, 10, 8];
const CUSTOM_KIND_LABEL = { show: 'Anime', char: 'Figur', free: 'Freitext' };

// A Guckplan column shared by two people still gives each of them a ballot of their own
const BALLOT_PEOPLE = { MaRyo: ['Marvin', 'Ryo'] };
const voters = names => names.flatMap(name => BALLOT_PEOPLE[name] || [name]);

const yearlySeason = name => /^Jahr 20\d{2}$/.test(name);
const picksOf = value => (Array.isArray(value) ? value : value ? [value] : []).map(v => String(v || ''));

// The category groups of a season: the fixed ones, "… des Jahres" instead of "… der Season" in a year, then the group's own
function awardCategories(custom, yearly) {
  const base = AWARD_GROUPS.map(([group, list]) => [
    group,
    list.map(([id, label, kind]) => [id, yearly ? label.replace('der Season', 'des Jahres') : label, kind])
  ]);
  if (custom?.length)
    base.push([
      'Eigene Kategorien',
      custom.map(c => [c.id, c.name || c.label, c.kind === 'show' ? undefined : c.kind])
    ]);
  return base;
}

// the show after "Auflösen": the big ones last
const LAST = ['worst', 'ceddl', 'best'];
function revealOrderOf(cats) {
  return [...cats.filter(([id]) => !LAST.includes(id)), ...LAST.flatMap(last => cats.filter(([id]) => id === last))];
}

// Points per category: 12 / 10 / 8 by place; ties go to more 12s, then more 10s (as at the Eurovision). Still level:
// the group's rating decided at Auflösen (ties, from the helper: { category: { winners, ratings } }), a win can be
// shared; seasons revealed before that rule have no ties, there the alphabet decides.
function awardsResults(ballots, cats, ties) {
  const won = (id, title) => !!ties?.[id]?.winners.includes(title);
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
          won(id, b[0]) - won(id, a[0]) ||
          a[0].localeCompare(b[0], 'de')
      )
      .map(([title, s]) => [title, s.points]);
    return { id, label, ranked, top: ranked[0]?.[1] || 0, winners: ties?.[id]?.winners };
  });
}
// The order the ballots are read out in: of 40 seeded ones (the same on every device) the one that keeps another title
// ahead for longest, so the winner stands as late as the votes allow. Ballots without a pick here are left out.
function suspenseOrder(ballots, id, seed, ties) {
  const mine = (ballots || []).filter(b => picksOf(b.picks?.[id]).some(Boolean)),
    leader = list => awardsResults(list, [[id]], ties)[0].ranked[0][0];
  let best = [],
    latest = -1;
  for (let n = 0; n < 40 && latest < mine.length - 1; n++) {
    const order = seededOrder(
      mine.map(b => b.person),
      `${seed}:${n}`
    ).map(person => mine.find(b => b.person === person));
    const winner = leader(order);
    let open = order.length - 1; // after so many ballots somebody else still led
    while (open > 0 && leader(order.slice(0, open)) === winner) open--;
    if (open > latest) {
      latest = open;
      best = order;
    }
  }
  return best;
}
const winnersOf = r => (r.ranked.length ? r.winners || [r.ranked[0][0]] : []);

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

// Which AniList entry is a Guckplan show? The Sheet writes titles its own way ("Kaiyu" for "Kaiyuu", a cut-off end), so
// after the exact title the closest spelling counts, but only with the same numbers in it (season 2 is not season 3).
const titleNumbers = t =>
  (
    String(t)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\biii\b/g, '3')
      .replace(/\bii\b/g, '2')
      .replace(/\biv\b/g, '4')
      .match(/\d+/g) || []
  )
    .map(Number)
    .filter(n => n > 1 && !(n > 1990 && n < 2100))
    .sort((a, b) => a - b)
    .join();
function likeness(a, b) {
  const pairs = s => Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2));
  const left = pairs(a),
    rest = pairs(b),
    size = left.length + rest.length;
  let same = 0;
  for (const p of left) {
    const i = rest.indexOf(p);
    if (i >= 0) {
      same++;
      rest.splice(i, 1);
    }
  }
  return size ? (2 * same) / size : 0;
}
// names: the show's titles; entries: [{ names, … }]; the matching entry or null
function matchTitle(names, entries) {
  const mine = names.filter(Boolean).map(t => ({ key: norm(t), numbers: titleNumbers(t) }));
  const exact = entries.find(e => e.names.some(n => mine.some(m => m.key && m.key === norm(n))));
  if (exact) return exact;
  let best = null,
    top = 0.8;
  for (const e of entries)
    for (const n of e.names) {
      const key = norm(n),
        numbers = titleNumbers(n);
      for (const m of mine) {
        if (m.numbers !== numbers || Math.min(m.key.length, key.length) < 8) continue;
        // too different in length to get over the best so far: no need to compare
        if (
          (2 * Math.min(m.key.length, key.length)) / (m.key.length + key.length) <= top &&
          !m.key.startsWith(key) &&
          !key.startsWith(m.key)
        )
          continue;
        const score = m.key.startsWith(key) || key.startsWith(m.key) ? 0.9 : likeness(m.key, key);
        if (score > top) {
          top = score;
          best = e;
        }
      }
    }
  return best;
}
