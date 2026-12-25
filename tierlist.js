// Tier-Liste: sort the shows of a season, or of a whole year, from the Guckplan into S–D. Personal and kept in this browser
// (localStorage "tierlist:<tab>:<person>"); "Für Discord kopieren" shares it as a picture.
'use strict';
const DEFAULT_TIERS = ['S','A','B','C','D'].map(id => ({ id, name:id }));
const TIER_COLORS = ['#e5484d','#f0883e','#e2b93b','#46a758','#3e8ed0','#9566d9','#c0679d','#188c90','#b97740','#748096','#6b9b53','#8a74bf'];
const MAX_TIERS = 12;
let tiers = DEFAULT_TIERS.map(t => ({...t}));
const POOL = 'pool';
let tabs = [], seasonRequest = 0, sheet = null, covers = new Map(), state = null, picked = null, dragged = null;
let streams = null;
let aniExtraShows = [], aniOwnKeys = new Set(), aniRequest = 0;
let profileMappings = null;
const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
let noticeTimer = null;
function notice(text, onSave) {
  $('noticeText').textContent = text;
  $('noticeSave').hidden = !onSave;
  $('noticeSave').onclick = onSave || null;
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, onSave ? 20000 : 3000);
}
const keyOf = show => show.rankKey || show.romaji || show.english;
const titleOf = show => show.english || show.romaji;
const storeKey = () => `tierlist:${$('tierSeason').selectedOptions[0]?.textContent}:${$('tierPerson').value}`;
const layoutKey = () => storeKey() + ':rows';
function normalizedTiers(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_TIERS) return DEFAULT_TIERS.map(t=>({...t}));
  const ids=new Set();
  const result=[];
  for(const tier of value){
    if(!tier || typeof tier.id!=='string' || !/^[A-Za-z0-9_-]{1,30}$/.test(tier.id) ||
       tier.id===POOL || ids.has(tier.id) || typeof tier.name!=='string') return DEFAULT_TIERS.map(t=>({...t}));
    ids.add(tier.id);
    result.push({id:tier.id,name:tier.name.trim().slice(0,30)||tier.id});
  }
  return result;
}
function prepareTierState(saved, tierIds, shows) {
  const allIds=new Set(shows.map(keyOf));
  const valid=[...tierIds,POOL];
  const state=Object.fromEntries(valid.map(t=>[t,[]]));
  const used=new Set();
  for(const t of valid) for(const key of Array.isArray(saved[t])?saved[t]:[]){
    if(typeof key!=='string'||used.has(key))continue;
    used.add(key);state[t].push(key);
  }
  for(const [t,keys] of Object.entries(saved)) if(!valid.includes(t)&&Array.isArray(keys))
    for(const key of keys) if(typeof key==='string'&&!used.has(key)){
      used.add(key);state[POOL].push(key);
    }
  for(const show of shows) if(!used.has(keyOf(show)))state[POOL].push(keyOf(show));
  return state;
}
function removeTierFromRanking(saved,id) {
  const result={...saved};
  result[POOL]=[...(Array.isArray(result[POOL])?result[POOL]:[]),
    ...(Array.isArray(result[id])?result[id]:[])].filter((key,i,all)=>all.indexOf(key)===i);
  delete result[id];
  return result;
}
// A person's seasonal AniList anime can be outside the shared Guckplan.
// Keep the sheet show as canonical when titles match, so existing rankings
// and links don't change. AniList-only shows use stable media IDs.
function seasonInfo(tab) {
  const match=('Guckplan '+tabSeason(tab)).match(/^Guckplan\s+(Winter|Frühling|Fruehling|Frühjahr|Sommer|Herbst)\s+(\d{4})/i);
  if(!match)return null;
  const labels={winter:'WINTER',frühling:'SPRING',fruehling:'SPRING',frühjahr:'SPRING',sommer:'SUMMER',herbst:'FALL'};
  return {season:labels[match[1].toLowerCase()],year:Number(match[2])};
}
function seasonalAniMedia(entries, tab) {
  if(tab?.yearTabs)return tab.yearTabs.flatMap(part=>seasonalAniMedia(entries,part));
  const info=seasonInfo(tab);
  if(!info)return [];
  const ids=new Set();
  return entries.flatMap(media=>{
    const date=media?.startDate;
    const season=media?.season || (date?.month >= 1 && date.month <= 12
      ? ['WINTER','SPRING','SUMMER','FALL'][Math.floor((date.month-1)/3)] : null);
    const year=media?.seasonYear || date?.year;
    if(!media || season!==info.season || year!==info.year ||
      !Number.isSafeInteger(media.id) || media.id<=0 || ids.has(media.id) ||
      !(media.title?.romaji || media.title?.english))return [];
    ids.add(media.id);
    return [media];
  });
}
// a hidden row is only tidied out of the group plan: it still counts as watched when someone has more than
// Nein/Default there (Ja, Allein, …); same rule in awards.js and tierlist.js
const watchedShow = show => !show.hidden || Object.values(show.votes || {}).some(v => v && !/^(nein|default)$/i.test(String(v).trim()));
function mergeSeasonalShows(planShows, media) {
  const combined=planShows.filter(watchedShow).slice();
  const normalized=new Map();
  for(const show of combined) for(const name of [show.romaji,show.english]){
    const key=norm(name);if(key&&!normalized.has(key))normalized.set(key,show);
  }
  const own=new Set();
  let added=0;
  for(const item of media){
    const names=[item.title?.romaji,item.title?.english].map(norm).filter(Boolean);
    const existing=names.map(name=>normalized.get(name)).find(Boolean);
    if(existing){
      own.add(keyOf(existing));
      if(item.coverImage?.medium && !covers.has(keyOf(existing))) covers.set(keyOf(existing),item.coverImage.medium);
      continue;
    }
    const show={rankKey:'anilist:'+item.id,romaji:item.title.romaji || item.title.english,
      english:item.title.english || '',anilistOnly:true};
    combined.push(show);
    own.add(keyOf(show));added++;
    for(const name of names)if(!normalized.has(name))normalized.set(name,show);
    if(item.coverImage?.medium)covers.set(keyOf(show),item.coverImage.medium);
  }
  return {shows:combined,own,added};
}
function allTierShows() {
  return mergeSeasonalShows(sheet?.shows||[],aniExtraShows).shows;
}
async function tierProfiles(){
  if(profileMappings)return profileMappings;
  let defaults=null;
  if(typeof Identity!=='undefined'&&Identity.profiles){
    const cached=await Identity.profiles;
    if(cached&&Object.keys(cached).length)defaults=cached;
  }
  if(!defaults){
    const response=await fetch('wrapped-profiles.json',{cache:'no-cache'});
    if(!response.ok)throw Error('Gruppen-AniLists konnten nicht geladen werden.');
    defaults=await response.json();
  }
  let local={};try{local=JSON.parse(localStorage.getItem('wrappedProfiles')||'{}')||{};}catch{}
  const merged={...defaults,...local};
  profileMappings=Object.fromEntries(Object.entries(merged).map(([person,entries])=>[
    person,Array.isArray(entries)?[...new Set(entries.filter(e=>e?.provider==='anilist' &&
      typeof e.name==='string' && /^[-\w]{1,50}$/.test(e.name)).map(e=>e.name))]:[]
  ]));
  return profileMappings;
}
async function tierAniList(username){
  // Revalidate other people's visibility each time this view is selected.
  // A previously public account may have become private or blocked.
  const pending=(async()=>{
    const found=new Map();
    const query=`query ($user:String,$chunk:Int) {
      MediaListCollection(userName:$user,type:ANIME,chunk:$chunk,perChunk:500) {
        hasNextChunk
        lists { entries { status media { id season seasonYear startDate { year month }
          title { romaji english } coverImage { medium } } } }
      }
    }`;
    for(let chunk=1;;chunk++){
      const data=await anilist(query,{user:username,chunk},undefined,{retries:1,timeout:12000});
      const collection=data?.MediaListCollection;
      if(!Array.isArray(collection?.lists))throw Error('AniList-Liste nicht verfügbar.');
      for(const list of collection.lists) for(const entry of list.entries || []){
        if(entry.status!=='PLANNING' && entry.media?.id)found.set(entry.media.id,entry.media);
      }
      if(!collection.hasNextChunk)return [...found.values()];
    }
  })();
  return pending;
}
async function loadPersonAni(){
  const request=++aniRequest;
  const tab=tabs.find(t=>t.gid===$('tierSeason').value)||tabs[0];
  const person=$('tierPerson').value;
  aniExtraShows=[];aniOwnKeys=new Set();
  draw();
  const status=$('tierAniStatus');
  status.textContent=' · Prüfe AniList…';
  try{
    const profiles=await tierProfiles();
    const names=profiles[person]||[];
    if(request!==aniRequest)return;
    if(!names.length){status.textContent=' · Kein AniList-Profil zugeordnet (Anime Wrapped → Profile).';return;}
    const results=await Promise.allSettled(names.map(tierAniList));
    if(request!==aniRequest || $('tierPerson').value!==person || $('tierSeason').value!==tab.gid)return;
    const media=seasonalAniMedia(results.filter(r=>r.status==='fulfilled').flatMap(r=>r.value),tab);
    aniExtraShows=media;
    const merged=mergeSeasonalShows(sheet.shows,media);
    aniOwnKeys=merged.own;
    status.textContent=' · '+merged.added+' weitere aus AniList';
    if(results.every(r=>r.status==='rejected'))throw Error('AniList nicht verfügbar.');
    if(results.some(r=>r.status==='rejected'))status.textContent+=' · AniList teilweise nicht verfügbar';
    draw();
  }catch{
    if(request===aniRequest)status.textContent=' · AniList nicht erreichbar; Guckplan bleibt nutzbar';
  }
}
function loadTiers() {tiers=normalizedTiers(load(layoutKey(),null));drawTierEditor();}
function persistTiers(){save(layoutKey(),tiers);drawTierEditor();draw();}
function drawTierEditor(){
  $('tierEditorRows').innerHTML=tiers.map((tier,i)=>
    `<div class="tier-editor-entry">
      <label><span class="sr-only">Name der Reihe ${i+1}</span><input data-tier-name="${esc(tier.id)}" maxlength="30" aria-label="Name der Reihe ${i+1}" value="${esc(tier.name)}"></label>
      <button type="button" class="pill tier-remove" data-tier-remove="${esc(tier.id)}" aria-label="Reihe ${esc(tier.name)} entfernen" ${tiers.length===1?'disabled':''}>Entfernen</button>
    </div>`).join('');
  $('tierAdd').disabled=tiers.length>=MAX_TIERS;
}

