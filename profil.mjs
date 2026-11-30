// Profiles (profil.html?p=Name): one club card per person, read-only, from data the site already has.
// Rules (people, MaRyo, backlog, Awards, facts): profil-core.mjs. Nothing here writes anything.
import { SHARED_COLUMNS, peopleOf, columnOf, partnersOf, accountsOf, behindOf, moodOf, awardHits, favouriteDay, funFacts, watchTypes, colourOf, memberNo, seasonsBefore } from './profil-core.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const SLUG = { winter: 'winter', frühling: 'spring', fruehling: 'spring', spring: 'spring', sommer: 'summer', summer: 'summer', herbst: 'fall', fall: 'fall' };
const GERMAN = { winter: 'Winter', spring: 'Frühling', summer: 'Sommer', fall: 'Herbst' };
const MONTH = { winter: 0, spring: 3, summer: 6, fall: 9 };
const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const seasonName = tab => tabSeason(tab);
const slugOf = name => { const [s, y] = name.split(/\s+/); return SLUG[s?.toLowerCase()] && y ? SLUG[s.toLowerCase()] + '-' + y : ''; };
const short = name => { const [s, y] = name.split(/\s+/); return (GERMAN[SLUG[s?.toLowerCase()]] || s || '').toUpperCase() + ' ' + String(y || '').slice(-2); };
const taler = n => Math.round(Math.abs(n)).toLocaleString('de-DE');

