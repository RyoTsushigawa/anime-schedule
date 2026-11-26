'use strict';
// Museum exhibit claims come exclusively from the group's own Guckpläne, read from the Season Chronicle.
// A plan is evidence of a planned watch, never proof that people finished it.
const $=id=>document.getElementById(id);
const sheetId='1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ';
const norm=t=>String(t||'').toLocaleLowerCase('de').normalize('NFKD').replace(/[^a-z0-9]+/g,'');
const validCover=u=>/^https:\/\/s4\.anilist\.co\//.test(u||'')?u:'';
const stripSeason=s=>String(s||'').replace(/^(?:Guckplan|Aniplan|Wochenplan|Liste)\s+/i,'');
let archive=[],regulars=[],covers=new Map(),selected=null,allLoaded=false,perspective='';
function museumStatus(text){$('museumStatus').textContent=text;}
// Entries are read like tools/chronicle.mjs reads them (tests/museum-chronicle.test.mjs keeps both in step).
const ANSWERS=[
 ['yes',/^(?:ja+|true|x|✓|ye+s+|yeah+|yep|yup|yo|jo+|joa|jupp|jup|si|ya|aye|yay|big yes|fuck ?yea+h?|less go+)!*\.?$/],
 ['try',/^(?:try|test|testo|give it a try|try i guess|try\?|jo\. try)$/],
 ['maybe',/^(?:vielleicht|v|maybe|maybe later|evtl\.?)$/],
 ['alone',/^(?:allein|alleine)$/],
 ['no',/^(?:nein\.?|false|no+|nope|nah|ne+|nö|ney|pass|out)!*$/],
 ['default',/^default$/],
];
const meaning=raw=>{const v=String(raw??'').trim().toLowerCase();return v?(ANSWERS.find(([,re])=>re.test(v))||['other'])[0]:'blank';};
const WEEKDAY={mo:'Mo.',di:'Di.',mi:'Mi.',do:'Do.',fr:'Fr.',sa:'Sa.',so:'So.'};
// The Museum shows each finished season's plan from the Season Chronicle (chronicle.json): only the group's own
// plans, never another group's tab, a draft or a season list. "Im Plan" = Ja, Allein, try or Vielleicht in that
// person's original column. Seasons that only had their list with the votes keep the shows someone wanted.
function fromChronicle(chronicle,currentSeason){
 const seasons=[];
 for(const s of chronicle.seasons||[]){
  const plan=s.plan,start=Date.parse(s.start+'T00:00:00Z');
  if(!plan||!(start<currentSeason))continue;
  const shows=plan.shows.map(x=>({title:x.title,english:x.alt||'',day:WEEKDAY[x.weekday]||'',time:x.time||'',dropped:!!x.dropped,
   people:(x.e||[]).flatMap((v,i)=>['yes','alone','try','maybe'].includes(meaning(v))?[plan.people[i]]:[])}))
   .filter(x=>plan.source!=='list'||x.people.length);
  if(shows.length)seasons.push({title:s.name,gid:plan.gid,start,source:plan.source,timed:plan.timed,notes:s.notes||[],legacy:plan.source!=='plan',shows});
 }
 return seasons.sort((a,b)=>a.start-b.start);
}
// The perspective offers the group as it is now: the active columns of the newest plan. MaRyo also gets the two
// separate columns Marvin and Ryo had in older plans; other past names stay in the plans but aren't offered.
const FORMER={MaRyo:['Marvin','Ryo']};
function currentPeople(chronicle){
 const plan=[...(chronicle.seasons||[])].reverse().find(s=>s.plan)?.plan;
 return plan?plan.people.filter(p=>!plan.hiddenPeople.includes(p)).flatMap(p=>[p,...(FORMER[p]||[])]):[];
}
const label=show=>show.english||show.title;
function linkTo(tab){return 'https://docs.google.com/spreadsheets/d/'+sheetId+'/edit#gid='+tab.gid;}
function link(label,href){const a=document.createElement('a');a.href=href;a.textContent=label;a.target='_blank';a.rel='noopener noreferrer';return a;}
function exhibit(no,title,number,description,source){
 const card=document.createElement('article');card.className='museum-exhibit';
 const n=document.createElement('span');n.className='museum-number';n.textContent='EXPONAT '+String(no).padStart(2,'0');
 const h=document.createElement('h3');h.textContent=title;
 const big=document.createElement('span');big.className='museum-big';big.textContent=number;
 const p=document.createElement('p');p.textContent=description;
 card.append(n,h,big,p);
 if(source)card.append(link(source.legacy?'Historischer Plan ↗':'Original-Guckplan ↗',linkTo(source)));
 $('museumExhibits').append(card);
}
// Match exact recorded labels only; never expand shared columns into individual attendance.
function perspectiveShows(tab,person){
 return (tab.shows||[]).filter(show=>!person||show.people.includes(person));
}
function perspectiveLabels(tabs){
 return [...new Set(tabs.flatMap(tab=>tab.shows.flatMap(show=>show.people)))].filter(name=>typeof name==='string'&&name.trim()&&!/[:：]/.test(name)).sort((a,b)=>a.localeCompare(b,'de'));
}
function setupPerspective(){
 const select=$('museumPerson');
 const offered=new Set(regulars);
 for(const name of perspectiveLabels(archive).filter(name=>offered.has(name))){const option=document.createElement('option');option.value=name;option.textContent=name;select.append(option);}
 select.disabled=false;
}
function getShows(tab,person=perspective){
 const unique=new Set();
 return perspectiveShows(tab,person).filter(show=>{
  const key=norm(show.title);
  if(!key||unique.has(key))return false;unique.add(key);return true;
 });
}
function museumStats(){
 $('museumExhibits').replaceChildren();
 if(!archive.length)return;
 if(perspective){
  const plans=archive.filter(tab=>getShows(tab).length).sort((a,b)=>a.start-b.start);
  if(!plans.length)return;
  const first=plans[0];
  exhibit(1,'Die früheste erhaltene Auswahl',stripSeason(first.title),getShows(first).length+' Anime mit dem Eintrag '+perspective+' in diesem lesbaren Plan. Keine Aussage über frühere oder tatsächlich gesehene Anime.',first);
  const fullest=[...plans].sort((a,b)=>getShows(b).length-getShows(a).length)[0];
  exhibit(2,'Ein besonders volles Programm',stripSeason(fullest.title),getShows(fullest).length+' unterschiedliche Anime mit diesem Eintrag im Originalplan.',fullest);
  return;
 }
 const timeline=[...archive].sort((a,b)=>a.start-b.start);
 const earliest=timeline[0],mostShows=[...archive].sort((a,b)=>getShows(b).length-getShows(a).length)[0];
 const repeat=new Map();
 for(const tab of archive)for(const show of getShows(tab)){
  const key=norm(show.title),prev=repeat.get(key)||{title:label(show),seasons:new Set(),source:tab};
  prev.seasons.add(tab.title);repeat.set(key,prev);
 }
 const recurrent=[...repeat.values()].sort((a,b)=>b.seasons.size-a.seasons.size||a.title.localeCompare(b.title,'de'))[0];
 const groupSize=[...archive].map(tab=>({
  tab,top:Math.max(0,...tab.shows.map(show=>show.people.length))
 })).sort((a,b)=>b.top-a.top)[0];
 $('museumExhibits').replaceChildren();
 exhibit(1,'Das älteste erhaltene Programm',stripSeason(earliest.title),
  getShows(earliest).length+' Anime stehen im ältesten derzeit lesbaren archivierten Season-Plan.',earliest);
 if(recurrent)exhibit(2,'Der Wiederholungsgast',recurrent.title,
  'Dieser Titel kommt in '+recurrent.seasons.size+' verschiedenen Guckplan-Seasons vor (Titelgleichheit, keine Serien-Franchise-Zusammenfassung).',recurrent.source);
 exhibit(3,'Die vollste Ausstellung',stripSeason(mostShows.title),
  getShows(mostShows).length+' unterschiedliche Anime sind in diesem Season-Plan aufgeführt.',mostShows);
 if(groupSize?.top)exhibit(4,'Alle unter einem Dach',groupSize.top+' eingeplant',
  'Die größte Zahl unterschiedlicher Personen mit einer erkennbaren Zusage zu einem einzelnen Anime. Gefunden in '+stripSeason(groupSize.tab.title)+'.',groupSize.tab);
}
function renderSeasons(){
 const needle=norm($('museumSearch').value);
 $('museumSeasons').replaceChildren();
 for(const tab of [...archive].sort((a,b)=>b.start-a.start)){
  const shows=getShows(tab);
  if(perspective&&!shows.length)continue;
  if(needle&&!norm(tab.title+' '+(perspective?shows:tab.shows).map(x=>label(x)+' '+x.people.join(' ')).join(' ')).includes(needle))continue;
  const button=document.createElement('button');button.type='button';button.className='museum-season';
  button.setAttribute('aria-pressed',String(selected===tab.gid));
  const title=document.createElement('strong');title.textContent=stripSeason(tab.title);
  const meta=document.createElement('span');meta.textContent=shows.length+' Anime · '+(perspective?'Auswahl im Plan':new Set(tab.shows.flatMap(s=>s.people)).size+' Einträge');
  button.append(title,meta);
  button.onclick=()=>{selected=tab.gid;renderSeasons();renderDetails(tab);$('museumDetails').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});};
  $('museumSeasons').append(button);
 }
 if(!$('museumSeasons').children.length)$('museumSeasons').textContent='Keine passenden Archiveinträge gefunden.';
}
function renderDetails(tab){
 const container=$('museumDetails');container.hidden=false;container.replaceChildren();
 const title=document.createElement('h3');title.textContent='◈ '+stripSeason(tab.title);
 container.append(title);
 const hint=document.createElement('p');hint.className='club-foot';hint.textContent=perspective?'Auswahl für '+perspective+' anhand der exakten Originalspalte. Gemeinsame und historische Namen bleiben getrennt. Eintragungen belegen keine tatsächliche Teilnahme.':'Der originale Season-Plan: Zusagen, Wochentag und Uhrzeit. Eintragungen belegen keine tatsächliche Teilnahme.';
 container.append(hint);
 for(const text of tab.notes||[]){const note=document.createElement('p');note.className='club-foot';note.textContent=text[0].toUpperCase()+text.slice(1)+'.';container.append(note);}
 const grid=document.createElement('div');grid.className='museum-show-grid';
 for(const show of getShows(tab)){
  const card=document.createElement('article');card.className='museum-show';
  const url=covers.get(norm(label(show)))||covers.get(norm(show.title))||'';
  if(url){const img=document.createElement('img');img.src=url;img.alt='';img.loading='lazy';card.append(img);}
  const info=document.createElement('div');info.className='museum-show-info';
  const name=document.createElement('strong');name.textContent=label(show);info.append(name);
  const timing=document.createElement('small');timing.textContent=[show.day,show.time,show.dropped&&'gedroppt'].filter(Boolean).join(' · ')||'Termin nicht eingetragen';
  const people=document.createElement('small');people.textContent=show.people.length?'Im Plan: '+show.people.join(', '):'Keine bestätigten Zusagen im Plan';
  info.append(timing,people);card.append(info);grid.append(card);
 }
 container.append(grid);
 container.append(link('Original-Tabelle für '+stripSeason(tab.title)+' öffnen ↗',linkTo(tab)));
}
async function loadArchive(){
 museumStatus('Lade das Archiv …');
 const res=await fetch('chronicle.json',{cache:'no-cache'});
 if(!res.ok)throw Error('Season-Chronik nicht erreichbar (HTTP '+res.status+').');
 const now=new Date(),currentSeason=Date.UTC(now.getFullYear(),Math.floor(now.getMonth()/3)*3,1);
 const chronicle=await res.json();
 archive=fromChronicle(chronicle,currentSeason);regulars=currentPeople(chronicle);allLoaded=true;
 if(!archive.length)throw Error('Keine abgeschlossenen Guckplan-Seasons in der Chronik.');
 museumStatus(archive.length+' Guckplan-Seasons · '+archive.reduce((n,t)=>n+getShows(t).length,0)+' archivierte Anime-Einträge · aus der Season-Chronik.');
 setupPerspective();museumStats();renderSeasons();
}
async function loadCovers(){
 try{
  const response=await fetch('seasons.json',{cache:'no-cache'});
  if(!response.ok)return;
  const json=await response.json();
  for(const show of Object.values(json.seasons||{}).flat()){
   const url=validCover(show.cover);if(!url)continue;
   if(show.english)covers.set(norm(show.english),url);
   if(show.romaji)covers.set(norm(show.romaji),url);
  }
  if(selected){const tab=archive.find(t=>t.gid===selected);if(tab)renderDetails(tab);}
 }catch{}
}
$('museumSearch').oninput=renderSeasons;
$('museumPerson').onchange=()=>{
 perspective=$('museumPerson').value;
 selected=null;$('museumDetails').hidden=true;$('museumDetails').replaceChildren();
 $('museumPerspectiveNote').textContent=perspective?'Mein Museum · exakter historischer Planeintrag. Gemeinsame Namen bleiben gemeinsame Einträge.':'Die Original-Guckpläne bleiben unverändert.';
 museumStats();renderSeasons();
};
Promise.all([loadArchive(),loadCovers()]).catch(e=>museumStatus('Museum nicht vollständig verfügbar: '+e.message));
