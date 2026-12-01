// Profiles (profil.html?p=Name): one club card per person, read-only, from data the site already has.
// Rules (people, MaRyo, backlog, Awards, facts, watch types, titles): profil-core.mjs. The only thing written is a
// person's own choice (title, one line, favourite, colour) on the votes helper (/profile).
import { SHARED_COLUMNS, OG, PALETTE, peopleOf, columnOf, partnersOf, accountsOf, behindOf, moodOf, awardHits, favouriteDay, funFacts, colourOf, memberNo, seasonsBefore,
  careerOf, assignTypes, titlesFor, autoTitle, TITLES } from './profil-core.mjs';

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
// public AniList statistics of everyone (genres, mean score, time), in one request, kept for 12 hours
async function aniStats(names) {
  const key = 'profil.anistats.v1', list = [...new Set(names)].sort();
  try { const c = JSON.parse(localStorage.getItem(key)); if (c && Date.now() - c.at < 12 * 3600000 && list.every(n => n in c.stats)) return c.stats; } catch {}
  if (!list.length) return {};
  const query = 'query{' + list.map((n, i) => `u${i}:User(name:${JSON.stringify(n)}){statistics{anime{count meanScore minutesWatched genres(limit:25,sort:COUNT_DESC){genre count}}}}`).join(' ') + '}';
  const res = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
  if (!res.ok) throw new Error('AniList ' + res.status);
  const data = (await res.json()).data || {}, stats = {};
  list.forEach((n, i) => {
    const a = data['u' + i]?.statistics?.anime;
    stats[n] = a ? { count: a.count, meanScore: a.meanScore, minutes: a.minutesWatched, genres: Object.fromEntries((a.genres || []).map(g => [g.genre, g.count])) } : null;
  });
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), stats })); } catch {}
  return stats;
}
const pips = n => `<i class="pf-pips" aria-hidden="true">${[1, 2, 3].map(k => `<b${k <= n ? ' class="on"' : ''}></b>`).join('')}</i>`;
function typeHint(t) {
  const amount = v => t.percent ? Math.round(v * 100) + ' %' : Math.round(v).toLocaleString('de-DE');
  return `Stufe ${t.stage} von 3 · ${t.level != null ? amount(t.level) + ' ' : ''}${t.unit}` + (t.next ? ` · noch ${amount(t.next.need)} bis „${t.next.name}“` : ' · höchste Stufe');
}

