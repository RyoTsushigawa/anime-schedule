'use strict';
// Browser-local personalization; no dependency on accounts, cloud data, or the schedule app.
const ITEMS = [
  {id:'catchup',title:'Catch-up',desc:'Offene Folgen nachholen',href:'./?view=catchup',icon:'↻'},
  {id:'preview',title:'Season Preview',desc:'Trailer und Abstimmung',href:'season-preview.html',icon:'▣'},
  {id:'planner',title:'Watch Planner',desc:'Zeitplan zusammenstellen',href:'planner.html',icon:'▦'},
  {id:'awards',title:'Awards',desc:'Favoriten der Season',href:'awards.html',icon:'★'},
  {id:'tierlist',title:'Tier-Liste',desc:'Anime einsortieren',href:'tierlist.html',icon:'≡'},
  {id:'wrapped',title:'Wrapped',desc:'Dein Season-Rückblick',href:'wrapped.html',icon:'◷'},
  {id:'boerse',title:'Börse',desc:'Season-Aktien',href:'boerse.html',icon:'↗'},
  {id:'troddl',title:'Troddl',desc:'Gruppenreviews',href:'troddl.html',icon:'✎'},
  {id:'games',title:'Spiele',desc:'Rätsel und Quiz',href:'games.html',icon:'◇'},
  {id:'advent',title:'Advent',desc:'Dezember-Überraschungen',href:'advent.html',icon:'✧'}
];
const byId = new Map(ITEMS.map(item => [item.id,item]));
const DEFAULT = ['catchup','preview','planner','awards','tierlist'];
const ORDER_KEY='hub.links.v1', NOTE_KEY='hub.note.v1';
const $ = id => document.getElementById(id);
const get = key => {try{return localStorage.getItem(key);}catch{return null;}};
const put = (key,value) => {try{localStorage.setItem(key,value);}catch{}};
const remove = key => {try{localStorage.removeItem(key);}catch{}};
let order;
try {
  const saved = JSON.parse(get(ORDER_KEY));
  const ids = Array.isArray(saved) ? saved.filter(id => byId.has(id)) : DEFAULT;
  order = [...new Set(ids),...ITEMS.map(item=>item.id).filter(id=>!ids.includes(id))];
} catch {order=[...DEFAULT,...ITEMS.map(item=>item.id).filter(id=>!DEFAULT.includes(id))];}
let selected;
try {
  const saved = JSON.parse(get('hub.selected.v1'));
  selected = Array.isArray(saved) ? new Set(saved.filter(id=>byId.has(id))) : new Set(DEFAULT);
} catch {selected=new Set(DEFAULT);}
const node=(tag,cls,text)=>{
  const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el;
};
function save(){
  put(ORDER_KEY,JSON.stringify(order));
  put('hub.selected.v1',JSON.stringify([...selected]));
}
function render(){
  const cards=$('hubLinks'), choices=$('hubChoices');
  cards.replaceChildren();choices.replaceChildren();
  for(const [i,id] of order.entries()){
    const item=byId.get(id);
    if(selected.has(id)){
      const a=node('a','hub-tile');a.href=item.href;
      const icon=node('span','hub-tile-icon',item.icon);icon.setAttribute('aria-hidden','true');
      const label=node('span','hub-tile-label');label.append(node('b','',item.title),node('small','',item.desc));
      a.append(icon,label);cards.append(a);
    }
    const entry=node('div','hub-choice');
    const label=node('label');const check=node('input');check.type='checkbox';check.checked=selected.has(id);
    check.addEventListener('change',()=>{if(check.checked)selected.add(id);else selected.delete(id);save();render();});
    label.append(check,node('span','',item.title));
    entry.append(label);
    const up=node('button','','↑');up.type='button';up.title=item.title+' nach oben';up.setAttribute('aria-label',up.title);up.disabled=i===0;
    const down=node('button','','↓');down.type='button';down.title=item.title+' nach unten';down.setAttribute('aria-label',down.title);down.disabled=i===order.length-1;
    up.addEventListener('click',()=>move(i,-1));
    down.addEventListener('click',()=>move(i,1));
    entry.append(up,down);choices.append(entry);
  }
  $('hubEmpty').hidden=selected.size>0;
}
function move(i,step){const next=i+step;if(next<0||next>=order.length)return;[order[i],order[next]]=[order[next],order[i]];save();render();}
$('hubCustomize').addEventListener('click',()=>{
  const editor=$('hubEditor');editor.hidden=!editor.hidden;
  $('hubCustomize').setAttribute('aria-expanded',String(!editor.hidden));
  if(!editor.hidden)editor.scrollIntoView({block:'nearest',behavior:'smooth'});
});
$('hubReset').addEventListener('click',()=>{
  if(!confirm('Deine Hub-Verknüpfungen auf den Standard zurücksetzen? Die persönliche Notiz bleibt erhalten.'))return;
  selected=new Set(DEFAULT);order=[...DEFAULT,...ITEMS.map(item=>item.id).filter(id=>!DEFAULT.includes(id))];
  remove(ORDER_KEY);remove('hub.selected.v1');render();
});
const note=$('hubNote');note.value=get(NOTE_KEY)||'';
note.addEventListener('input',()=>{put(NOTE_KEY,note.value);$('hubNoteStatus').textContent='Lokal gespeichert';});
render();
