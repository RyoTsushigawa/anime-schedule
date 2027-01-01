// Profiles (profil.html?p=Name): one club card per person, read-only, from data the site already has.
// Rules (people, MaRyo, backlog, Awards, facts, tarot cards, stats, titles): profil-core.mjs. The only thing written is a
// person's own choice (title, one line, how they watch, favourite, colour) on the votes helper (/profile).
import {
  SHARED_COLUMNS,
  OG,
  PALETTE,
  peopleOf,
  columnOf,
  partnersOf,
  accountsOf,
  behindOf,
  moodOf,
  awardHits,
  favouriteDay,
  funFacts,
  colourOf,
  memberNo,
  memberOrder,
  seasonsBefore,
  careerOf,
  seasonalOf,
  recordsOf,
  assignTarot,
  statsOf,
  STATS,
  RESERVED,
  titlesFor,
  autoTitle,
  WATCH_TYPES,
  TYPES_MAX,
  cleanTypes,
  tasteMatch
} from './profil-core.mjs';
import { wornItem } from './shop-core.mjs';

const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const SLUG = {
  winter: 'winter',
  frühling: 'spring',
  fruehling: 'spring',
  spring: 'spring',
  sommer: 'summer',
  summer: 'summer',
  herbst: 'fall',
  fall: 'fall'
};
const GERMAN = { winter: 'Winter', spring: 'Frühling', summer: 'Sommer', fall: 'Herbst' };
const MONTH = { winter: 0, spring: 3, summer: 6, fall: 9 };
const norm = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
const seasonName = tab => tabSeason(tab);
const slugOf = name => {
  const [s, y] = name.split(/\s+/);
  return SLUG[s?.toLowerCase()] && y ? SLUG[s.toLowerCase()] + '-' + y : '';
};
const short = name => {
  const [s, y] = name.split(/\s+/);
  return (GERMAN[SLUG[s?.toLowerCase()]] || s || '').toUpperCase() + ' ' + String(y || '').slice(-2);
};
const taler = n => Math.round(Math.abs(n)).toLocaleString('de-DE');

const ANI_TTL = 10 * 60000,
  PAST_KEY = 'profil.past.v1';
const aniMemo = new Map();