async function helper(api, path) {
  const res = await fetch(api + path, { headers: { 'X-Group-Code': savedGroupCode() }, cache: 'no-store' });
  if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { status: res.status });
  return res.json();
}
async function aniList(name, season, year) {
  const query = `query($n:String){User(name:$n){avatar{large} statistics{anime{minutesWatched}}}
    now:MediaListCollection(userName:$n,type:ANIME,status_in:[CURRENT,REPEATING]){lists{entries{progress media{status episodes nextAiringEpisode{episode}}}}}
    rated:MediaListCollection(userName:$n,type:ANIME,status_in:[CURRENT,COMPLETED,REPEATING]){lists{entries{score(format:POINT_100) media{season seasonYear title{english romaji} coverImage{large}}}}}}`;
  const res = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables: { n: name } }) });
  if (!res.ok) throw new Error('AniList ' + res.status);
  const d = (await res.json()).data || {};
  const entries = list => (list?.lists || []).flatMap(l => l.entries || []);
  const fav = entries(d.rated).filter(e => e.score > 0 && e.media?.season === season && e.media?.seasonYear === year).sort((a, b) => b.score - a.score)[0];
  return { avatar: d.User?.avatar?.large || '', minutes: d.User?.statistics?.anime?.minutesWatched || 0, watching: entries(d.now).length, behind: behindOf(entries(d.now)),
    favourite: fav ? { title: fav.media.title.english || fav.media.title.romaji, cover: fav.media.coverImage?.large || '', score: fav.score } : null };
}
function stampSvg(top, mid, bottom, i) {
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><path id="pfc${i}" d="M50 50 m-36 0 a36 36 0 1 1 72 0 a36 36 0 1 1 -72 0"/></defs>
    <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" r="27" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <text font-size="10" font-weight="800" letter-spacing="2" fill="currentColor"><textPath href="#pfc${i}" startOffset="2%">${esc(top)} · ${esc(bottom)} ·</textPath></text>
    <text x="50" y="57" text-anchor="middle" font-size="19" font-weight="900" fill="currentColor">${esc(mid)}</text></svg>`;
}

async function start() {
  const want = new URLSearchParams(location.search).get('p') || '';
  const [tabs, profiles, catalog, settings] = await Promise.all([
    guckplanTabs().catch(() => []), fetch('wrapped-profiles.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
    fetch('seasons.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})), config()]);
  const api = settings.previewVotesUrl || '';
  const list = tabs.length ? tabs : [FALLBACK_TAB];
  const tab = tabFor(list, Date.now()), current = seasonName(tab);
  const plan = await loadPlan(tab).catch(() => ({ columns: [], shows: [] }));
  const columns = (plan.columns || []).filter(c => !c.hidden).map(c => c.name);
  const people = peopleOf(columns, profiles);
  let own = ''; try { own = localStorage.getItem('ownPerson') || ''; } catch {}
  // a shared column is two people: ask which one
  const shared = SHARED_COLUMNS[want];
  const person = shared ? '' : people.includes(want) ? want : (SHARED_COLUMNS[own]?.[0] || (people.includes(own) ? own : people[0]));
  $('pfPeople').innerHTML = people.map(p => `<a href="profil.html?p=${encodeURIComponent(p)}"${p === person ? ' aria-current="page"' : ''}>${esc(p)}</a>`).join('');
  if (shared) { $('pfStatus').textContent = `${want} sind zwei Leute: ${shared.join(' und ')}. Wähle oben, wessen Profil du sehen willst.`; return; }
  if (!person) { $('pfStatus').textContent = 'Keine Personen gefunden.'; return; }
  document.title = person + ' · Profile';

  const column = columnOf(person, columns), partners = partnersOf(person).filter(() => column !== person);
  const shows = plan.shows.filter(s => !s.hidden && /^(ja|allein)$/i.test(String(s.votes?.[column] || '').trim()));
  const slug = slugOf(current), covers = new Map();
  for (const x of catalog.seasons?.[slug] || []) for (const t of [x.english, x.romaji]) if (t && x.cover) covers.set(norm(t), x.cover.replace('/small/', '/medium/'));
  const strip = shows.map(s => ({ title: s.english || s.romaji, cover: covers.get(norm(s.english)) || covers.get(norm(s.romaji)) })).filter(s => s.cover);

  // the next season (Season Club) and the seasons before (stamps)
  const nextKey = Object.keys(catalog.seasons || {}).filter(k => /^(winter|spring|summer|fall)-\d{4}$/.test(k) && catalog.seasons[k]?.length)
    .map(k => { const [s, y] = k.split('-'); return { k, s, y: Number(y), at: Date.UTC(Number(y), MONTH[s], 1) }; })
    .filter(x => x.at > Date.now()).sort((a, b) => a.at - b.at)[0];
  const next = nextKey ? GERMAN[nextKey.s] + ' ' + nextKey.y : '';
  const past = seasonsBefore(current, 4);
  const accounts = accountsOf(person, profiles), anilistName = accounts.find(a => a.provider === 'anilist')?.name, mal = accounts.some(a => a.provider === 'mal');
  const [season, year] = [slug.split('-')[0]?.toUpperCase(), Number(slug.split('-')[1])];
  const opt = p => p.then(v => v, () => null);
  const [ani, stocks, nextStocks, draft, jar, ...older] = await Promise.all([
    anilistName ? opt(aniList(anilistName, season, year)) : null,
    api ? opt(helper(api, '/stocks?all=1&season=' + encodeURIComponent(current))) : null,
    api && next ? opt(helper(api, '/stocks?season=' + encodeURIComponent(next))) : null,
    api && next ? opt(helper(api, '/club?kind=draft&season=' + encodeURIComponent(next))) : null,
    api && next ? opt(helper(api, '/club?kind=jar&season=' + encodeURIComponent(next))) : null,
    ...past.flatMap(name => api ? [opt(helper(api, '/stocks?season=' + encodeURIComponent(name))), opt(helper(api, '/awards?season=' + encodeURIComponent(name)))] : []),
  ]);
  const noGroup = api && !stocks && !draft && !savedGroupCode();

  const rank = (stocks?.ranking || []).findIndex(r => r.person === person), mine = stocks?.ranking?.[rank];
  const bets = nextStocks?.ranking?.find(r => r.person === person)?.bets;
  const team = draft?.teams?.[person] || [], joined = (draft?.joined || []).includes(person);
  const stamps = [];let bestBoerse = null;
  past.forEach((name, i) => {
    const s = older[i * 2], a = older[i * 2 + 1];
    const at = (s?.ranking || []).findIndex(r => r.person === person);
    if (s?.over && at >= 0 && at < 3) stamps.push(['BÖRSE', (at + 1) + '.', short(name)]);
    const r = s?.ranking?.[at];
    if (s?.over && r && (r.profit ?? r.value - 1000) > (bestBoerse?.profit ?? 0)) bestBoerse = { profit: r.profit ?? r.value - 1000, season: name };
    const hits = a?.revealed ? awardHits(a.ballots, person) : null;
    if (hits) stamps.push(['AWARDS', hits + '×12', short(name)]);
  });
  // Sammlerstücke: shares kept at the end of a season (public once the season is over)
  const allCovers = new Map();
  for (const list of Object.values(catalog.seasons || {})) for (const x of list || []) for (const t of [x.english, x.romaji]) if (t && x.cover && !allCovers.has(norm(t))) allCovers.set(norm(t), x.cover.replace('/small/', '/medium/'));
  const kept = (stocks?.allTime?.find(r => r.person === person)?.collectibles || []).map(k => ({ ...k, cover: allCovers.get(norm(k.title)) || '' })).slice(0, 12);
  const day = favouriteDay(shows);
  const facts = funFacts({ minutes: ani?.minutes, day, bestBoerse }).slice(0, 2);
  const types = watchTypes({ shows: shows.length, day, boersePlace: rank >= 0 ? rank + 1 : null, draft: joined || team.length, shared: column !== person });
  const colour = colourOf(person, people), no = memberNo(person, people);

  const fav = ani?.favourite;
  const behind = ani ? ani.behind : null;
  const holes = behind == null ? '' : Array.from({ length: 12 }, (_, k) => `<i${k < Math.min(behind, 12) ? ' class="on"' : ''}></i>`).join('');
  const progress = ani ? `<div class="pf-holes" aria-hidden="true">${holes}</div><b>${esc(moodOf(behind))}</b>
      <small>${behind} ${behind === 1 ? 'Folge' : 'Folgen'} offen${behind > 12 ? ' (12 gezeigt)' : ''}<br>AniList · ${ani.watching} Anime am Schauen</small>`
    : `<b>Fortschritt</b><small>${mal ? 'MyAnimeList-Listen sind nicht öffentlich lesbar.' : 'Kein AniList-Konto verknüpft.'}<br>Hier erscheint der Rückstand, sobald AniList verbunden ist.</small>`;
  const tiles = [
    ['Börse', mine ? 'Platz ' + (rank + 1) : '–', mine ? ((mine.profit ?? 0) < 0 ? '−' : '+') + taler(mine.profit ?? 0) + ' Taler gehandelt' : noGroup ? 'Gruppencode fehlt' : 'noch nicht gehandelt'],
    ['Draft', team.length ? team.length + ' Anime' : joined ? 'Liste ✓' : '–', next ? 'Draft ' + next : ''],
    ['Wetten', bets ? bets + ' offen' : '–', next ? 'Season-Wetten ' + next : ''],
    ['Jar', (jar?.submitted || []).includes(person) ? 'versiegelt' : '–', next ? 'Prediction Jar ' + next : ''],
  ];
  const slots = [...stamps.slice(0, 5).map((s, i) => `<li class="pf-st" style="--r:${[-8, 5, -3, 6, -5][i]}deg">${stampSvg(s[0], s[1], s[2], i)}</li>`),
    ...Array.from({ length: Math.max(0, 5 - stamps.length) }, () => '<li class="pf-st free"><span>frei</span></li>')].join('');
  const bars = Array.from({ length: 46 }, (_, i) => `<i style="width:${(i * 7 + no.charCodeAt(2)) % 4 + 1}px"></i>`).join('');
  const sharedLine = column !== person ? `gemeinsam mit ${partners.map(p => `<a href="profil.html?p=${encodeURIComponent(p)}">${esc(p)}</a>`).join(', ')} (${esc(column)})` : `${shows.length} Anime auf „Ja“`;

  $('pfCard').innerHTML = `<article class="pf" style="--pc:${colour}">
    <div class="pf-band">✦ SIMULCAST-CLUB · MITGLIEDSAUSWEIS · Nr. ${no} ✦</div>
    <div class="pf-head">
      <div class="pf-avatar">${ani?.avatar ? `<img src="${esc(ani.avatar)}" alt="">` : `<span>${esc(person[0])}</span>`}</div>
      <h2><span class="pf-spark l">✦</span>${esc(person)}<span class="pf-spark r">✧</span><svg class="pf-squiggle" viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true"><path d="M2 6 Q 12 1 22 6 T 42 6 T 62 6 T 82 6 T 102 6 T 118 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></h2>
    </div>
    ${types.length ? `<div class="pf-types">${types.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="pf-mid">
      <div class="pf-season"><h3>${esc(current)} <small>${sharedLine}</small></h3>
        ${strip.length ? `<ul class="pf-strip">${strip.slice(0, 10).map(s => `<li title="${esc(s.title)}"><img src="${esc(s.cover)}" alt="${esc(s.title)}" loading="lazy"></li>`).join('')}${strip.length > 10 ? `<li class="pf-more">+${strip.length - 10}</li>` : ''}</ul>` : '<p class="pf-empty">Diese Season noch keine Anime auf „Ja“.</p>'}</div>
      <div class="pf-halves">
        <div class="pf-half">${fav ? `<figure class="pf-polaroid"><img src="${esc(fav.cover)}" alt=""><figcaption>Höchste Wertung ♡ ${fav.score}<br><b>${esc(fav.title)}</b></figcaption></figure>` : `<b>Favorit der Season</b><small>${anilistName ? 'Noch nichts aus ' + esc(current) + ' auf AniList bewertet.' : 'Kommt aus der höchsten AniList-Wertung der Season.'}</small>`}</div>
        <div class="pf-half">${progress}</div>
      </div>
    </div>
    <ul class="pf-grid">${tiles.map(([a, b, c]) => `<li><small>${a}</small><b>${esc(b)}</b><span>${esc(c)}</span></li>`).join('')}</ul>
    ${facts.length ? `<ul class="pf-notes">${facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <div class="pf-stamps-box"><h3>Stempelheft</h3><ul class="pf-stamps">${slots}</ul></div>
    ${kept.length ? `<div class="pf-kept"><h3>Sammlerstücke <small>aus der Börse</small></h3><ul>${kept.map(k => `<li title="${esc(k.title)} · ${esc(k.season)}">${k.cover ? `<img src="${esc(k.cover)}" alt="" loading="lazy">` : `<span>${esc(k.title)}</span>`}<b>${k.count}×</b><small>${esc(short(k.season))}</small></li>`).join('')}</ul></div>` : ''}
    <div class="pf-barcode"><span aria-hidden="true">${bars}</span><small>${esc(person.toUpperCase())}-${no} · gültig solange Anime laufen</small></div>
  </article>`;
  $('pfStatus').textContent = noGroup ? 'Ohne Gruppencode auf diesem Gerät fehlen Börse, Club und Stempel (Code wie in der Season Preview).' : '';
}
start().catch(e => { $('pfStatus').textContent = 'Profil konnte nicht geladen werden: ' + e.message; });
