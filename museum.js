'use strict';
// Museum exhibit claims come exclusively from original Guckplan tabs.
// A plan is evidence of a planned watch, never proof that people finished it.
const $=id=>document.getElementById(id);
const sheetId='1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ';
const monthOf={winter:0,'frühling':3,fruehling:3,'frühjahr':3,sommer:6,herbst:9};
const norm=t=>String(t||'').toLocaleLowerCase('de').normalize('NFKD').replace(/[^a-z0-9]+/g,'');
const validCover=u=>/^https:\/\/s4\.anilist\.co\//.test(u||'')?u:'';
const stripSeason=s=>String(s||'').replace(/^(?:Guckplan|Aniplan|Wochenplan|Liste)\s+/i,'');
let archive=[],covers=new Map(),selected=null,allLoaded=false,perspective='';
function museumStatus(text){$('museumStatus').textContent=text;}
function seasonDate(tab){const match=String(tab.title||'').match(/^(?:(?:Kopie von|Scuff)\s+)?(?:(?:Guckplan|Aniplan|Wochenplan|Liste)\s+)?(Winter|Frühling|Fruehling|Frühjahr|Spring|Sommer|Summer|Herbst|Fall)\s+(20\d{2})\b/i);const seasons={winter:0,frühling:3,fruehling:3,frühjahr:3,spring:3,sommer:6,summer:6,herbst:9,fall:9};return match&&seasons[match[1].toLowerCase()]!==undefined?Date.UTC(Number(match[2]),seasons[match[1].toLowerCase()],1):null;}
// A season catalog and its watch plan often have the same season name.
 // Prefer the original explicitly named plan; never silently substitute a catalog if that plan fails.
