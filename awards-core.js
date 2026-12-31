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
// The order the ballots are read out in: of 40 seeded ones (the same on every device) the one that keeps another title
// ahead for longest, so the winner stands as late as the votes allow. Ballots without a pick here are left out.
function suspenseOrder(ballots, id, seed) {
  const mine = (ballots || []).filter(b => picksOf(b.picks?.[id]).some(Boolean)),
    leader = list => awardsResults(list, [[id]])[0].ranked[0][0];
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

// What AniList and AnimeThemes know: asked by the Morgenlauf for the whole group (tools/awards-data.mjs → awards/*.json)
// and by the page itself where such a file is missing; both bring their own anilist().
// Everything AniList lists for a season, all formats (movies, ONAs, specials): eligible even when not in the Guckplan
// shortcut: popularity >= 1000 drops kids' shows and minis (about 85 of 120 entries stay), lower it if something is missing
const INFO_FIELDS =
  'id format startDate { year month } title { romaji english } episodes coverImage { medium } genres relations { edges { relationType } } characters(sort: [ROLE, RELEVANCE], perPage: 25) { pageInfo { hasNextPage } edges { role node { name { full } gender } } }';
// kept short, a year has thousands of characters: [name, role]; the gender only when known
const slimChars = edges =>
  (edges || []).filter(e => e.node?.name?.full).map(e => [e.node.name.full, e.role, e.node.gender || undefined]);
const slimMedia = m => ({
  id: m.id,
  names: [m.title?.english, m.title?.romaji].filter(Boolean),
  genres: m.genres || [],
  prequel: (m.relations?.edges || []).some(e => e.relationType === 'PREQUEL'),
  episodes: m.episodes,
  start: m.startDate,
  cover: m.coverImage?.medium || '',
  film: m.format === 'MOVIE',
  chars: slimChars(m.characters?.edges),
  next: m.characters?.pageInfo?.hasNextPage ? 2 : 0 // the page of characters still to ask for
});
const infoPage = async (query, variables) => (await anilist(query, variables, null, { timeout: 30000 }))?.Page || {};
async function askPart(s) {
  if (s.ids) {
    const list = [];
    for (let i = 0; i < s.ids.length; i += 50)
      list.push(
        ...((
          await infoPage(
            `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${INFO_FIELDS} } } }`,
            { ids: s.ids.slice(i, i + 50) }
          )
        ).media || [])
      );
    return list.map(slimMedia);
  }
  const list = [];
  for (let page = 1; page <= 4; page++) {
    const p = await infoPage(
      `query (${s.from ? '$from: FuzzyDateInt, $to: FuzzyDateInt' : '$season: MediaSeason, $year: Int'}, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(${s.from ? 'format: MOVIE, startDate_greater: $from, startDate_lesser: $to' : 'season: $season, seasonYear: $year'}, type: ANIME, isAdult: false, popularity_greater: 999, sort: POPULARITY_DESC) { ${INFO_FIELDS} } } }`,
      { ...s, page }
    );
    list.push(...(p.media || []));
    if (!p.pageInfo?.hasNextPage) break;
  }
  return list.map(slimMedia);
}
// shows with more than 25 characters: the next pages (up to 100 per show), 20 shows per request
async function askChars(shows) {
  for (let todo; (todo = shows.filter(m => m.next).slice(0, 20)).length; ) {
    const data = await anilist(
      `query { ${todo.map(m => `m${m.id}: Media(id: ${m.id}) { characters(sort: [ROLE, RELEVANCE], page: ${m.next}, perPage: 25) { pageInfo { hasNextPage } edges { role node { name { full } gender } } } }`).join(' ')} }`
    );
    for (const m of todo) {
      const c = data?.['m' + m.id]?.characters;
      m.chars.push(...slimChars(c?.edges));
      m.next = c?.pageInfo?.hasNextPage && m.next < 4 ? m.next + 1 : 0;
    }
  }
}

// Openings and endings from AnimeThemes.moe (by AniList id). A theme's first
// version without NSFW marking gives the song to listen to.
function themesFrom(anime) {
  return (anime?.themes || [])
    .filter(t => t.type === 'OP' || t.type === 'ED')
    .map(t => {
      const entries = t.entries || [],
        entry = entries.find(e => !e.nsfw) || entries[0];
      return {
        type: t.type,
        seq: t.sequence || 0,
        slug: t.slug || t.type + (t.sequence || ''),
        song: t.song?.title?.romaji || 'ohne Titel',
        artists: (t.song?.staff || [])
          .map(s => s.artist?.name?.main)
          .filter(Boolean)
          .join(', '),
        audio: entry?.videos?.nodes?.find(v => v.audio?.link)?.audio.link || ''
      };
    })
    .sort((a, b) => a.type.localeCompare(b.type) || a.seq - b.seq)
    .map(({ seq, ...t }) => t);
}
// AnimeThemes switched its old JSON:API off (503, autumn 2026). Its GraphQL API runs at two addresses with slightly
// different names; the first is the documented one, the aliases make both answers look the same.
const THEME_SOURCES = [
  {
    url: 'https://rs.animethemes.moe/graphql',
    find: 'filterAnimeByExternalSite',
    names: ['themes', 'entries', 'staff'],
    year: (fields, year, after) => [
      `query ($year: Int, $after: String) { list: animeConnection(filter: { year: $year }, pagination: { first: 100, after: $after }) { pageInfo { hasNextPage endCursor } nodes { ${fields} } } }`,
      { year, after }
    ],
    next: list => list.pageInfo.hasNextPage && list.pageInfo.endCursor
  },
  {
    url: 'https://graphql.animethemes.moe/',
    find: 'findAnimeByExternalSite',
    names: ['animethemes', 'animethemeentries', 'performances'],
    year: (fields, year, page) => [
      `query ($year: Int, $page: Int) { list: animePagination(year: $year, first: 100, page: $page) { paginatorInfo { hasMorePages currentPage } nodes: data { ${fields} } } }`,
      { year, page: page || 1 }
    ],
    next: list => list.paginatorInfo.hasMorePages && list.paginatorInfo.currentPage + 1
  }
];
const themeFields = ([themeField, entryField, staffField]) =>
  `title { romaji english } synonyms { text } resources { nodes { site externalId } } themes: ${themeField} { type sequence slug song { title { romaji } staff: ${staffField} { artist { name { main } } } } entries: ${entryField} { nsfw videos { nodes { audio { link } } } } }`;
async function askThemes({ url }, query, variables) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ query, variables })
  });
  if (!res.ok) throw new Error('AnimeThemes HTTP ' + res.status);
  const { data, errors } = await res.json();
  if (!data?.list) throw new Error('AnimeThemes: ' + (errors?.[0]?.message || 'keine Antwort'));
  return data.list;
}
const themesById = (source, ids) =>
  askThemes(
    source,
    `query ($ids: [Int!]) { list: ${source.find}(site: ANILIST, id: $ids) { ${themeFields(source.names)} } }`,
    { ids }
  );
async function themesOfYear(source, year) {
  const all = [];
  let at = null;
  do {
    const list = await askThemes(source, ...source.year(themeFields(source.names), year, at));
    all.push(...list.nodes);
    at = source.next(list);
  } while (at);
  return all;
}