async function start() {
  const [streamData, tabList] = await Promise.all([
    fetch('streams-de.json').then(r => r.ok ? r.json() : null).catch(() => null),
    guckplanTabs().catch(() => []),
  ]);
  if (streamData) streams = streamData;
  const seasons = tabList.length ? tabList : [FALLBACK_TAB];
  const now = Date.now();
  const season = new URLSearchParams(location.search).get('season');
  tabs = withYears(seasons, await allPlanTabs(seasons), season);
  const current = tabs.find(tab=>tabSeason(tab)===season) || tabFor(seasons, now);
  const group = (label, list) => list.length ? `<optgroup label="${label}">${list.map(t => `<option value="${esc(t.gid)}"${t === current ? ' selected' : ''}>${esc(tabSeason(t))}</option>`).join('')}</optgroup>` : '';
  $('tierSeason').innerHTML = group('Season', tabs.filter(t => !t.yearTabs)) + group('Ganzes Jahr', tabs.filter(t => t.yearTabs));
  pickSeason($('tierSeason'));
  $('tierSeason').onchange = loadSeason;
  $('tierPerson').onchange = () => { try { localStorage.setItem('tierPerson', $('tierPerson').value); } catch {} picked=null;loadTiers();loadPersonAni(); };
  $('tierOwn').onchange = draw;
  await loadSeason();
}
async function loadSeason() {
  const tab = tabs.find(t => t.gid === $('tierSeason').value) || tabs[0];
  const request = ++seasonRequest;
  ++aniRequest;
  sheet=state=null;aniExtraShows=[];aniOwnKeys=new Set();
  $('tierAniStatus').textContent='';
  $('tierPlanStatus').textContent='';
  $('tiers').innerHTML = `<div class="status">Lese ${esc(tab.name)}…</div>`;
  // oldest season first; one that can't be read is named, the others stay usable
  const parts = (tab.yearTabs ? [...tab.yearTabs].sort((a, b) => a.start - b.start) : [tab]).map(t => ({ tab: t }));
  let plan;
  try {
    const results = await Promise.allSettled(parts.map(p => loadPlan(p.tab, false, { skipCatalog: true, skipColors: !!tab.yearTabs })));
    if (request !== seasonRequest) return;
    if (results.every(r => r.status === 'rejected')) throw results[0].reason;
    results.forEach((r, i) => { parts[i].plan = r.value; });
    plan = tab.yearTabs ? yearPlan(parts.filter(p => p.plan).map(p => p.plan)) : parts[0].plan;
  } catch (e) { $('tiers').innerHTML = `<div class="status">Der Guckplan konnte nicht gelesen werden (${esc(e.message)}).</div>`; return; }
  sheet = plan;
  if (!tab.yearTabs) rememberColors([sheet]);
  const status = [], unread = parts.filter(p => !p.plan).map(p => tabSeason(p.tab));
  const showStatus = () => { $('tierPlanStatus').textContent = status.map(s => ' · ' + s).join(''); };
  if (unread.length) { status.push('Nicht geladen: ' + unread.join(', ')); showStatus(); }
  const wanted = $('tierPerson').value || (() => { try { return localStorage.getItem('tierPerson') || localStorage.getItem('soloPerson'); } catch { return ''; } })() || DEFAULT_PERSON;
  $('tierPerson').innerHTML = sheet.people.map(p => `<option${p === wanted ? ' selected' : ''}>${esc(p)}</option>`).join('');
  picked=null;
  loadTiers();
  draw();
  const read = parts.filter(p => p.plan);
  loadCovers(read.map((p, i) => ({ tab: p.tab, shows: (sheet.parts?.[i] || sheet).shows.filter(watchedShow) }))).catch(() => {
    if (request !== seasonRequest || !shownShows().some(s => !covers.get(keyOf(s)))) return;
    status.push('Einige Cover fehlen, weil AniList gerade nicht antwortet'); showStatus();
  });
  loadPersonAni();
}
// Covers. First what the site already has (seasons.json from the weekly job, and what this browser found before), so
// they show without AniList; AniList is only asked for the rest: by ID from streams-de.json, then the season's public
// list, then by title. What it finds is kept for a month.
const COVERS_KEEP_MS = 30 * 86400000;
let catalog = null;
const catalogKey = tab => { const i = seasonInfo(tab); return i ? `${i.season.toLowerCase()}-${i.year}` : ''; };
const showNames = s => [s.romaji, s.english].filter(Boolean);
// a title that only starts the same can be another season of the show: that is enough only within the show's own season
const bestMatch = (show, all, own, titlesOf) => all.find(e => titleScore(showNames(show), titlesOf(e)) === 2) ||
  own.find(e => titleScore(showNames(show), titlesOf(e)) === 1);
