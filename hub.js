'use strict';
// Widgets have a browser-local order and size. No remote services or tracker data
// are accessed from the Hub; the schedule widget uses the Plan's local snapshot.
const $ = id => document.getElementById(id);
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k,v) => { try { localStorage.setItem(k,v); } catch {} };
const drop = k => { try { localStorage.removeItem(k); } catch {} };
const el = (tag,cls,text) => { const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n; };
const CATALOG = [
  {id:'today',title:'Heutiger Zeitplan',desc:'Zuletzt im Plan geladene Termine',size:12},
  {id:'board',title:'Pinnwand',desc:'Kurze Notizen für die ganze Gruppe',size:6},
  {id:'availability',title:'Wer ist heute dabei',desc:'Abwesenheiten und Verspätungen von heute',size:6},
  {id:'catchup',title:'Catch-up',desc:'Deine zuletzt geladenen offenen Folgen',size:6},
  {id:'season',title:'Startet bald',desc:'Neue Serien, auf Wunsch nur deine',size:12},
  {id:'spotlight',title:'Anime im Rampenlicht',desc:'Wöchentlich ein Anime aus dem Guckplan',size:6,visible:false},
  {id:'games',title:'Minispiele',desc:'Direkt zu den Rätseln',size:6},
  {id:'club',title:'Season Club',desc:'Dein Draft-Team und die Vorhersagen der nächsten Season',size:6,visible:false},
  {id:'boerse',title:'Börse',desc:'Dein Platz und die Spitze der Rangliste',size:6,visible:false},
  {id:'advent',title:'Adventskalender',desc:'Das heutige Türchen im Dezember',size:6,visible:false},
  {id:'weekpulse',title:'Wochenradar',desc:'Deine volle und deine ruhige Anime-Nacht',size:6},
  {id:'roulette',title:'Catch-up-Los',desc:'Eine offene Serie als spontaner Vorschlag',size:6,visible:false},
  {id:'hotseat',title:'Hot Seat',desc:'Wo eure echten AniList-Bewertungen auseinandergehen',size:6,visible:false},
  {id:'timemachine',title:'Zeitmaschine',desc:'Ein Besuch in euren archivierten Guckplänen',size:6,visible:false},
  {id:'onthisday',title:'An diesem Tag',desc:'Dein heutiges Datum in früheren Anime-Seasons',size:6,visible:false},
  {id:'note',title:'Notizzettel',desc:'Nur für dich auf diesem Gerät',size:6,visible:false}
];
const TOOLS = [
  ['catchup','Catch-up','./?view=catchup'],['preview','Season Preview','season-preview.html'],
  ['planner','Watch-Planer','planner.html'],['awards','Awards','awards.html'],
  ['tierlist','Tier-Liste','tierlist.html'],['wrapped','Wrapped','wrapped.html'],
  ['boerse','Börse','boerse.html'],['troddl','Troddl','troddl.html'],
  ['advent','Adventskalender','advent.html'],['games','Spiele','games.html']
];
const ICONS = {
  today:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  club:'<path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.2l5.9-.9z"/>',
  games:'<path d="M6 9h12a4 4 0 0 1 0 8c-1.5 0-2.3-1-3-2H9c-.7 1-1.5 2-3 2a4 4 0 0 1 0-8Z"/><path d="M8 11v3M6.5 12.5h3M15.5 12h.01M17.5 13.5h.01"/>',
  shortcuts:'<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>',
  board:'<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/>',
  note:'<path d="M5 4h14v10l-6 6H5z"/><path d="M13 20v-6h6M8 8h8M8 11h5"/>',
  title:'<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  cover:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  synopsis:'<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7h6M9 10h4"/>',
  quiz:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6M12 16.8h.01"/>',
  availability:'<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.8-3.3 3.1-5 6-5s5.2 1.7 6 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.2c2.4.3 4 1.9 4.5 4.8"/>',
  catchup:'<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5M12 7.5V12l3 2"/>',
  preview:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  planner:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4"/>',
  awards:'<path d="M8 21h8M12 16v5M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5.5h3V7a3 3 0 0 1-3 3M7 5.5H4V7a3 3 0 0 0 3 3"/>',
  tierlist:'<path d="M4 6h16M4 12h11M4 18h6"/>',
  wrapped:'<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M12 9v12M3 13h18M12 9C10 5 6.5 5 6.5 7.3S12 9 12 9s5.5-.6 5.5-1.7S14 5 12 9"/>',
  boerse:'<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  troddl:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><path d="M15 17h4M17 15v4"/>',
  advent:'<path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>'
};
const icon = name => { const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.innerHTML=ICONS[name]||ICONS.shortcuts;return s; };
// a channel list, like a TV guide: number, symbol, name and what it's for
const DESCS = {
  title:'Errate den Anime am Titel', cover:'Errate den Anime am Cover', synopsis:'Errate den Anime am Inhalt', quiz:'Fragen rund um Anime',
  catchup:'Verpasste Folgen nachholen', preview:'Die neue Season ansehen', planner:'Gemeinsame Guckzeiten planen',
  awards:'Die Awards der Gruppe', tierlist:'Deine Season-Rangliste', wrapped:'Deine Season in Zahlen',
  boerse:'Die Anime-Börse', troddl:'Troddl spielen', advent:'Der Adventskalender', games:'Alle Minispiele'
};
const channel = (key,label,href,n) => {
  const a=el('a','hub-channel');a.href=href;a.style.setProperty('--hue',{title:28,cover:200,synopsis:150,quiz:285,catchup:340,preview:265,planner:190,awards:42,tierlist:12,wrapped:320,boerse:140,troddl:95,advent:48,games:230}[key]??25);
  const ic=el('span','hub-ch-icon');ic.append(icon(key));
  const text=el('span','hub-ch-text');text.append(el('b','',label));if(DESCS[key])text.append(el('small','',DESCS[key]));
  a.append(el('span','hub-ch-num',String(n).padStart(2,'0')),ic,text,el('span','hub-ch-go','▸'));
  return a;
};
// Pictures: the Plan's snapshot carries each row's cover; seasons.json (same site) has the season's covers.
const norm = t => String(t||'').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'');
const safeImg = u => /^https:\/\/(s4\.anilist\.co|u\.livechart\.me)\//.test(u||'') ? u : '';
let seasonData=null;
fetch('seasons.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(d=>{seasonData=d;refreshDataWidgets();}).catch(()=>{});
const seasonShows = () => Object.values(seasonData?.seasons||{}).flat().filter(x=>x&&typeof x==='object');
const coverByTitle = title => { const n=norm(title); if(!n)return ''; const hit=seasonShows().find(x=>norm(x.english)===n||norm(x.romaji)===n); return safeImg(hit?.cover); };
const coverOf = row => safeImg(row.cover) || coverByTitle(row.title);
// AniList keeps each cover in several sizes; posters want "medium", the hero "large"
const sized = (url,size) => url.replace(/\/cover\/(small|medium|large)\//,`/cover/${size}/`);
// a show without a picture still gets colour: a gradient from its title
const hueOf = t => [...String(t)].reduce((h,c)=>(h*31+c.charCodeAt(0))%360,7);
function poster(title,url,cls){
  const box=el('span','hub-poster'+(cls?' '+cls:''));box.style.setProperty('--hue',hueOf(title));
  if(url){const img=el('img');img.src=url;img.alt='';img.loading='lazy';img.decoding='async';img.addEventListener('error',()=>img.remove());box.append(img);}
  else box.append(el('span','hub-poster-initial',String(title).trim().charAt(0).toUpperCase()));
  return box;
}
// the person set in this browser (connected account, Season Preview or Solo choice)
const me = () => get('ownPerson') || get('previewVotePerson') || get('soloPerson') || '';
const watchDay = () => { const c=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  const d=new Date(Number(c.year),Number(c.month)-1,Number(c.day)-(Number(c.hour)<6?1:0));
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };
const readJson = key => { try { return JSON.parse(get(key)); } catch { return null; } };
const standOf = saved => { const t=new Date(saved); return Number.isFinite(t.getTime()) ? t.toLocaleString('de-DE',{weekday:'short',hour:'2-digit',minute:'2-digit'}) : 'aus dem Plan'; };
// Widget sizes: columns on a 12-column grid (a third, half, two thirds, full). Old saves said "small"/"wide".
const MIN_SIZE={today:6,season:6,shortcuts:6};
// widths in twelfths of the Hub, in steps of a half (the layout's 24 units), from the widget's minimum up to 12;
// shown as a share of the width
const sizeOf=(w,saved)=>{const n=saved==='wide'?12:saved==='small'?6:Number(saved);const min=MIN_SIZE[w.id]||4;
  return Number.isInteger(n*2)&&n>=min&&n<=12?n:Math.max(min,Number(w.size)||6);};
const sizeName=n=>Math.round(n/12*100)+' %';
const sizeSteps=w=>Array.from({length:(12-(MIN_SIZE[w.id]||4))*2+1},(_,i)=>i/2+(MIN_SIZE[w.id]||4));
// a height set by pulling the bottom edge (px, in steps of 10), or null: as tall as the content
const HEIGHT_MIN=100,HEIGHT_MAX=1600;
const heightOf=saved=>{const n=Math.round(Number(saved)/10)*10;return saved!=null&&Number.isFinite(n)&&n>=HEIGHT_MIN?Math.min(HEIGHT_MAX,n):null;};
const ids = new Set(CATALOG.map(w=>w.id));
const STORE = 'hub.widgets.v1', TOOL_STORE = 'hub.selected.v1', NOTE_STORE = 'hub.note.v1';
const defaults = () => CATALOG.map(w=>({...w,visible:w.visible!==false}));
let widgets;
try {
  const saved=JSON.parse(get(STORE));
  const unique = new Set();
  widgets = Array.isArray(saved) ? saved.filter(w=>w && ids.has(w.id) && !unique.has(w.id) && unique.add(w.id))
    .map(w=>{const c=CATALOG.find(c=>c.id===w.id);return {...c,visible:w.visible!==false,size:sizeOf(c,w.size),height:heightOf(w.height)};}) : [];
  for(const w of defaults())if(!unique.has(w.id)){
    const before=CATALOG.slice(0,CATALOG.findIndex(c=>c.id===w.id)).map(c=>c.id),at=widgets.findLastIndex(x=>before.includes(x.id));
    widgets.splice(at+1,0,w);
  }
} catch {widgets=defaults();}
let toolSelected;
try {
  const saved=JSON.parse(get(TOOL_STORE));
  toolSelected=new Set(Array.isArray(saved)?saved.filter(id=>TOOLS.some(t=>t[0]===id)):['catchup','preview','planner','awards','tierlist']);
} catch {toolSelected=new Set(['catchup','preview','planner','awards','tierlist']);}
let toolOrder;
try {
  const saved=JSON.parse(get('hub.links.v1'));
  const all=TOOLS.map(t=>t[0]);
  toolOrder=Array.isArray(saved)?[...new Set(saved.filter(id=>all.includes(id))),...all.filter(id=>!saved.includes(id))]:all;
} catch {toolOrder=TOOLS.map(t=>t[0]);}
const save=(notify=true)=>{put(STORE,JSON.stringify(widgets.map(({id,visible,size,height})=>({id,visible,size,...(height&&{height})}))));if(notify)dispatchEvent(new CustomEvent('hub-layout-changed'));};
function move(id,offset) {
  const i=widgets.findIndex(w=>w.id===id),j=i+offset;
  if(i<0||j<0||j>=widgets.length)return;
  [widgets[i],widgets[j]]=[widgets[j],widgets[i]];save();render();
}
function header(title,moreLabel,moreHref,iconName){
  const head=el('div','hub-widget-head');
  const h=el('h2');
  if(iconName){const b=el('span','hub-widget-badge');b.append(icon(iconName));h.append(b);}
  h.append(title);head.append(h);
  if(moreHref){const a=el('a','hub-widget-more',moreLabel);a.href=moreHref;head.append(a);}
  return head;
}
const DAY_VIEW_KEY='hub.today.full.v1';
let showFullDay=get(DAY_VIEW_KEY)==='1';
let viewDay='';
function renderToday(panel){
  const head=header('Heute im Programm','Im Plan abhaken →','./?view=week','today');
  const viewButton=el('button','hub-day-view-toggle',showFullDay?'Nur offene':'Ganzer Tag');
  viewButton.type='button';
  viewButton.setAttribute('aria-pressed',String(showFullDay));
  viewButton.title=showFullDay?'Gesehene Folgen wieder ausblenden':'Auch gesehene Folgen und den gesamten Tag zeigen';
  viewButton.addEventListener('click',()=>{
    showFullDay=!showFullDay;
    put(DAY_VIEW_KEY,showFullDay?'1':'0');
    dispatchEvent(new CustomEvent('hub-layout-changed'));
    render();
  });
  head.insertBefore(viewButton,head.lastElementChild);
  panel.append(head);
  const body=el('div','hub-today-body');panel.append(body);
  const snap=readJson('hub.today.v1');
  const today=watchDay();
  // the days the Plan passed along (this week); today's rows also from the older single-day snapshot
  const days=Array.isArray(snap?.days)?snap.days.filter(d=>d&&/^\d{4}-\d{2}-\d{2}$/.test(d.date)&&Array.isArray(d.rows)):[];
  if(snap&&snap.date===today&&Array.isArray(snap.rows)&&!days.some(d=>d.date===today))days.push({date:today,rows:snap.rows});
  days.sort((x,y)=>x.date.localeCompare(y.date));
  if(!days.length||!days.some(d=>d.date>=today)){
    const card=el('div','hub-testcard');
    const bars=el('div','hub-testcard-bars');bars.setAttribute('aria-hidden','true');
    for(let i=0;i<7;i++)bars.append(el('span'));
    const text=el('p','');text.append(el('b','','Sendepause'),' Öffne den Zeitplan, dann steht hier das heutige Programm.');
    card.append(bars,text);body.append(card);return;
  }
  if(!days.some(d=>d.date===viewDay))viewDay=days.some(d=>d.date===today)?today:days.find(d=>d.date>=today).date;
  const at=days.findIndex(d=>d.date===viewDay), shownDay=days[at];
  const isToday=viewDay===today;
  // day switcher: ‹ Heute, Mo 23.11. ›
  const nav=el('div','hub-daynav');
  const step=(dir,label)=>{const b=el('button','hub-daynav-step',dir<0?'‹':'›');b.type='button';b.setAttribute('aria-label',label);
    const to=days[at+dir];b.disabled=!to;b.addEventListener('click',()=>{viewDay=to.date;render();});return b;};
  const d=new Date(viewDay+'T12:00:00'),diff=Math.round((d-new Date(today+'T12:00:00'))/86400000);
  const name=diff===0?'Heute':diff===1?'Morgen':diff===-1?'Gestern':d.toLocaleDateString('de-DE',{weekday:'long'});
  const label=el('span','hub-daynav-label');label.append(el('b','',name),el('span','',d.toLocaleDateString('de-DE',{weekday:'short',day:'numeric',month:'numeric'})));
  nav.append(step(-1,'Vorheriger Tag'),label,step(1,'Nächster Tag'));
  if(!isToday&&days.some(x=>x.date===today)){const back=el('button','hub-daynav-today','Heute');back.type='button';back.addEventListener('click',()=>{viewDay=today;render();});nav.append(back);}
  body.append(nav);
  // the title follows the day; "Ganzer Tag" only means something for today
  const h2=head.querySelector('h2');if(h2&&h2.lastChild)h2.lastChild.textContent=`${name} im Programm`;
  viewButton.hidden=!isToday;
  const viewers=Array.isArray(snap.viewers)?snap.viewers.filter(x=>typeof x==='string'&&x.trim()):[];
  const audience=snap.mode==='group'
    ? 'Gruppe'+(viewers.length?' · '+viewers.slice(0,3).join(', ')+(viewers.length>3?' +'+(viewers.length-3):''):'')
    : 'Solo'+(snap.person?' · '+snap.person:'');
  const tracker=snap.tracker?' · Tracker: '+snap.tracker:'';
  const status=el('p','hub-widget-muted hub-day-status',audience+tracker+' · Stand '+standOf(snap.saved));
  status.title=(viewers.length>3?viewers.join(', ')+' · ':'')+'Stand vom letzten Öffnen des Plans in diesem Browser, keine Live-Daten';
  body.append(status);
  // The Plan is the source of truth. Treat missing or old timestamps as stale, and identify the tracker
  // whose progress supplied the checkmarks so a group schedule is not mistaken for everyone's progress.
  const savedAt=Date.parse(snap.saved);
  if(!Number.isFinite(savedAt)||Date.now()-savedAt>15*60*1000){
    status.textContent+=' · möglicherweise veraltet';
    status.title='Der Zeitplan wurde seit mehr als 15 Minuten nicht aktualisiert.';
  }
  if(snap.tracking!==true)body.append(el('p','hub-widget-muted','Gesehen-Status hier ohne verbundenen Tracker nicht verlässlich. Bitte im Plan prüfen.'));
  const rows=shownDay.rows.filter(row=>row&&typeof row.title==='string');
  if(!rows.length){body.append(el('p','hub-widget-muted hub-day-empty',`${isToday?'Heute':name} ist in dieser Ansicht nichts geplant.`));return;}
  const remaining=rows.filter(row=>!row.done);
  // "Nur offene" applies to today; other days show their whole programme
  const shown=isToday&&!showFullDay?remaining:rows;
  const hidden=rows.length-remaining.length;
  if(isToday&&!showFullDay&&hidden)status.textContent+=` · ${hidden} gesehen ausgeblendet`;
  const next=isToday?remaining[0]:rows[0];
  if(!next){
    body.append(el('p','hub-day-done','Alles abgehakt für heute.'));
    if(!showFullDay)return;
  } else {
    const url=sized(coverOf(next),'large');
    const hero=el('a','hub-hero');hero.href='./?view=week';hero.style.setProperty('--hue',hueOf(next.title));
    if(url)hero.style.setProperty('--art',`url("${url}")`);
    const bg=el('span','hub-hero-bg');bg.setAttribute('aria-hidden','true');
    const text=el('span','hub-hero-text');
    const tag=el('span','hub-day-next');
    if(isToday)tag.append(el('span','hub-lamp'),'Als Nächstes');else tag.append(diff>0?'Erste Folge':'Zuerst');
    text.append(tag,el('span','hub-hero-time',next.time||'–'),el('strong','hub-hero-title',next.title));
    if(next.episode)text.append(el('span','hub-hero-ep',next.episode));
    hero.append(bg,poster(next.title,url,'hub-poster-big'),text);
    body.append(hero);
  }
  const rest=shown.filter(row=>row!==next).slice(0,30);
  if(rest.length){
    const strip=el('ul','hub-strip');
    for(const row of rest){
      const li=el('li','hub-strip-item'+(row.done?' is-done':''));
      const pic=poster(row.title,sized(coverOf(row),'medium'));
      pic.append(el('span','hub-strip-time',row.time||'–'));li.dataset.time=row.time||'–';
      if(row.done){const tick=el('span','hub-strip-tick','✓');tick.title='Im Plan als gesehen markiert';tick.setAttribute('aria-label',tick.title);pic.append(tick);}
      li.append(pic,el('span','hub-strip-title',row.title));
      if(row.episode)li.append(el('span','hub-strip-ep',row.episode));
      strip.append(li);
    }
    body.append(strip);
  }
}
const SOON_KEY='hub.soon.mine.v1';
// A deterministic weekly editorial pick from actual scheduled shows.
// Artwork is only from the Plan's own cover URLs or AniList/LiveChart.
// No synthesized assets, invented trivia, or extra external requests.
function spotlightPick(snapshot,today=watchDay()){
  const iso=new Date(today+'T12:00:00Z');
  const weekday=(iso.getUTCDay()+6)%7;
  iso.setUTCDate(iso.getUTCDate()-weekday);
  const seed=iso.toISOString().slice(0,10);
  const sunday=new Date(iso);sunday.setUTCDate(sunday.getUTCDate()+6);
  const end=sunday.toISOString().slice(0,10);
  const days=Array.isArray(snapshot?.days)?snapshot.days:[];
  const week=days.filter(day=>day&&typeof day.date==='string'&&Array.isArray(day.rows)&&day.date>=seed&&day.date<=end);
  const seen=new Set(), candidates=[];
  for(const day of week)for(const row of day.rows){
    if(!row||typeof row.title!=='string'||!row.title.trim())continue;
    const key=norm(row.title);
    if(!key||seen.has(key))continue;
    seen.add(key);
    candidates.push({...row,date:day.date});
  }
  if(!candidates.length&&snapshot?.date===today)
    for(const row of snapshot.rows||[])if(typeof row?.title==='string'&&row.title.trim()&&!seen.has(norm(row.title))){
      seen.add(norm(row.title));candidates.push({...row,date:today});
    }
  if(!candidates.length)return null;
  candidates.sort((a,b)=>a.title.localeCompare(b.title,'de'));
  // Same pick throughout the ISO week, regardless of reloads or widget order.
  let hash=0;for(const char of seed)hash=(hash*31+char.charCodeAt(0))>>>0;
  return candidates[hash%candidates.length];
}

// AniList supplies factual spotlight details. Cache by AniList media ID so the
// weekly feature doesn't repeatedly request metadata on every Hub render.
const spotlightFactsCache = new Map();
const spotlightFactsPending = new Set();
const spotlightFactsKey = 'hub.spotlightFacts.v3:';
const spotlightFactsTTL = 7 * 86400000;
const spotlightAniId = row => {
  const url = coverOf(row);
  const match = url.match(/\/cover\/(?:small|medium|large)\/b(?:x)?(\d+)-/);
  return match ? Number(match[1]) : null;
};
const spotlightSource = {
  MANGA:'Manga', LIGHT_NOVEL:'Light Novel', VISUAL_NOVEL:'Visual Novel',
  NOVEL:'Roman', ORIGINAL:'Original-Anime', VIDEO_GAME:'Videospiel',
  WEB_NOVEL:'Web Novel', OTHER:'Andere Vorlage', GAME:'Spiel',
  COMIC:'Comic', MULTIMEDIA_PROJECT:'Multimedia-Projekt', PICTURE_BOOK:'Bilderbuch'
};
const spotlightFormat = {
  TV:'TV-Serie', TV_SHORT:'TV-Kurzserie', MOVIE:'Kinofilm',
  OVA:'OVA', ONA:'Web-Anime', SPECIAL:'Special', MUSIC:'Musikvideo'
};
const spotlightFactsQuery = `query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id siteUrl format source episodes duration season seasonYear genres favourites
    studios(isMain: true) { nodes { name isAnimationStudio media(sort: POPULARITY_DESC, perPage: 5) { nodes { id title { english romaji } } } } }
    title { english romaji native }
    tags { name rank isMediaSpoiler isGeneralSpoiler }
    rankings { rank type allTime context season year }
    relations { edges { relationType node { id type format title { english romaji } } } }
    staff(sort: [RELEVANCE], perPage: 8) { edges { role node { name { full } } } }
    characters(sort: [ROLE, FAVOURITES_DESC], perPage: 5) {
      edges { role node { name { full } favourites } voiceActors(language: JAPANESE) { name { full }
        characterMedia(sort: POPULARITY_DESC, perPage: 4) { edges { node { id title { english romaji } } characters { name { full } } } } } }
    }
  }
}`;
function spotlightFactsFor(id, title) {
  const key=id ? String(id) : 'title:'+norm(title);
  if(!key)return null;
  const memory=spotlightFactsCache.get(key);
  const ttl=memory?.data ? spotlightFactsTTL : 10*60000;
  if(memory && Date.now()-memory.at<ttl)return memory.data;
  if(id)try{
    const saved=JSON.parse(sessionStorage.getItem(spotlightFactsKey+key)||'null');
    if(saved && Date.now()-saved.at<spotlightFactsTTL && saved.data?.id===id){
      spotlightFactsCache.set(key,saved);return saved.data;
    }
  }catch{}
  if(!spotlightFactsPending.has(key)){
    spotlightFactsPending.add(key);
    const byTitle=!id;
    const query=byTitle ? spotlightFactsQuery.replace('($id: Int)', '($search: String)').replace('Media(id: $id, type: ANIME)', 'Media(search: $search, type: ANIME)') : spotlightFactsQuery;
    fetch('https://graphql.anilist.co',{
      method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},
      body:JSON.stringify({query,variables:byTitle?{search:title}:{id}}),
      signal:AbortSignal.timeout(12000)
    }).then(async response=>{
      if(!response.ok)throw new Error('AniList '+response.status);
      const result=await response.json();
      if(result.errors?.length)throw new Error(result.errors[0].message);
      const data=result?.data?.Media;
      if(!data?.id || (id && data.id!==id) ||
        (byTitle && ![data.title?.english,data.title?.romaji].some(t=>norm(t)===norm(title))))
        throw new Error('Keine verifizierte Anime-Zuordnung');
      const saved={at:Date.now(),data};
      spotlightFactsCache.set(key,saved);
      try{sessionStorage.setItem(spotlightFactsKey+key,JSON.stringify(saved));}catch{}
      refreshDataWidgets();
    }).catch(()=>{
      // Temporary rate limits/network errors must not suppress facts for a whole week.
      spotlightFactsCache.set(key,{at:Date.now(),data:null});
      refreshDataWidgets();
    }).finally(()=>spotlightFactsPending.delete(key));
  }
  return null;
}
function spotlightPlanFacts(pick,snapshot){
  const relevant=(Array.isArray(snapshot?.days)?snapshot.days:[]).flatMap(d=>
    Array.isArray(d?.rows)?d.rows.filter(r=>norm(r.title)===norm(pick.title)).map(r=>({...r,date:d.date})):[]
  );
  const facts=[];
  if(relevant.length>1)facts.push(['📅','Diese Woche im Guckplan',
    'Der Anime steht an '+new Set(relevant.map(r=>r.date)).size+' Tagen mit '+relevant.length+' geplanten Einträgen.']);
  const season=seasonShows().find(x=>norm(x.english)===norm(pick.title)||norm(x.romaji)===norm(pick.title));
  if(season?.premiere>0 && Number.isFinite(Number(season.premiere))){
    const date=new Date(Number(season.premiere)*1000);
    if(!Number.isNaN(date.getTime()))facts.push(['🎬','Serienpremiere',
      date.toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})+' laut Season-Katalog.']);
  }
  if(!facts.length && pick.episode)facts.push(['📺','Euer Guckplan',
    'Aktuell ist '+String(pick.episode)+' für diese Woche eingetragen.']);
  return facts;
}