async function helper(api, path) {
  const res = await fetch(api + path, {
    headers: memberHeaders(),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { status: res.status });
  return res.json();
}
function readPastCache() {
  try {
    const c = JSON.parse(localStorage.getItem(PAST_KEY) || 'null');
    if (c && typeof c === 'object') return { stocks: c.stocks || {}, awards: c.awards || {} };
  } catch {}
  return { stocks: {}, awards: {} };
}
function writePastCache(cache) {
  const trim = obj => {
    const entries = Object.entries(obj || {});
    return entries.length > 12 ? Object.fromEntries(entries.slice(-12)) : obj;
  };
  stash.set(PAST_KEY, JSON.stringify({ stocks: trim(cache.stocks), awards: trim(cache.awards) }));
}
async function aniList(name, season, year) {
  const key = `profil.ani.v1:${name}:${season}:${year}`;
  if (aniMemo.has(key)) return aniMemo.get(key);
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (saved && Date.now() - saved.at < ANI_TTL) return saved.data;
  } catch {}
  const promise = (async () => {
    const query = `query($n:String){User(name:$n){avatar{large} statistics{anime{minutesWatched}}}
      now:MediaListCollection(userName:$n,type:ANIME,status_in:[CURRENT,REPEATING]){lists{entries{progress media{status episodes nextAiringEpisode{episode}}}}}
      rated:MediaListCollection(userName:$n,type:ANIME,status_in:[CURRENT,COMPLETED,REPEATING]){lists{entries{score(format:POINT_100) media{season seasonYear title{english romaji} coverImage{large}}}}}}`;
    const d = (await anilist(query, { n: name })) || {};
    const entries = list => (list?.lists || []).flatMap(l => l.entries || []);
    const fav = entries(d.rated)
      .filter(e => e.score > 0 && e.media?.season === season && e.media?.seasonYear === year)
      .sort((a, b) => b.score - a.score)[0];
    const data = {
      avatar: d.User?.avatar?.large || '',
      minutes: d.User?.statistics?.anime?.minutesWatched || 0,
      watching: entries(d.now).length,
      behind: behindOf(entries(d.now)),
      favourite: fav
        ? {
            title: fav.media.title.english || fav.media.title.romaji,
            cover: fav.media.coverImage?.large || '',
            score: fav.score
          }
        : null
    };
    try {
      sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
    } catch {}
    return data;
  })().catch(e => {
    aniMemo.delete(key);
    throw e;
  });
  aniMemo.set(key, promise);
  return promise;
}
// public AniList statistics of everyone (genres, mean score, time), in one request, kept for 12 hours
async function aniStats(names) {
  const key = 'profil.anistats.v2',
    list = [...new Set(names)].sort();
  const c = stash.json(key, null);
  if (c && Date.now() - c.at < 12 * 3600000 && list.every(n => n in c.stats)) return c.stats;
  if (!list.length) return {};
  const query =
    'query{' +
    list
      .map(
        (n, i) =>
          `u${i}:User(name:${JSON.stringify(n)}){statistics{anime{count meanScore minutesWatched genres(limit:25,sort:COUNT_DESC){genre count} statuses{status count} tags(limit:60,sort:COUNT_DESC){tag{name} count}}}}`
      )
      .join(' ') +
    '}';
  let data;
  try {
    data = (await anilist(query)) || {};
  } catch (e) {
    if (c) return c.stats; // without AniList the older numbers
    throw e;
  }
  const stats = {};
  list.forEach((n, i) => {
    const a = data['u' + i]?.statistics?.anime;
    stats[n] = a
      ? {
          count: a.count,
          meanScore: a.meanScore,
          minutes: a.minutesWatched,
          genres: Object.fromEntries((a.genres || []).map(g => [g.genre, g.count])),
          statuses: Object.fromEntries((a.statuses || []).map(x => [x.status, x.count])),
          tags: Object.fromEntries((a.tags || []).map(t => [t.tag?.name, t.count]))
        }
      : null;
  });
  stash.set(key, JSON.stringify({ at: Date.now(), stats }));
  return stats;
}
// the tarot decks: whose art, and where it comes from (shown on the card)
const DECKS = {
  'witch-hat': {
    credit: 'Art: Kamome Shirahama · Witch Hat Atelier',
    link: 'https://jumpichiban.com/en-jp/products/witch-hat-atelier-tarot-cards-22-types'
  },
  'star-shadow': { credit: 'Art: STAR影法師 (@starshadowmagic) · FGO Tarot', link: 'https://x.com/starshadowmagic' },
  matcha: { credit: 'Art: Matcha · Puella Magi Madoka Magica' }
};
const DECK_OF = { Ryo: 'star-shadow', Marvin: 'matcha' };
const ROMAN = [
  '0',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
  'XVII',
  'XVIII',
  'XIX',
  'XX',
  'XXI'
];
// own: a card Ryo chose on the tarot page ({ card, credit, link, at }), with its picture on the votes helper
function tarotCard(card, person, own, api) {
  const deck = DECK_OF[person] || 'witch-hat';
  const src = own
    ? `${api}/tarot/image?p=${encodeURIComponent(person)}&v=${encodeURIComponent(own.at)}`
    : `tarot/${deck}/${String(card.no).padStart(2, '0')}.jpg`;
  const credit = own ? { credit: own.credit || '', link: own.link || '' } : DECKS[deck];
  const amount = Number(card.level).toLocaleString('de-DE');
  return `<figure class="pf-tarot">
      <div class="pf-tarot-card"><img src="${src}" alt="${esc(card.name)}" decoding="async" fetchpriority="high"><span class="pf-rank" title="Rang ${card.rank}">${card.rank}</span></div>
      <figcaption><b>${ROMAN[card.no]} · ${esc(card.name)}</b>${esc(card.why)}<small>${amount} ${esc(card.unit)}${card.next ? ` · noch ${Number(card.next.need).toLocaleString('de-DE')} bis Rang ${card.next.rank}` : ' · höchster Rang'}</small>
      ${credit.link ? `<a class="pf-credit" href="${esc(credit.link)}" target="_blank" rel="noopener">${esc(credit.credit || 'Quelle')}</a>` : credit.credit ? `<span class="pf-credit">${esc(credit.credit)}</span>` : ''}</figcaption></figure>`;
}
// the stat wheel: one spoke per stat, E (centre) to S (edge), in a golden ring like the card
function statWheel(stats) {
  const cx = 112,
    cy = 112,
    R = 58,
    val = { S: 6, A: 5, B: 4, C: 3, D: 2, E: 1 };
  const n = STATS.length,
    pt = (i, r) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    };
  // names follow the ring, never upside down
  const turn = i => {
    const d = (i * 360) / n;
    return d > 90 && d <= 270 ? d - 180 : d;
  };
  const xy = p => p.map(n => n.toFixed(1)).join(',');
  const poly = STATS.map((s, i) => xy(pt(i, (R * (val[stats[s.id]] || 0.4)) / 6))).join(' ');
  const rings = [1, 2, 3, 4, 5, 6]
    .map(
      k =>
        `<polygon points="${STATS.map((_, i) => xy(pt(i, (R * k) / 6))).join(' ')}" class="${k === 6 ? 'edge' : 'ring'}"/>`
    )
    .join('');
  const spokes = STATS.map((_, i) => `<line x1="${cx}" y1="${cy}" x2="${xy(pt(i, R)).replace(',', '" y2="')}"/>`).join(
    ''
  );
  const ticks = Array.from({ length: 72 }, (_, k) => {
    const a = (k * Math.PI) / 36,
      r1 = k % 6 ? 103 : 99;
    return `<line class="tick" x1="${(cx + r1 * Math.cos(a)).toFixed(1)}" y1="${(cy + r1 * Math.sin(a)).toFixed(1)}" x2="${(cx + 106 * Math.cos(a)).toFixed(1)}" y2="${(cy + 106 * Math.sin(a)).toFixed(1)}"/>`;
  }).join('');
  const stars = Array.from({ length: 26 }, (_, k) => {
    const a = k * 2.4,
      r = 20 + ((k * 37) % 60);
    return `<circle class="star" cx="${(cx + r * Math.cos(a)).toFixed(1)}" cy="${(cy + r * Math.sin(a)).toFixed(1)}" r="${k % 5 ? 0.6 : 1}"/>`;
  }).join('');
  const labels = STATS.map((s, i) => {
    const [x, y] = pt(i, 96),
      [gx, gy] = pt(i, 76),
      rot = turn(i),
      g = stats[s.id] || '–';
    return `<g><title>${esc(s.name)} ${g}: ${esc(s.hint)} (im Vergleich zur Gruppe)</title><text class="name" x="${x.toFixed(1)}" y="${y.toFixed(1)}" transform="rotate(${rot} ${x.toFixed(1)} ${y.toFixed(1)})">${s.name}</text>
      <circle class="badge${g === 'S' ? ' s' : ''}" cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="10"/><text class="grade${g === 'S' ? ' s' : ''}" x="${gx.toFixed(1)}" y="${(gy + 0.5).toFixed(1)}">${g}</text></g>`;
  }).join('');
  return `<div class="pf-wheel" role="img" aria-label="Anime-Stats: ${STATS.map(s => s.name + ' ' + (stats[s.id] || 'unbekannt')).join(', ')}"><svg viewBox="0 0 224 224">
    <defs><radialGradient id="pfNight" cx="50%" cy="45%"><stop offset="0" class="sky1"/><stop offset=".75" class="sky2"/></radialGradient></defs>
    <circle cx="${cx}" cy="${cy}" r="112" fill="url(#pfNight)"/>${stars}${ticks}<circle class="dash" cx="${cx}" cy="${cy}" r="68"/>${rings}${spokes}
    <polygon class="shape" points="${poly}"/>${labels}</svg></div>`;
}
// the OG medal: a badge of honour for the four who started the Guckplan
const LAUREL = side =>
  Array.from({ length: 9 }, (_, i) => {
    const a = (side < 0 ? 205 : -25) + side * (i * 17),
      r = 31,
      x = 50 + r * Math.cos((a * Math.PI) / 180),
      y = 46 + r * Math.sin((a * Math.PI) / 180);
    return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="6.4" ry="2.7" transform="rotate(${(a + side * 70).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
  }).join('');