async function siteCovers(parts) {
  catalog ||= await fetch('seasons.json').then(r => r.ok ? r.json() : null).catch(() => null);
  const saved = load('tierCovers', null);
  const kept = saved && Date.now() - saved.time < COVERS_KEEP_MS ? saved.covers || {} : {};
  const listed = [catalog?.seasons, catalog?.extras].map(x => x || {});
  const withCover = list => list.filter(e => /^https:\/\//.test(e?.cover || ''));
  const all = withCover(listed.flatMap(x => Object.values(x).flat()));
  for (const { tab, shows } of parts) {
    const own = withCover(listed.flatMap(x => x[catalogKey(tab)] || []));
    for (const s of shows) {
      if (covers.get(keyOf(s))) continue;
      const url = bestMatch(s, all, own, e => [e.romaji, e.english])?.cover || kept[keyOf(s)];
      if (url) covers.set(keyOf(s), url);
    }
  }
}
async function loadCovers(parts) {
  const redraw = () => { if (!dragged) draw(); }; // redrawing would break off a drag
  await siteCovers(parts);
  redraw();
  const found = {};
  const open = shows => shows.filter(s => !covers.has(keyOf(s)));
  const put = (show, url) => { covers.set(keyOf(show), url || ''); if (url) found[keyOf(show)] = url; };
  try {
    for (const { tab, shows } of parts) {
      const status = Object.entries(streams?.status || {}), own = (streams?.planTabGids || []).includes(tab.gid) ? status : [];
      const want = open(shows).map(s => [s, Number(bestMatch(s, status, own, ([, e]) => e.titles || [])?.[0])]).filter(([, id]) => id);
      const known = [...new Set(want.map(([, id]) => id))];
      // AniList answers at most 50 per page: more known shows (a full season has ~60) go in several requests
      for (let at = 0; at < known.length; at += 50) {
        const data = await anilist('query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { id coverImage { medium } } } }', { ids: known.slice(at, at + 50) }, undefined, { retries: 1 });
        for (const m of data.Page.media) for (const [s, id] of want) if (id === m.id) put(s, m.coverImage?.medium);
        redraw();
      }
    }
    // a past season has dozens of shows without an ID here: its public list needs a few requests instead of one per title
    for (const { tab, shows } of parts) {
      const info = seasonInfo(tab);
      for (let page = 1; info && page <= 4 && open(shows).length > 5; page++) {
        const data = await anilist(`query ($season: MediaSeason, $year: Int, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage }
          media(season: $season, seasonYear: $year, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { synonyms title { romaji english } coverImage { medium } } } }`,
          { ...info, page }, undefined, { retries: 1 });
        for (const s of open(shows)) { const m = data.Page.media.find(m => titleScore(showNames(s), mediaTitles(m)) === 2); if (m) put(s, m.coverImage?.medium); }
        redraw();
        if (!data.Page.pageInfo?.hasNextPage) break;
      }
    }
    const missing = [...new Map(open(parts.flatMap(p => p.shows)).map(s => [keyOf(s), s])).values()];
    for (let at = 0; at < missing.length; at += 15) {
      const batch = missing.slice(at, at + 15);
      const query = `query (${batch.map((_, i) => `$t${i}: String`).join(', ')}) {${batch.map((_, i) =>
        ` s${i}: Page(perPage: 1) { media(search: $t${i}, type: ANIME, sort: SEARCH_MATCH) { coverImage { medium } } }`).join('')} }`;
      const data = await anilist(query, Object.fromEntries(batch.map((s, i) => [`t${i}`, s.romaji || s.english])), undefined, { retries: 1 });
      batch.forEach((s, i) => put(s, data[`s${i}`]?.media?.[0]?.coverImage?.medium));
      redraw();
    }
  } finally {
    if (Object.keys(found).length) {
      const saved = load('tierCovers', null), fresh = saved && Date.now() - saved.time < COVERS_KEEP_MS;
      save('tierCovers', { time: fresh ? saved.time : Date.now(), covers: { ...(fresh && saved.covers), ...found } });
    }
  }
}
// A whole year as one plan: every show once, under the key of its first season. The seasons stay in `parts`,
// because someone's picks belong to the season's own table.
function yearPlan(plans) {
  const first = new Map(), shows = [];
  const parts = plans.map(plan => ({ ...plan, shows: plan.shows.map(show => {
    const names = showNames(show).map(norm).filter(Boolean);
    const twin = names.map(n => first.get(n)).find(Boolean);
    const copy = { ...show, rankKey: keyOf(twin || show) };
    if (!twin && watchedShow(copy)) { shows.push(copy); for (const n of names) if (!first.has(n)) first.set(n, copy); }
    return copy;
  }) }));
  return { people: [...new Set([...plans].reverse().flatMap(p => p.people))], shows, parts };
}
function ownKeys(person) {
  const keys = new Set(aniOwnKeys);
  for (const plan of sheet.parts || [sheet]) {
    for (const show of picks(plan, person).keys()) keys.add(keyOf(show));
    // picks() is the group plan; your own Allein shows and hidden rows you watch belong on your list too
    for (const show of plan.shows) if (/^(ja|allein|vielleicht)$/i.test(String(show.votes?.[person] || '').trim())) keys.add(keyOf(show));
  }
  return keys;
}
function shownShows() {
  const visible = allTierShows();
  if (!$('tierOwn').checked) return visible;
  const own = ownKeys($('tierPerson').value);
  return visible.filter(s => own.has(keyOf(s)));
}
function draw() {
  if (!sheet) return;
  const shows = shownShows();
  const byKey = new Map(shows.map(s => [keyOf(s), s]));
  const saved = load(storeKey(), {});
  state = prepareTierState(saved,tiers.map(t=>t.id),allTierShows());
  const tile = key => {
    const s = byKey.get(key), cover = covers.get(key);
    return `<button type="button" class="tier-item${picked === key ? ' picked' : ''}" draggable="true" data-key="${esc(key)}" title="${esc(titleOf(s))}">
      ${cover ? `<img src="${esc(cover)}" alt="" loading="lazy" draggable="false">` : `<img src="cover-fallback.svg" alt="" draggable="false">`}
      <span class="tier-title">${esc(titleOf(s))}</span></button>`;
  };
  const row = (id,label,color) => `<section class="tier-row${id===POOL?' tier-pool':''}" data-tier="${esc(id)}" data-css="--tier:${color}">
    <div class="tier-label" title="${esc(label)}">${esc(label)}</div>
    <div class="tier-items" data-tier="${esc(id)}">${state[id].filter(key=>byKey.has(key)).map(tile).join('') || (id===POOL?'<span class="tier-empty">Alles eingeordnet.</span>':'')}</div></section>`;
  $('tiers').innerHTML = shows.length ? tiers.map((t,i)=>row(t.id,t.name,TIER_COLORS[i])).join('')+row(POOL,'Noch offen','var(--muted)')
    : `<div class="status">${esc($('tierPerson').value)} hat in ${sheet.parts ? 'diesem Jahr' : 'dieser Season'} noch keine Serie gewählt.</div>`;
}
function place(key, tier, beforeKey) {
  for (const t of Object.keys(state)) state[t] = state[t].filter(k => k !== key);
  const list = state[tier];
  const at = beforeKey ? list.indexOf(beforeKey) : -1;
  list.splice(at < 0 ? list.length : at, 0, key);
  save(storeKey(),state);
  picked = null;
  draw();
}
$('tierEditorRows').addEventListener('change',e=>{
  const input=e.target.closest('[data-tier-name]');
  if(!input)return;
  const tier=tiers.find(t=>t.id===input.dataset.tierName);
  if(!tier)return;
  tier.name=input.value.trim().slice(0,30)||tier.name;
  persistTiers();
});
$('tierEditorRows').addEventListener('click',e=>{
  const button=e.target.closest('[data-tier-remove]');
  if(!button || tiers.length<=1)return;
  const id=button.dataset.tierRemove;
  const current=tiers.find(t=>t.id===id);
  if(!current)return;
  save(storeKey(),removeTierFromRanking(load(storeKey(),{}),id));
  tiers=tiers.filter(t=>t.id!==id);
  picked=null;
  persistTiers();
  notice('Reihe „'+current.name+'“ entfernt. Ihre Serien sind unter „Noch offen“.');
});
$('tierAdd').onclick=()=>{
  if(tiers.length>=MAX_TIERS)return;
  const ids=new Set(tiers.map(t=>t.id));
  let i=1;while(ids.has('extra'+i))i++;
  tiers.push({id:'extra'+i,name:'Neue Reihe'});
  persistTiers();
  $('tierEditorRows').querySelector('[data-tier-name="extra'+i+'"]')?.focus();
};
// tap to pick a cover, tap a row to put it there
$('tiers').addEventListener('click', e => {
  const item = e.target.closest('.tier-item'), row = e.target.closest('.tier-row');
  if (item && !picked) { picked = item.dataset.key; draw(); return; }
  if (item && picked === item.dataset.key) { picked = null; draw(); return; }
  if (row && picked) place(picked, row.dataset.tier, item?.dataset.key);
});
$('tiers').addEventListener('dragstart', e => {
  const item = e.target.closest('.tier-item');
  if (!item) return;
  dragged = item.dataset.key;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', item.title);
  requestAnimationFrame(() => item.classList.add('dragging'));
});
$('tiers').addEventListener('dragover', e => {
  const row = e.target.closest('.tier-row');
  if (!dragged || !row) return;
  e.preventDefault();
  document.querySelectorAll('.tier-row.over').forEach(r => r !== row && r.classList.remove('over'));
  row.classList.add('over');
});
$('tiers').addEventListener('drop', e => {
  const row = e.target.closest('.tier-row');
  if (!dragged || !row) return;
  e.preventDefault();
  const before = e.target.closest('.tier-item');
  place(dragged, row.dataset.tier, before && before.dataset.key !== dragged ? before.dataset.key : undefined);
});
$('tiers').addEventListener('dragend', () => { dragged = null; document.querySelectorAll('.tier-row.over, .tier-item.dragging').forEach(el => el.classList.remove('over', 'dragging')); });
// a cover whose address no longer works shows the placeholder (error events don't bubble)
$('tiers').addEventListener('error', e => { if (e.target.tagName === 'IMG' && !e.target.src.endsWith('/cover-fallback.svg')) e.target.src = 'cover-fallback.svg'; }, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && picked) { picked = null; draw(); } });