// Background facts from AniList, as many as it really has (only verified data, nothing invented): what the voices
// are known for, what else the studio made, who created it, its source, rankings, relations, characters, tags.
const SOURCE_DE={MANGA:'einem Manga',LIGHT_NOVEL:'einer Light Novel',NOVEL:'einem Roman',WEB_NOVEL:'einer Web Novel',VISUAL_NOVEL:'einer Visual Novel',
  VIDEO_GAME:'einem Videospiel',GAME:'einem Spiel',ORIGINAL:'keiner Vorlage: eine Original-Geschichte',WEB_MANGA:'einem Web-Manga',MANHWA:'einem Manhwa',
  DOUJINSHI:'einem Doujinshi',ANIME:'einem anderen Anime',MULTIMEDIA_PROJECT:'einem Multimedia-Projekt',PICTURE_BOOK:'einem Bilderbuch',COMIC:'einem Comic'};
const SEASON_DE_AL={WINTER:'Winter',SPRING:'Frühling',SUMMER:'Sommer',FALL:'Herbst'};
function spotlightFactRows(data){
  if(!data)return [];
  const facts=[],titleOf=m=>m?.title?.english||m?.title?.romaji||'';
  const own=norm(titleOf(data));
  // voices: what else the Japanese voice actors are known for (their most popular other role)
  for(const edge of (data.characters?.edges||[])){
    const who=edge?.node?.name?.full,actor=edge?.voiceActors?.find(a=>a?.name?.full);
    if(!who||!actor)continue;
    const other=(actor.characterMedia?.edges||[]).find(e=>e?.node?.id!==data.id&&norm(titleOf(e.node))!==own&&e.characters?.[0]?.name?.full);
    if(other)facts.push(['🎙️','Diese Stimme kennst du vielleicht',
      actor.name.full+' spricht hier '+who+' – und in „'+titleOf(other.node)+'“ '+other.characters[0].name.full+'.']);
    else facts.push(['🎙️','Die Stimme dahinter','Im japanischen Original spricht '+actor.name.full+' die Figur '+who+'.']);
  }
  // the studio's other big titles
  const studio=(data.studios?.nodes||[]).find(n=>n?.name);
  if(studio){
    const others=(studio.media?.nodes||[]).filter(m=>m?.id!==data.id&&titleOf(m)&&norm(titleOf(m))!==own).slice(0,2).map(titleOf);
    facts.push(['🏭','Aus dem Studio',others.length?studio.name+' steckt dahinter – das Studio hat auch „'+others.join('“ und „')+'“ gemacht.':'Animiert wird der Anime vom Studio '+studio.name+'.']);
  }
  // who created it, and who directs
  const staff=data.staff?.edges||[];
  const creator=staff.find(e=>/original (creator|story)|^story$/i.test(e?.role||'')&&e.node?.name?.full);
  if(creator)facts.push(['✍️','Erfunden von',creator.node.name.full+' hat sich die Geschichte ausgedacht.']);
  const director=staff.find(e=>/^director$/i.test(e?.role||'')&&e.node?.name?.full);
  if(director)facts.push(['🎬','Regie',director.node.name.full+' führt bei diesem Anime Regie.']);
  // the source material
  if(SOURCE_DE[data.source])facts.push(['📚','Die Vorlage',data.source==='ORIGINAL'?'Dieser Anime basiert auf keiner Vorlage – eine Original-Geschichte.':'Der Anime basiert auf '+SOURCE_DE[data.source]+'.']);
  // rankings: popularity / rating within its season or year
  const rank=(data.rankings||[]).filter(r=>r&&r.rank&&!r.allTime&&(r.season||r.year)).sort((a,b)=>a.rank-b.rank)[0];
  if(rank)facts.push(['🏆','Weit vorne',(rank.type==='POPULAR'?'Platz '+rank.rank+' der beliebtesten':'Platz '+rank.rank+' der bestbewerteten')+' Anime '+
    (rank.season?'der '+(SEASON_DE_AL[rank.season]||rank.season)+'-Season '+(rank.year||''):'im Jahr '+rank.year).trim()+' auf AniList.']);
  if(Number(data.favourites)>=100)facts.push(['❤️','Herzensserie',Number(data.favourites).toLocaleString('de-DE')+' Leute haben ihn auf AniList als Favoriten markiert.']);
  // relations
  const relationLabels={PREQUEL:'Vorgeschichte',SEQUEL:'Fortsetzung',SIDE_STORY:'Nebengeschichte',SPIN_OFF:'Spin-off',ALTERNATIVE:'alternative Fassung',PARENT:'Hauptserie',OTHER:'verwandte Serie'};
  // not promo videos or music clips listed as relations
  const related=(data.relations?.edges||[]).filter(e=>e?.node?.type==='ANIME'&&e.node.id!==data.id&&relationLabels[e.relationType]&&titleOf(e.node)
    &&e.node.format!=='MUSIC'&&!/\b(PV|CM|Trailer|Teaser)\b/i.test(titleOf(e.node)));
  for(const e of related.slice(0,2))facts.push(['🧩','Ein weiteres Puzzleteil','Zum Anime gehört auch „'+titleOf(e.node)+'“ ('+relationLabels[e.relationType]+').']);
  // the Japanese title
  if(data.title?.native&&norm(data.title.native)!==own)facts.push(['🈁','Im Original',`Auf Japanisch heißt er „${data.title.native}“`+(data.title.romaji&&norm(data.title.romaji)!==own?` (${data.title.romaji}).`:'.')]);
  // distinctive spoiler-free tags
  const plain=['Male Protagonist','Female Protagonist','Heterosexual','Primarily Teen Cast','Primarily Male Cast','Primarily Female Cast','Primarily Adult Cast','School','Romance','Comedy','Drama','Anime Original','Adaptation','Female Harem','Urban','Fantasy','Action'];
  const tags=(data.tags||[]).filter(t=>t?.name&&Number(t.rank)>=60&&!t.isMediaSpoiler&&!t.isGeneralSpoiler&&!plain.includes(t.name)).sort((a,b)=>b.rank-a.rank);
  for(const t of tags.slice(0,2))facts.push(['🔍','Kleines Detail aus der Community','„'+t.name+'“ trifft laut AniList-Community zu '+t.rank+' % zu – einer der markantesten spoilerfreien Tags.']);
  // length
  if(data.episodes&&data.duration)facts.push(['⏱️','Wie viel ist das?',data.episodes+' Folgen à '+data.duration+' Minuten – zusammen etwa '+String(Math.round(data.episodes*data.duration/6)/10).replace('.',',')+' Stunden.']);
  // take turns between the kinds of facts, so five voices don't come one after another
  const kinds=new Map();for(const f of facts){if(!kinds.has(f[1]))kinds.set(f[1],[]);kinds.get(f[1]).push(f);}
  const mixed=[];for(let round=0;mixed.length<facts.length;round++)for(const list of kinds.values())if(list[round])mixed.push(list[round]);
  return mixed;
}