const SEAL = `<svg class="pf-seal" viewBox="0 0 100 112" role="img" aria-label="OG"><title>OG · einer der ersten vier im Guckplan</title>
  <defs><radialGradient id="pfGold" cx="38%" cy="30%"><stop offset="0" stop-color="#fff6cf"/><stop offset=".45" stop-color="#f0c44c"/><stop offset="1" stop-color="#9c6a0e"/></radialGradient>
  <linearGradient id="pfRibbon" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#c8323c"/><stop offset="1" stop-color="#7c1620"/></linearGradient></defs>
  <path d="M34 68 L24 108 L35 101 L42 110 L48 72Z M66 68 L76 108 L65 101 L58 110 L52 72Z" fill="url(#pfRibbon)" stroke="#5a0f16" stroke-width="1"/>
  <g fill="#d9a92e" stroke="#8a5d0c" stroke-width=".6">${LAUREL(-1)}${LAUREL(1)}</g>
  <circle cx="50" cy="46" r="26" fill="url(#pfGold)" stroke="#8a5d0c" stroke-width="1.6"/>
  <circle cx="50" cy="46" r="21" fill="none" stroke="#fff3c4" stroke-width=".9" opacity=".7"/>
  <text x="50" y="54.5" text-anchor="middle" font-size="22" font-weight="900" letter-spacing="1" fill="#5a3a02" font-family="Georgia,serif">OG</text></svg>`;