function chooseArchiveTabs(tabs,currentSeason){
 const groups=new Map();
 for(const tab of tabs){
  const title=String(tab.title||'').trim();
  const match=title.match(/^(?:(Guckplan|Aniplan|Wochenplan|Liste)\s+)?(Winter|Frühling|Fruehling|Frühjahr|Spring|Sommer|Summer|Herbst|Fall)\s+(20\d{2})(?:\s+(Plan|OGs))?$/i);
  if(!match)continue; // Copies, Scuff and MAG subgroup plans are outside the core archive.
  const start=seasonDate(tab);
  if(start===null||start>=currentSeason)continue;
  const core=match[4]?.toLowerCase()==='ogs';
  if(core&&!match[1])continue;
  if(match[1]&&match[4]&&!core)continue;
  const rank=match[1]?({guckplan:4,aniplan:3,wochenplan:2,liste:1}[match[1].toLowerCase()])+(core?10:0):0;
  const entry={...tab,start,rank,legacy:rank===0};
  const group=groups.get(start)||[];group.push(entry);groups.set(start,group);
 }
 return [...groups.values()].map(group=>group.sort((a,b)=>b.rank-a.rank||Number(/ Plan$/i.test(b.title))-Number(/ Plan$/i.test(a.title))||String(a.gid).localeCompare(String(b.gid)))[0]).sort((a,b)=>a.start-b.start);
}
function isLegacyWatchPlan(plan){
 // Old unprefixed tabs can contain the actual plan. Require a positive entry
 // with a weekday AND a recognizable watch time rather than just an air date.
 return plan.shows.some(show=>show.people.length&&/^(?:mo(?:ntag)?|di(?:enstag)?|mi(?:ttwoch)?|do(?:nnerstag)?|fr(?:eitag)?|sa(?:mstag)?|so(?:nntag)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\.?$/i.test(show.day)&&/^(?:[01]?\d|2[0-3])[:.][0-5]\d(?::[0-5]\d)?(?:\s*Uhr)?$/i.test(show.time));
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
 for(const name of perspectiveLabels(archive)){const option=document.createElement('option');option.value=name;option.textContent=name;select.append(option);}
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
 if(tab.legacy){const note=document.createElement('p');note.className='club-foot';note.textContent='Historischer Tab ohne eindeutigen Guckplan-Namen; anhand vorhandener Termine ausgewählt. Keine bestätigte finale Planversion.';container.append(note);}
 const grid=document.createElement('div');grid.className='museum-show-grid';
 for(const show of getShows(tab)){
  const card=document.createElement('article');card.className='museum-show';
  const url=covers.get(norm(label(show)))||covers.get(norm(show.title))||'';
  if(url){const img=document.createElement('img');img.src=url;img.alt='';img.loading='lazy';card.append(img);}
  const info=document.createElement('div');info.className='museum-show-info';
  const name=document.createElement('strong');name.textContent=label(show);info.append(name);
  const timing=document.createElement('small');timing.textContent=[show.day,show.time].filter(Boolean).join(' · ')||'Termin nicht eingetragen';
  const people=document.createElement('small');people.textContent=show.people.length?'Im Plan: '+show.people.join(', '):'Keine bestätigten Zusagen im Plan';
  info.append(timing,people);card.append(info);grid.append(card);
 }
 container.append(grid);
 container.append(link('Original-Tabelle für '+stripSeason(tab.title)+' öffnen ↗',linkTo(tab)));
}
function parsePlan(tab,rows){
 const normalize=t=>String(t||'').trim().normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const aliases={title:['animetitel','titel','anime','romaji','japanischertitel','werwaseps'],
  english:['enganimetitel','englishtitel','english','englischertitel','animetiteljp'],
  time:['uhrzeit','zeit','time','beginnzeit','uhrzeitfurep'],day:['tag','wochentag','weekday','day'],
  start:['startdatum','startdate','starttermin','start','premiere','beginn','erstsendung','tagfurstart','airdate']};
 const meta=new Set([...Object.values(aliases).flat(),'sort','slot','wo','status','folge','episode']);
 const heads=rows.map((row,i)=>({i,header:row.map(x=>String(x||'').trim()),norm:row.map(normalize)}));
 const head=heads.find(h=>h.norm.some(n=>aliases.title.includes(n)));
 if(!head)return null;
 const col=name=>head.norm.findIndex(n=>aliases[name].includes(n));
 const titleCol=col('title'),englishCol=col('english'),dayCol=col('day'),timeCol=col('time');
 const cols=head.header.map((name,i)=>({name,i})).filter(c=>c.name&&!meta.has(normalize(c.name))
    && !['Crunch/Waka','Crunch/Pirat','Platform','Dropped','Cover Image','My Anime List ID'].includes(c.name));
 const shows=[];
 for(const row of rows.slice(head.i+1)){
  const title=String(row[titleCol]||'').trim();
  if(!title)continue;
  // Keep the original column names. If an old sheet contains Ryo and Marvin as
  // two separate columns, they remain two people. MaRyo stays a shared column.
  const people=cols.filter(c=>/^(ja|yes|yeah|yep|true|vielleicht|maybe|try|wenn belly)/i.test(String(row[c.i]||'').trim())).map(c=>c.name);
  shows.push({title,english:englishCol<0?'':String(row[englishCol]||'').trim(),
   day:dayCol<0?'':String(row[dayCol]||'').trim(),
   time:timeCol<0?'':String(row[timeCol]||'').trim(),people});
 }
 return {...tab,start:seasonDate(tab),shows};
}
async function loadArchive(){
 museumStatus('Lade das Archivverzeichnis …');
 const cachedKey='museum.seasons.v6';
 try{
  const existing=JSON.parse(localStorage.getItem(cachedKey)||'null');
  if(existing&&Date.now()-existing.at<86400000&&Array.isArray(existing.data)&&existing.data.length){
   archive=existing.data;allLoaded=true;museumStatus(archive.length+' alte Guckplan-Seasons im Museum · gespeicherter Stand.');
   setupPerspective();museumStats();renderSeasons();return;
  }
 }catch{}
 const cfg=await fetch('config.json',{cache:'no-cache'}).then(r=>r.ok?r.json():{});
 if(!cfg.sheetsKey)throw Error('Google Sheets API-Schlüssel fehlt.');
 const root='https://sheets.googleapis.com/v4/spreadsheets/'+sheetId,auth='key='+encodeURIComponent(cfg.sheetsKey);
 const meta=await fetch(root+'?fields=sheets(properties(sheetId,title))&'+auth,{signal:AbortSignal.timeout(12000)});
 if(!meta.ok)throw Error('Google Sheets Archiv nicht erreichbar (HTTP '+meta.status+').');
 const sheets=(await meta.json()).sheets||[];
 const now=new Date(),currentSeason=Date.UTC(now.getFullYear(),Math.floor(now.getMonth()/3)*3,1);
 const tabs=chooseArchiveTabs(sheets.map(s=>({title:s.properties?.title,gid:s.properties?.sheetId})),currentSeason);
 if(!tabs.length)throw Error('Keine historischen Guckplan-Tabs gefunden.');
 let cursor=0,done=0,failed=0,uncertain=0;
 const loaded=[];
 const worker=async()=>{while(cursor<tabs.length){
  const tab=tabs[cursor++];
  try{
   const range=encodeURIComponent("'"+tab.title.replace(/'/g,"''")+"'!A1:AZ300");
   const res=await fetch(root+'/values/'+range+'?'+auth,{signal:AbortSignal.timeout(15000)});
   if(!res.ok)throw Error(String(res.status));
   const plan=parsePlan(tab,(await res.json()).values||[]);
   if(!plan||!plan.shows.length)failed++;
   else if(tab.legacy&&!isLegacyWatchPlan(plan))uncertain++;
   else loaded.push(plan);
  }catch{failed++;}
  done++;
  museumStatus('Inventur läuft: '+done+' / '+tabs.length+' Seasons geprüft …');
 }};
 await Promise.all([worker(),worker(),worker()]);
 archive=loaded.sort((a,b)=>a.start-b.start);allLoaded=true;
 if(!archive.length)throw Error('Die Archivtabellen konnten nicht gelesen werden.');
 museumStatus(archive.length+' Guckplan-Seasons · '+archive.reduce((n,t)=>n+getShows(t).length,0)+' archivierte Anime-Einträge'+(failed?' · '+failed+' Tabs nicht lesbar':'')+(uncertain?' · '+uncertain+' ältere Pläne nicht eindeutig':'')+'.');
 try{localStorage.setItem(cachedKey,JSON.stringify({at:Date.now(),data:archive}));}catch{}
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