function renderSpotlight(panel){
  panel.append(header('Anime im Rampenlicht','Zum Zeitplan →','./?view=week','preview'));
  const snap=readJson('hub.today.v1'),pick=spotlightPick(snap);
  if(!pick){
    panel.append(el('p','hub-widget-muted','Diese Woche ist noch kein Anime geladen. Öffne den Zeitplan, dann erscheint hier ein Titel aus eurer Auswahl.'));
    return;
  }
  const cover=sized(coverOf(pick),'large');
  const feature=el('a','hub-spotlight');feature.href='./?view=week';
  feature.style.setProperty('--hue',hueOf(pick.title));
  feature.append(poster(pick.title,cover,'hub-spotlight-poster'));
  const info=el('span','hub-spotlight-info');
  info.append(el('span','hub-spotlight-kicker','✦ Diese Woche im Programm'));
  info.append(el('strong','hub-spotlight-title',pick.title));
  // Older cached snapshots may still contain the viewers' names in the episode label.
  const episodeMatch=String(pick.episode||'').match(/^(?:Folge|Episode|Ep\.?|E)\s*(\d+)(?:\s*[-–]\s*(\d+))?/i);
  const episode=episodeMatch?'Folge '+episodeMatch[1]+(episodeMatch[2]?'–'+episodeMatch[2]:''):'';
  const details=[episode,pick.date&&new Date(pick.date+'T12:00:00Z').toLocaleDateString('de-DE',{weekday:'short',day:'numeric',month:'numeric',timeZone:'UTC'}),pick.time].filter(Boolean);
  if(details.length)info.append(el('span','hub-spotlight-meta',details.join(' · ')));
  feature.append(info);
  panel.append(feature);
  const aniId=spotlightAniId(pick);
  const facts=spotlightFactsFor(aniId,pick.title);
  const rows=spotlightFactRows(facts);
  const displayRows=[...rows,...spotlightPlanFacts(pick,snap)];
  const spotlightChoiceKey='hub.spotlight.discovery:'+String(aniId||norm(pick.title));
  const factSection=el('section','hub-spotlight-facts');
  factSection.append(el('b','hub-spotlight-facts-heading','✦ Wusstest du?'));
  if(displayRows.length){
    const list=el('ul','hub-spotlight-facts-list');
    const details=el('div','hub-spotlight-fact-controls');
    const source=el('a','hub-spotlight-source',rows.length?'Details aus AniList ↗':'Quelle: Guckplan / Season-Katalog');
    if(rows.length){
      source.href=facts.siteUrl?.startsWith('https://anilist.co/anime/')?facts.siteUrl:'https://anilist.co/anime/'+facts.id;
      source.target='_blank';source.rel='noopener noreferrer';
    }
    let index=Math.max(0,Number(get(spotlightChoiceKey))||0)%displayRows.length;
    const counter=el('span','hub-spotlight-count');
    const draw=()=>{
      list.replaceChildren();
      const [emoji,label,value]=displayRows[index];
      const li=el('li');li.append(el('span','hub-spotlight-fact-icon',emoji));
      const content=el('span');content.append(el('b','',label),el('span','',value));
      li.append(content);list.append(li);
      counter.textContent=(index+1)+' / '+displayRows.length;
      source.textContent=index<rows.length?'Details aus AniList ↗':'Quelle: Guckplan / Season-Katalog';
      if(index<rows.length){
        source.href=facts.siteUrl?.startsWith('https://anilist.co/anime/')?facts.siteUrl:'https://anilist.co/anime/'+facts.id;
        source.target='_blank';source.rel='noopener noreferrer';
      }else{
        source.removeAttribute('href');source.removeAttribute('target');
      }
    };
    draw();factSection.append(list);
    if(displayRows.length>1){
      const more=el('button','hub-spotlight-fact-next','✦ Noch eine Entdeckung');
      more.type='button';
      more.addEventListener('click',()=>{index=(index+1)%displayRows.length;put(spotlightChoiceKey,String(index));draw();});
      details.append(more,counter);
    }
    details.append(source);factSection.append(details);
  }else{
    factSection.append(el('p','hub-widget-muted',
      !spotlightFactsCache.has(aniId?String(aniId):'title:'+norm(pick.title))?'Lade Hintergrundinfos von AniList …':
      'Zu diesem Titel sind gerade keine bestätigten Hintergrundinfos verfügbar.'));
  }
  panel.append(factSection);
  const foot=el('p','hub-widget-foot','Aus dem zuletzt geladenen Guckplan · Titel wechselt wöchentlich.');
  if(Date.now()-Number(snap?.saved)>15*60*1000)foot.textContent+=' Stand möglicherweise veraltet.';
  panel.append(foot);
}
function renderSeason(panel){
  const head=header('Startet bald','Season Preview →','season-preview.html','preview');
  panel.append(head);
  const votes=readJson('hub.votes.v1'), person=me();
  const canMine=!!(person&&votes&&Array.isArray(votes.shows));
  const mine=canMine&&get(SOON_KEY)!=='all';
  if(canMine){
    const seg=el('span','hub-seg');
    for(const [value,label] of [['mine','Meine'],['all','Alle']]){
      const b=el('button','',label);b.type='button';b.setAttribute('aria-pressed',String(mine===(value==='mine')));
      b.addEventListener('click',()=>{put(SOON_KEY,value);render();});seg.append(b);
    }
    head.insertBefore(seg,head.lastElementChild);
  }
  const today=watchDay();
  const strip=el('ul','hub-strip hub-season');
  const item=(title,url,when,badge,cls)=>{
    const li=el('li','hub-strip-item'+(cls?' '+cls:''));
    const pic=poster(title,sized(url,'medium'));
    if(when){pic.append(el('span','hub-strip-time',when));li.dataset.time=when;}
    if(badge)pic.append(el('span','hub-vote',badge));
    li.append(pic,el('span','hub-strip-title',title));return li;
  };
  const day=iso=>new Date(iso+'T12:00:00').toLocaleDateString('de-DE',{weekday:'short',day:'numeric',month:'numeric'});
  if(mine){
    // only shows this person voted for (the Sheet's votes as of the last Plan visit)
    const ahead=votes.shows.filter(x=>x&&typeof x.t==='string'&&x.d&&x.d>=today).sort((a,b)=>a.d.localeCompare(b.d));
    // 'Default' is the Sheet's untouched vote: not voted yet
    const voteOf=x=>{const v=x.v&&x.v[person];return v&&!/^default$/i.test(v)?v:'';};
    const voted=ahead.filter(x=>voteOf(x)&&!/^nein$/i.test(voteOf(x)));
    const open=ahead.filter(x=>!voteOf(x));
    for(const x of voted.slice(0,8)){
      const v=x.v[person], maybe=/^vielleicht$/i.test(v);
      strip.append(item(x.t,coverByTitle(x.t)||coverByTitle(x.r),'ab '+day(x.d),maybe?'?':v,maybe?'is-maybe':''));
    }
    if(strip.children.length)panel.append(strip);
    else panel.append(el('p','hub-widget-muted',`${person} hat noch keine kommende Serie mit Ja oder Vielleicht.`));
    if(open.length){
      const cta=el('a','hub-vote-cta');cta.href='season-preview.html';
      const faces=el('span','hub-vote-faces');faces.setAttribute('aria-hidden','true');
      for(const x of open.slice(0,4))faces.append(poster(x.t,sized(coverByTitle(x.t)||coverByTitle(x.r),'medium')));
      cta.append(faces,el('span','',`${open.length} ${open.length===1?'neue Serie wartet':'neue Serien warten'} auf deine Stimme`),el('b','','Abstimmen →'));
      panel.append(cta);
    }
    const foot=el('p','hub-widget-foot',`Stimmen von ${person} · ${votes.season||'nächste Season'} · Stand ${standOf(votes.saved)}`);
    foot.title='Aus dem Guckplan, Stand vom letzten Öffnen des Plans in diesem Browser';panel.append(foot);
    return;
  }
  const now=Date.now()/1000;
  // a show listed again in the next season (second cour, continuing) isn't new: only its first start counts
  const firstStart=new Map();
  for(const x of seasonShows()){const id=clubIdOf(x);if(id&&Number.isFinite(x.premiere))firstStart.set(id,Math.min(firstStart.get(id)??Infinity,x.premiere));}
  const all=seasonShows().filter(x=>Number.isFinite(x.premiere)&&safeImg(x.cover)&&!(firstStart.get(clubIdOf(x))<x.premiere));
  let list=all.filter(x=>x.premiere>=now-86400).sort((a,b)=>a.premiere-b.premiere);
  let label='ab';
  if(!list.length){list=all.filter(x=>x.premiere<now).sort((a,b)=>b.premiere-a.premiere);label='seit';}
  if(!list.length){panel.append(el('p','hub-widget-muted',seasonData?'Gerade keine neuen Serien mit Startdatum.':'Lädt die Season …'));return;}
  for(const x of list.slice(0,8)){
    const when=new Date(x.premiere*1000).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',weekday:'short',day:'numeric',month:'numeric'});
    strip.append(item(x.english||x.romaji,safeImg(x.cover),label+' '+when));
  }
  panel.append(strip);
  if(!canMine)panel.append(el('p','hub-widget-foot',person?'Öffne den Zeitplan einmal, dann kann „Startet bald“ nur deine Serien zeigen.':'Wähle im Zeitplan, wer du bist, dann zeigt „Startet bald“ nur deine Serien.'));
}
// AniList profile pictures, passed along by the Plan with the group (only from AniList's own image host)
const pictureOf = name => { const p=(readJson('hub.today.v1')?.people||[]).find(x=>x?.name===name); return /^https:\/\/s4\.anilist\.co\//.test(p?.avatar||'')?p.avatar:''; };
// put a picture into an initial circle; if it fails to load, the initial stays
function withPictureUrl(circle,url){
  if(!/^https:\/\/s4\.anilist\.co\//.test(url||''))return circle;
  const img=el('img');img.src=url;img.alt='';img.loading='lazy';img.decoding='async';
  img.addEventListener('error',()=>{img.remove();circle.classList.remove('has-pic');});
  circle.classList.add('has-pic');circle.append(img);return circle;
}
function withPicture(circle,name){return withPictureUrl(circle,pictureOf(name));}
// your own picture next to "Mein Hub", when the Plan knows it
function showOwnPicture(){
  const brand=document.querySelector('header .brand');if(!brand)return;
  brand.querySelector('.hub-me')?.remove();
  const person=me();if(!person||!pictureOf(person))return;
  const pic=withPicture(el('span','hub-avatar hub-me',person.charAt(0).toUpperCase()),person);
  pic.title=`Du bist ${person}`;pic.style.setProperty('--p',boardColor(person));brand.append(pic);
}
function renderAvailability(panel){
  panel.append(header('Wer ist heute dabei','Abwesend →','./?view=week','availability'));
  const snap=readJson('hub.today.v1');
  // Older cached snapshots included spreadsheet header cells as fake people.
  // Ignore them immediately, even before the main schedule republishes its roster.
  const nonPeople=new Set(['sort','slot','anime titel','eng anime titel','startdatum','wo','tag','uhrzeit']);
  const actualPeople=Array.isArray(snap?.people)
    ? snap.people.filter(p=>p&&typeof p.name==='string'&&p.name.trim()&&!nonPeople.has(p.name.trim().toLocaleLowerCase('de')))
    : [];
  const roster=actualPeople.length?actualPeople:null;
  const reported=Array.isArray(snap?.coordination?.people)?snap.coordination.people.filter(p=>p?.name&&Array.isArray(p.labels)&&!nonPeople.has(p.name.trim().toLocaleLowerCase('de'))):null;
  if(!snap||snap.date!==watchDay()||(!roster&&!reported)){
    panel.append(el('p','hub-widget-muted','Öffne den Zeitplan, dann siehst du hier, wer heute dabei ist.'));return;
  }
  const person=me();
  // the whole group in their colours when the Plan passed the roster; otherwise only who reported something
  const kindOf=labels=>labels.includes('Abwesend')?'away':labels.includes('Vielleicht')?'maybe':'partly';
  const people=roster||reported.map(p=>({name:p.name,kind:kindOf(p.labels),note:p.labels.join(' · ')}));
  if(roster)panel.append(el('p','hub-crew-count',`${roster.filter(p=>p.kind!=='away').length} von ${roster.length} dabei`));
  else panel.append(el('p','hub-crew-count',people.length?`${people.length} ${people.length===1?'Meldung':'Meldungen'} für heute`:'Keine Abwesenheiten für heute eingetragen.'));
  if(people.length){
    const list=el('ul','hub-crew');
    for(const p of people){
      const li=el('li','hub-member'+(p.kind?' is-'+p.kind:'')+(p.name===person?' is-me':''));
      if(/^#[0-9a-f]{6}$/i.test(p.color||''))li.style.setProperty('--p',p.color);
      const awayHref='./?awayPerson='+encodeURIComponent(p.name)+'&awayDate='+encodeURIComponent(watchDay());
      const sharedAvatars=p.name==='MaRyo'&&p.avatars&&typeof p.avatars==='object'
        ? [['Ryo',p.avatars.Ryo],['Marvin',p.avatars.Marvin]] : null;
      if(sharedAvatars){
        const pair=el('a','hub-avatar-pair');
        pair.href=awayHref;
        pair.title=p.kind==='away'?'Ryo und Marvin (MaRyo): Abwesenheit bearbeiten':'Ryo und Marvin (MaRyo) als abwesend eintragen';
        pair.setAttribute('aria-label',pair.title);
        for(const [member,url] of sharedAvatars){
          const avatar=el('span','hub-avatar',member.charAt(0));
          avatar.title=member;
          withPictureUrl(avatar,url);
          pair.append(avatar);
        }
        li.append(pair,el('b','','MaRyo'));
      }else{
        const avatar=el('a','hub-avatar',String(p.name).trim().charAt(0).toUpperCase());
        avatar.href=awayHref;
        avatar.title=p.kind==='away'?p.name+': Abwesenheit bearbeiten':p.name+' als abwesend eintragen';
        avatar.setAttribute('aria-label',avatar.title);
        li.append(withPicture(avatar,p.name),el('b','',p.name));
      }
      if(p.note)li.append(el('small','',p.note));
      li.title=p.note?`${p.name}: ${p.note}`:`${p.name}: dabei`;
      list.append(li);
    }
    panel.append(list);
  }
  const delays=Array.isArray(snap.delays)&&snap.delays.length?snap.delays:Array.isArray(snap.coordination?.delays)?snap.coordination.delays:[];
  if(delays.length){
    const box=el('ul','hub-delays');
    for(const d of delays){
      const li=el('li');li.append(el('b','',`+${Math.max(0,Number(d.minutes)||0)} Min.`));
      if(d.title)li.append(el('span','',d.title));
      if(d.reason)li.append(el('small','',d.reason));
      box.append(li);
    }
    panel.append(box);
  }
  // today only: each button opens the Plan's Abwesend dialog for today with that kind picked; it saves there
  const quick=el('div','hub-away-quick');
  const mine=person&&people.find(p=>p.name===person);
  if(mine?.kind==='away'){
    quick.append(el('span','hub-away-label',`Du bist heute als abwesend eingetragen.`));
    const change=el('a','hub-away-btn hub-away-change','Ändern');change.href='./?awayPerson='+encodeURIComponent(person)+'&awayDate='+encodeURIComponent(watchDay());
    change.title='Öffnet „Abwesend“ im Zeitplan für heute';quick.append(change);
  }else{
  quick.append(el('span','hub-away-label','Heute für dich:'));
  for(const [art,label,extra] of [['day','Heute weg',''],['until','Komme später','&uhr=21:00'],['from','Gehe früher','&uhr=22:00'],['maybe','Spontan da','']]){
    const a=el('a','hub-away-btn hub-away-'+art,label);a.href=`./?view=week&abwesend=heute&art=${art}${extra}`;
    a.title='Öffnet „Abwesend“ im Zeitplan für heute; dort wählst du dich aus und bestätigst';
    quick.append(a);
  }
  }
  panel.append(quick);
  const old=Date.now()-Number(snap.saved)>15*60*1000;
  panel.append(el('p','hub-widget-foot',`Stand ${standOf(snap.saved)}${old?' · möglicherweise veraltet':''} · Nur eingetragene Meldungen, keine Bestätigung der tatsächlichen Anwesenheit. Eintragen und bestätigen im Zeitplan.`));
}
function renderCatchup(panel){
  panel.append(header('Catch-up','Nachholen →','./?view=catchup','catchup'));
  const data=readJson('hub.catchup.v1');
  // only your own list ever reaches this copy (the Plan writes it for your account, never for a friend's)
  if(!data||!Number.isFinite(data.open)||!data.owner||!Number.isFinite(data.saved)){
    panel.append(el('p','hub-widget-muted','Öffne Catch-up und lade deine Liste, um den Fortschritt hier anzuzeigen.'));return;
  }
  const open=Math.max(0,Math.floor(data.open)),series=Math.max(0,Math.floor(Number(data.series)||0));
  if(!open){panel.append(el('p','hub-day-done','Alles nachgeholt.'));}
  else{
    const big=el('p','hub-catchup-big');
    const hours=Math.round((Number(data.minutes)||0)/60*10)/10;
    big.append(el('b','',String(open)),el('span','',`${open===1?'offene Folge':'offene Folgen'}`+(hours?` · ≈ ${String(hours).replace('.',',')} Std.`:'')));
    panel.append(big);
  }
  panel.append(el('p','hub-widget-muted',`${series} Serien · ${data.provider||'Liste'} · ${data.owner}`));
  const items=(Array.isArray(data.next)?data.next:[]).filter(x=>x&&typeof x.title==='string').slice(0,4);
  if(open&&items.length){
    const strip=el('ul','hub-strip hub-catchup');
    for(const x of items){
      const li=el('li','hub-strip-item');
      const pic=poster(x.title,sized(safeImg(x.cover)||coverByTitle(x.title),'medium'));
      pic.append(el('span','hub-strip-time',`${Math.max(0,Number(x.open)||0)} offen`));li.dataset.time=`${Math.max(0,Number(x.open)||0)} offen`;
      // the title leads to where it streams (Crunchyroll if it is there), passed along by the Plan
      const url=/^https:\/\/[^\s"<>]+$/.test(x.url||'')?x.url:'';
      const title=url?el('a','hub-strip-title hub-strip-link',x.title):el('span','hub-strip-title',x.title);
      if(url){title.href=url;title.target='_blank';title.rel='noopener noreferrer';title.title=(x.service||'Stream')+' öffnen';}
      li.append(pic,title);
      if(Number(x.first)>0)li.append(el('span','hub-strip-ep',`ab Folge ${x.first}`));
      strip.append(li);
    }
    panel.append(strip);
  }
  panel.append(el('p','hub-widget-foot',`Stand ${standOf(data.saved)} · keine Live-Abfrage`));
}
// Two home-screen insights from the actual schedule and tracker snapshots.
// No generated stories, generic filler, or independently guessed availability.
let pulseArchiveRows=null,pulseArchiveLoading=false,pulseArchiveError='';
async function loadWeekPulseArchive(){
  if(pulseArchiveRows||pulseArchiveLoading)return;
  pulseArchiveLoading=true;
  try{
    const seasons=await loadHubArchive();
    const today=new Date(watchDay()+'T12:00:00Z');
    const monday=new Date(today);monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
    const month=monday.getUTCMonth(),year=monday.getUTCFullYear(),quarter=Math.floor(month/3);
    const candidate=seasons.filter(x=>x.year===year&&x.quarter===quarter&&x.shows?.length)
      .sort((a,b)=>Number(/^Guckplan\b/i.test(b.name))-Number(/^Guckplan\b/i.test(a.name)))[0];
    pulseArchiveRows=Array.from({length:7},(_,i)=>{
      const date=new Date(monday);date.setUTCDate(date.getUTCDate()+i);
      const dateKey=date.toISOString().slice(0,10);
      const titles=new Set();
      for(const item of candidate?.shows||[]){
        if(!item.start||!item.title||!item.people?.length)continue;
        const starts=new Date(item.start+'T12:00:00Z');
        if(starts>date)continue;
        const weekday=item.weekday??starts.getUTCDay();
        if(weekday!==date.getUTCDay())continue;
        titles.add(norm(item.title));
      }
      return {date:dateKey,n:titles.size,total:titles.size};
    });
  }catch(error){pulseArchiveError=error.message||'Archiv nicht erreichbar';}
  finally{pulseArchiveLoading=false;refreshDataWidgets();}
}
function renderWeekPulse(panel){
  panel.append(header('Wochenradar','Zum Zeitplan →','./?view=week','today'));
  const snapshot=readJson('hub.today.v1');
  const days=Array.isArray(snapshot?.days)?snapshot.days.filter(d=>d&&/^\\d{4}-\\d{2}-\\d{2}$/.test(d.date)&&Array.isArray(d.rows)): [];
  if(!days.length&&!pulseArchiveRows){
    panel.append(el('p','hub-widget-muted',pulseArchiveError?'Wochenplan gerade nicht erreichbar: '+pulseArchiveError:'Lade euren Wochenplan aus dem Guckplan-Archiv …'));
    if(!pulseArchiveError){placeholder(panel,PLACEHOLDER.weekpulse);void loadWeekPulseArchive();}
    return;
  }
  const fromArchive=!days.length;
  const unique=fromArchive?pulseArchiveRows:[...new Map(days.map(d=>[d.date,d])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  const counted=fromArchive?unique:unique.map(d=>({...d,n:d.rows.filter(r=>r&&!r.done).length,total:d.rows.length}));
  const busy=[...counted].sort((a,b)=>b.n-a.n||a.date.localeCompare(b.date))[0];
  const quiet=[...counted].sort((a,b)=>a.n-b.n||a.date.localeCompare(b.date))[0];
  const all=counted.reduce((n,d)=>n+d.n,0);
  const label=d=>new Date(d.date+'T12:00:00').toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'numeric'});
  const summary=el('p','hub-pulse-total',String(all));
  summary.append(el('span','',fromArchive?(all===1?' geplanter Anime diese Woche':' geplante Anime diese Woche'):(all===1?' noch offene Folge diese Woche':' noch offene Folgen diese Woche')));
  panel.append(summary);
  const list=el('div','hub-pulse-rows');
  for(const [emoji,heading,d] of [['⚡','Vollster Abend',busy],['☁','Ruhigster Abend',quiet]]){
    const row=el('div','hub-pulse-row');
    row.append(el('span','hub-pulse-icon',emoji));
    const copy=el('span');copy.append(el('small','',heading),el('b','',label(d)));
    row.append(copy,el('strong','',d.n===0?'Frei':d.n+(fromArchive?' geplant':' offen')));list.append(row);
  }
  panel.append(list);
  const note=el('p','hub-widget-foot',fromArchive
    ? 'Aus dem archivierten Gruppenguckplan rekonstruiert · keine persönliche Abhak- oder Anwesenheitsinformation.'
    : 'Aus deinem zuletzt geladenen Zeitplan · bereits abgehakte Folgen zählen nicht mit.');
  if(!fromArchive&&(!snapshot?.saved||Date.now()-Number(snapshot.saved)>15*60*1000))note.textContent+=' Datenstand möglicherweise älter.';
  panel.append(note);
}
function renderRoulette(panel){
  panel.append(header('Catch-up-Los','Alle offenen Folgen →','./?view=catchup','games'));
  const data=readJson('hub.catchup.v1');
  const entries=Array.isArray(data?.next)?data.next.filter(x=>x&&typeof x.title==='string'&&x.title.trim()&&Number(x.open)>0):[];
  if(!entries.length){
    panel.append(el('p','hub-widget-muted',data?.open===0?'Keine offenen Folgen – du bist auf dem Laufenden.':'Dein persönlicher Catch-up-Stand fehlt auf diesem Gerät. Lade ihn einmal, damit das Los echte offene Folgen kennt.'));
    if(data?.open!==0){
      const open=el('a','hub-discovery-action','Catch-up laden →');open.href='./?view=catchup';
      panel.append(open);
    }
    return;
  }
  const key='hub.roulette.choice.v1';
  const draw=()=>{
    let index=-1;
    try{const saved=JSON.parse(get(key)||'null');if(saved?.owner===data.owner&&entries.some(x=>x.title===saved.title))index=entries.findIndex(x=>x.title===saved.title);}catch{}
    return index;
  };
  let index=draw();
  const feature=el('div','hub-roulette-feature');
  const action=el('a','hub-roulette-open','Catch-up öffnen →');action.href='./?view=catchup';
  const pick=()=>{
    feature.replaceChildren();
    if(index<0) {feature.append(el('p','hub-widget-muted','Welches Anime-Schicksal wartet heute?'));return;}
    const item=entries[index];
    feature.append(poster(item.title,sized(safeImg(item.cover)||coverByTitle(item.title),'medium'),'hub-roulette-poster'));
    const text=el('span');text.append(el('strong','',item.title),el('small','',Math.max(0,Number(item.open))+' offene Folgen'+(Number(item.first)>0?' · ab Folge '+item.first:'')));
    feature.append(text);
  };
  pick();panel.append(feature);
  const button=el('button','hub-roulette-roll',index<0?'✦ Serie auslosen':'↻ Noch einmal losen');
  button.type='button';
  button.addEventListener('click',()=>{
    if(entries.length===1)index=0;
    else {
      const choices=entries.map((_,i)=>i).filter(i=>i!==index);
      index=choices[Math.floor(Math.random()*choices.length)];
    }
    put(key,JSON.stringify({owner:data.owner,title:entries[index].title}));
    button.textContent='↻ Noch einmal losen';pick();
  });
  const controls=el('div','hub-roulette-actions');controls.append(button,action);panel.append(controls);
  panel.append(el('p','hub-widget-foot','Nur Serien aus deinem Catch-up · ein Vorschlag, keine automatische Listenänderung.'));
}

// Two optional discoveries: disagreement from public AniList ratings and a past
// planned show from archived Guckplan tabs. Both are evidence based, never AI-written.
let hotSeatData=null,hotSeatError='',hotSeatLoading=false;
const hotSeatKey='hub.hotSeat.v3',historicalKey='hub.timeMachine.v3';
const discoveryTtl=12*3600000;
function restoreDiscovery(key){
  try{const x=JSON.parse(sessionStorage.getItem(key)||'null');return x&&Date.now()-x.at<discoveryTtl?x.data:null;}catch{return null;}
}
function saveDiscovery(key,data){
  try{sessionStorage.setItem(key,JSON.stringify({at:Date.now(),data}));}catch{}
}
const discoveryMessage=(panel,message)=>panel.append(el('p','hub-widget-muted',message));
// while a widget's data is on its way: a quiet block of about its final size, so the Hub doesn't jump when it arrives
const PLACEHOLDER={weekpulse:166,timemachine:257,onthisday:359};
const placeholder=(panel,height)=>{const s=el('div','hub-skeleton');s.style.height=height+'px';s.setAttribute('aria-hidden','true');panel.append(s);};
async function loadHotSeat(){
  if(hotSeatLoading||hotSeatData)return;
  const cached=restoreDiscovery(hotSeatKey);
  if(cached?.rows?.length){hotSeatData=cached;refreshDataWidgets();return;}
  hotSeatLoading=true;hotSeatError='';
  try{
    // Published nightly from the group profiles, so ordinary Hub visitors do
    // not trigger nine simultaneous AniList requests and hit rate limits.
    const snapshot=await fetch('hub-hotseat.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).catch(()=>null);
    if(snapshot?.rows?.length){
      hotSeatData=snapshot;saveDiscovery(hotSeatKey,snapshot);return;
    }
    const people=MemberMappings.hotSeatAccounts(await MemberMappings.load());
    if(people.length<2)throw Error('Noch nicht genug AniList-Konten zugeordnet');
    const ratings=new Map();
    let available=0, cursor=0;
    const failures=[];
    const query='query ($name:String) { MediaListCollection(userName:$name,type:ANIME) { lists { entries { status score:score(format:POINT_100) media { id idMal title { english romaji } coverImage { medium } siteUrl } } } } }';
    async function worker(){
      while(cursor<people.length){
        const p=people[cursor++];
        try{
          const res=await fetch('https://graphql.anilist.co',{method:'POST',
            headers:{'Content-Type':'application/json','Accept':'application/json'},
            body:JSON.stringify({query,variables:{name:p.name}}),signal:AbortSignal.timeout(12000)});
          if(!res.ok)throw Error('AniList HTTP '+res.status);
          const body=await res.json();
          if(body.errors?.length)throw Error(body.errors[0].message||'GraphQL-Fehler');
          const lists=body?.data?.MediaListCollection?.lists;
          if(!Array.isArray(lists))throw Error('Keine öffentliche Anime-Liste verfügbar');
          available++;
          for(const entry of lists.flatMap(l=>l.entries||[])){
            if(!(entry?.score>0)||!entry.media?.id||entry.status==='PLANNING')continue;
            const key=entry.media.idMal?'mal:'+entry.media.idMal:'ani:'+entry.media.id;
            const item=ratings.get(key)||{title:entry.media.title?.english||entry.media.title?.romaji||'Anime',cover:entry.media.coverImage?.medium||'',url:entry.media.siteUrl||'',people:[]};
            if(!item.people.some(v=>v.person===p.person))item.people.push({person:p.person,score:entry.score});
            ratings.set(key,item);
          }
        }catch(error){
          failures.push(p.name+': '+(error.message||'Netzwerkfehler'));
        }
      }
    }
    await worker(); // Conservative fallback: one request at a time.
    if(available<2)throw Error('Nur '+available+' von '+people.length+' AniList-Profilen konnten geladen werden. '+(failures[0]||'AniList derzeit nicht erreichbar'));
    const rows=[...ratings.values()].filter(x=>x.people.length>=2).map(x=>{
      const scores=x.people.map(p=>p.score);
      return {...x,gap:Math.max(...scores)-Math.min(...scores)};
    }).filter(x=>x.gap>0).sort((a,b)=>b.people.length-a.people.length||b.gap-a.gap||a.title.localeCompare(b.title,'de'));
    // Prefer meaningful disagreements over popularity alone; keep a rotating shortlist.
    rows.sort((a,b)=>b.gap-a.gap||b.people.length-a.people.length||a.title.localeCompare(b.title,'de'));
    hotSeatData={rows:rows.slice(0,25),available};
    saveDiscovery(hotSeatKey,hotSeatData);
  }catch(e){hotSeatError=e.message||'Bewertungen nicht erreichbar';}
  finally{hotSeatLoading=false;refreshDataWidgets();}
}
function renderHotSeat(panel){
  panel.append(header('Hot Seat','Zu Wrapped →','wrapped.html','awards'));
  if(!hotSeatData){
    discoveryMessage(panel,hotSeatError?hotSeatError+' · Keine Bewertungen erfunden.':'Suche die größten Bewertungsunterschiede eurer öffentlich lesbaren AniList-Profile …');
    if(hotSeatError){const retry=el('button','hub-discovery-action','↻ Erneut versuchen');retry.type='button';retry.addEventListener('click',()=>{hotSeatError='';panel.replaceChildren();renderHotSeat(panel);});panel.append(retry);}
    else void loadHotSeat();return;
  }
  if(!hotSeatData.rows.length){
    discoveryMessage(panel,'Unter den '+hotSeatData.available+' erreichbaren AniList-Profilen wurden keine unterschiedlich bewerteten gemeinsamen Anime gefunden.');
    const retry=el('button','hub-discovery-action','↻ Erneut suchen');retry.type='button';
    retry.addEventListener('click',()=>{hotSeatData=null;hotSeatError='';try{sessionStorage.removeItem(hotSeatKey);}catch{}panel.replaceChildren();renderHotSeat(panel);});
    panel.append(retry);return;
  }
  const indexKey='hub.hotSeat.index';
  let idx=Math.max(0,Number(get(indexKey))||0)%hotSeatData.rows.length;
  const card=el('div','hub-discovery-card'),button=el('button','hub-discovery-action','↻ Nächster Streitfall');
  const update=()=>{
    card.replaceChildren();
    const item=hotSeatData.rows[idx],ordered=[...item.people].sort((a,b)=>a.score-b.score);
    const low=ordered[0],high=ordered.at(-1);
    const banner=el('span','hub-discovery-kicker','🔥 '+item.gap+' Punkte Unterschied · '+item.people.length+' Bewertungen');
    card.append(banner);
    const hero=el('div','hub-discovery-hero');
    hero.append(poster(item.title,sized(safeImg(item.cover),'medium'),'hub-discovery-poster'));
    const text=el('span','hub-discovery-text');text.append(el('strong','',item.title));
    text.append(el('small','',low.person+' '+low.score+'/100  ↔  '+high.person+' '+high.score+'/100'));
    hero.append(text);card.append(hero);
    const link=el('a','hub-discovery-source','Auf AniList ansehen ↗');
    if(/^https:\/\/anilist\.co\/anime\/\d+/.test(item.url)){link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';card.append(link);}
  };
  update();panel.append(card);
  button.disabled=hotSeatData.rows.length<2;
  button.addEventListener('click',()=>{idx=(idx+1)%hotSeatData.rows.length;put(indexKey,String(idx));update();});
  panel.append(button);
  panel.append(el('p','hub-widget-foot','Originalbewertungen auf einer 100-Punkte-Skala · nur öffentlich lesbare Profile · kein Gruppenurteil.'));
}
const historicCoverCache=new Map(),historicCoverPending=new Set();
function historicalCover(title){
  const key=norm(title),existing=coverByTitle(title);
  if(existing)return existing;
  if(!key || historicCoverPending.has(key))return '';
  if(historicCoverCache.has(key))return historicCoverCache.get(key);
  historicCoverPending.add(key);
  const query='query ($name:String) { Media(search:$name,type:ANIME) { title { english romaji } coverImage { medium } } }';
  fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({query,variables:{name:title}}),signal:AbortSignal.timeout(10000)})
    .then(r=>r.ok?r.json():null).then(json=>{
      const anime=json?.data?.Media,exact=anime&&(norm(anime.title?.english)===key||norm(anime.title?.romaji)===key);
      historicCoverCache.set(key,exact?safeImg(anime.coverImage?.medium):'');
      refreshDataWidgets();
    }).catch(()=>historicCoverCache.set(key,'')).finally(()=>historicCoverPending.delete(key));
  return '';
}
let timeMachineData=null,timeMachineLoading=false,timeMachineError='';
// A single compact index generated from the complete checked-in archive; avoid
// dozens of Google Sheets calls and honour historic original participant names.
let hubArchivePromise=null;
async function loadHubArchive(){
  if(!hubArchivePromise)hubArchivePromise=fetch('hub-archive.json',{cache:'no-cache'})
    .then(async r=>{if(!r.ok)throw Error('Archivindex HTTP '+r.status);const d=await r.json();
      if(!Array.isArray(d.seasons)||!d.seasons.length)throw Error('Archivindex ist leer');
      return d.seasons;
    }).catch(e=>{hubArchivePromise=null;throw e;});
  return hubArchivePromise;
}
async function loadTimeMachine(){
  if(timeMachineLoading||timeMachineData)return;
  const cached=restoreDiscovery(historicalKey);
  if(cached?.title&&Array.isArray(cached.choices)){timeMachineData=cached;refreshDataWidgets();return;}
  timeMachineLoading=true;timeMachineError='';
  try{
    const seasons=(await loadHubArchive()).filter(x=>x.year<new Date().getFullYear()&&Array.isArray(x.shows)&&x.shows.length);
    if(!seasons.length)throw Error('Noch keine alten Guckpläne im Archivindex');
    const seed=Math.floor(Date.now()/(7*86400000));
    const candidates=seasons.map(x=>({...x,valid:x.shows.filter(show=>show.people?.length)}))
      .filter(x=>x.valid.length).sort((a,b)=>a.year-b.year||a.name.localeCompare(b.name,'de'));
    if(!candidates.length)throw Error('Keine belegten historischen Teilnehmer-Einträge');
    const source=candidates[seed%candidates.length],pool=source.valid;
    const pick=pool[(seed*17)%pool.length];
    timeMachineData={...pick,choices:[pick,...pool.filter(x=>x!==pick).slice(0,80)],
      season:source.name.replace(/^(?:Guckplan|Aniplan|Wochenplan|Liste)\s+/i,''),
      gid:source.gid,sheetId:'1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ',
      day:pick.weekday===null?'':onThisDayWeekdays[pick.weekday]};
    saveDiscovery(historicalKey,timeMachineData);
  }catch(e){timeMachineError=e.message||'Archiv nicht erreichbar';}
  finally{timeMachineLoading=false;refreshDataWidgets();}
}
function renderTimeMachine(panel){
  panel.append(header('Zeitmaschine','Alte Seasons →','wrapped.html','wrapped'));
  if(!timeMachineData){discoveryMessage(panel,timeMachineError?timeMachineError:'Durchsuche frühere Guckplan-Seasons …');if(!timeMachineError){placeholder(panel,PLACEHOLDER.timemachine);void loadTimeMachine();}return;}
  const base=timeMachineData;
  const choiceKey='hub.timeMachine.choice:'+base.season;
  const choices=Array.isArray(base.choices)&&base.choices.length?base.choices:[base];
  const chosen=Math.max(0,Number(get(choiceKey))||0)%choices.length;
  const entry={...base,...choices[chosen]};
  panel.append(el('span','hub-discovery-kicker','◷ Zurück in '+entry.season));
  const card=el('div','hub-discovery-card');
  const row=el('div','hub-discovery-hero');
  const historicTitle=entry.english||entry.title;
  row.append(poster(historicTitle,sized(historicalCover(historicTitle),'medium'),'hub-discovery-poster'));
  const info=el('span','hub-discovery-text');
  info.append(el('strong','',entry.english||entry.title));
  info.append(el('small','',[entry.day,entry.time].filter(Boolean).join(' · ')||'Ehemals im Programm'));
  row.append(info);card.append(row);
  card.append(el('p','hub-discovery-people','Damals eingeplant: '+entry.people.join(', ')));
  const actions=el('div','hub-discovery-actions');
  const wrap=el('a','hub-discovery-action','Season-Rückblick →');wrap.href='wrapped.html?season='+encodeURIComponent(entry.season);
  const sheet=el('a','hub-discovery-source','Original-Guckplan ↗');
  sheet.href='https://docs.google.com/spreadsheets/d/'+entry.sheetId+'/edit#gid='+entry.gid;sheet.target='_blank';sheet.rel='noopener noreferrer';
  actions.append(wrap,sheet);card.append(actions);panel.append(card);
  if(choices.length>1){
    const next=el('button','hub-discovery-action','↻ Andere Erinnerung');next.type='button';
    next.addEventListener('click',()=>{put(choiceKey,String((chosen+1)%choices.length));panel.replaceChildren();renderTimeMachine(panel);});
    panel.append(next);
  }
  panel.append(el('p','hub-widget-foot','Originaleintrag aus eurem Google Sheet · Zusagen sind Planungsdaten, kein Nachweis, dass die Folge gesehen wurde.'));
}


// "An diesem Tag": weekday matches for the same calendar date in older
// seasons. Old Guckpläne are season-wide weekly schedules, not daily logs;
// the UI explicitly distinguishes a reconstructed slot from a recorded watch.
const onThisDayState={date:'',data:null,loading:false,error:''};
const onThisDayWeekdays=['sonntags','montags','dienstags','mittwochs','donnerstags','freitags','samstags'];
const onThisDaySheet='1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ';
const onThisDayArchiveVersion='hub.onthisday.v6:';
function onThisDayDate(ymd){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(ymd))return null;
  const [y,m,d]=ymd.split('-').map(Number),dt=new Date(Date.UTC(y,m-1,d,12));
  return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?dt:null;
}
// Historical archive names were not uniform: older tabs may be "Herbst 2020",
// not "Guckplan Herbst 2020", and hidden tabs still appear in Sheets metadata.
const onThisDaySeasons={winter:0,frühling:1,fruehling:1,frühjahr:1,spring:1,sommer:2,summer:2,herbst:3,fall:3};
function onThisDayTabInfo(tab){
  const match=String(tab.title||'').match(/(?:^|\s)(Winter|Frühling|Fruehling|Frühjahr|Spring|Sommer|Summer|Herbst|Fall)\s+(20\d{2})(?:\s|$)/i);
  if(!match)return null;
  return {year:Number(match[2]),quarter:onThisDaySeasons[match[1].toLowerCase()],preferred:/^Guckplan\b/i.test(tab.title)};
}
function onThisDayStart(raw,year){
  const value=String(raw??'').trim();
  if(!value)return null;
  if(/^\d{4}-\d{1,2}-\d{1,2}/.test(value)){
    const p=value.slice(0,10).split('-').map(Number);
    return onThisDayDate([p[0],String(p[1]).padStart(2,'0'),String(p[2]).padStart(2,'0')].join('-'));
  }
  const match=value.match(/^(\d{1,2})[.\/-](\d{1,2})(?:[.\/-](\d{2,4}))?/);
  if(match){
    let y=match[3]?Number(match[3]):year;
    if(y<100)y+=2000;
    return onThisDayDate([y,String(Number(match[2])).padStart(2,'0'),String(Number(match[1])).padStart(2,'0')].join('-'));
  }
  // Sheets may return an unformatted numeric date serial in older tabs.
  if(/^\d{5}(?:\.0+)?$/.test(value)){
    const date=new Date(Date.UTC(1899,11,30,12)+Number(value)*86400000);
    return onThisDayDate(date.toISOString().slice(0,10));
  }
  return null;
}
function onThisDayWeekday(raw){
  const value=String(raw||'').trim().normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
  const short=value.slice(0,2);
  const map={so:0,mo:1,di:2,mi:3,do:4,fr:5,sa:6,su:0,tu:2,we:3,th:4};
  return Object.hasOwn(map,short)?map[short]:null;
}
function onThisDayExtract(rows,year,day){
  const normalize=value=>String(value||'').trim().normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'');
  const aliases={
    title:['animetitel','titel','anime','romaji','japanischertitel','werwaseps'],
    english:['enganimetitel','englishtitel','english','englischertitel'],
    start:['startdatum','startdate','starttermin','start','premiere','beginn','erstsendung','tagfurstart','airdate'],
    weekday:['tag','wochentag','weekday','day'],
    time:['uhrzeit','zeit','time','beginnzeit']
  };
  const candidates=rows.map((row,i)=>{
    const hdr=row.map(normalize);
    const col=key=>hdr.findIndex(h=>aliases[key].includes(h));
    return {i,hdr,title:col('title'),english:col('english'),start:col('start'),weekday:col('weekday'),time:col('time')};
  });
  const head=candidates.find(x=>x.title>=0);
  if(!head)return {shows:[],reason:'Historische Anime-Titelspalte nicht erkannt'};
  if(head.start<0){
    // 2020 / early 2021: no premiere dates, but a genuine Monday–Sunday
    // schedule grid sits beside the older "Wer?/Was?/Eps" voting table.
    // These labels can be reconstructed for a weekday, NOT a specific air date.
    const grid=rows.slice(0,16).map((row,i)=>({row,i,days:row.map(onThisDayWeekday)}))
      .find(x=>x.days.filter(v=>v!==null).length>=5);
    if(!grid)return {shows:[],reason:'Kein Startdatum und kein auswertbarer historischer Wochenplan'};
    const dayCol=grid.days.indexOf(day.getUTCDay()),shows=[],seen=new Set();
    if(dayCol<0)return {shows:[],reason:'Wochentag im historischen Raster fehlt'};
    for(const row of rows.slice(grid.i+1)){
      const title=String(row[dayCol]||'').trim();
      if(!title || /^(?:frei|pause|free|-)$/i.test(title))continue;
      // The 2020 grid also contains lists of films, AOTS votes and personal
      // priority sections beneath the weekly schedule; those are not slots.
      if(/^(?:filme\b|anime of the season\b|aots\s*:|priorit(?:ä|a)t|hoch$|mittel$|niedrig$|watchlist\b|sonstiges\b)/i.test(title))break;
      const id=normalize(title);
      if(seen.has(id))continue;seen.add(id);
      shows.push({title,english:'',time:'',people:[],episode:null,started:null,
        historicalMode:'weekly-grid'});
    }
    return {shows,reason:null,historicalMode:'weekly-grid'};
  }
  // Historical columns are authoritative: older seasons may have Ryo and Marvin
  // separately, whereas "MaRyo" is a shared column and must NOT be split or
  // counted as two individuals without evidence from that original row.
  const metadata=new Set(['sort','slot','animetitel','titel','anime','romaji','japanischertitel',
    'enganimetitel','englishtitel','english','englischertitel','startdatum','startdate',
    'starttermin','start','premiere','beginn','erstsendung','tag','wochentag',
    'weekday','day','uhrzeit','zeit','time','beginnzeit','wo','status','folge','episode']);
  const peopleCols=rows[head.i].map((name,i)=>({name:String(name||'').trim(),i}))
    .filter(x=>x.name&&!metadata.has(normalize(x.name))
      && !['Crunch/Waka','Crunch/Pirat','Platform','Dropped','Cover Image','My Anime List ID'].includes(x.name));
  const shows=[],seen=new Set();
  for(const row of rows.slice(head.i+1)){
    const title=String(row[head.title]||'').trim();
    if(!title)continue;
    const start=onThisDayStart(row[head.start],year);
    if(!start||start.getTime()>day.getTime())continue;
    let weekday=head.weekday>=0?onThisDayWeekday(row[head.weekday]):null;
    if(weekday===null)weekday=start.getUTCDay();
    if(weekday!==day.getUTCDay())continue;
    const first=new Date(start);
    first.setUTCDate(first.getUTCDate()+(weekday-first.getUTCDay()+7)%7);
    const days=Math.round((day-first)/86400000);
    if(days<0||days%7!==0)continue;
    const unique=String(title).toLowerCase();
    if(seen.has(unique))continue;
    seen.add(unique);
    const people=peopleCols.filter(p=>/^(ja|vielleicht|wenn belly)/i.test(String(row[p.i]||'').trim())).map(p=>p.name);
    shows.push({title,english:head.english>=0?String(row[head.english]||'').trim():'',time:head.time>=0?String(row[head.time]||'').trim():'',people,
      episode:Math.floor(days/7)+1,started:start.toISOString().slice(0,10)});
  }
  return {shows,reason:null,historicalMode:'start-date'};
}
async function loadOnThisDay(){
  const today=watchDay();
  if(onThisDayState.date!==today)Object.assign(onThisDayState,{date:today,data:null,loading:false,error:''});
  if(onThisDayState.loading||onThisDayState.data||onThisDayState.error)return;
  const cached=restoreDiscovery(onThisDayArchiveVersion+today);
  if(cached){onThisDayState.data=cached;refreshDataWidgets();return;}
  onThisDayState.loading=true;
  try{
    const date=onThisDayDate(today);
    if(!date)throw Error('Datum nicht lesbar');
    const currentYear=date.getUTCFullYear(),month=date.getUTCMonth(),day=date.getUTCDate(),quarter=Math.floor(month/3);
    const seasons=await loadHubArchive(),results=[];
    const matching=seasons.filter(s=>s.year<currentYear&&s.quarter===quarter)
      .sort((a,b)=>b.year-a.year||Number(/^Guckplan/i.test(b.name))-Number(/^Guckplan/i.test(a.name)));
    const covered=new Set();
    for(const season of matching){
      if(covered.has(season.year))continue;
      const historic=new Date(Date.UTC(season.year,month,day,12));
      if(historic.getUTCMonth()!==month)continue;
      const weekday=historic.getUTCDay();
      let shows=[];
      for(const show of season.shows||[]){
        const premiere=show.start?new Date(show.start+'T12:00:00Z'):null;
        if(!premiere||Number.isNaN(premiere.getTime())||premiere>historic)continue;
        const dayOfWeek=show.weekday??premiere.getUTCDay();
        if(dayOfWeek!==weekday)continue;
        const first=new Date(premiere);
        first.setUTCDate(first.getUTCDate()+(weekday-first.getUTCDay()+7)%7);
        const days=Math.round((historic-first)/86400000);
        if(days<0||days%7!==0)continue;
        shows.push({...show,episode:Math.floor(days/7)+1,historicalMode:'start-date'});
      }
      let historicalMode='start-date';
      if(!shows.length&&season.grid?.[weekday]?.length){
        shows=season.grid[weekday].map(title=>({title,english:'',people:[],time:'',episode:null,historicalMode:'weekly-grid'}));
        historicalMode='weekly-grid';
      }
      if(!shows.length)continue;
      covered.add(season.year);
      results.push({year:season.year,date:historic.toISOString().slice(0,10),
        season:season.name.replace(/^(?:Guckplan|Aniplan|Wochenplan|Liste)\s+/i,''),
        gid:season.gid,historicalMode,shows:shows.slice(0,70)});
    }
    onThisDayState.data={results,years:new Set(matching.map(s=>s.year)).size,failures:[]};
    saveDiscovery(onThisDayArchiveVersion+today,onThisDayState.data);
  }catch(e){onThisDayState.error=e.message||'Archivindex momentan nicht erreichbar';}
  finally{onThisDayState.loading=false;refreshDataWidgets();}
}

function renderOnThisDay(panel){
  panel.append(header('An diesem Tag','Zum Archiv →','wrapped.html','wrapped'));
  const today=watchDay();
  if(onThisDayState.date!==today)Object.assign(onThisDayState,{date:today,data:null,error:'',loading:false});
  if(!onThisDayState.data){
    discoveryMessage(panel,onThisDayState.error||'Suche im archivierten Guckplan nach dem heutigen Kalenderdatum …');
    if(!onThisDayState.error){placeholder(panel,PLACEHOLDER.onthisday);if(!onThisDayState.loading)void loadOnThisDay();}
    if(onThisDayState.error){
      const retry=el('button','hub-discovery-action','Erneut versuchen');
      retry.type='button';retry.addEventListener('click',()=>{onThisDayState.error='';panel.replaceChildren();renderOnThisDay(panel);});
      panel.append(retry);
    }
    return;
  }
  const results=onThisDayState.data.results||[];
  if(!results.length){
    const data=onThisDayState.data;
    discoveryMessage(panel,'In '+data.years+' geprüften Archivjahren wurde für dieses Datum keine wöchentliche Folge mit erkennbaren Startdaten gefunden.');
    if(data.failures?.length)panel.append(el('p','hub-widget-muted','Nicht zuordenbare historische Tabellen: '+data.failures.join(' · ')));
    panel.append(el('p','hub-widget-foot','Historische Guckpläne sind keine tagesgenauen Watch-Protokolle. Fehlen Startdatum oder Zuordnung, wird nichts erfunden.'));
    const retry=el('button','hub-discovery-action','↻ Archiv erneut prüfen');retry.type='button';
    retry.addEventListener('click',()=>{try{sessionStorage.removeItem(onThisDayArchiveVersion+today);}catch{}onThisDayState.data=null;panel.replaceChildren();renderOnThisDay(panel);});
    panel.append(retry);
    return;
  }
  const choiceKey='hub.onthisday.year:'+today;
  const index=Math.max(0,Number(get(choiceKey))||0)%results.length,entry=results[index];
  const formatted=new Date(entry.date+'T12:00:00Z').toLocaleDateString('de-DE',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long',year:'numeric'});
  panel.append(el('span','hub-discovery-kicker','◷ '+formatted));
  if(entry.historicalMode==='weekly-grid')
    panel.append(el('p','hub-widget-muted','Wochenplan aus dem historischen Tabellenraster · für das Jahr ist kein tagesgenaues Startdatum belegt.'));
  const holder=el('div','hub-onthisday-list');
  const seed=Number(today.replace(/-/g,''))||0;
  const start=entry.shows.length?seed%entry.shows.length:0;
  const selection=[...entry.shows.slice(start),...entry.shows.slice(0,start)].slice(0,3);
  for(const show of selection){
    const item=el('div','hub-onthisday-show');
    const title=show.english||show.title;
    item.append(poster(title,sized(historicalCover(title),'medium'),'hub-discovery-poster'));
    const details=el('div','hub-discovery-text');
    details.append(el('strong','',title));
    details.append(el('small','',[show.time,show.episode?'rechnerisch Folge '+show.episode:null,
      show.people.length?show.people.length+' eingetragen':'Teilnehmer nicht eindeutig erfasst'].filter(Boolean).join(' · ')));
    details.append(el('span','hub-onthisday-people',show.people.join(', ')));
    item.append(details);holder.append(item);
  }
  panel.append(holder);
  const actions=el('div','hub-discovery-actions');
  const source=el('a','hub-discovery-source','Original-Guckplan ↗');
  source.href='https://docs.google.com/spreadsheets/d/'+onThisDaySheet+'/edit#gid='+entry.gid;
  source.target='_blank';source.rel='noopener noreferrer';actions.append(source);
  const recap=el('a','hub-discovery-source','Season-Wrapped →');recap.href='wrapped.html?season='+encodeURIComponent(entry.season);actions.append(recap);
  if(results.length>1){
    const next=el('button','hub-discovery-action','Anderes Jahr ↻');next.type='button';
    next.addEventListener('click',()=>{put(choiceKey,String((index+1)%results.length));panel.replaceChildren();renderOnThisDay(panel);});
    actions.append(next);
  }
  panel.append(actions);
  panel.append(el('p','hub-widget-foot','Aus archivierten Startdaten und Wochentagen rekonstruiert. Die Folgennummer ist ein rechnerischer Wochenwert, kein Nachweis für einen tatsächlichen Watch oder eine ununterbrochene Ausstrahlung.'));
}

function renderGames(panel){
  panel.append(header('Minispiele','Alle Spiele →','games.html','games'));
  const links=[['title','Titel-Rätsel','games.html#board',28],['cover','Cover-Quiz','cover-game.html',200],['synopsis','Inhalts-Rätsel','synopsis.html',150],['quiz','Anime-Quiz','trivia.html',285]];
  const wrap=el('div','hub-games');
  const peek=seasonShows().map(x=>safeImg(x.cover)).filter(Boolean);
  for(const [key,label,href,hue] of links){
    const a=el('a','hub-game');a.href=href;a.style.setProperty('--hue',hue);
    const ic=el('span','hub-game-icon');ic.append(icon(key));
    const text=el('span','hub-game-text');text.append(el('b','',label),el('small','',DESCS[key]||''));
    a.append(ic,text);
    if(key==='cover'&&peek.length){
      const fan=el('span','hub-game-fan');fan.setAttribute('aria-hidden','true');
      const day=Math.floor(Date.now()/86400000);
      for(let i=0;i<3;i++){const img=el('img');img.src=peek[(day*7+i*13)%peek.length];img.alt='';img.loading='lazy';img.addEventListener('error',()=>img.remove());fan.append(img);}
      a.append(fan);
    }
    wrap.append(a);
  }
  panel.append(wrap);
}
// Meine Tools: each tool as a small window with a live peek at its own state (only data the tool really has)
let boerse=null,boerseAsked=false,boerseSide='up';
const loadBoerse=()=>{ if(boerseAsked)return; boerseAsked=true; fetch('boerse-prices.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(d=>{boerse=d;refreshDataWidgets();}).catch(()=>{}); };
const coverFor = title => coverByTitle(title);
function spark(values){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 100 32');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');svg.classList.add('hub-spark');
  const v=values.filter(Number.isFinite);if(v.length<2)return svg;
  const lo=Math.min(...v),hi=Math.max(...v),span=hi-lo||1;
  const pts=v.map((x,i)=>[i/(v.length-1)*100,30-(x-lo)/span*28]);
  const line=pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ');
  svg.innerHTML=`<path class="area" d="${line} L100 32 L0 32 Z"/><path class="line" d="${line}"/><circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="2.4"/>`;
  return svg;
}
function toolWindow(id,label,href){
  const win=el('a','hub-window hub-window-'+id);win.href=href;
  win.style.setProperty('--hue',{catchup:340,preview:265,planner:190,awards:42,tierlist:12,wrapped:320,boerse:140,troddl:95,advent:48,games:230}[id]??25);
  const bar=el('span','hub-window-bar');const ic=el('span','hub-window-icon');ic.append(icon(id));
  bar.append(ic,el('b','',label),el('span','hub-window-go','→'));
  const body=el('span','hub-window-body');
  win.append(bar,body);
  return [win,body];
}
const fan=(titles,urls)=>{const f=el('span','hub-fan');urls.forEach((u,i)=>f.append(poster(titles[i]||'',sized(u||'','medium'))));return f;};
function fillWindow(id,body,win){
  const person=me();
  if(id==='boerse'){
    loadBoerse();
    const season=boerse&&Object.values(boerse.seasons||{}).at(-1);
    const shows=season?Object.entries(season.shows||{}).map(([title,x])=>{const c=(x.closes||[]).filter(Number.isFinite);return {title,c,change:c.length>1?(c.at(-1)/c.at(-2)-1)*100:0};}).filter(x=>x.c.length>1):[];
    if(!shows.length){body.append(el('span','hub-window-muted',boerse?'Noch keine Kurse.':'Kurse laden …'));return;}
    shows.sort((a,b)=>b.change-a.change);
    const pick=boerseSide==='up'?shows[0]:shows.at(-1);
    const tabs=el('span','hub-window-tabs');
    for(const [side,label] of [['up','Gewinner'],['down','Verlierer']]){
      const t=el('button','',label);t.type='button';t.setAttribute('aria-pressed',String(boerseSide===side));
      t.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();boerseSide=side;render();});tabs.append(t);
    }
    const row=el('span','hub-stock'+(pick.change<0?' is-down':''));
    const info=el('span','hub-stock-info');
    info.append(el('b','',(pick.change>=0?'+':'')+pick.change.toFixed(1).replace('.',',')+' %'),el('span','',pick.title),el('small','',`Kurs ${pick.c.at(-1).toFixed(2).replace('.',',')} · seit gestern`));
    row.append(poster(pick.title,sized(coverFor(pick.title),'medium')),info);
    body.append(tabs,row,spark(pick.c));return;
  }
  if(id==='tierlist'){
    let best=null;
    try{for(const key of Object.keys(localStorage)){if(!key.startsWith('tierlist:'))continue;if(person&&!key.endsWith(':'+person))continue;
      const v=JSON.parse(localStorage.getItem(key));const top=(v&&(v.S||v[Object.keys(v).find(k=>k!=='pool')]))||[];
      if(Array.isArray(top)&&top.length&&(!best||key>best.key))best={key,top,season:key.split(':')[1]};}}catch{}
    if(!best){body.append(el('span','hub-window-muted','Noch keine Tier-Liste. Sortier deine Season!'));return;}
    const titles=best.top.slice(0,4);
    body.append(el('span','hub-window-kicker',`Dein S-Tier · ${best.season}`),fan(titles,titles.map(t=>coverFor(t))));return;
  }
  if(id==='preview'){
    const now=Date.now()/1000;
    const next=seasonShows().filter(x=>x.premiere>now&&safeImg(x.cover)).sort((a,b)=>a.premiere-b.premiere)[0];
    const votes=readJson('hub.votes.v1');
    const open=person&&votes?.shows?votes.shows.filter(x=>x?.d&&x.d>=watchDay()&&(!x.v||!x.v[person]||/^default$/i.test(x.v[person]))).length:0;
    if(next){
      const row=el('span','hub-window-feature');const t=next.english||next.romaji;
      row.append(poster(t,sized(safeImg(next.cover),'medium')));
      const info=el('span','');info.append(el('small','','Nächste Premiere'),el('b','',t),el('span','',new Date(next.premiere*1000).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',weekday:'long',day:'numeric',month:'long'})));
      row.append(info);body.append(row);
    }
    if(open)body.append(el('span','hub-window-pill',`${open} warten auf deine Stimme`));
    if(!next&&!open)body.append(el('span','hub-window-muted','Trailer und Abstimmung für die neue Season.'));
    return;
  }
  if(id==='planner'){
    const snap=readJson('hub.today.v1');const week=Array.isArray(snap?.week)?snap.week:[];
    if(!week.length){body.append(el('span','hub-window-muted','Öffne den Zeitplan, dann steht hier deine Woche.'));return;}
    const max=Math.max(1,...week.map(d=>d.count||0)),today=watchDay();
    const chart=el('span','hub-week');
    for(const d of week){
      const col=el('span','hub-week-day'+(d.date===today?' is-today':''));
      const bar=el('span','hub-week-bar');bar.style.height=Math.round((d.count||0)/max*100)+'%';
      col.title=`${d.count||0} ${d.count===1?'Folge':'Folgen'}`;
      col.append(el('span','hub-week-n',String(d.count||0)),bar,el('small','',new Date(d.date+'T12:00:00').toLocaleDateString('de-DE',{weekday:'short'}).slice(0,2)));
      chart.append(col);
    }
    body.append(chart,el('span','hub-window-muted',`${week.reduce((n,d)=>n+(d.count||0),0)} Folgen diese Woche`));return;
  }
  if(id==='catchup'){
    const snap=readJson('hub.catchup.v1');
    if(!snap||!Number.isFinite(snap.open)){body.append(el('span','hub-window-muted','Öffne Catch-up mit deiner Liste: was du nachholen kannst.'));return;}
    const big=el('span','hub-window-big');big.append(el('b','',String(snap.open)),el('span','',snap.open===1?'Folge offen':'Folgen offen'));
    const shows=(Array.isArray(snap.next)?snap.next:[]).filter(x=>x&&typeof x.title==='string').slice(0,4);
    body.append(big,fan(shows.map(x=>x.title),shows.map(x=>safeImg(x.cover)||coverFor(x.title))));return;
  }
  if(id==='awards'){
    let cast=0,seasonName='';
    try{for(const key of Object.keys(localStorage)){if(!key.startsWith('seasonal-awards:'))continue;const [,season,who]=JSON.parse(key.slice(16));if(person&&who!==person)continue;
      const b=JSON.parse(localStorage.getItem(key));const n=Object.entries(b||{}).filter(([k,v])=>k!=='_skipped'&&v).length;if(n>=cast){cast=n;seasonName=season;}}}catch{}
    const big=el('span','hub-window-big');
    if(cast){big.append(el('b','',String(cast)),el('span','',cast===1?'Stimme abgegeben':'Stimmen abgegeben'));body.append(big,el('span','hub-window-muted',String(seasonName)));}
    else{const tr=el('span','hub-trophy');tr.append(icon('awards'));body.append(tr,el('span','hub-window-muted','Die Awards der Season: wer gewinnt?'));}
    return;
  }
  if(id==='advent'){
    const d=new Date(),dec=d.getMonth()===11&&d.getDate()<=24;
    const door=el('span','hub-door',dec?String(d.getDate()):'1');
    body.append(door,el('span','hub-window-muted',dec?'Heutiges Türchen öffnen':'Öffnet am 1. Dezember'));return;
  }
  // Wrapped, Troddl, Spiele: a picture and a line, the tool does the rest
  // your own shows first (tonight's programme, your Catch-up), the season's only if there are none
  const own=[...(readJson('hub.today.v1')?.rows||[]),...(readJson('hub.catchup.v1')?.next||[])]
    .filter(x=>x&&typeof x.title==='string').map(x=>({t:x.title,u:coverOf(x)})).filter(x=>x.u);
  const pool=own.length?own:seasonShows().filter(x=>safeImg(x.cover)).map(x=>({t:x.english||x.romaji,u:safeImg(x.cover)}));
  const seen=new Set(),uniq=pool.filter(x=>!seen.has(x.t)&&seen.add(x.t));
  const day=Math.floor(Date.now()/86400000);
  const three=uniq.length?[0,1,2].map(i=>uniq[(day+i)%uniq.length]).filter((x,i,a)=>a.indexOf(x)===i):[];
  body.append(fan(three.map(x=>x.t),three.map(x=>x.u)),el('span','hub-window-muted',DESCS[id]||''));
}
function renderShortcuts(panel){
  panel.append(header('Meine Tools','Anpassen',null,'shortcuts'));
  const wrap=el('div','hub-windows');
  for(const id of toolOrder.filter(id=>toolSelected.has(id))){
    const t=TOOLS.find(t=>t[0]===id);if(!t)continue;
    const [win,body]=toolWindow(id,t[1],t[2]);fillWindow(id,body,win);wrap.append(win);
  }
  if(!wrap.children.length)wrap.append(el('p','hub-widget-muted','Noch keine Tools ausgewählt.'));
  panel.append(wrap);
  const btn=el('button','hub-widget-tools-edit','Tools wählen');btn.type='button';
  btn.addEventListener('click',()=>{setEditing(true);$('hubChoices').querySelector('[data-hub-id="shortcuts"]')?.scrollIntoView({block:'nearest'});});
  panel.append(btn);
}
function renderNote(panel){
  panel.classList.add('hub-sticky');
  panel.append(header('Notizzettel',null,null,'note'));
  const area=el('textarea','hub-note-area');area.rows=4;area.maxLength=2000;area.placeholder='Deine Notiz …';area.setAttribute('aria-label','Persönliche Notiz');area.value=get(NOTE_STORE)||'';
  area.addEventListener('input',()=>put(NOTE_STORE,area.value));
  panel.append(area);
  panel.append(el('p','hub-widget-foot','Nur auf diesem Gerät gespeichert.'));
}
// Pinnwand: short notes the whole group reads, stored by the votes helper (workers/season-votes, /board) with the
// group code. Posting needs who you are (AniList/MAL login or PIN, identity.js); the author and Ryo can delete.
// Notes remove themselves at their "Gilt bis" time.
const BOARD_UNTIL=[['evening','heute Abend'],['tomorrow','bis morgen'],['week','eine Woche'],['month','einen Monat']];
const board={data:null,error:'',noCode:false,loading:false,at:0,open:false,draft:'',until:'evening',sending:false,message:'',confirm:''};
async function boardRequest(path,body,person){
  const code=groupCode();
  if(!code){board.noCode=true;throw new Error('Gruppencode fehlt');}
  const res=await fetch((await votesUrl())+path,{method:body?'POST':'GET',cache:'no-store',signal:AbortSignal.timeout(12000),
    headers:{'X-Group-Code':code,...(body&&{'Content-Type':'application/json',...(person&&typeof Identity!=='undefined'?Identity.headers(person):{})})},
    ...(body&&{body:JSON.stringify({...body,person})})});
  const data=await res.json().catch(()=>({}));
  if(res.status===401&&!body){board.noCode=true;throw new Error('Gruppencode fehlt');}
  if(!res.ok)throw new Error(data.error||'gerade nicht erreichbar');
  return data;
}
const syncBoardCache=data=>{try{if(data&&Array.isArray(data.notes))localStorage.setItem('board.cache',JSON.stringify({at:Date.now(),data}));}catch{}};
function loadBoard(force){
  // at most every ten minutes, also after an error or a missing code (each redraw would ask again otherwise)
  if(board.loading||(!force&&board.at&&Date.now()-board.at<10*60000))return;
  board.loading=true;
  boardRequest('/board').then(d=>{board.data=d;board.error='';board.noCode=false;syncBoardCache(d);},e=>{board.error=e.message;})
    .finally(()=>{board.loading=false;board.at=Date.now();redrawBoard();});
}
function redrawBoard(){
  const panel=globalThis.document?.querySelector('[data-widget-id="board"]');if(!panel)return;
  const typing=document.activeElement?.classList?.contains('hub-board-input');
  panel.replaceChildren();renderBoard(panel);
  if(typing)panel.querySelector('.hub-board-input')?.focus();
}
// who would post from this browser: a connected account first, else the person chosen on this device
const boardPlayers=()=>typeof MemberMappings!=='undefined'?myPlayers():[me()].filter(Boolean);
function boardPerson(){
  const known=typeof Identity!=='undefined'?Identity.myPeople():[];
  return known[0]||boardPlayers()[0]||'';
}
const boardColor=name=>{const p=(readJson('hub.today.v1')?.people||[]).find(x=>x?.name===name);return /^#[0-9a-f]{6}$/i.test(p?.color||'')?p.color:'hsl('+hueOf(name)+' 55% 52%)';};
function boardWhen(iso){
  const t=new Date(iso),now=new Date();if(!Number.isFinite(t.getTime()))return '';
  const day=d=>d.toLocaleDateString('sv-SE',{timeZone:'Europe/Berlin'}),diff=Math.round((Date.parse(day(now))-Date.parse(day(t)))/86400000);
  if(diff===0)return 'heute '+t.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'});
  if(diff===1)return 'gestern';
  if(diff<7)return t.toLocaleDateString('de-DE',{weekday:'short',timeZone:'Europe/Berlin'});
  return t.toLocaleDateString('de-DE',{day:'numeric',month:'numeric',timeZone:'Europe/Berlin'});
}
function boardUntilLabel(iso){
  const t=new Date(iso),now=new Date();if(!Number.isFinite(t.getTime()))return '';
  const day=d=>d.toLocaleDateString('sv-SE',{timeZone:'Europe/Berlin'}),diff=Math.round((Date.parse(day(t))-Date.parse(day(now)))/86400000);
  if(diff<=0)return 'heute Abend';
  if(diff===1)return 'bis morgen';
  if(diff<7)return 'bis '+t.toLocaleDateString('de-DE',{weekday:'short',timeZone:'Europe/Berlin'});
  return 'bis '+t.toLocaleDateString('de-DE',{day:'numeric',month:'numeric',timeZone:'Europe/Berlin'});
}
function renderBoard(panel){
  const head=header('Pinnwand',null,null,'board');
  const person=boardPerson();
  const add=el('button','pill hub-board-new',board.open?'Schließen':'+ Notiz');add.type='button';
  add.setAttribute('aria-expanded',String(board.open));
  add.addEventListener('click',()=>{board.open=!board.open;board.message='';redrawBoard();if(board.open)document.querySelector('.hub-board-input')?.focus();});
  head.append(add);panel.append(head);
  loadBoard(false);
  if(board.noCode){const p=el('p','hub-widget-muted','Der Gruppencode fehlt auf diesem Gerät. ');const a=el('a','','Season Preview öffnen und ihn dort einmal eingeben');a.href='season-preview.html';p.append(a,'.');panel.append(p);add.hidden=true;return;}
  if(board.open)panel.append(boardComposer(person));
  if(!board.data){
    if(board.error)panel.append(el('p','hub-widget-muted','Die Pinnwand ist '+board.error+'.'));
    else placeholder(panel,120);
    return;
  }
  const notes=board.data.notes||[],owner=board.data.owner||'';
  if(!notes.length)panel.append(el('p','hub-widget-muted','Noch nichts angeheftet. Spät dran, Spieleabend, eine Erinnerung: hier sehen es alle.'));
  const list=el('ul','hub-board-list');
  for(const n of notes){
    const li=el('li','hub-board-note');
    const avatar=withPicture(el('span','hub-avatar',String(n.person||'?').charAt(0).toUpperCase()),n.person);avatar.style.setProperty('--p',boardColor(n.person));avatar.setAttribute('aria-hidden','true');
    const meta=el('span','hub-board-meta');
    const who=el('a','hub-who',n.person);who.href='profil.html?p='+encodeURIComponent(n.person);const author=el('b','');author.append(who);meta.append(author,el('span','',boardWhen(n.at)),el('span','hub-board-until',boardUntilLabel(n.until)));
    const players=boardPlayers();
    if(person&&(n.person===person||players.includes(n.person)||person===owner)){
      const del=el('button','hub-board-del',board.confirm===n.id?'Wirklich löschen?':'Löschen');del.type='button';
      del.addEventListener('click',()=>{
        if(board.confirm!==n.id){board.confirm=n.id;redrawBoard();return;}
        board.confirm='';del.disabled=true;
        const as=n.person===person||!players.includes(n.person)?person:n.person;
        boardRequest('/board/delete',{id:n.id},as).then(()=>{board.data={...board.data,notes:board.data.notes.filter(x=>x.id!==n.id)};board.message='';syncBoardCache(board.data);},
          e=>{board.message='Nicht gelöscht: '+e.message;}).finally(redrawBoard);
      });
      meta.append(del);
    }
    li.append(avatar,meta,el('p','hub-board-text',n.text));
    list.append(li);
  }
  if(notes.length)panel.append(list);
  if(board.message&&!board.open)panel.append(el('p','hub-board-status',board.message));
  panel.append(el('p','hub-widget-foot','Für alle mit eurem Gruppencode sichtbar · Notizen verschwinden nach „Gilt bis“ von selbst.'));
}
function boardComposer(person){
  const box=el('form','hub-board-compose');
  if(!person){box.append(el('p','hub-widget-muted','Wähle zuerst auf der Hauptseite (Konto oder Solo), wer du bist.'));return box;}
  const area=el('textarea','hub-board-input');area.maxLength=280;area.rows=3;area.placeholder='Was sollen alle wissen?';area.value=board.draft;
  area.setAttribute('aria-label','Notiz für die Gruppe');
  // characters left: only once it gets close
  const left=()=>{const n=280-[...board.draft].length;count.textContent=n<=40?n+' Zeichen übrig':'';};
  area.addEventListener('input',()=>{board.draft=area.value;left();});
  const count=el('span','hub-board-count');left();
  const row=el('div','hub-board-row');
  const label=el('label','','Gilt bis ');const select=el('select');
  for(const [v,t] of BOARD_UNTIL){const o=el('option','',t);o.value=v;select.append(o);}
  select.value=board.until;select.addEventListener('change',()=>{board.until=select.value;});label.append(select);
  const who=el('span','hub-board-as','als ');who.append(el('b','',person));
  const send=el('button','pill primary',board.sending?'Wird angeheftet …':'Anheften');send.type='submit';
  const canAct=typeof Identity!=='undefined'&&Identity.canAct(person);
  send.disabled=board.sending||!canAct;
  row.append(label,who,count,el('span','hub-board-spacer'),send);
  box.append(area,row);
  if(!canAct&&typeof Identity!=='undefined'){const idBox=el('div','hub-board-identity');Identity.draw(idBox,person,redrawBoard);box.append(idBox);}
  if(board.message)box.append(el('p','hub-board-status',board.message));
  box.addEventListener('submit',e=>{
    e.preventDefault();
    const text=board.draft.trim();if(!text){area.focus();return;}
    board.sending=true;board.message='';redrawBoard();
    boardRequest('/board',{text,until:board.until},person).then(d=>{
      board.data={...(board.data||{notes:[]}),notes:[d.note,...(board.data?.notes||[])]};
      syncBoardCache(board.data);
      board.draft='';board.open=false;board.message='';
    },e=>{board.message='Nicht angeheftet: '+e.message;}).finally(()=>{board.sending=false;redrawBoard();});
  });
  return box;
}
// Season Club and Börse: the group's shared data from the votes helper, read only, with the group code this device
// already uses for the Season Preview. Nothing is saved from the Hub; the links lead to the real pages.
let votesBase=null;
const votesUrl=()=>votesBase||(votesBase=fetch('config.json',{cache:'no-cache'}).then(r=>r.ok?r.json():{}).catch(()=>({}))
  .then(c=>String(/^https:\/\//.test(c?.previewVotesUrl||'')?c.previewVotesUrl:'https://anime-season-preview-votes.shigeruhagano.workers.dev').replace(/\/$/,'')));
const groupCode=()=>{try{return sessionStorage.getItem('previewGroupCode')||localStorage.getItem('previewGroupCode')||'';}catch{return '';}};
const groupCache=new Map();
function groupData(key,path){
  const known=groupCache.get(key);
  if(known&&(known.loading||Date.now()-known.at<15*60000))return known;
  const entry={loading:true,data:known?.data||null,error:'',noCode:false,at:Date.now()};groupCache.set(key,entry);
  (async()=>{
    const code=groupCode();
    if(!code){entry.noCode=true;return null;}
    const res=await fetch((await votesUrl())+path,{headers:{'X-Group-Code':code},cache:'no-store',signal:AbortSignal.timeout(12000)});
    const body=await res.json().catch(()=>({}));
    if(res.status===401){entry.noCode=true;return null;}
    if(!res.ok)throw new Error(body.error||'gerade nicht erreichbar');
    return body;
  })().then(d=>{if(d)entry.data=d;},e=>{entry.error=e.message;}).finally(()=>{entry.loading=false;entry.at=Date.now();refreshDataWidgets();});
  return entry;
}
const SEASON_KEYS=['winter','spring','summer','fall'],SEASON_DE={winter:'Winter',spring:'Frühling',summer:'Sommer',fall:'Herbst'};
const seasonStartOf=key=>{const [s,y]=key.split('-');return Date.UTC(Number(y),SEASON_KEYS.indexOf(s)*3,1);};
const seasonLabel=key=>{const [s,y]=key.split('-');return SEASON_DE[s]+' '+y;};
const clubIdOf=x=>Number(String(x?.cover||'').match(/\/cover\/(?:small|medium|large)\/bx?(\d+)-/)?.[1])||0;
// in a shared column (MaRyo) the people play on their own
const myPlayers=()=>MemberMappings.individualParticipants(me());
function groupMessage(panel,entry,what,href){
  if(entry.noCode){const p=el('p','hub-widget-muted','Der Gruppencode fehlt auf diesem Gerät. ');const a=el('a','',what+' öffnen und ihn dort einmal eingeben');a.href=href;p.append(a,'.');panel.append(p);return true;}
  if(!entry.data&&entry.error){panel.append(el('p','hub-widget-muted',what+' ist '+entry.error+'.'));return true;}
  if(!entry.data){placeholder(panel,150);return true;}
  return false;
}
function renderClub(panel){
  panel.append(header('Season Club','Zum Club →','season-club.html','club'));
  if(!seasonData){placeholder(panel,150);return;}
  const now=Date.now(),keys=Object.keys(seasonData.seasons||{}).filter(k=>/^(winter|spring|summer|fall)-\d{4}$/.test(k)&&seasonData.seasons[k]?.length).sort((a,b)=>seasonStartOf(a)-seasonStartOf(b));
  const key=keys.find(k=>seasonStartOf(k)>now)||keys.at(-1);
  if(!key){panel.append(el('p','hub-widget-muted','Für die nächste Season gibt es noch keine Anime-Liste.'));return;}
  const name=seasonLabel(key),q='&season='+encodeURIComponent(name);
  const draft=groupData('draft:'+name,'/club?kind=draft'+q),jar=groupData('jar:'+name,'/club?kind=jar'+q);
  if(groupMessage(panel,draft,'Der Season Club','season-club.html'))return;
  // the weekly snake draft: a round is drawn every Tuesday at midnight (Berlin), so the last day to pick is Monday
  const d=draft.data,day=(ms,o)=>new Date(ms).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',...o});
  const locked=!!d.locked||now>=seasonStartOf(key);
  const state=!d.locks?.length?'Draft startet bald':now<d.opens?'Draft öffnet am '+day(d.opens,{day:'numeric',month:'short'})
    :d.open?'Runde '+d.round+' von '+d.locks.length+' · Picks bis '+day(d.locks[d.round-1]-1,{weekday:'short',day:'numeric',month:'short'}):'Draft geschlossen';
  panel.append(el('span','hub-discovery-kicker',name+' · '+state));
  const teams=d.teams||{},joined=d.joined||[],players=myPlayers(),me=players.find(p=>teams[p]?.length)||players.find(p=>joined.includes(p))||players[0];
  const byId=new Map((seasonData.seasons[key]||[]).map(x=>[clubIdOf(x),x]));
  const team=(me&&teams[me])||[];
  if(team.length){
    const strip=el('ul','hub-strip hub-club-team');
    for(const id of team){const x=byId.get(id),t=x?.english||x?.romaji||'Anime';const li=el('li','hub-strip-item');li.append(poster(t,sized(safeImg(x?.cover),'medium')),el('span','hub-strip-title',t));strip.append(li);}
    panel.append(el('p','hub-club-label',(me||'Dein')+(me?'s':'')+' Team'),strip);
  }else{
    const cta=el('a','hub-vote-cta');cta.href='season-club.html';
    const listed=me&&joined.includes(me);
    cta.append(el('span','',locked?'Kein Team für '+name+' gedraftet':listed?'Deine Liste steht · Auslosung am Dienstag':(me?me+' hat':'Du hast')+' noch keine Draft-Liste'),el('b','',locked?'Zum Club →':listed?'Liste ansehen →':'Liste anlegen →'));
    panel.append(cta);
  }
  const sealed=jar.data?.submitted||[];
  const line=el('p','hub-club-line');
  line.append(el('span','',me&&sealed.includes(me)?'🔮 Vorhersagen versiegelt':jar.data?'🔮 Vorhersagen noch offen':'🔮 …'));
  line.append(el('small','',joined.length+' im Draft · '+sealed.length+' versiegelt'));
  panel.append(line);
}
function renderBoerse(panel){
  panel.append(header('Börse','Zur Börse →','boerse.html','boerse'));
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'numeric'}).formatToParts(new Date());
  const year=Number(parts.find(p=>p.type==='year').value),month=Number(parts.find(p=>p.type==='month').value);
  const name=seasonLabel(SEASON_KEYS[Math.floor((month-1)/3)]+'-'+year);
  const entry=groupData('stocks:'+name,'/stocks?season='+encodeURIComponent(name));
  if(groupMessage(panel,entry,'Die Börse','boerse.html'))return;
  const ranking=Array.isArray(entry.data.ranking)?entry.data.ranking:[],cash=Number(entry.data.cash)||1000;
  const taler=n=>(Math.round(n*100)/100).toLocaleString('de-DE',{maximumFractionDigits:0});
  const players=myPlayers(),mine=ranking.findIndex(r=>players.includes(r.person));
  panel.append(el('span','hub-discovery-kicker',name));
  if(mine>=0){
    // the ranking goes by trading profit (Taler from games don't count)
    const r=ranking[mine],profit=r.profit??r.value-cash,change=profit/cash*100;
    const big=el('p','hub-pulse-total','Platz '+(mine+1));big.append(el('span','',`von ${ranking.length} · ${r.person}`));panel.append(big);
    const value=el('p','hub-boerse-value',(profit<0?'−':'+')+taler(Math.abs(profit))+' Taler Handelsgewinn ');
    value.append(el('b',change>0?'up':change<0?'down':'',(change>0?'+':'')+change.toLocaleString('de-DE',{maximumFractionDigits:1})+' %'));
    panel.append(value);
  }else panel.append(el('p','hub-widget-muted',ranking.length?'Du hast in dieser Season noch nicht gehandelt.':'In dieser Season hat noch niemand gehandelt.'));
  if(ranking.length){
    const top=el('ol','hub-boerse-top');
    for(const [i,r] of ranking.slice(0,3).entries()){const li=el('li',players.includes(r.person)?'is-me':'');const p=r.profit??r.value-cash;const who=el('a','hub-who',r.person);who.href='profil.html?p='+encodeURIComponent(r.person);const name=el('span','',(i+1)+'. ');name.append(who);li.append(name,el('b','',(p<0?'−':'+')+taler(Math.abs(p))));top.append(li);}
    panel.append(top);
  }
}
let adventCore=null,adventLoading=false;
function renderAdvent(panel){
  panel.append(header('Adventskalender','Zum Kalender →','advent.html','advent'));
  if(!adventCore){
    if(!adventLoading){adventLoading=true;import('./advent-core.mjs').then(m=>{adventCore=m;refreshDataWidgets();},()=>{adventLoading=false;});}
    placeholder(panel,120);return;
  }
  const {calendarState,readOpened,CALENDAR_YEAR}=adventCore,state=calendarState();
  let opened=new Set(),answered=new Set();
  try{opened=readOpened(localStorage);answered=new Set(JSON.parse(localStorage.getItem('advent-answered:'+CALENDAR_YEAR)||'[]'));}catch{}
  if(!state.available){panel.append(el('p','hub-widget-muted','Das erste Türchen öffnet am 1. Dezember.'));}
  else{
    const n=state.today;
    if(n){
      const door=el('a','hub-advent-door');door.href='advent.html';
      door.append(el('span','hub-advent-number',String(n).padStart(2,'0')),el('span','',answered.has(n)?'✓ Heute beantwortet':opened.has(n)?'Heute geöffnet':'Türchen öffnen →'));
      if(!opened.has(n))door.classList.add('is-new');
      panel.append(door);
    }else panel.append(el('p','hub-widget-muted','Alle 24 Türchen sind offen.'));
  }
}
// Refresh data without tearing down the widget editor or the note textarea.
function refreshDataWidgets(){
  for(const id of ['today','availability','catchup','season','spotlight','games','weekpulse','roulette','hotseat','timemachine','onthisday','club','boerse','advent']){
    const panel=document.querySelector('[data-widget-id="'+id+'"]');
    if(!panel)continue;
    panel.replaceChildren();
    if(id==='today')renderToday(panel);
    if(id==='availability')renderAvailability(panel);
    if(id==='catchup')renderCatchup(panel);
    if(id==='season')renderSeason(panel);
    if(id==='spotlight')renderSpotlight(panel);
    if(id==='games')renderGames(panel);
    if(id==='weekpulse')renderWeekPulse(panel);
    if(id==='roulette')renderRoulette(panel);
    if(id==='hotseat')renderHotSeat(panel);
    if(id==='timemachine')renderTimeMachine(panel);
    if(id==='onthisday')renderOnThisDay(panel);
    if(id==='club')renderClub(panel);
    if(id==='boerse')renderBoerse(panel);
    if(id==='advent')renderAdvent(panel);
  }
}
function setEditing(value){
  $('hubEditor').hidden=!value;$('hubEditBar').hidden=!value;
  $('hubCustomize').setAttribute('aria-expanded',String(value));
  $('hubCustomize').textContent=value?'Fertig':'Widgets anpassen';
  $('hubWidgets').classList.toggle('is-editing',value);
  render();
}
// "Weitere Widgets" (below the Hub while arranging): every hidden widget as a card to add. Arranging, sizing and
// hiding happen on the widgets themselves (arrangeControls), so nothing has to be scrolled past first.
function renderEditor(){
  const target=$('hubChoices');target.replaceChildren();
  const hidden=widgets.filter(w=>!w.visible&&!(location.hash==='#board'&&w.id==='board'));
  if(!hidden.length){target.append(el('p','hub-widget-muted','Alle Widgets sind schon auf deinem Hub.'));return;}
  for(const w of hidden){
    const card=el('div','hub-tray-card');card.dataset.hubId=w.id;
    const text=el('div','hub-tray-text');text.append(el('b','',w.title),el('span','',w.desc||''));
    const add=el('button','pill hub-tray-add','+ Hinzufügen');add.type='button';add.setAttribute('aria-label',w.title+' hinzufügen');
    add.addEventListener('click',()=>{
      // to the end of the shown widgets
      w.visible=true;widgets=[...widgets.filter(x=>x.visible&&x!==w),w,...widgets.filter(x=>!x.visible)];save();render();
      const panel=document.querySelector(`[data-widget-id="${w.id}"]`);
      panel?.scrollIntoView?.({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      panel?.classList.add('is-new');setTimeout(()=>panel?.classList.remove('is-new'),1600);
      panel?.querySelector('.hub-edit-grip')?.focus({preventScroll:true});
    });
    card.append(text,add);target.append(card);
  }
}
// Arranging: a bar with a handle to drag the widget anywhere (others make room live), an edge to pull for
// its size (snaps to Klein/Mittel/Groß/Voll), and -/+ and arrow keys for the same without a mouse.
const animateShift=(canvas,move)=>{
  const before=new Map([...canvas.children].map(n=>[n,n.getBoundingClientRect()]));
  move();packWidgets();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  for(const [n,r] of before){const now=n.getBoundingClientRect();const dx=r.left-now.left,dy=r.top-now.top;
    if((dx||dy)&&!n.classList.contains('is-dragging'))n.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{duration:180,easing:'ease-out'});}
};
function saveOrderFromDom(){
  const order=[...$('hubWidgets').children].map(n=>n.dataset.widgetId);
  const shown=order.map(id=>widgets.find(w=>w.id===id)).filter(Boolean);
  widgets=[...shown,...widgets.filter(w=>!order.includes(w.id))];save();
}
// Width: a widget and its right-hand neighbour in the row share their width, so pulling the edge between them (or
// − / +) moves the divider: one gets wider, the other narrower, and no gap opens. The last widget of a row
// changes alone; units it frees go to a following widget that fits, or back to it.
const widgetOf=id=>widgets.find(x=>x.id===id);
const panelOf=id=>document.querySelector(`[data-widget-id="${id}"]`);
function widthPlan(panel){
  // the column's top widget and its neighbour, with the widths shown now (in units of 24)
  const head=panelOf(panel.dataset.head||panel.dataset.widgetId)||panel,next=head.dataset.next?panelOf(head.dataset.next):null;
  const units=p=>Number(p.dataset.shown)||Math.round(widgetOf(p.dataset.widgetId).size*2);
  return {head,hw:widgetOf(head.dataset.widgetId),next,nw:next&&widgetOf(next.dataset.widgetId),
    total:units(head)+(next?units(next):0),own:units(head)};
}
function applyWidth(plan,units,commit){
  const min=w=>(MIN_SIZE[w.id]||4)*2;
  const x=Math.max(min(plan.hw),Math.min(plan.next?plan.total-min(plan.nw):24,Math.round(units)));
  plan.head.style.setProperty('--span',x/2);
  if(plan.next)plan.next.style.setProperty('--span',(plan.total-x)/2);
  packWidgets();
  if(commit){
    const changed=plan.hw.size!==x/2||(plan.next&&plan.nw.size!==(plan.total-x)/2);
    plan.hw.size=x/2;if(plan.next)plan.nw.size=(plan.total-x)/2;
    if(changed){save();render();}
  }
  return x;
}
function arrangeControls(panel,w){
  panel.classList.add('is-arranging');panel.dataset.sizeName=sizeName(w.size);
  const bar=el('div','hub-edit-bar');
  const grip=el('button','hub-edit-grip','⠿');grip.type='button';
  grip.setAttribute('aria-label',w.title+' verschieben (ziehen oder Pfeiltasten)');grip.title='Ziehen zum Verschieben · Pfeiltasten';
  const name=el('b','',w.title);
  const smaller=el('button','hub-edit-step','−');smaller.type='button';smaller.setAttribute('aria-label',w.title+' kleiner');
  const label=el('span','hub-edit-size',sizeName(w.size));
  const bigger=el('button','hub-edit-step','+');bigger.type='button';bigger.setAttribute('aria-label',w.title+' größer');
  const stepSize=dir=>{const plan=widthPlan(panel);applyWidth(plan,plan.own+dir,true);};
  smaller.addEventListener('click',()=>stepSize(-1));bigger.addEventListener('click',()=>stepSize(1));
  const hide=el('button','hub-edit-step hub-edit-hide','×');hide.type='button';hide.setAttribute('aria-label',w.title+' ausblenden');hide.title='Ausblenden (unten unter „Weitere Widgets“ wieder hinzufügen)';
  hide.addEventListener('click',()=>{w.visible=false;save();render();});
  bar.append(grip,name,smaller,label,bigger,hide);
  const edge=el('span','hub-resize');edge.setAttribute('aria-hidden','true');edge.title='Ziehen für die Breite';
  // height: pull the bottom edge (steps of 10px); double-click or Entf gives it back its own height
  const foot=el('button','hub-resize-h');foot.type='button';
  const heightLabel=()=>w.height?w.height+' px':'Automatisch';
  foot.setAttribute('aria-label',w.title+' Höhe: '+heightLabel()+' (Pfeiltasten hoch/runter, Entf für automatisch)');foot.title='Ziehen für die Höhe · Doppelklick: automatisch';
  panel.append(bar,edge,foot);
  // the row takes this height: other heights set in the same row are cleared, so it can also get shorter
  const setHeight=(h,commit)=>{
    const next=h==null?null:Math.max(HEIGHT_MIN,Math.min(HEIGHT_MAX,Math.round(h/10)*10));
    const mates=next?[...$('hubWidgets').children].filter(p=>p!==panel&&p.dataset.row===panel.dataset.row&&p.dataset.height):[];
    for(const p of mates)p.dataset.height='';
    panel.dataset.sizeName=(next?next+' px':'Höhe automatisch');
    panel.dataset.height=next||'';packWidgets();
    if(commit){
      for(const p of mates){const m=widgetOf(p.dataset.widgetId);if(m)m.height=null;}
      if(w.height!==next||mates.length){w.height=next;save();render();document.querySelector(`[data-widget-id="${w.id}"] .hub-resize-h`)?.focus();}
    }
  };
  foot.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;e.preventDefault();foot.setPointerCapture(e.pointerId);
    const top=panel.getBoundingClientRect().top;let h=w.height;
    panel.classList.add('is-resizing');document.body.classList.add('hub-arranging');
    const move=ev=>{h=ev.clientY-top;setHeight(h,false);};
    const up=()=>{foot.removeEventListener('pointermove',move);foot.removeEventListener('pointerup',up);foot.removeEventListener('pointercancel',up);
      panel.classList.remove('is-resizing');document.body.classList.remove('hub-arranging');setHeight(h,true);};
    foot.addEventListener('pointermove',move);foot.addEventListener('pointerup',up);foot.addEventListener('pointercancel',up);
  });
  foot.addEventListener('dblclick',()=>setHeight(null,true));
  foot.addEventListener('keydown',e=>{
    if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();setHeight(null,true);return;}
    const dir={ArrowUp:-1,ArrowDown:1}[e.key];if(!dir)return;e.preventDefault();
    setHeight((w.height||panel.getBoundingClientRect().height)+dir*20,true);
  });
  const canvas=$('hubWidgets');
  // move: drag the handle; the widget under the pointer decides before or after
  grip.addEventListener('pointerdown',e=>{
    // listen on the page: moving the widget in the page would end a capture on the handle
    if(e.button!==0)return;e.preventDefault();
    panel.classList.add('is-dragging');document.body.classList.add('hub-arranging');
    const move=ev=>{
      const target=document.elementsFromPoint(ev.clientX,ev.clientY).map(n=>n.closest?.('.hub-widget')).find(n=>n&&n!==panel&&n.parentNode===canvas);
      if(!target)return;
      const r=target.getBoundingClientRect();
      const sameRow=ev.clientY>r.top&&ev.clientY<r.bottom&&Math.abs(r.top-panel.getBoundingClientRect().top)<40;
      const after=sameRow?ev.clientX>r.left+r.width/2:ev.clientY>r.top+r.height/2;
      const ref=after?target.nextSibling:target;
      if(ref===panel||(after?target.nextSibling===panel:target.previousSibling===panel))return;
      animateShift(canvas,()=>canvas.insertBefore(panel,ref));
    };
    const up=()=>{document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',up);document.removeEventListener('pointercancel',up);
      panel.classList.remove('is-dragging');document.body.classList.remove('hub-arranging');saveOrderFromDom();render();};
    document.addEventListener('pointermove',move);document.addEventListener('pointerup',up);document.addEventListener('pointercancel',up);
  });
  grip.addEventListener('keydown',e=>{
    const dir={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key];if(!dir)return;e.preventDefault();
    const sib=dir<0?panel.previousElementSibling:panel.nextElementSibling;if(!sib)return;
    animateShift(canvas,()=>canvas.insertBefore(panel,dir<0?sib:sib.nextSibling));saveOrderFromDom();render();
    document.querySelector(`[data-widget-id="${w.id}"] .hub-edit-grip`)?.focus();
  });
  // width: pull the right edge; it moves the divider to the neighbour (half-column steps)
  edge.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;e.preventDefault();edge.setPointerCapture(e.pointerId);
    const plan=widthPlan(panel),left=plan.head.getBoundingClientRect().left,unit=(canvas.getBoundingClientRect().width+GAP)/24;
    panel.classList.add('is-resizing');document.body.classList.add('hub-arranging');
    let units=plan.own;
    const move=ev=>{units=applyWidth(plan,(ev.clientX-left+GAP)/unit,false);panel.dataset.sizeName=sizeName(units/2);};
    const up=()=>{edge.removeEventListener('pointermove',move);edge.removeEventListener('pointerup',up);edge.removeEventListener('pointercancel',up);
      panel.classList.remove('is-resizing');document.body.classList.remove('hub-arranging');applyWidth(plan,units,true);};
    edge.addEventListener('pointermove',move);edge.addEventListener('pointerup',up);edge.addEventListener('pointercancel',up);
  });
}
// Packing (desktop): the Hub places every widget itself, in the set order, in rows on a 12-column grid at its own
// width and height (its content, or the height pulled at its bottom edge); see packLayout. No gaps are left:
// widgets only ever grow to close them, and a set height smaller than the content scrolls inside.
// Phones: one column, every widget as tall as its content.
const GAP=14;
// re-pack when the page width or a widget's content changes size (images, data arriving), not the panels we size
const packObserver=typeof ResizeObserver==='function'?new ResizeObserver(()=>schedulePack()):null;
const contentObserver=typeof MutationObserver==='function'?new MutationObserver(()=>{watchContent();schedulePack();}):null;
function watchContent(){
  const canvas=$('hubWidgets');if(!canvas||!packObserver)return;
  packObserver.disconnect();packObserver.observe(canvas);
  for(const p of canvas.children)for(const c of p.children)packObserver.observe(c);
}
let packFrame=0,packing=false;
function schedulePack(){if(packFrame||packing)return;packFrame=requestAnimationFrame(()=>{packFrame=0;packWidgets();});}
function packLayout(items,cols=24){
  // items: [{span,h,fixed}] in order → {out:[{x,y,span,h,row,head}],bottom}; x and span in grid units (24 per
  // row), y and h in px. Rows: widgets fill a row side by side. The row is as tall as the height set on one of its
  // widgets (the largest, if several), or else as its tallest content. A following widget that fits under a shorter
  // one (as wide or narrower, low enough) slots in there at that column's width. Every column then reaches the
  // row's bottom, and units left over go to the row's last widget. `head` is the widget at the top of the column.
  const out=Array(items.length);let i=0,y=0,rowNo=0;
  while(i<items.length){
    const row=[];let used=0;
    while(i<items.length&&(used+Math.min(cols,items[i].span)<=cols||!row.length)){const span=Math.min(cols,items[i].span);row.push({i,x:used,span,stack:[i]});used+=span;i++;}
    const set=row.filter(r=>items[r.i].fixed).map(r=>items[r.i].h);
    const height=set.length?Math.max(...set):Math.max(...row.map(r=>items[r.i].h));
    const filled=r=>r.stack.reduce((sum,k)=>sum+items[k].h,0)+(r.stack.length-1)*GAP;
    for(;i<items.length;i++){
      const slot=row.find(r=>items[i].span<=r.span&&filled(r)+GAP+items[i].h<=height+0.5);
      if(!slot)break;
      slot.stack.push(i);
    }
    if(used<cols){const last=row[row.length-1];last.span+=cols-used;}
    for(const r of row){
      let top=y;
      r.stack.forEach((k,n)=>{
        const lastOne=n===r.stack.length-1,h=lastOne?y+height-top:items[k].h;
        out[k]={x:r.x,y:top,span:r.span,h,row:rowNo,head:r.i};top+=h+GAP;
      });
    }
    y+=height+GAP;rowNo++;
  }
  return {out,bottom:Math.max(0,y-GAP)};
}
// A widget made shorter than its content first shows it more compactly ("compact", then "text": smaller pictures,
// then lines without pictures, see hub.css), like the Plan's Kompakt / Nur Text. If even that is too tall, it scales
// down (getting relatively more width, so more fits side by side) to 85 %; only below that it scrolls. The
// arranging bar and handles stay as they are.
const FIT_MIN=0.85;
const contentOf=p=>[...p.children].filter(c=>!c.matches('.hub-edit-bar, .hub-resize, .hub-resize-h'));
const DENSITIES=['compact','text'];
function fitContent(p,natural,h){
  const parts=contentOf(p);
  delete p.dataset.density;
  if(natural<=h+1){for(const c of parts)c.style.zoom='';p.classList.remove('is-scrolling','is-scaled');return;}
  // first a more compact way to show the same (like the Plan's Kompakt / Nur Text), measured at this width
  const height=p.style.height;p.style.height='auto';
  for(const d of DENSITIES){p.dataset.density=d;natural=p.offsetHeight;if(natural<=h+1)break;}
  p.style.height=height;
  if(natural<=h+1){for(const c of parts)c.style.zoom='';p.classList.remove('is-scrolling','is-scaled');return;}
  const cs=getComputedStyle(p),chrome=['paddingTop','paddingBottom','borderTopWidth','borderBottomWidth'].reduce((n,k)=>n+(parseFloat(cs[k])||0),0);
  const z=Math.max(FIT_MIN,Math.min(1,(h-chrome)/Math.max(1,natural-chrome)));
  for(const c of parts)c.style.zoom=String(Math.floor(z*1000)/1000);
  p.classList.toggle('is-scaled',z<1);
  p.classList.toggle('is-scrolling',p.scrollHeight>p.clientHeight+1);
}
function packWidgets(){
  const canvas=$('hubWidgets');if(!canvas||packing)return;
  packing=true;
  try{
    const panels=[...canvas.children].filter(n=>n.classList?.contains('hub-widget'));
    const desktop=getComputedStyle(canvas).gridTemplateColumns.split(' ').filter(Boolean).length>1;
    canvas.classList.toggle('is-packed',desktop);
    if(!desktop){
      for(const p of panels){p.style.left=p.style.top=p.style.width=p.style.height='';p.classList.remove('is-scrolling');}
      canvas.style.height='';return;
    }
    // 24 units across; a widget's --span is in twelfths (halves allowed)
    const width=canvas.clientWidth,unit=(width-GAP*23)/24,px=units=>units*unit+(units-1)*GAP;
    const items=panels.map(p=>{
      const span=Math.round((Number(p.style.getPropertyValue('--span'))||6)*2),set=Number(p.dataset.height)||0;
      p.style.width=px(span)+'px';p.style.height='auto';
      for(const c of contentOf(p))c.style.zoom='';
      delete p.dataset.density;
      const natural=p.offsetHeight;
      return {p,span,natural,h:set||natural,fixed:!!set};
    });
    const {out,bottom}=packLayout(items);
    out.forEach((o,i)=>{
      const p=items[i].p;
      p.style.left=(o.x*(unit+GAP))+'px';p.style.top=o.y+'px';p.style.width=px(o.span)+'px';p.style.height=o.h+'px';
      fitContent(p,items[i].natural,o.h);
      // for arranging: the row, the widget at the top of this column, its neighbour to the right, the width shown
      const heads=out.map((q,k)=>({q,k})).filter(({q,k})=>q.row===o.row&&q.head===k).sort((a,b)=>a.q.x-b.q.x);
      const at=heads.findIndex(({k})=>k===o.head);
      p.dataset.row=o.row;p.dataset.head=items[o.head].p.dataset.widgetId;p.dataset.next=heads[at+1]?items[heads[at+1].k].p.dataset.widgetId:'';
      p.dataset.shown=o.span;
      const label=p.querySelector('.hub-edit-size');if(label)label.textContent=sizeName(o.span/2);
    });
    canvas.style.height=bottom+'px';
  }finally{packing=false;}
}
function render(){
  const canvas=$('hubWidgets'),editing=!$('hubEditor').hidden;
  // Rebuilding the editor after a checkbox/size/order change must not strand
  // keyboard users on the page body. Restore the corresponding editor control.
  const active=document.activeElement;
  const focusRow=editing ? active?.closest?.('[data-hub-id]') : null;
  const focusId=focusRow?.dataset.hubId;
  const focusIndex=focusRow ? [...focusRow.querySelectorAll('input, select, button')].indexOf(active) : -1;
  // the same for the controls on a widget's own bar (−, +, ×, height handle)
  const barControls=p=>[...p.querySelectorAll('.hub-edit-bar button, .hub-resize-h')];
  const barPanel=editing&&active?.closest?.('.hub-edit-bar, .hub-resize-h')?active.closest('[data-widget-id]'):null;
  const barId=barPanel?.dataset.widgetId,barIndex=barPanel?barControls(barPanel).indexOf(active):-1;
  const barNext=barPanel?.nextElementSibling?.dataset.widgetId||barPanel?.previousElementSibling?.dataset.widgetId;
  canvas.replaceChildren();
  for(const w of widgets.filter(w=>w.visible||(location.hash==='#board'&&w.id==='board'))){
    const panel=el('section','hub-widget hub-widget-'+w.id+(w.size===12?' hub-widget-wide':''));
    panel.style.setProperty('--span',w.size);
    panel.dataset.widgetId=w.id;panel.dataset.height=w.height||'';
    if(w.id==='today')renderToday(panel);
    if(w.id==='availability')renderAvailability(panel);
    if(w.id==='catchup')renderCatchup(panel);
    if(w.id==='season')renderSeason(panel);
    if(w.id==='spotlight')renderSpotlight(panel);
    if(w.id==='games')renderGames(panel);
    if(w.id==='weekpulse')renderWeekPulse(panel);
    if(w.id==='roulette')renderRoulette(panel);
    if(w.id==='hotseat')renderHotSeat(panel);
    if(w.id==='timemachine')renderTimeMachine(panel);
    if(w.id==='onthisday')renderOnThisDay(panel);
    if(w.id==='club')renderClub(panel);
    if(w.id==='boerse')renderBoerse(panel);
    if(w.id==='advent')renderAdvent(panel);
    if(w.id==='note')renderNote(panel);
    if(w.id==='board')renderBoard(panel);
    if(editing)arrangeControls(panel,w);
    canvas.append(panel);
  }
  $('hubEmpty').hidden=canvas.children.length>0;
  showOwnPicture();
  watchContent();if(contentObserver){contentObserver.disconnect();contentObserver.observe(canvas,{childList:true,subtree:true});}
  packWidgets();
  if(editing){
    renderEditor();
    if(focusId&&focusIndex>=0){
      const row=[...$('hubChoices').querySelectorAll('[data-hub-id]')].find(node=>node.dataset.hubId===focusId);
      row?.querySelectorAll('input, select, button')[focusIndex]?.focus({preventScroll:true});
    }
    if(barId){
      const panel=document.querySelector(`[data-widget-id="${barId}"]`);
      // hidden with ×: on to the neighbouring widget's handle
      if(panel)barControls(panel)[barIndex]?.focus({preventScroll:true});
      else document.querySelector(`[data-widget-id="${barNext}"] .hub-edit-grip`)?.focus({preventScroll:true});
    }
  }
}
(()=>{
  const now=new Date();
  // the watch day runs until 06:00 Berlin, like the Plan
  const day=new Date(now.getTime()-6*3600000);
  $('hubDate').textContent=day.toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',weekday:'long',day:'numeric',month:'long'});
  const [y,m,d]=day.toLocaleDateString('en-CA',{timeZone:'Europe/Berlin'}).split('-').map(Number);
  const t=new Date(Date.UTC(y,m-1,d));t.setUTCDate(t.getUTCDate()+4-(t.getUTCDay()||7));
  const week=Math.ceil(((t-Date.UTC(t.getUTCFullYear(),0,1))/86400000+1)/7);
  $('hubIssue').textContent='Ausgabe KW '+week;
})();
// Same-origin tabs can update the Plan snapshot. Revalidate when returning to
// this page without disrupting customisation or an unsaved text input.
addEventListener('storage',event=>{
  if(['hub.today.v1','hub.votes.v1','hub.catchup.v1'].includes(event.key))refreshDataWidgets();
});
addEventListener('focus',refreshDataWidgets);
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)refreshDataWidgets();
});
$('hubCustomize').addEventListener('click',()=>setEditing($('hubEditor').hidden));
$('hubDone').addEventListener('click',()=>{setEditing(false);$('hubCustomize').focus({preventScroll:true});});
$('hubReset').addEventListener('click',()=>{
  if(!confirm('Widget-Auswahl, Größe und Reihenfolge zurücksetzen? Notiz und Tool-Favoriten bleiben erhalten.'))return;
  widgets=defaults();save();render();
});
// tells the Plan the Hub is in use here, so it fetches the group's pictures (at most weekly)
put('hub.seen.v1',String(Date.now()));
window.HubLayout={
  capture(){
    return {version:1,widgets:widgets.map(({id,visible,size,height})=>({id,visible,size,...(height&&{height})})),
      selected:[...toolSelected],order:[...toolOrder],fullDay:showFullDay};
  },
  apply(value){
    if(!value||value.version!==1)return false;
    const next=[],seen=new Set();
    for(const item of Array.isArray(value.widgets)?value.widgets:[]){
      const c=CATALOG.find(x=>x.id===item?.id);
      if(!c||seen.has(c.id)||typeof item.visible!=='boolean')continue;
      seen.add(c.id);next.push({...c,visible:item.visible,size:sizeOf(c,item.size),height:heightOf(item.height)});
    }
    for(const c of CATALOG)if(!seen.has(c.id))next.push({...c,visible:c.visible!==false});
    widgets=next;
    const all=TOOLS.map(x=>x[0]);
    toolSelected=new Set(Array.isArray(value.selected)?value.selected.filter(x=>all.includes(x)):[]);
    const order=Array.isArray(value.order)?value.order:[];
    toolOrder=[...new Set(order.filter(x=>all.includes(x))),...all.filter(x=>!order.includes(x))];
    showFullDay=value.fullDay===true;put(DAY_VIEW_KEY,showFullDay?'1':'0');
    put(TOOL_STORE,JSON.stringify([...toolSelected]));put('hub.links.v1',JSON.stringify(toolOrder));
    save(false);render();return true;
  }
};
render();
if(location.hash==='#board')requestAnimationFrame(()=>document.querySelector('[data-widget-id="board"]')?.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}));