function stampSvg(top, mid, bottom, i) {
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><path id="pfc${i}" d="M50 50 m-36 0 a36 36 0 1 1 72 0 a36 36 0 1 1 -72 0"/></defs>
    <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" r="27" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <text font-size="10" font-weight="800" letter-spacing="2" fill="currentColor"><textPath href="#pfc${i}" startOffset="2%">${esc(top)} · ${esc(bottom)} ·</textPath></text>
    <text x="50" y="57" text-anchor="middle" font-size="19" font-weight="900" fill="currentColor">${esc(mid)}</text></svg>`;
}

let shared = null;
let sharedPromise = null;
let renderSeq = 0;

async function loadShared() {
  if (shared) return shared;
  if (sharedPromise) return sharedPromise;
  sharedPromise = (async () => {
    const opt = p =>
      p.then(
        v => v,
        () => null
      );
    const json = file =>
      fetch(file)
        .then(r => (r.ok ? r.json() : {}))
        .catch(() => ({}));
    const profilesPromise =
      typeof Identity !== 'undefined' && Identity.profiles ? Identity.profiles : json('wrapped-profiles.json');
    const settingsPromise = config();
    const tabsPromise = guckplanTabs().catch(() => []);
    const catalogPromise = json('seasons.json');
    const chroniclePromise = json('chronicle-lite.json'); // V42: only what the profile reads
    const identityReady = typeof Identity !== 'undefined' ? Identity.ready.catch(() => {}) : Promise.resolve();

    // Kick off independent Worker requests as soon as config resolves, in parallel with Google Sheets & JSONs.
    const apiPromise = settingsPromise.then(s => (s.previewVotesUrl || '').replace(/\/$/, ''));
    const choicesPromise = apiPromise.then(api => (api ? opt(helper(api, '/profiles')) : null));
    const tarotsPromise = apiPromise.then(api => (api ? opt(helper(api, '/tarot')) : null));

    // As soon as tabs resolve, kick off lightweight loadPlan + current & uncached past season Worker calls in parallel.
    const tabPromise = tabsPromise.then(tabs => tabFor(tabs.length ? tabs : [FALLBACK_TAB], Date.now()));
    const planPromise = tabPromise.then(tab =>
      loadPlan(tab, false, { skipCatalog: true, skipColors: true }).catch(() => ({ columns: [], shows: [] }))
    );

    const currentPromise = tabPromise.then(tab => seasonName(tab));
    const stocksPromise = Promise.all([apiPromise, currentPromise]).then(([api, current]) =>
      api ? opt(helper(api, '/stocks?all=1&season=' + encodeURIComponent(current))) : null
    );
    const pastCache = readPastCache();
    let pastDirty = false;
    const pastWorkPromise = Promise.all([apiPromise, currentPromise]).then(async ([api, current]) => {
      const past = seasonsBefore(current, 4);
      const older = await Promise.all(
        past.flatMap(name => {
          if (!api) return [null, null];
          const cachedStock = pastCache.stocks[name]?.over ? pastCache.stocks[name] : null;
          const cachedAward = pastCache.awards[name]?.revealed ? pastCache.awards[name] : null;
          return [
            cachedStock
              ? Promise.resolve(cachedStock)
              : opt(helper(api, '/stocks?season=' + encodeURIComponent(name))).then(s => {
                  if (s?.over) {
                    pastCache.stocks[name] = s;
                    pastDirty = true;
                  }
                  return s;
                }),
            cachedAward
              ? Promise.resolve(cachedAward)
              : opt(helper(api, '/awards?season=' + encodeURIComponent(name))).then(a => {
                  if (a?.revealed) {
                    pastCache.awards[name] = a;
                    pastDirty = true;
                  }
                  return a;
                })
          ];
        })
      );
      return { past, older };
    });
    const nextWorkPromise = Promise.all([apiPromise, catalogPromise]).then(async ([api, catalog]) => {
      const nextKey = Object.keys(catalog.seasons || {})
        .filter(k => /^(winter|spring|summer|fall)-\d{4}$/.test(k) && catalog.seasons[k]?.length)
        .map(k => {
          const [s, y] = k.split('-');
          return { k, s, y: Number(y), at: Date.UTC(Number(y), MONTH[s], 1) };
        })
        .filter(x => x.at > Date.now())
        .sort((a, b) => a.at - b.at)[0];
      const next = nextKey ? GERMAN[nextKey.s] + ' ' + nextKey.y : '';
      const [nextStocks, draft, jar] = await Promise.all([
        api && next ? opt(helper(api, '/stocks?season=' + encodeURIComponent(next))) : null,
        api && next ? opt(helper(api, '/club?kind=draft&season=' + encodeURIComponent(next))) : null,
        api && next ? opt(helper(api, '/club?kind=jar&season=' + encodeURIComponent(next))) : null
      ]);
      return { next, nextStocks, draft, jar };
    });

    const [api, tab, current, profiles, catalog, chronicle, plan] = await Promise.all([
      apiPromise,
      tabPromise,
      currentPromise,
      profilesPromise,
      catalogPromise,
      chroniclePromise,
      planPromise
    ]);
    const columns = (plan.columns || []).filter(c => !c.hidden).map(c => c.name);
    const people = peopleOf(columns, profiles);
    const anilistOf = p => accountsOf(p, profiles).find(a => a.provider === 'anilist')?.name;

    const slug = slugOf(current),
      covers = new Map(),
      allCovers = new Map();
    for (const x of catalog.seasons?.[slug] || [])
      for (const t of [x.english, x.romaji])
        if (t && x.cover) covers.set(norm(t), x.cover.replace('/small/', '/medium/'));
    for (const list of Object.values(catalog.seasons || {}))
      for (const x of list || [])
        for (const t of [x.english, x.romaji])
          if (t && x.cover && !allCovers.has(norm(t))) allCovers.set(norm(t), x.cover.replace('/small/', '/medium/'));

    const [choices, tarots, statsAll, stocks, nextWork, pastWork] = await Promise.all([
      choicesPromise,
      tarotsPromise,
      opt(aniStats(people.map(anilistOf).filter(Boolean))),
      stocksPromise,
      nextWorkPromise,
      pastWorkPromise,
      identityReady
    ]);
    if (pastDirty) writePastCache(pastCache);
    const { next, nextStocks, draft, jar } = nextWork;
    const { past, older } = pastWork;

    // Precompute heavy group-wide chronicle & tarot calculations once for all people.
    const career = careerOf(chronicle);
    const seasonal = seasonalOf(chronicle);
    const groupData = Object.fromEntries(
      people.map(p => [
        p,
        { career: career[p] || null, anilist: statsAll?.[anilistOf(p)] || null, seasonal: seasonal[p] || null }
      ])
    );
    const chosen = tarots?.cards || {};
    const assignedCards = assignTarot(groupData, {
      ...Object.fromEntries(Object.entries(chosen).map(([p, c]) => [p, c.card])),
      ...Object.fromEntries(Object.entries(RESERVED).filter(([p]) => !chosen[p]))
    });
    const allStats = statsOf(groupData);
    const allRecords = recordsOf(groupData);
    const order = memberOrder(chronicle, people);

    shared = {
      api,
      tab,
      current,
      slug,
      next,
      past,
      plan,
      columns,
      people,
      profiles,
      covers,
      allCovers,
      choices: choices || { profiles: {}, shop: {} },
      tarots,
      chosen,
      stocks,
      nextStocks,
      draft,
      jar,
      older,
      career,
      groupData,
      assignedCards,
      allStats,
      allRecords,
      order,
      anilistOf
    };
    return shared;
  })().catch(e => {
    sharedPromise = null;
    throw e;
  });
  return sharedPromise;
}

async function renderView(want, { push = false } = {}) {
  const seq = ++renderSeq;
  const ctx = await loadShared();
  if (seq !== renderSeq) return;
  const {
    api,
    current,
    slug,
    next,
    past,
    plan,
    columns,
    people,
    profiles,
    covers,
    allCovers,
    choices,
    tarots,
    chosen,
    stocks,
    nextStocks,
    draft,
    jar,
    older,
    career,
    groupData,
    assignedCards,
    allStats,
    allRecords,
    order
  } = ctx;

  let own = '';
  try {
    own = localStorage.getItem('ownPerson') || '';
  } catch {}
  const sharedCol = SHARED_COLUMNS[want];
  const person = sharedCol
    ? ''
    : people.includes(want)
      ? want
      : SHARED_COLUMNS[own]?.[0] || (people.includes(own) ? own : people[0]);
  $('pfPeople').innerHTML = people
    .map(
      p => `<a href="profil.html?p=${encodeURIComponent(p)}"${p === person ? ' aria-current="page"' : ''}>${esc(p)}</a>`
    )
    .join('');
  if (push && person) {
    const nextUrl = 'profil.html?p=' + encodeURIComponent(person);
    if (location.search !== '?p=' + encodeURIComponent(person)) history.pushState({ p: person }, '', nextUrl);
  }
  const shopLink = $('pfShopLink');
  if (shopLink) shopLink.href = person ? 'shop.html?p=' + encodeURIComponent(person) : 'shop.html';
  if (sharedCol) {
    $('pfCard').innerHTML = '';
    $('pfStatus').textContent =
      `${want} sind zwei Leute: ${sharedCol.join(' und ')}. Wähle oben, wessen Profil du sehen willst.`;
    return;
  }
  if (!person) {
    $('pfCard').innerHTML = '';
    $('pfStatus').textContent = 'Keine Personen gefunden.';
    return;
  }
  document.title = person + ' · Profile · Simulcast-Plan';

  const accounts = accountsOf(person, profiles),
    anilistName = accounts.find(a => a.provider === 'anilist')?.name,
    mal = accounts.some(a => a.provider === 'mal');
  const [season, year] = [slug.split('-')[0]?.toUpperCase(), Number(slug.split('-')[1])];
  if (anilistName && $('pfCard').innerHTML) showLoading($('pfStatus'), 'cards', 'Lade Profil …');
  const ani = anilistName ? await aniList(anilistName, season, year).catch(() => null) : null;
  if (seq !== renderSeq) return;

  const column = columnOf(person, columns),
    partners = partnersOf(person).filter(() => column !== person);
  const shows = plan.shows.filter(s => !s.hidden && /^(ja|allein)$/i.test(String(s.votes?.[column] || '').trim()));
  const strip = shows
    .map(s => ({ title: s.english || s.romaji, cover: covers.get(norm(s.english)) || covers.get(norm(s.romaji)) }))
    .filter(s => s.cover);
  const noGroup = api && !stocks && !draft && !isMember();

  const rank = (stocks?.ranking || []).findIndex(r => r.person === person),
    mine = stocks?.ranking?.[rank];
  const bets = nextStocks?.ranking?.find(r => r.person === person)?.bets;
  const team = draft?.teams?.[person] || [],
    joined = (draft?.joined || []).includes(person);
  const stamps = [];
  let bestBoerse = null,
    hitsAll = 0;
  past.forEach((name, i) => {
    const s = older[i * 2],
      a = older[i * 2 + 1];
    const at = (s?.ranking || []).findIndex(r => r.person === person);
    if (s?.over && at >= 0 && at < 3) stamps.push(['BÖRSE', at + 1 + '.', short(name)]);
    const r = s?.ranking?.[at];
    if (s?.over && r && (r.profit ?? r.value - 1000) > (bestBoerse?.profit ?? 0))
      bestBoerse = { profit: r.profit ?? r.value - 1000, season: name };
    const hits = a?.revealed ? awardHits(a.ballots, person, a.ties) : null;
    if (hits) {
      stamps.push(['AWARDS', hits + '×12', short(name)]);
      hitsAll += hits;
    }
  });
  const kept = (stocks?.allTime?.find(r => r.person === person)?.collectibles || [])
    .map(k => ({ ...k, cover: allCovers.get(norm(k.title)) || '' }))
    .slice(0, 12);
  const day = favouriteDay(shows);
  const facts = funFacts({ minutes: ani?.minutes, day, bestBoerse }).slice(0, 2);
  const card = assignedCards[person];
  const mineCareer = career[person] || {},
    mineStats = groupData[person]?.anilist || {};
  const stats = allStats[person] || {};
  const metrics = {
    person,
    seasons: mineCareer.seasons || 0,
    yes: mineCareer.yes || 0,
    late: mineCareer.late || 0,
    minutes: mineStats.minutes || ani?.minutes || 0,
    genres: mineStats.genres,
    boerseTop: stamps.some(s => s[0] === 'BÖRSE'),
    boerseBest: bestBoerse?.profit || 0,
    awardHits: hitsAll,
    records: Object.entries(allRecords)
      .filter(([, p]) => p === person)
      .map(([id]) => id)
  };
  const choice = choices?.profiles?.[person] || {},
    worn = choices?.shop?.[person] || {},
    // the Jeopardy cup stays with the last winner until the next game (jeopardy.html)
    cup = (choices?.cups || []).at(-1);
  const [frame, nameStyle, bg, sticker] = ['frame', 'name', 'bg', 'sticker'].map(kind => wornItem(worn, kind));
  const title = worn.title
    ? { name: worn.title, hint: 'Eigener Titel aus dem Taler-Shop' }
    : titlesFor(metrics).find(t => t.id === choice.title && t.open) || autoTitle(metrics);
  const colour = colourOf(person, people, choice.colour),
    no = memberNo(person, order);

  const picked = choice.fav && shows.find(s => (s.english || s.romaji) === choice.fav);
  const fav = picked
    ? {
        title: choice.fav,
        cover: covers.get(norm(picked.english)) || covers.get(norm(picked.romaji)) || '',
        picked: true
      }
    : ani?.favourite;
  const behind = ani ? ani.behind : null;
  const progress = ani
    ? `<b>${esc(moodOf(behind))}</b><div class="pf-bar" aria-hidden="true"><i data-css="width:${Math.max(6, 100 - Math.min(behind, 25) * 4)}%"></i></div>
      <small>${behind} ${behind === 1 ? 'Folge' : 'Folgen'} offen · ${ani.watching} Anime am Schauen (AniList)</small>`
    : anilistName
      ? '<b>Fortschritt</b><small>AniList antwortet gerade nicht. Rückstand, Favorit und Bild fehlen deshalb, bitte später neu laden.</small>'
      : `<b>Fortschritt</b><small>${mal ? 'MyAnimeList-Listen sind nicht öffentlich lesbar.' : 'Kein AniList-Konto verknüpft.'} Hier erscheint der Rückstand, sobald AniList verbunden ist.</small>`;
  const tiles = [
    [
      'Börse',
      mine ? 'Platz ' + (rank + 1) : '–',
      mine
        ? ((mine.profit ?? 0) < 0 ? '−' : '+') + taler(mine.profit ?? 0) + ' Taler gehandelt'
        : noGroup
          ? 'nicht angemeldet'
          : 'noch nicht gehandelt'
    ],
    ['Draft', team.length ? team.length + ' Anime' : joined ? 'Liste ✓' : '–', next ? 'Draft ' + next : ''],
    ['Wetten', bets ? bets + ' offen' : '–', next ? 'Season-Wetten ' + next : ''],
    ['Jar', (jar?.submitted || []).includes(person) ? 'versiegelt' : '–', next ? 'Prediction Jar ' + next : '']
  ];
  const slots = [
    ...stamps
      .slice(0, 5)
      .map(
        (s, i) => `<li class="pf-st" data-css="--r:${[-8, 5, -3, 6, -5][i]}deg">${stampSvg(s[0], s[1], s[2], i)}</li>`
      ),
    ...Array.from(
      { length: Math.max(0, 4 - stamps.length) },
      () => '<li class="pf-st free" title="Noch frei: Börse Top 3 oder Award-Treffer">＋</li>'
    )
  ].join('');
  const bars = Array.from(
    { length: 34 },
    (_, i) => `<i data-css="width:${((i * 7 + no.charCodeAt(2)) % 3) + 1}px"></i>`
  ).join('');
  const total = shows.length;
  const sharedLine =
    column !== person
      ? `${total} Anime auf „Ja“ · mit ${partners.map(p => `<a href="profil.html?p=${encodeURIComponent(p)}">${esc(p)}</a>`).join(', ')} (${esc(column)})`
      : `${total} Anime auf „Ja“`;

  const me = typeof Identity !== 'undefined' ? Identity.myPeople() : [];
  const ownCard = !!api && (me.includes(person) || own === person || SHARED_COLUMNS[own]?.includes(person));
  const canClear = !!api && me.includes(choices?.owner) && choices?.owner !== person;

  const sparks =
    '<span class="pf-spark" data-css="top:16px;left:18px">✦</span><span class="pf-spark" data-css="top:300px;left:50%;animation-delay:1s">✧</span><span class="pf-spark" data-css="bottom:20px;right:28px;animation-delay:2s">✦</span>';
  $('pfCard').innerHTML =
    `<article class="pf${frame ? ' ' + frame : ''}" data-css="--pc:${colour}"><div class="pf-in${bg ? ' ' + bg : ''}">${sparks}
    ${ownCard ? '<button type="button" class="pill pf-edit" id="pfEdit"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><use href="icons.svg#pen"/></svg>Bearbeiten</button>' : ''}
    <header class="pf-hero">
      <div class="pf-who">
        <div class="pf-no">SIMULCAST-CLUB · Nr. ${no}</div>
        <div class="pf-photo">${ani?.avatar ? `<img src="${esc(ani.avatar)}" alt="" decoding="async">` : `<span>${esc(person[0])}</span>`}<i class="pf-tape" aria-hidden="true"></i>${OG.includes(person) ? SEAL : ''}${cup?.names.some(n => norm(n) === norm(person)) ? `<img class="pf-cup" src="pokal.svg" alt="Wanderpokal" title="${esc(`Wanderpokal: Jeopardy-Sieg am ${new Date(cup.at).toLocaleDateString('de-DE')}`)}">` : ''}${sticker ? `<svg class="pf-sticker" viewBox="0 0 64 64" aria-hidden="true"><use href="shop-stickers.svg#${sticker}"/></svg>` : ''}</div>
        <h2${nameStyle ? ` class="${nameStyle === 'gradient' ? 'pf-glow' : nameStyle}"` : ''}>${esc(person)}</h2>
        ${title ? `<div class="pf-title" title="${esc(title.hint ? 'Freigeschaltet: ' + title.hint : 'Titel')}">${esc(title.name)}</div>` : ''}
        ${choice.line ? `<p class="pf-line">„${esc(choice.line)}“${canClear ? '<button type="button" class="icon pf-line-x" aria-label="Satz entfernen" title="Satz entfernen">✕</button>' : ''}</p>` : ''}
        ${
          cleanTypes(choice.types).length
            ? `<div class="pf-types" aria-label="Wie ${esc(person)} guckt">${cleanTypes(choice.types)
                .map(id => `<span>${esc(WATCH_TYPES.find(([t]) => t === id)[1])}</span>`)
                .join('')}</div>`
            : ''
        }
      </div>
      ${card ? tarotCard(card, person, chosen[person]?.card === card.id ? chosen[person] : null, api) : '<div></div>'}
      <figure class="pf-stats">${statWheel(stats)}<figcaption><b>Anime-Stats</b>im Vergleich zur Gruppe: S am meisten, E am wenigsten · fahr über einen Wert</figcaption></figure>
    </header>
    <section class="pf-body">
      <div class="pf-season"><h3>${esc(current)} <small>${sharedLine}</small></h3>
        ${
          strip.length
            ? `<div class="pf-fan">${strip
                .slice(0, 40)
                .map(
                  s =>
                    `<img src="${esc(s.cover)}" alt="${esc(s.title)}" title="${esc(s.title)}" loading="lazy" decoding="async">`
                )
                .join('')}${strip.length > 40 ? `<span>+${strip.length - 40}</span>` : ''}</div>`
            : '<p class="pf-empty">Diese Season noch keine Anime auf „Ja“.</p>'
        }</div>
      <div class="pf-row">
        ${
          fav
            ? `<figure class="pf-polaroid"><img src="${esc(fav.cover)}" alt="" decoding="async"><figcaption>${fav.picked ? 'Liebling der Season' : 'Höchste Wertung · ' + fav.score}<br><b>${esc(fav.title)}</b></figcaption></figure>`
            : `<div class="pf-polaroid empty"><span>♡</span><small>${anilistName ? 'Noch nichts aus ' + esc(current) + ' bewertet' : 'Favorit der Season'}</small></div>`
        }
        <div class="pf-stack"><div class="pf-meter">${progress}</div>${facts.length ? `<div class="pf-notes">${facts.map(f => `<span>${esc(f)}</span>`).join('')}</div>` : ''}
          <ul class="pf-tix">${tiles.map(([a, b, c]) => `<li${b === '–' ? ' class="none"' : ''}><small>${a}</small><b>${esc(b)}</b><span>${esc(c)}</span></li>`).join('')}</ul></div>
      </div>
      ${kept.length ? `<div class="pf-kept"><h3>Sammlerstücke <small>aus der Börse</small></h3><ul>${kept.map(k => `<li title="${esc(k.title)} · ${esc(k.season)}">${k.cover ? `<img src="${esc(k.cover)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(k.title)}</span>`}<b>${k.count}×</b><small>${esc(short(k.season))}</small></li>`).join('')}</ul></div>` : ''}
      <div id="pfMatch" class="pf-match" hidden></div>
      <div class="pf-bottom"><div class="pf-stampbook"><ul class="pf-stamps" aria-label="Stempelheft">${slots}</ul>${stamps.length < 4 ? '<small class="pf-stamps-hint">Stempelheft · Stempel gibt es für Börse Top 3 und Award-Treffer</small>' : ''}</div>
        <div class="pf-barcode" title="${esc(person.toUpperCase())}-${no} · gültig solange Anime laufen"><span aria-hidden="true">${bars}</span><small>${esc(person.toUpperCase())}-${no}</small></div></div>
    </section></div>
  </article>`;
  drawMatch(person, me.find(p => people.includes(p)) || (people.includes(own) ? own : ''), profiles, seq);
  const send = async body => {
    const res = await fetch(api + '/profile', {
      method: 'POST',
      cache: 'no-store',
      headers: memberHeaders({ 'Content-Type': 'application/json', ...Identity.headers(person) }),
      body: JSON.stringify({ person, ...body })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
    return data;
  };
  $('pfEdit')?.addEventListener('click', () =>
    editDialog({
      person,
      choice,
      metrics,
      shows,
      covers,
      colour,
      auto: autoTitle(metrics),
      send,
      onSaved: saved => {
        ctx.choices = ctx.choices || { profiles: {}, shop: {} };
        ctx.choices.profiles = { ...(ctx.choices.profiles || {}), [person]: saved };
        renderView(person);
      }
    })
  );
  document.querySelector('.pf-line-x')?.addEventListener('click', async () => {
    if (!(await askConfirm(`Den Satz von ${person} entfernen?`, 'Entfernen'))) return;
    const who = choices.owner;
    const res = await fetch(api + '/profile', {
      method: 'POST',
      cache: 'no-store',
      headers: memberHeaders({ 'Content-Type': 'application/json', ...Identity.headers(who) }),
      body: JSON.stringify({ person: who, action: 'clear-line', target: person })
    });
    if (res.ok) {
      ctx.choices.profiles = {
        ...(ctx.choices.profiles || {}),
        [person]: { ...(ctx.choices.profiles?.[person] || {}), line: '' }
      };
      renderView(person);
    } else $('pfStatus').textContent = 'Nicht entfernt: ' + ((await res.json().catch(() => ({}))).error || res.status);
  });
  const ownerLink = $('pfTarotLink');
  if (ownerLink) ownerLink.hidden = !(api && me.includes(choices?.owner || tarots?.owner));
  $('pfStatus').textContent = noGroup
    ? 'Nicht angemeldet: Börse, Club und Stempel fehlen. Auf der Hauptseite AniList oder MyAnimeList verbinden, dann diese Seite neu laden.'
    : '';
}
// Geschmacks-Match (tasteMatch, profil-core.mjs): the viewer's AniList scores against this person's, on another's card
async function ratedList(name) {
  const key = 'profil.rated.v1:' + name;
  try {
    const c = JSON.parse(sessionStorage.getItem(key));
    if (c && Date.now() - c.at < ANI_TTL) return c.list;
  } catch {}
  const query =
    'query($n:String){MediaListCollection(userName:$n,type:ANIME,status_in:[COMPLETED,CURRENT,REPEATING,PAUSED,DROPPED]){lists{entries{score(format:POINT_100) media{id title{english romaji}}}}}}';
  const list = ((await anilist(query, { n: name }))?.MediaListCollection?.lists || [])
    .flatMap(l => l.entries || [])
    .filter(e => e.score > 0)
    .map(e => ({ id: e.media.id, score: e.score, title: e.media.title.english || e.media.title.romaji }));
  try {
    sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), list }));
  } catch {}
  return list;
}
async function drawMatch(person, viewer, profiles, seq) {
  const box = $('pfMatch'),
    nameOf = p => accountsOf(p, profiles).find(a => a.provider === 'anilist')?.name;
  const mine = viewer && viewer !== person && nameOf(viewer),
    theirs = nameOf(person);
  if (!box || !mine || !theirs || mine === theirs) return;
  const match = await Promise.all([ratedList(mine), ratedList(theirs)])
    .then(([a, b]) => tasteMatch(a, b))
    .catch(() => null);
  if (!match || seq !== renderSeq) return;
  const pair = x => `${esc(x.title)} · du ${Math.round(x.a / 10)}, ${esc(person)} ${Math.round(x.b / 10)}`;
  box.innerHTML = `<h3>Du und ${esc(person)} <small>Geschmacks-Match aus AniList</small></h3>
    <p class="pf-match-big"><b>${match.percent} %</b> einig bei ${match.count} gemeinsam bewerteten Anime</p>
    <div class="pf-bar" aria-hidden="true"><i data-css="width:${Math.max(4, match.percent)}%"></i></div>
    <dl><dt>Einig</dt><dd>${pair(match.agree)}</dd><dt>Streitfall</dt><dd>${pair(match.disagree)}</dd></dl>`;
  box.hidden = false;
}
// the dialog for one's own card: title (earned ones), one line, favourite of the season, colour
function editDialog({ person, choice, metrics, shows, covers, colour, auto, send, onSaved }) {
  document.querySelector('.pfe')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'pfe';
  dlg.style.setProperty('--pc', colour);
  let pick = {
    title: choice.title || '',
    line: choice.line || '',
    types: cleanTypes(choice.types),
    fav: choice.fav || '',
    colour: PALETTE.includes(choice.colour) ? choice.colour : ''
  };
  const titles = titlesFor(metrics);
  const favs = shows.map(s => ({
    title: s.english || s.romaji,
    cover: covers.get(norm(s.english)) || covers.get(norm(s.romaji)) || ''
  }));
  const chip = (value, label, on, extra = '') =>
    `<button type="button" class="pfe-chip${on ? ' on' : ''}" data-v="${esc(value)}"${extra}>${label}</button>`;
  dlg.innerHTML = `<form method="dialog">
    <h2>Dein Profil <button type="button" class="icon pfe-close" aria-label="Schließen">✕</button></h2>
    <fieldset><legend>Titel <small>(weitere schaltest du mit Seasons, Anime, Börse und Awards frei)</small></legend><div class="pfe-chips" data-k="title">
      ${chip('', 'Automatisch' + (auto ? ': ' + esc(auto.name) : ''), !pick.title)}
      ${titles.map(t => chip(t.id, (t.open ? '' : '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><use href="icons.svg#lock"/></svg>') + esc(t.name), pick.title === t.id, t.open ? (t.hint ? ` title="Freigeschaltet: ${esc(t.hint)}"` : '') : ` disabled title="${esc(t.hint)}"`)).join('')}</div></fieldset>
    <label><span class="pfe-lab">Ein Satz über dich <span class="pfe-count">${[...pick.line].length}/120</span></span><input name="line" maxlength="120" value="${esc(pick.line)}" placeholder="z. B. Schaut alles mit Magie. Ausnahmslos." autocomplete="off"></label>
    <fieldset><legend>Wie du guckst <small>(bis zu ${TYPES_MAX})</small></legend><div class="pfe-chips pfe-types">
      ${WATCH_TYPES.map(([id, name]) => `<button type="button" class="pfe-chip${pick.types.includes(id) ? ' on' : ''}" data-type="${id}" aria-pressed="${pick.types.includes(id)}">${esc(name)}</button>`).join('')}</div></fieldset>
    <fieldset><legend>Favorit der Season <small>(statt der höchsten AniList-Wertung)</small></legend><div class="pfe-favs" data-k="fav">
      ${chip('', 'Automatisch', !pick.fav)}
      ${favs.map(f => `<button type="button" class="pfe-fav${pick.fav === f.title ? ' on' : ''}" data-v="${esc(f.title)}" title="${esc(f.title)}">${f.cover ? `<img src="${esc(f.cover)}" alt="${esc(f.title)}" loading="lazy" decoding="async">` : `<span>${esc(f.title)}</span>`}</button>`).join('')}</div></fieldset>
    <fieldset><legend>Farbe</legend><div class="pfe-colours" data-k="colour">
      ${chip('', 'Automatisch', !pick.colour)}
      ${PALETTE.map(c => `<button type="button" class="pfe-colour${pick.colour === c ? ' on' : ''}" data-v="${c}" data-css="--c:${c}" aria-label="Farbe ${c}"></button>`).join('')}</div></fieldset>
    <p class="pfe-note">Deine Tarotkarte und die Stats bestimmt die Seite aus Guckplan und AniList: jede Karte hat nur eine Person, und ihr Rang wächst von E bis S.</p>
    <div class="identity-box" id="pfeWho"></div>
    <div class="pfe-row"><span class="pfe-msg" role="status"></span><button type="button" class="club-button pfe-cancel">Abbrechen</button><button type="submit" class="club-button club-button-primary">Speichern</button></div>
  </form>`;
  document.body.append(dlg);
  const who = dlg.querySelector('#pfeWho');
  if (!Identity.canAct(person)) Identity.draw(who, person);
  else who.remove();
  dlg.addEventListener('click', e => {
    const t = e.target.closest('button[data-type]');
    if (t) {
      const id = t.dataset.type,
        on = pick.types.includes(id);
      // a fourth pick lets the oldest one go
      pick.types = on ? pick.types.filter(x => x !== id) : [...pick.types, id].slice(-TYPES_MAX);
      dlg.querySelectorAll('button[data-type]').forEach(x => {
        const yes = pick.types.includes(x.dataset.type);
        x.classList.toggle('on', yes);
        x.setAttribute('aria-pressed', String(yes));
      });
      return;
    }
    const b = e.target.closest('button[data-v]');
    if (b && !b.disabled) {
      const group = b.parentElement,
        k = group.dataset.k;
      pick[k] = b.dataset.v;
      group.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      if (k === 'colour')
        for (const el of [document.querySelector('.pf'), dlg]) el?.style.setProperty('--pc', b.dataset.v || colour);
    }
    if (e.target.closest('.pfe-close, .pfe-cancel')) {
      document.querySelector('.pf')?.style.setProperty('--pc', colour);
      dlg.close();
    }
  });
  const input = dlg.querySelector('input[name=line]'),
    count = dlg.querySelector('.pfe-count');
  input.addEventListener('input', () => {
    pick.line = input.value;
    count.textContent = [...input.value].length + '/120';
  });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = dlg.querySelector('.pfe-msg'),
      btn = dlg.querySelector('button[type=submit]');
    if (!Identity.canAct(person)) {
      msg.textContent = 'Erst bestätigen (oben).';
      return;
    }
    msg.textContent = 'Speichere …';
    btn.disabled = true;
    try {
      const res = await send({ profile: pick });
      dlg.close();
      onSaved(res?.profile || { ...pick });
    } catch (err) {
      msg.textContent = 'Nicht gespeichert: ' + err.message;
      btn.disabled = false;
    }
  });
  dlg.showModal();
}

// Instant friend switching without reloading the page; middle-click and modifier keys keep native link navigation.
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('#pfPeople a, #pfCard a[href^="profil.html?p="]');
  if (!a || !shared) return;
  const target = new URL(a.href, location.href).searchParams.get('p');
  if (!target) return;
  e.preventDefault();
  renderView(target, { push: true }).catch(err => {
    $('pfStatus').textContent = 'Profil konnte nicht geladen werden: ' + err.message;
  });
});
addEventListener('popstate', () => {
  const want = new URLSearchParams(location.search).get('p') || '';
  renderView(want).catch(err => {
    $('pfStatus').textContent = 'Profil konnte nicht geladen werden: ' + err.message;
  });
});

renderView(new URLSearchParams(location.search).get('p') || '').catch(e => {
  $('pfStatus').textContent = 'Profil konnte nicht geladen werden: ' + e.message;
});