// "Für Discord kopieren": the ranked rows as a picture (covers, tier colours) on the clipboard, ready to paste;
// phones open the share sheet instead, as shareOrCopy does for text. The copied picture can also be
// downloaded, and is downloaded by itself where the browser can't copy images
const tierCover = src => new Promise(done => {
  if (!src) return done(null);
  const img = new Image(); img.crossOrigin = 'anonymous';
  // its own address: the browser may hold this cover without CORS headers (shown on the Plan or here), and a
  // CORS load must not get that copy; AniList's CDN serves the same image for it
  img.onload = () => done(img); img.onerror = () => done(null); img.src = src + (src.includes('?') ? '&' : '?') + 'cors';
});
async function tierPicture(rows, heading) {
  const LABEL = 110, TILE_W = 76, TILE_H = 108, GAP = 6, PAD = 12, TOP = 52;
  // at most 10 covers per line; narrower when no row needs that many (no empty space on the right)
  const perRow = Math.min(10, Math.max(...rows.map(r => r.keys.length)));
  const W = Math.max(560, PAD * 2 + LABEL + GAP + perRow * (TILE_W + GAP));
  const heights = rows.map(r => Math.max(1, Math.ceil(r.keys.length / perRow)) * (TILE_H + GAP) + GAP);
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = W; c.height = TOP + heights.reduce((a, b) => a + b, 0) + (rows.length - 1) * 4 + PAD;
  x.fillStyle = '#16171b'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#e8e8ec'; x.font = '700 22px system-ui, sans-serif'; x.textBaseline = 'middle';
  x.fillText(heading, PAD, TOP / 2);
  const images = new Map(await Promise.all(rows.flatMap(r => r.keys).map(async k => [k, await tierCover(covers.get(k))])));
  let y = TOP;
  rows.forEach((r, i) => {
    const h = heights[i];
    x.fillStyle = '#22242a'; x.fillRect(PAD, y, W - PAD * 2, h);
    x.fillStyle = r.color; x.fillRect(PAD, y, LABEL, h);
    x.fillStyle = '#101114'; x.textAlign = 'center'; x.font = `800 ${r.name.length > 3 ? 18 : 34}px system-ui, sans-serif`;
    x.fillText(r.name.length > 9 ? r.name.slice(0, 8) + '…' : r.name, PAD + LABEL / 2, y + h / 2, LABEL - 10);
    x.textAlign = 'left';
    r.keys.forEach((k, n) => {
      const tx = PAD + LABEL + GAP + (n % perRow) * (TILE_W + GAP), ty = y + GAP + Math.floor(n / perRow) * (TILE_H + GAP), img = images.get(k);
      if (img) x.drawImage(img, tx, ty, TILE_W, TILE_H);
      else {
        x.fillStyle = '#33363e'; x.fillRect(tx, ty, TILE_W, TILE_H);
        x.fillStyle = '#e8e8ec'; x.font = '600 11px system-ui, sans-serif';
        const words = r.titles[n].split(' '), lines = [];
        for (const w of words) { const last = lines.at(-1); if (last && x.measureText(last + ' ' + w).width < TILE_W - 8) lines[lines.length - 1] = last + ' ' + w; else lines.push(w); }
        lines.slice(0, 6).forEach((l, j) => x.fillText(l, tx + 4, ty + 12 + j * 14, TILE_W - 8));
      }
    });
    y += h + 4;
  });
  return new Promise(done => c.toBlob(done, 'image/png'));
}
$('tierCopy').onclick = async () => {
  if (!state) return;
  const byKey = new Map(allTierShows().map(s => [keyOf(s), s]));
  const season = $('tierSeason').selectedOptions[0]?.textContent || '';
  const rows = tiers.map((t, i) => ({ name: t.name, color: TIER_COLORS[i], keys: (state[t.id] || []).filter(k => byKey.has(k)) }))
    .filter(r => r.keys.length).map(r => ({ ...r, titles: r.keys.map(k => titleOf(byKey.get(k))) }));
  if (!rows.length) { notice('Noch nichts eingeordnet.'); return; }
  const heading = `Tier-Liste ${season} · ${$('tierPerson').value}`;
  notice('Bild wird erstellt …');
  const picture = tierPicture(rows, heading);
  const fileName = heading.replace(/[^\p{L}\p{N}\s.-]+/gu, '').trim().replace(/\s+/g, '-') + '.png';
  const download = blob => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: fileName });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  if (navigator.canShare && matchMedia('(pointer: coarse)').matches) try {
    const files = [new File([await picture], fileName, { type: 'image/png' })];
    if (navigator.canShare({ files })) { await navigator.share({ files }); $('notice').hidden = true; return; }
  } catch (e) { if (e?.name === 'AbortError') { $('notice').hidden = true; return; } }
  try {
    // the promise goes into the ClipboardItem right away: Safari only allows the write within the tap
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]);
    const blob = await picture;
    notice('Bild kopiert, in Discord mit Strg+V einfügen. Kommt dort nichts an: herunterladen und hochladen.', () => download(blob));
  } catch {
    const blob = await picture.catch(() => null);
    if (!blob) { notice('Das Bild ließ sich nicht erstellen.'); return; }
    download(blob);
    notice('Kopieren als Bild ging hier nicht: das Bild wurde heruntergeladen, in Discord einfach hochladen.');
  }
};
let resetArmed = 0;
$('tierReset').onclick = () => {
  if (Date.now() - resetArmed > 4000) { resetArmed = Date.now(); notice('Nochmal tippen, um alles zurückzusetzen.'); return; }
  resetArmed = 0;
  try { localStorage.removeItem(storeKey()); } catch {}
  draw();
  notice('Zurückgesetzt.');
};
start().catch(e => { $('tiers').innerHTML = `<div class="status">Die Tier-Liste konnte nicht geladen werden (${esc(e.message)}).</div>`; });
