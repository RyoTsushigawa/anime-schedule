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
function header(title,moreLabel,moreHref){
  const head=el('div','hub-widget-head');
  head.append(el('h2','',title));
  if(moreHref){const a=el('a','hub-widget-more',moreLabel);a.href=moreHref;head.append(a);}
  return head;
}
const DAY_VIEW_KEY='hub.today.full.v1';
let showFullDay=get(DAY_VIEW_KEY)==='1';
function renderToday(panel){
  const head=header('Heute im Plan','Zeitplan öffnen ↗','./');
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
    body.append(el('p','hub-widget-muted','Öffne den Zeitplan, um die heutigen Termine hier anzuzeigen.'));return;
  }
  const stamp=new Date(snapshot.saved);
  body.append(el('p','hub-widget-muted',(snapshot.mode==='group'?'Gruppe':'Solo'+(snapshot.person?' · '+snapshot.person:''))+' · Stand '+(Number.isFinite(stamp.getTime())?stamp.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):'aus dem Plan')));
  if(!snapshot.rows.length){body.append(el('p','hub-widget-muted','Heute ist in dieser Ansicht nichts geplant.'));return;}
  const remaining=snapshot.rows.filter(row=>row&&!row.done);
  const shown=showFullDay?snapshot.rows:remaining;
  if(!shown.length){
    body.append(el('p','hub-widget-muted','Alles abgehakt! Im Modus „Ganzer Tag“ kannst du auch die gesehenen Folgen anzeigen.'));
  } else {
    const list=el('ul','hub-day-list');
    for(const row of shown.slice(0,showFullDay?30:5)){
      if(!row||typeof row.title!=='string')continue;
      const li=el('li','hub-day-item'+(row.done?' hub-day-watched':''));
      li.append(el('time','hub-day-time',row.time||'–'));
      const info=el('span','hub-day-info');
      info.append(el('strong','',row.title));
      if(row.episode)info.append(el('small','',row.episode));
      li.append(info);
      const state=el('span','hub-day-check',row.done?'✓':'○');
      state.title=row.done?'Im Plan als gesehen markiert':'Im Plan noch nicht abgehakt';
      state.setAttribute('aria-label',state.title);li.append(state);list.append(li);
    }
    body.append(list);
    if(shown.length>(showFullDay?30:5))body.append(el('p','hub-widget-muted',`+${shown.length-(showFullDay?30:5)} weitere Folgen · Im Plan öffnen`));
  }
  if(!showFullDay&&snapshot.rows.length!==remaining.length)
    body.append(el('p','hub-widget-muted',`${snapshot.rows.length-remaining.length} abgehakte Folge(n) ausgeblendet`));
  body.append(el('p','hub-widget-foot','Stand vom letzten Öffnen des Plans · Für Abhaken, Rückgängig und Synchronisierung den Zeitplan öffnen.'));
}

function renderGames(panel){
  panel.append(header('Minispiele','Alle Spiele ↗','games.html'));
  const links=[['Titel-Rätsel','games.html#board'],['Cover-Quiz','cover-game.html'],['Inhalts-Rätsel','synopsis.html'],['Anime-Quiz','trivia.html']];
  const wrap=el('div','hub-widget-links');
  for(const [label,href] of links){const a=el('a','hub-widget-link',label);a.href=href;wrap.append(a);}
  panel.append(wrap);
}
function renderShortcuts(panel){
  panel.append(header('Meine Tools','Anpassen',null));
  const wrap=el('div','hub-widget-links');
  for(const id of toolOrder.filter(id=>toolSelected.has(id))){
    const t=TOOLS.find(t=>t[0]===id);if(!t)continue;
    const a=el('a','hub-widget-link',t[1]);a.href=t[2];wrap.append(a);
  }
  if(!wrap.children.length)wrap.append(el('p','hub-widget-muted','Noch keine Tools ausgewählt.'));
  panel.append(wrap);
  const btn=el('button','hub-widget-tools-edit','Tools wählen');btn.type='button';
  btn.addEventListener('click',()=>{setEditing(true);$('hubChoices').querySelector('[data-hub-id="shortcuts"]')?.scrollIntoView({block:'nearest'});});
  panel.append(btn);
}
function renderNote(panel){
  panel.append(header('Notizzettel'));
  const area=el('textarea','hub-note-area');area.rows=4;area.maxLength=2000;area.placeholder='Deine Notiz …';area.setAttribute('aria-label','Persönliche Notiz');area.value=get(NOTE_STORE)||'';
  area.addEventListener('input',()=>put(NOTE_STORE,area.value));
  panel.append(area);
  panel.append(el('p','hub-widget-foot','Nur auf diesem Gerät gespeichert.'));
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
  canvas.replaceChildren();
  for(const w of widgets.filter(w=>w.visible)){
    const panel=el('section','hub-widget hub-widget-'+w.id+(w.size==='wide'?' hub-widget-wide':''));
    panel.dataset.widgetId=w.id;
    if(w.id==='today')renderToday(panel);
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
  if(editing)renderEditor();
}
$('hubCustomize').addEventListener('click',()=>setEditing($('hubEditor').hidden));
$('hubReset').addEventListener('click',()=>{
  if(!confirm('Widget-Auswahl, Größe und Reihenfolge zurücksetzen? Notiz und Tool-Favoriten bleiben erhalten.'))return;
  widgets=defaults();drop(STORE);render();
});
render();
