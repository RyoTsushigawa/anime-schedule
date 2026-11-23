'use strict';
// Widgets have a browser-local order and size. No remote services or tracker data
// are accessed from the Hub; the schedule widget uses the Plan's local snapshot.
const $ = id => document.getElementById(id);
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k,v) => { try { localStorage.setItem(k,v); } catch {} };
const drop = k => { try { localStorage.removeItem(k); } catch {} };
const el = (tag,cls,text) => { const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n; };
const CATALOG = [
  {id:'today',title:'Heutiger Zeitplan',desc:'Zuletzt im Plan geladene Termine',size:'wide'},
  {id:'season',title:'Startet bald',desc:'Neue Serien dieser Season mit Cover',size:'wide'},
  {id:'availability',title:'Gruppen-Verfügbarkeit',desc:'Abwesenheiten und Verspätungen heute',size:'small'},
  {id:'catchup',title:'Catch-up-Fortschritt',desc:'Deine zuletzt geladenen offenen Folgen',size:'small'},
  {id:'voting',title:'Season-Abstimmung',desc:'Offene Stimmen der gewählten Person',size:'small'},
  {id:'games',title:'Minispiele',desc:'Direkt zu den Rätseln',size:'small'},
  {id:'shortcuts',title:'Meine Tools',desc:'Deine meistgenutzten Funktionen',size:'small'},
  {id:'note',title:'Notizzettel',desc:'Nur für dich auf diesem Gerät',size:'small'}
];
const TOOLS = [
  ['catchup','Catch-up','./?view=catchup'],['preview','Season Preview','season-preview.html'],
  ['planner','Watch Planner','planner.html'],['awards','Awards','awards.html'],
  ['tierlist','Tier-Liste','tierlist.html'],['wrapped','Wrapped','wrapped.html'],
  ['boerse','Börse','boerse.html'],['troddl','Troddl','troddl.html'],
  ['advent','Advent','advent.html'],['games','Spiele','games.html']
];
const ICONS = {
  today:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  availability:'<circle cx="8" cy="8" r="3"/><path d="M2 20v-2a6 6 0 0 1 12 0v2M17 9h5M19.5 6.5v5"/>',
  voting:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 9l2 2 4-4M8 16h8"/>',
  catchup:'<path d="M3 12a9 9 0 1 0 2.5-6.3M3 4v5h5M12 7v5l3 2"/>',
  games:'<path d="M6 9h12a4 4 0 0 1 0 8c-1.5 0-2.3-1-3-2H9c-.7 1-1.5 2-3 2a4 4 0 0 1 0-8Z"/><path d="M8 11v3M6.5 12.5h3M15.5 12h.01M17.5 13.5h.01"/>',
  shortcuts:'<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>',
  note:'<path d="M5 4h14v10l-6 6H5z"/><path d="M13 20v-6h6M8 8h8M8 11h5"/>',
  title:'<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  cover:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  synopsis:'<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7h6M9 10h4"/>',
  quiz:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6M12 16.8h.01"/>',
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
const ids = new Set(CATALOG.map(w=>w.id));
const STORE = 'hub.widgets.v1', TOOL_STORE = 'hub.selected.v1', NOTE_STORE = 'hub.note.v1';
const defaults = () => CATALOG.map(w=>({...w,visible:true}));
let widgets;
try {
  const saved=JSON.parse(get(STORE));
  const unique = new Set();
  widgets = Array.isArray(saved) ? saved.filter(w=>w && ids.has(w.id) && !unique.has(w.id) && unique.add(w.id))
    .map(w=>({...CATALOG.find(c=>c.id===w.id),visible:w.visible!==false,size:w.size==='wide'?'wide':'small'})) : [];
  for(const w of defaults())if(!unique.has(w.id))widgets.push(w);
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
const save=()=>put(STORE,JSON.stringify(widgets.map(({id,visible,size})=>({id,visible,size}))));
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
function renderToday(panel){
  const head=header('Heute im Programm','Im Plan abhaken ↗','./?view=week','today');
  const viewButton=el('button','hub-day-view-toggle',showFullDay?'Nur offene':'Ganzer Tag');
  viewButton.type='button';
  viewButton.setAttribute('aria-pressed',String(showFullDay));
  viewButton.title=showFullDay?'Gesehene Folgen wieder ausblenden':'Auch gesehene Folgen und den gesamten Tag zeigen';
  viewButton.addEventListener('click',()=>{
    showFullDay=!showFullDay;
    put(DAY_VIEW_KEY,showFullDay?'1':'0');
    render();
  });
  head.insertBefore(viewButton,head.lastElementChild);
  panel.append(head);
  const body=el('div','hub-today-body');panel.append(body);
  let snapshot;
  try{snapshot=JSON.parse(get('hub.today.v1'));}catch{}
  // Watch-day changes at 06:00 Berlin, matching the Plan.
  const clock=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  const date=new Date(Number(clock.year),Number(clock.month)-1,Number(clock.day)-(Number(clock.hour)<6?1:0));
  const today=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  if(!snapshot||snapshot.date!==today||!Array.isArray(snapshot.rows)){
    const card=el('div','hub-testcard');
    const bars=el('div','hub-testcard-bars');bars.setAttribute('aria-hidden','true');
    for(let i=0;i<7;i++)bars.append(el('span'));
    const text=el('p','');text.append(el('b','','Sendepause'),' Öffne den Zeitplan, dann steht hier das heutige Programm.');
    card.append(bars,text);body.append(card);return;
  }
  const stamp=new Date(snapshot.saved);
  const status=el('p','hub-widget-muted hub-day-status',(snapshot.mode==='group'?'Gruppe':'Solo'+(snapshot.person?' · '+snapshot.person:''))+' · Stand '+(Number.isFinite(stamp.getTime())?stamp.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):'aus dem Plan'));
  status.title='Stand vom letzten Öffnen des Plans in diesem Browser, keine Live-Daten';
  body.append(status);
  if (Date.now()-Number(snapshot.saved)>15*60*1000) {
    status.textContent+=' · möglicherweise veraltet';
    status.title='Der Zeitplan wurde seit mehr als 15 Minuten nicht aktualisiert.';
  }
  if (snapshot.tracking===false) {
    const hint=el('p','hub-widget-muted','Gesehen-Status hier ohne verbundenen Tracker nicht verlässlich. Bitte im Plan prüfen.');
    body.append(hint);
  }
  if(!snapshot.rows.length){body.append(el('p','hub-widget-muted','Heute ist in dieser Ansicht nichts geplant.'));return;}
  const remaining=snapshot.rows.filter(row=>row&&!row.done&&typeof row.title==='string');
  const shown=(showFullDay?snapshot.rows:remaining).filter(row=>row&&typeof row.title==='string');
  const hidden=snapshot.rows.length-remaining.length;
  if(!showFullDay&&hidden)status.textContent+=` · ${hidden} gesehen ausgeblendet`;
  const next=remaining[0];
  if(!next){
    body.append(el('p','hub-day-done','Alles abgehakt für heute.'));
    if(!showFullDay)return;
  } else {
    // the next show, large, with its cover's colours behind it
    const url=sized(coverOf(next),'large');
    const hero=el('a','hub-hero');hero.href='./?view=week';hero.style.setProperty('--hue',hueOf(next.title));
    if(url)hero.style.setProperty('--art',`url("${url}")`);
    const bg=el('span','hub-hero-bg');bg.setAttribute('aria-hidden','true');
    const text=el('span','hub-hero-text');
    const tag=el('span','hub-day-next');tag.append(el('span','hub-lamp'),'Als Nächstes');
    text.append(tag,el('span','hub-hero-time',next.time||'–'),el('strong','hub-hero-title',next.title));
    if(next.episode)text.append(el('span','hub-hero-ep',next.episode));
    hero.append(bg,poster(next.title,url,'hub-poster-big'),text);
    body.append(hero);
  }
  // the rest of the evening as posters with their time
  const rest=shown.filter(row=>row!==next).slice(0,showFullDay?30:8);
  if(rest.length){
    const strip=el('ul','hub-strip');
    for(const row of rest){
      const li=el('li','hub-strip-item'+(row.done?' is-done':''));
      const pic=poster(row.title,sized(coverOf(row),'medium'));
      pic.append(el('span','hub-strip-time',row.time||'–'));
      if(row.done){const tick=el('span','hub-strip-tick','✓');tick.title='Im Plan als gesehen markiert';tick.setAttribute('aria-label',tick.title);pic.append(tick);}
      li.append(pic,el('span','hub-strip-title',row.title));
      if(row.episode)li.append(el('span','hub-strip-ep',row.episode));
      strip.append(li);
    }
    body.append(strip);
  }
}
const berlinWatchDate=()=>{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',hourCycle:'h23'
  }).formatToParts(new Date()).map(part=>[part.type,part.value]));
  const iso=`${parts.year}-${parts.month}-${parts.day}`;
  const dt=new Date(iso+'T12:00:00Z');
  if(Number(parts.hour)<6)dt.setUTCDate(dt.getUTCDate()-1);
  return dt.toISOString().slice(0,10);
};
function renderAvailability(panel){
  panel.append(header('Heute in der Gruppe','Abwesenheiten im Plan ↗','./?view=week','availability'));
  let snap;
  try{snap=JSON.parse(get('hub.today.v1'));}catch{}
  const data=snap?.coordination;
  if(snap?.date!==berlinWatchDate()||!data||!Array.isArray(data.people)){
    panel.append(el('p','hub-widget-muted','Öffne den Zeitplan, um die heutigen Abwesenheiten zu laden.'));
    return;
  }
  const old=Date.now()-Number(snap.saved)>15*60*1000;
  panel.append(el('p','hub-widget-muted',old?'Stand möglicherweise veraltet · Im Plan aktualisieren':'Stand vom letzten Öffnen des Plans'));
  const people=data.people.filter(p=>p?.name&&Array.isArray(p.labels));
  if(!people.length)panel.append(el('p','hub-availability-clear','Keine Abwesenheiten für heute eingetragen.'));
  else{
    const list=el('ul','hub-availability-list');
    for(const p of people.slice(0,12)){
      const item=el('li');
      item.append(el('strong','',p.name),el('small','',p.labels.join(' · ')));
      list.append(item);
    }
    panel.append(list);
    if(people.length>12)panel.append(el('p','hub-widget-muted',`+${people.length-12} weitere im Zeitplan`));
  }
  if(data.delays?.length){
    const total=data.delays.reduce((n,d)=>n+Math.max(0,Number(d.minutes)||0),0);
    panel.append(el('p','hub-availability-delay',`${data.delays.length} Verspätung(en) · insgesamt +${total} Min. eingetragen`));
  }
  panel.append(el('p','hub-widget-foot','Nur eingetragene Meldungen, keine Bestätigung der tatsächlichen Anwesenheit.'));
}
function renderCatchup(panel){
  panel.append(header('Dein Catch-up','Catch-up öffnen ↗','./?view=catchup','catchup'));
  let data;
  try{data=JSON.parse(get('hub.catchup.v1'));}catch{}
  if(!data||!Number.isFinite(data.open)||!data.owner||!Number.isFinite(data.saved)){
    panel.append(el('p','hub-widget-muted','Öffne Catch-up und lade deine Liste, um den Fortschritt hier anzuzeigen.'));
    return;
  }
  const hours=Math.floor(Math.max(0,Date.now()-data.saved)/3600000);
  panel.append(el('p','hub-widget-muted',`${data.provider||'Liste'} · ${data.owner} · ${hours<1?'vor weniger als 1 Std.':'vor '+hours+' Std.'} geladen`));
  const stat=el('div','hub-catchup-count');
  stat.append(el('strong','',String(Math.max(0,Math.floor(data.open)))),el('span','',data.open===1?'offene Folge':'offene Folgen'));
  panel.append(stat);
  panel.append(el('p','hub-widget-muted',`${Math.max(0,Math.floor(Number(data.series)||0))} Serien · zuletzt geladener Stand`));
  if(Array.isArray(data.next)&&data.next.length){
    const list=el('ul','hub-catchup-list');
    for(const item of data.next.slice(0,3)){
      if(!item||typeof item.title!=='string')continue;
      const li=el('li');
      li.append(el('span','',item.title),el('small','',`${Math.max(0,Number(item.open)||0)} offen`));
      list.append(li);
    }
    panel.append(list);
  }
  panel.append(el('p','hub-widget-foot','Keine Live-Abfrage. Fortschritt im Catch-up aktualisieren.'));
}
function renderVoting(panel){
  panel.append(header('Season-Abstimmung','Zur Abstimmung ↗','season-preview.html','voting'));
  let data;
  try{data=JSON.parse(get('hub.voting.v1'));}catch{}
  if(!data||!Number.isFinite(data.saved)||!data.season||!Number.isFinite(data.total)){
    panel.append(el('p','hub-widget-muted','Öffne die Season Preview, damit hier der aktuelle Abstimmungsstand erscheint.'));
    return;
  }
  const older=Date.now()-data.saved>30*60*1000;
  panel.append(el('p','hub-widget-muted',data.season+' · '+(older?'Stand möglicherweise veraltet':'Stand aus Season Preview')));
  if(data.access!=='unlocked'||!data.voter||!Number.isFinite(data.open)){
    panel.append(el('p','hub-widget-muted','Noch kein freigeschalteter Abstimmungsstand für eine ausgewählte Person. In Season Preview anmelden.'));
    return;
  }
  const open=Math.max(0,Math.min(data.total,Math.floor(data.open)));
  const done=data.total-open;
  const summary=el('div','hub-voting-summary');
  summary.append(el('strong','',String(open)),el('span','',open===1?'Stimme offen':'Stimmen offen'));
  panel.append(summary);
  panel.append(el('p','hub-widget-muted',data.voter+' · '+done+' von '+data.total+' Serien abgestimmt'));
  const track=el('div','hub-voting-track');
  track.setAttribute('role','progressbar');
  track.setAttribute('aria-label','Abstimmungsfortschritt '+data.voter);
  track.setAttribute('aria-valuemin','0');
  track.setAttribute('aria-valuemax',String(data.total));
  track.setAttribute('aria-valuenow',String(done));
  const fill=el('span');fill.style.width=(data.total?Math.round(done/data.total*100):0)+'%';
  track.append(fill);panel.append(track);
  if(open&&Array.isArray(data.pending)){
    const list=el('ul','hub-voting-list');
    for(const entry of data.pending.slice(0,3)){
      if(typeof entry?.title!=='string'||!entry.title.trim())continue;
      list.append(el('li','',entry.title));
    }
    if(list.childElementCount)panel.append(list);
  }else if(!open)panel.append(el('p','hub-availability-clear','Für diese Person ist alles abgestimmt.'));
  panel.append(el('p','hub-widget-foot','Nur bestätigte Sheet-Stimmen · zum Abstimmen Season Preview öffnen.'));
}
function renderSeason(panel){
  panel.append(header('Startet bald','Season Preview ↗','season-preview.html','preview'));
  const now=Date.now()/1000;
  const all=seasonShows().filter(x=>Number.isFinite(x.premiere)&&safeImg(x.cover));
  let list=all.filter(x=>x.premiere>=now-86400).sort((a,b)=>a.premiere-b.premiere);
  let label='ab';
  if(!list.length){list=all.filter(x=>x.premiere<now).sort((a,b)=>b.premiere-a.premiere);label='seit';}
  if(!list.length){panel.append(el('p','hub-widget-muted',seasonData?'Gerade keine neuen Serien mit Startdatum.':'Lädt die Season …'));return;}
  const strip=el('ul','hub-strip hub-season');
  for(const x of list.slice(0,8)){
    const title=x.english||x.romaji;
    const li=el('li','hub-strip-item');
    const pic=poster(title,sized(safeImg(x.cover),'medium'));
    const when=new Date(x.premiere*1000).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',weekday:'short',day:'numeric',month:'numeric'});
    pic.append(el('span','hub-strip-time',label+' '+when));
    li.append(pic,el('span','hub-strip-title',title));
    strip.append(li);
  }
  panel.append(strip);
}
function renderGames(panel){
  panel.append(header('Minispiele','Alle Spiele ↗','games.html','games'));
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
function renderShortcuts(panel){
  panel.append(header('Meine Tools','Anpassen',null,'shortcuts'));
  const wrap=el('div','hub-channels');
  for(const id of toolOrder.filter(id=>toolSelected.has(id))){
    const t=TOOLS.find(t=>t[0]===id);if(!t)continue;
    wrap.append(channel(id,t[1],t[2],wrap.children.length+1));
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
// Refresh data without tearing down the widget editor or the note textarea.
function refreshDataWidgets(){
  for(const id of ['today','season','games','availability','catchup','voting']){
    const panel=document.querySelector('[data-widget-id="'+id+'"]');
    if(!panel)continue;
    panel.replaceChildren();
    if(id==='today')renderToday(panel);
    if(id==='season')renderSeason(panel);
    if(id==='games')renderGames(panel);
    if(id==='availability')renderAvailability(panel);
    if(id==='catchup')renderCatchup(panel);
    if(id==='voting')renderVoting(panel);
  }
}
function setEditing(value){
  $('hubEditor').hidden=!value;
  $('hubCustomize').setAttribute('aria-expanded',String(value));
  $('hubCustomize').textContent=value?'Fertig':'Widgets anpassen';
  $('hubWidgets').classList.toggle('is-editing',value);
  render();
}
function renderEditor(){
  const target=$('hubChoices');target.replaceChildren();
  for(const [i,w] of widgets.entries()){
    const row=el('div','hub-choice');row.dataset.hubId=w.id;
    const label=el('label');const input=el('input');input.type='checkbox';input.checked=w.visible;
    input.addEventListener('change',()=>{w.visible=input.checked;save();render();});
    label.append(input,el('span','',w.title));row.append(label);
    const size=el('select','hub-widget-size');size.setAttribute('aria-label',w.title+' Größe');
    for(const [value,title] of [['small','Klein'],['wide','Breit']]){const opt=el('option','',title);opt.value=value;size.append(opt);}
    size.value=w.size;
    size.addEventListener('change',()=>{w.size=size.value;save();render();});
    row.append(size);
    for(const [label,offset] of [['↑',-1],['↓',1]]){
      const btn=el('button','',label);btn.type='button';btn.disabled=(offset<0&&i===0)||(offset>0&&i===widgets.length-1);
      btn.setAttribute('aria-label',w.title+(offset<0?' nach oben':' nach unten'));
      btn.addEventListener('click',()=>move(w.id,offset));row.append(btn);
    }
    target.append(row);
    if(w.id==='shortcuts'){
      const tools=el('div','hub-tool-choices');
      for(const id of toolOrder){
        const t=TOOLS.find(t=>t[0]===id);if(!t)continue;
        const item=el('label');const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=toolSelected.has(id);
        checkbox.addEventListener('change',()=>{checkbox.checked?toolSelected.add(id):toolSelected.delete(id);put(TOOL_STORE,JSON.stringify([...toolSelected]));render();});
        item.append(checkbox,el('span','',t[1]));tools.append(item);
      }
      target.append(tools);
    }
  }
}
let draggedId='';
function render(){
  const canvas=$('hubWidgets'),editing=!$('hubEditor').hidden;
  // Rebuilding the editor after a checkbox/size/order change must not strand
  // keyboard users on the page body. Restore the corresponding editor control.
  const active=document.activeElement;
  const focusRow=editing ? active?.closest?.('[data-hub-id]') : null;
  const focusId=focusRow?.dataset.hubId;
  const focusIndex=focusRow ? [...focusRow.querySelectorAll('input, select, button')].indexOf(active) : -1;
  canvas.replaceChildren();
  for(const w of widgets.filter(w=>w.visible)){
    const panel=el('section','hub-widget hub-widget-'+w.id+(w.size==='wide'?' hub-widget-wide':''));
    panel.dataset.widgetId=w.id;
    if(w.id==='today')renderToday(panel);
    if(w.id==='availability')renderAvailability(panel);
    if(w.id==='catchup')renderCatchup(panel);
    if(w.id==='voting')renderVoting(panel);
    if(w.id==='season')renderSeason(panel);
    if(w.id==='games')renderGames(panel);
    if(w.id==='shortcuts')renderShortcuts(panel);
    if(w.id==='note')renderNote(panel);
    if(editing){
      panel.draggable=true;panel.classList.add('hub-widget-draggable');
      panel.addEventListener('dragstart',e=>{if(e.target.closest('textarea, input, button, a')){e.preventDefault();return;}draggedId=w.id;e.dataTransfer.setData('text/plain',w.id);e.dataTransfer.effectAllowed='move';});
      panel.addEventListener('dragover',e=>{if(!draggedId||draggedId===w.id)return;e.preventDefault();e.dataTransfer.dropEffect='move';});
      panel.addEventListener('drop',e=>{e.preventDefault();if(!draggedId||draggedId===w.id)return;const from=widgets.findIndex(x=>x.id===draggedId),to=widgets.findIndex(x=>x.id===w.id);if(from<0||to<0)return;const [item]=widgets.splice(from,1);widgets.splice(to,0,item);draggedId='';save();render();});
      panel.addEventListener('dragend',()=>{draggedId='';});
    }
    canvas.append(panel);
  }
  $('hubEmpty').hidden=canvas.children.length>0;
  if(editing){
    renderEditor();
    if(focusId&&focusIndex>=0){
      const row=[...$('hubChoices').querySelectorAll('[data-hub-id]')].find(node=>node.dataset.hubId===focusId);
      row?.querySelectorAll('input, select, button')[focusIndex]?.focus({preventScroll:true});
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
  if(['hub.today.v1','hub.catchup.v1','hub.voting.v1'].includes(event.key))refreshDataWidgets();
});
addEventListener('focus',refreshDataWidgets);
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)refreshDataWidgets();
});
$('hubCustomize').addEventListener('click',()=>setEditing($('hubEditor').hidden));
$('hubReset').addEventListener('click',()=>{
  if(!confirm('Widget-Auswahl, Größe und Reihenfolge zurücksetzen? Notiz und Tool-Favoriten bleiben erhalten.'))return;
  widgets=defaults();drop(STORE);render();
});
render();