function stampSvg(top, mid, bottom, i) {
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><path id="pfc${i}" d="M50 50 m-36 0 a36 36 0 1 1 72 0 a36 36 0 1 1 -72 0"/></defs>
    <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="50" r="27" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <text font-size="10" font-weight="800" letter-spacing="2" fill="currentColor"><textPath href="#pfc${i}" startOffset="2%">${esc(top)} · ${esc(bottom)} ·</textPath></text>
    <text x="50" y="57" text-anchor="middle" font-size="19" font-weight="900" fill="currentColor">${esc(mid)}</text></svg>`;
}

async function start() {
  const want = new URLSearchParams(location.search).get('p') || '';
  const json = file => fetch(file, { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  const [tabs, profiles, catalog, settings, chronicle] = await Promise.all([guckplanTabs().catch(() => []), json('wrapped-profiles.json'), json('seasons.json'), config(), json('chronicle.json')]);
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
  const anilistOf = p => accountsOf(p, profiles).find(a => a.provider === 'anilist')?.name;
  const [ani, choices, statsAll, stocks, nextStocks, draft, jar, ...older] = await Promise.all([
    anilistName ? opt(aniList(anilistName, season, year)) : null,
    api ? opt(helper(api, '/profiles')) : null,
    opt(aniStats(people.map(anilistOf).filter(Boolean))),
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
  const stamps = [];let bestBoerse = null, hitsAll = 0;
  past.forEach((name, i) => {
    const s = older[i * 2], a = older[i * 2 + 1];
    const at = (s?.ranking || []).findIndex(r => r.person === person);
    if (s?.over && at >= 0 && at < 3) stamps.push(['BÖRSE', (at + 1) + '.', short(name)]);
    const r = s?.ranking?.[at];
    if (s?.over && r && (r.profit ?? r.value - 1000) > (bestBoerse?.profit ?? 0)) bestBoerse = { profit: r.profit ?? r.value - 1000, season: name };
    const hits = a?.revealed ? awardHits(a.ballots, person) : null;
    if (hits) { stamps.push(['AWARDS', hits + '×12', short(name)]); hitsAll += hits; }
  });
  // Sammlerstücke: shares kept at the end of a season (public once the season is over)
  const allCovers = new Map();
  for (const list of Object.values(catalog.seasons || {})) for (const x of list || []) for (const t of [x.english, x.romaji]) if (t && x.cover && !allCovers.has(norm(t))) allCovers.set(norm(t), x.cover.replace('/small/', '/medium/'));
  const kept = (stocks?.allTime?.find(r => r.person === person)?.collectibles || []).map(k => ({ ...k, cover: allCovers.get(norm(k.title)) || '' })).slice(0, 12);
  const day = favouriteDay(shows);
  const facts = funFacts({ minutes: ani?.minutes, day, bestBoerse }).slice(0, 2);
  // watch types: worked out for the whole group at once, so no two people share one
  const career = careerOf(chronicle), profit = new Map((stocks?.ranking || []).map(r => [r.person, { profit: r.profit ?? (r.value - 1000) }]));
  const groupData = Object.fromEntries(people.map(p => [p, { career: career[p] || null, anilist: statsAll?.[anilistOf(p)] || null, boerse: profit.get(p) || null }]));
  const types = assignTypes(groupData)[person] || [];
  const mineCareer = career[person] || {}, mineStats = groupData[person].anilist || {};
  const metrics = { seasons: mineCareer.seasons || 0, yes: mineCareer.yes || 0, late: mineCareer.late || 0, minutes: mineStats.minutes || ani?.minutes || 0, genres: mineStats.genres,
    boerseTop: stamps.some(s => s[0] === 'BÖRSE'), boerseBest: bestBoerse?.profit || 0, awardHits: hitsAll, og: OG.includes(person) };
  const choice = choices?.profiles?.[person] || {};
  const title = TITLES.find(t => t.id === choice.title) || autoTitle(metrics);
  const colour = colourOf(person, people, choice.colour), no = memberNo(person, people);

  // the favourite: the person's own pick (a show of their season), else the highest AniList score
  const picked = choice.fav && shows.find(s => (s.english || s.romaji) === choice.fav);
  const fav = picked ? { title: choice.fav, cover: covers.get(norm(picked.english)) || covers.get(norm(picked.romaji)) || '', picked: true } : ani?.favourite;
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

  // who is looking: their own card can be edited; Ryo can remove someone's line
  if (typeof Identity !== 'undefined') await Identity.ready;
  const me = typeof Identity !== 'undefined' ? Identity.myPeople() : [];
  const ownCard = !!api && (me.includes(person) || own === person || SHARED_COLUMNS[own]?.includes(person));
  const canClear = !!api && me.includes(choices?.owner) && choices?.owner !== person;

  $('pfCard').innerHTML = `<article class="pf" style="--pc:${colour}">
    ${ownCard ? '<button type="button" class="pill pf-edit" id="pfEdit"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>Bearbeiten</button>' : ''}
    <div class="pf-band">✦ SIMULCAST-CLUB · MITGLIEDSAUSWEIS · Nr. ${no} ✦</div>
    <div class="pf-head">
      <div class="pf-avatar">${ani?.avatar ? `<img src="${esc(ani.avatar)}" alt="">` : `<span>${esc(person[0])}</span>`}</div>
      <h2><span class="pf-spark l">✦</span>${esc(person)}<span class="pf-spark r">✧</span><svg class="pf-squiggle" viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true"><path d="M2 6 Q 12 1 22 6 T 42 6 T 62 6 T 82 6 T 102 6 T 118 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></h2>
    </div>
    ${title ? `<div class="pf-title" title="${esc(title.hint ? 'Freigeschaltet: ' + title.hint : 'Titel')}">${esc(title.name)}</div>` : ''}
    ${choice.line ? `<p class="pf-line">${esc(choice.line)}${canClear ? '<button type="button" class="icon pf-line-x" aria-label="Satz entfernen" title="Satz entfernen">✕</button>' : ''}</p>` : ''}
    ${types.length ? `<div class="pf-types">${types.map(t => `<span title="${esc(typeHint(t))}">${esc(t.name)}${pips(t.stage)}</span>`).join('')}</div>` : ''}
    <div class="pf-mid">
      <div class="pf-season"><h3>${esc(current)} <small>${sharedLine}</small></h3>
        ${strip.length ? `<ul class="pf-strip">${strip.slice(0, 10).map(s => `<li title="${esc(s.title)}"><img src="${esc(s.cover)}" alt="${esc(s.title)}" loading="lazy"></li>`).join('')}${strip.length > 10 ? `<li class="pf-more">+${strip.length - 10}</li>` : ''}</ul>` : '<p class="pf-empty">Diese Season noch keine Anime auf „Ja“.</p>'}</div>
      <div class="pf-halves">
        <div class="pf-half">${fav ? `<figure class="pf-polaroid"><img src="${esc(fav.cover)}" alt=""><figcaption>${fav.picked ? 'Favorit der Season ♡' : 'Höchste Wertung ♡ ' + fav.score}<br><b>${esc(fav.title)}</b></figcaption></figure>` : `<b>Favorit der Season</b><small>${anilistName ? 'Noch nichts aus ' + esc(current) + ' auf AniList bewertet.' : 'Kommt aus der höchsten AniList-Wertung der Season.'}</small>`}</div>
        <div class="pf-half">${progress}</div>
      </div>
    </div>
    <ul class="pf-grid">${tiles.map(([a, b, c]) => `<li><small>${a}</small><b>${esc(b)}</b><span>${esc(c)}</span></li>`).join('')}</ul>
    ${facts.length ? `<ul class="pf-notes">${facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <div class="pf-stamps-box"><h3>Stempelheft</h3><ul class="pf-stamps">${slots}</ul></div>
    ${kept.length ? `<div class="pf-kept"><h3>Sammlerstücke <small>aus der Börse</small></h3><ul>${kept.map(k => `<li title="${esc(k.title)} · ${esc(k.season)}">${k.cover ? `<img src="${esc(k.cover)}" alt="" loading="lazy">` : `<span>${esc(k.title)}</span>`}<b>${k.count}×</b><small>${esc(short(k.season))}</small></li>`).join('')}</ul></div>` : ''}
    <div class="pf-barcode"><span aria-hidden="true">${bars}</span><small>${esc(person.toUpperCase())}-${no} · gültig solange Anime laufen</small></div>
  </article>`;
  const send = async body => {
    const res = await fetch(api + '/profile', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Group-Code': savedGroupCode(), ...Identity.headers(person) }, body: JSON.stringify({ person, ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
    return data;
  };
  $('pfEdit')?.addEventListener('click', () => editDialog({ person, choice, metrics, shows, covers, colour, auto: autoTitle(metrics), send }));
  document.querySelector('.pf-line-x')?.addEventListener('click', async () => {
    if (!confirm(`Den Satz von ${person} entfernen?`)) return;
    const who = choices.owner;
    const res = await fetch(api + '/profile', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Group-Code': savedGroupCode(), ...Identity.headers(who) },
      body: JSON.stringify({ person: who, action: 'clear-line', target: person }) });
    if (res.ok) start(); else $('pfStatus').textContent = 'Nicht entfernt: ' + ((await res.json().catch(() => ({}))).error || res.status);
  });
  $('pfStatus').textContent = noGroup ? 'Ohne Gruppencode auf diesem Gerät fehlen Börse, Club und Stempel (Code wie in der Season Preview).' : '';
}
// the dialog for one's own card: title (earned ones), one line, favourite of the season, colour
function editDialog({ person, choice, metrics, shows, covers, colour, auto, send }) {
  document.querySelector('.pfe')?.remove();
  const dlg = document.createElement('dialog');
  dlg.className = 'pfe';
  dlg.style.setProperty('--pc', colour);
  let pick = { title: choice.title || '', line: choice.line || '', fav: choice.fav || '', colour: PALETTE.includes(choice.colour) ? choice.colour : '' };
  const titles = titlesFor(metrics);
  const favs = shows.map(s => ({ title: s.english || s.romaji, cover: covers.get(norm(s.english)) || covers.get(norm(s.romaji)) || '' }));
  const chip = (value, label, on, extra = '') => `<button type="button" class="pfe-chip${on ? ' on' : ''}" data-v="${esc(value)}"${extra}>${label}</button>`;
  dlg.innerHTML = `<form method="dialog">
    <h2>Dein Profil <button type="button" class="icon pfe-close" aria-label="Schließen">✕</button></h2>
    <fieldset><legend>Titel <small>(weitere schaltest du mit Seasons, Anime, Börse und Awards frei)</small></legend><div class="pfe-chips" data-k="title">
      ${chip('', 'Automatisch' + (auto ? ': ' + esc(auto.name) : ''), !pick.title)}
      ${titles.map(t => chip(t.id, (t.open ? '' : '🔒 ') + esc(t.name), pick.title === t.id, t.open ? (t.hint ? ` title="Freigeschaltet: ${esc(t.hint)}"` : '') : ` disabled title="${esc(t.hint)}"`)).join('')}</div></fieldset>
    <label><span class="pfe-lab">Ein Satz über dich <span class="pfe-count">${[...pick.line].length}/120</span></span><input name="line" maxlength="120" value="${esc(pick.line)}" placeholder="z. B. Schaut alles mit Magie. Ausnahmslos." autocomplete="off"></label>
    <fieldset><legend>Favorit der Season <small>(statt der höchsten AniList-Wertung)</small></legend><div class="pfe-favs" data-k="fav">
      ${chip('', 'Automatisch', !pick.fav)}
      ${favs.map(f => `<button type="button" class="pfe-fav${pick.fav === f.title ? ' on' : ''}" data-v="${esc(f.title)}" title="${esc(f.title)}">${f.cover ? `<img src="${esc(f.cover)}" alt="${esc(f.title)}">` : `<span>${esc(f.title)}</span>`}</button>`).join('')}</div></fieldset>
    <fieldset><legend>Farbe</legend><div class="pfe-colours" data-k="colour">
      ${chip('', 'Automatisch', !pick.colour)}
      ${PALETTE.map(c => `<button type="button" class="pfe-colour${pick.colour === c ? ' on' : ''}" data-v="${c}" style="--c:${c}" aria-label="Farbe ${c}"></button>`).join('')}</div></fieldset>
    <p class="pfe-note">Deine Guck-Typen bestimmt die Seite aus Guckplan, AniList und Börse, für jeden andere. Sie wachsen in drei Stufen mit.</p>
    <div class="identity-box" id="pfeWho"></div>
    <div class="pfe-row"><span class="pfe-msg" role="status"></span><button type="button" class="club-button pfe-cancel">Abbrechen</button><button type="submit" class="club-button club-button-primary">Speichern</button></div>
  </form>`;
  document.body.append(dlg);
  const who = dlg.querySelector('#pfeWho');
  if (!Identity.canAct(person)) Identity.draw(who, person); else who.remove();
  dlg.addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (b && !b.disabled) {
      const group = b.parentElement, k = group.dataset.k;
      pick[k] = b.dataset.v;
      group.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      if (k === 'colour') for (const el of [document.querySelector('.pf'), dlg]) el?.style.setProperty('--pc', b.dataset.v || colour);
    }
    if (e.target.closest('.pfe-close, .pfe-cancel')) { document.querySelector('.pf')?.style.setProperty('--pc', colour); dlg.close(); }
  });
  const input = dlg.querySelector('input[name=line]'), count = dlg.querySelector('.pfe-count');
  input.addEventListener('input', () => { pick.line = input.value; count.textContent = [...input.value].length + '/120'; });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.querySelector('form').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = dlg.querySelector('.pfe-msg');
    if (!Identity.canAct(person)) { msg.textContent = 'Erst bestätigen (oben).'; return; }
    msg.textContent = 'Speichere …';
    try { await send({ profile: pick }); dlg.close(); start(); }
    catch (err) { msg.textContent = 'Nicht gespeichert: ' + err.message; }
  });
  dlg.showModal();
}

start().catch(e => { $('pfStatus').textContent = 'Profil konnte nicht geladen werden: ' + e.message; });
