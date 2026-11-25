'use strict';
// Shared Season Club. The server owns predictions, deadlines and draft uniqueness.
// This browser is never the source of truth for a group submission.
// The shared common.js already provides the $() element helper.
const seasons={winter:'Winter',spring:'Frühling',summer:'Sommer',fall:'Herbst'};
const months={winter:0,spring:3,summer:6,fall:9};
const questions=[
 ['favorite','🏆 Wer wird euer Liebling?','Tippe auf den zukünftigen Season-Favoriten.'],
 ['surprise','✨ Die große Überraschung','Welcher Anime wird besser als erwartet?'],
 ['disappointment','🌧 Die Enttäuschung','Welcher Hype hält am Ende nicht stand?'],
 ['underdog','💎 Geheimtipp','Welchen Anime werden andere übersehen?']
];
let catalog={},entries=[],jar=null,draft=null,api='',selected=[],person='',updating=false,clubConnected=false,clubConnectionError='',draftSelectionOwner='',sequelChecking=false;
const sequelTitle=title=>/(?:\b(?:season|staffel|part|cour|saison)\s*(?:[2-9]|1[0-9])\b|\b(?:[2-9](?:nd|rd|th)?|1[0-9](?:th)?)\s*(?:season|part|cour)\b|\b(?:second|third|fourth|fifth)\s+season\b|\b(?:II|III|IV|V)\s*$)/i.test(String(title||''));
const excludedSequels=new Set();
let sequelCheckError='',draftSaveError='';
async function checkDraftSequels(){
  sequelChecking=true;sequelCheckError='';drawDraft();
  const ids=entries.map(e=>e.id);
  const cacheKey='club.sequelCheck.v1:'+selectedSeason();
  let cached=null;
  try{cached=JSON.parse(sessionStorage.getItem(cacheKey)||'null');}catch{}
  if(cached&&Date.now()-cached.at<12*3600000&&Array.isArray(cached.ids)){
    cached.ids.forEach(id=>excludedSequels.add(id));
    sequelChecking=false;drawDraft();return;
  }
  const found=[];
  const query='query($ids:[Int]){ Page(perPage:50){ media(id_in:$ids,type:ANIME){ id relations { edges { relationType } } } } }';
  try{
    for(let i=0;i<ids.length;i+=50){
      const batch=ids.slice(i,i+50);
      const res=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({query,variables:{ids:batch}}),signal:AbortSignal.timeout(12000)});
      if(!res.ok)throw Error('AniList HTTP '+res.status);
      const data=(await res.json()).data?.Page?.media;
      if(!Array.isArray(data)||batch.some(id=>!data.some(e=>e?.id===id)))throw Error('AniList liefert unvollständige Anime-Daten');
      for(const entry of data)if(entry.relations?.edges?.some(e=>e.relationType==='PREQUEL')){
        excludedSequels.add(entry.id);found.push(entry.id);
      }
    }
    try{sessionStorage.setItem(cacheKey,JSON.stringify({at:Date.now(),ids:found}));}catch{}
  }catch(e){sequelCheckError=e.message||'AniList nicht erreichbar';}
  finally{sequelChecking=false;drawDraft();}
}
const idOf=x=>Number(String(x.cover||'').match(/\/cover\/(?:small|medium|large)\/bx?(\d+)-/)?.[1])||0;
const cover=x=>/^https:\/\/s4\.anilist\.co\//.test(x?.cover||'')?x.cover:'';
const label=x=>x?.english||x?.romaji||'Unbekannt';
const safeError=async res=>{const data=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(new Error(data.error||'HTTP '+res.status),{status:res.status});return data;};
function yearSeason(key){
 const [s,y]=key.split('-');
 return seasons[s]+' '+y;
}
function seasonStart(key){const [s,y]=key.split('-');return Date.UTC(Number(y),months[s],1);}
function seasonEnd(key){const [s,y]=key.split('-');return Date.UTC(Number(y),months[s]+3,1);}
function countdown(key,kind){
 const now=Date.now(),start=seasonStart(key),end=seasonEnd(key);
 if(now>=end)return kind==='jar'?'✦ Die Jar ist geöffnet – eure Vorhersagen sind sichtbar!':'Die Season ist abgeschlossen · endgültiger Punktestand hängt von den AniList-Wertungen ab.';
 if(now>=start)return kind==='jar'?'🔒 Versiegelt bis zum Ende der Season.':'🔒 Draft geschlossen · echte AniList-Wertungen laufen ein.';
 return '✦ Einsendeschluss vor Season-Start: '+new Date(start).toLocaleDateString('de-DE',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'});
}
function status(text){$('clubStatus').textContent=text;}
function options(select,value=''){
 select.replaceChildren(new Option('Anime wählen',''));
 for(const e of entries)select.add(new Option(label(e),String(e.id)));
 select.value=value;
}
function selectedSeason(){return $('clubSeason').value;}
function catalogFor(key){
 // leftovers from the season before (second cours, shows that started in the autumn) don't count
 const [name,year]=key.split('-'),order=['winter','spring','summer','fall'],i=order.indexOf(name);
 const before=new Set((catalog[i?order[i-1]+'-'+year:'fall-'+(Number(year)-1)]||[]).map(idOf).filter(Boolean));
 const early=seasonStart(key)-14*86400000;
 entries=(catalog[key]||[]).map(x=>({...x,id:idOf(x)})).filter(x=>x.id&&!before.has(x.id)&&!(x.premiere*1000<early));
 entries=[...new Map(entries.map(x=>[x.id,x])).values()].sort((a,b)=>label(a).localeCompare(label(b),'de'));
 for(const x of entries)if(sequelTitle(x.english)||sequelTitle(x.romaji))excludedSequels.add(x.id);
}
function groupHeaders(body=false){
 return {'X-Group-Code':savedGroupCode(),...(body&&{'Content-Type':'application/json'}),...(person&&Identity.headers(person))};
}
async function request(kind,body){
 const season=yearSeason(selectedSeason());
 const url=api+'/club';
 const res=await fetch(body?url:url+'?kind='+encodeURIComponent(kind)+'&season='+encodeURIComponent(season),
  body?{method:'POST',headers:groupHeaders(true),body:JSON.stringify({...body,kind,season,person})}:{headers:groupHeaders(),cache:'no-store'});
 return safeError(res);
}
function toggleTab(which){
 const jarActive=which==='jar';
 $('jarPanel').hidden=!jarActive;$('draftPanel').hidden=jarActive;
 $('tabJar').setAttribute('aria-selected',String(jarActive));
 $('tabDraft').setAttribute('aria-selected',String(!jarActive));
}
function drawJar(){
 const key=selectedSeason(),locked=Date.now()>=seasonStart(key),revealed=Date.now()>=seasonEnd(key);
 $('jarTimer').textContent=countdown(key,'jar');
 $('jarRoster').replaceChildren();
 for(const p of jar?.submitted||[]){const pill=document.createElement('span');pill.textContent='✓ '+p+' hat versiegelt';$('jarRoster').append(pill);}
 $('jarQuestions').replaceChildren();
 let ownPicks={};
 try{ownPicks=JSON.parse(localStorage.getItem('club.jar.own:'+key+':'+person)||'{}')||{};}catch{}
 $('jarForm').hidden=revealed;
 $('jarResults').hidden=!revealed;
 if(revealed){
  $('jarResults').replaceChildren();
  const list=document.createElement('div');list.className='club-reveal';
  for(const [p,picks] of Object.entries(jar?.entries||{})){
   const card=document.createElement('article'),heading=document.createElement('b');heading.textContent='✦ '+p;card.append(heading);
   for(const [id,title] of questions){
    const line=document.createElement('p');
    line.textContent=title+' — '+label(entries.find(e=>e.id===picks[id]));card.append(line);
   }
   list.append(card);
  }
  if(!list.children.length){const empty=document.createElement('p');empty.textContent='Keine eingereichten Vorhersagen.';list.append(empty);}
  $('jarResults').append(list);
  return;
 }
 for(const [id,title,description] of questions){
  const box=document.createElement('label');box.className='club-question';
  const h=document.createElement('strong');h.textContent=title;
  const desc=document.createElement('small');desc.textContent=description;
  const select=document.createElement('select');select.dataset.category=id;select.required=true;
  options(select,ownPicks[id] ? String(ownPicks[id]) : '');select.disabled=locked;
  box.append(h,desc,select);$('jarQuestions').append(box);
 }
 $('jarSave').disabled=locked||!Identity.canAct(person)||!api;
 $('jarSave').textContent=locked?'Vorhersagen sind versiegelt':'Meine Vorhersagen versiegeln ✦';
}
const scoreCache=new Map();
async function loadScores(){
 if(Date.now()<seasonStart(selectedSeason())||!draft?.teams)return;
 const ids=[...new Set(Object.values(draft.teams).flat())].filter(Number.isSafeInteger);
 const missing=ids.filter(id=>!scoreCache.has(id));
 if(!missing.length)return;
 // AniList's public rating is shown as a live snapshot; unscored shows are not awarded invented points.
 const query='query($ids:[Int]){ Page(perPage:50){ media(id_in:$ids,type:ANIME){ id averageScore } } }';
 for(let i=0;i<missing.length;i+=50){
  try{
   const res=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({query,variables:{ids:missing.slice(i,i+50)}})});
   if(!res.ok)continue;
   const data=(await res.json()).data?.Page?.media||[];
   for(const e of data)scoreCache.set(e.id,Number(e.averageScore)||0);
  }catch{}
 }
 drawDraftStandings();
}
function drawDraftStandings(){
 const node=$('draftStandings');node.replaceChildren();
 const teams=Object.entries(draft?.teams||{}).sort(([a,idsA],[b,idsB])=>{
   const avg=ids=>{const scores=ids.map(id=>scoreCache.get(id)).filter(x=>x>0);return scores.length?scores.reduce((x,y)=>x+y,0)/scores.length:0;};
   return avg(idsB)-avg(idsA)||a.localeCompare(b,'de');
 });
 for(const [owner,ids] of teams){
  const box=document.createElement('article');box.className='club-team';
  const title=document.createElement('strong');title.textContent='★ '+owner;box.append(title);
  const start=Date.now()>=seasonStart(selectedSeason());
  if(start){
   const score=document.createElement('span');score.className='club-score';
   const values=ids.map(id=>scoreCache.get(id)).filter(x=>x>0);
   score.textContent=values.length?String(Math.round(values.reduce((a,b)=>a+b,0)/values.length)):'–';
   const small=document.createElement('small');small.textContent=values.length?'Ø AniList Score aus '+values.length+' bewerteten Picks':'Noch kein AniList-Score verfügbar';
   box.append(score,small);
  }
  const list=document.createElement('ul');
  for(const id of ids){const li=document.createElement('li');li.textContent=label(entries.find(e=>e.id===id));list.append(li);}
  box.append(list);node.append(box);
 }
 if(!node.children.length)node.textContent='Noch keine Teams eingereicht.';
}
function drawDraft(){
 const key=selectedSeason(),locked=Date.now()>=seasonStart(key);
 const ownerKey=key+':'+person;
 if(draftSelectionOwner!==ownerKey){
   draftSelectionOwner=ownerKey;
   selected=[...(draft?.teams?.[person]||[])];
   try{if(!selected.length)selected=JSON.parse(sessionStorage.getItem('club.draft.draft:'+ownerKey)||'[]');}catch{}
 }
 selected=selected.filter(id=>entries.some(e=>e.id===id)&&!excludedSequels.has(id));
 const saveDraft=()=>{try{sessionStorage.setItem('club.draft.draft:'+ownerKey,JSON.stringify(selected));}catch{}};
 $('draftTimer').textContent=countdown(key,'draft');
 drawDraftStandings();
 const mine=draft?.teams?.[person]||[];
 const picked=new Map(Object.entries(draft?.teams||{}).flatMap(([p,ids])=>ids.map(id=>[id,p])));
 const box=$('draftChoices');box.replaceChildren();
 for(const e of entries){
  if(excludedSequels.has(e.id))continue;
  const owner=picked.get(e.id),mine=owner===person;
  const btn=document.createElement('button');btn.type='button';btn.className='club-draft-choice';
  btn.dataset.id=String(e.id);
  btn.setAttribute('aria-pressed',String(selected.includes(e.id)));
  btn.disabled=locked||!!(owner&&!mine)||!Identity.canAct(person);
  const picture=cover(e);
  if(picture){const img=document.createElement('img');img.src=picture;img.alt='';img.loading='lazy';btn.append(img);}
  const text=document.createElement('span');text.textContent=label(e)+(owner&&!mine?' · '+owner:'');btn.append(text);
  btn.addEventListener('click',()=>{
   if(selected.includes(e.id))selected=selected.filter(id=>id!==e.id);
   else if(selected.length<4)selected.push(e.id);
   else {status('Jedes Team hat höchstens vier Anime.');return;}
   box.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(selected.includes(Number(b.dataset.id)))));
   saveDraft();draftSaveError='';
   drawDraftSave(locked);
  });
  box.append(btn);
 }
 drawDraftSave(locked);
}
// the save button and its hint: after every pick too, not only when the list is drawn
function drawDraftSave(locked){
 const verified=!!person&&Identity.canAct(person);
 const hint=$('draftSaveHint'),retry=$('draftRetry');
 const problem=locked?'Der Draft ist seit Season-Beginn geschlossen.'
   : !person?'Bitte oben zuerst „Du bist“ auswählen.'
   : !verified?'Bitte deine Identität oben bestätigen oder dein verbundenes Konto auf der Hauptseite anmelden.'
   : !api?'Keine Verbindung zum Season-Worker konfiguriert.'
   : !clubConnected?'Die gemeinsame Speicherung ist gerade nicht erreichbar. '+(clubConnectionError||'Verbindung prüfen.')
   : sequelChecking?'Prüfe Anime auf Fortsetzungen …'
   : sequelCheckError?'Fortsetzungsprüfung fehlt: '+sequelCheckError+'. Bitte erneut prüfen.'
   : !selected.length?'Wähle bis zu vier neue Anime (keine Fortsetzungen).'
   : draftSaveError?'Nicht gespeichert: '+draftSaveError
   : 'Bereit: '+selected.length+' von 4 Anime · Fortsetzungen sind ausgeschlossen.';
 $('draftSave').disabled=locked||!verified||!clubConnected||sequelChecking||!!sequelCheckError||!selected.length;
 $('draftSave').textContent=locked?'Draft geschlossen':'Team speichern ('+selected.length+'/4)';
 hint.textContent=problem;
 retry.hidden=locked||(!api?true:clubConnected&&!sequelCheckError);
 retry.textContent=sequelCheckError?'↻ Fortsetzungen prüfen':'↻ Verbindung prüfen';
}
async function load(){
 if(updating)return;updating=true;
 status('Lade Gruppenspiele …');
 clubConnected=false;clubConnectionError='';
 catalogFor(selectedSeason());scoreCache.clear();
 drawDraft();
 void checkDraftSequels();
 try{
  if(!api)throw Error('Der Season-Worker ist nicht konfiguriert.');
  const [j,d]=await Promise.all([request('jar'),request('draft')]);
  jar=j;draft=d;clubConnected=true;
  drawJar();drawDraft();
  status('Aktueller Gruppenstand geladen · '+yearSeason(selectedSeason()));
  void loadScores();
 }catch(error){
  clubConnected=false;clubConnectionError=error.message;drawJar();drawDraft();
  if(error.status===401){Identity.askGroupCode($('clubAccess'),()=>load());status('Gruppencode benötigt. Bitte denselben Code wie in Season Preview eingeben.');}
  else status('Gruppenspiele noch nicht erreichbar: '+error.message+(error.status===404?' · Der Worker muss zuerst aktualisiert werden.':''));
  $('jarSave').disabled=true;drawDraft();
 }finally{updating=false;}
}
async function setupPeople(){
 await Identity.ready;
 const result=await Promise.allSettled([fetch('wrapped-profiles.json').then(r=>r.json()),fetch('backup/sheet/index.json').then(r=>r.json())]);
 const data=result[0].status==='fulfilled'?result[0].value:{};
 const members=new Set(Object.keys(data).flatMap(p=>p==='MaRyo'?['Ryo','Marvin']:[p]));
 const index=result[1].status==='fulfilled'?result[1].value:null;
 for(const tab of index?.tabs||[])if(tab.name.startsWith('Guckplan '))for(const name of Object.keys(tab.colors||{}))
  if(!['Sort','Slot','Anime Titel','Eng Anime Titel','Startdatum','Wo','Tag','Uhrzeit'].includes(name))
   (name==='MaRyo'?['Ryo','Marvin']:[name]).forEach(p=>members.add(p));
 for(const p of [...members].sort((a,b)=>a.localeCompare(b,'de'))) $('clubPerson').add(new Option(p,p));
 const candidates=Identity.myPeople();
 person=candidates[0]||localStorage.getItem('ownPerson')||'';
 if(!members.has(person))person='';
 $('clubPerson').value=person;
 renderIdentity();
}
function renderIdentity(){
 person=$('clubPerson').value;
 Identity.draw($('clubIdentity'),person,()=>{drawJar();drawDraft();});
}
async function start(){
 const data=await fetch('seasons.json',{cache:'no-cache'}).then(r=>r.json());
 catalog=data?.seasons||{};
 const now=Date.now();
 const keys=Object.keys(catalog).filter(key=>/^(winter|spring|summer|fall)-\d{4}$/.test(key)).sort((a,b)=>seasonStart(a)-seasonStart(b));
 const next=keys.find(key=>seasonStart(key)>now&&catalog[key]?.length)||keys.findLast(key=>catalog[key]?.length);
 for(const key of keys.filter(key=>catalog[key]?.length))$('clubSeason').add(new Option(yearSeason(key),key));
 $('clubSeason').value=next||'';
 const settings=await config();api=settings.previewVotesUrl||'';
 await setupPeople();
 await load();
}
$('tabJar').onclick=()=>toggleTab('jar');
$('tabDraft').onclick=()=>toggleTab('draft');
$('clubPerson').onchange=()=>{renderIdentity();drawJar();drawDraft();};
$('clubSeason').onchange=()=>load();
$('clubReload').onclick=()=>load();
$('draftRetry').onclick=()=>sequelCheckError?checkDraftSequels():load();
$('jarForm').onsubmit=async event=>{
 event.preventDefault();
 if(!person||!Identity.canAct(person)){status('Bitte zuerst deine Person bestätigen.');return;}
 const picks=Object.fromEntries([...$('jarQuestions').querySelectorAll('select')].map(s=>[s.dataset.category,Number(s.value)]));
 if(Object.values(picks).some(v=>!v)){status('Bitte alle vier Fragen beantworten.');return;}
 if(!confirm('Die vier Vorhersagen für '+yearSeason(selectedSeason())+' versiegeln? Änderungen sind nur bis Season-Start möglich.'))return;
 $('jarSave').disabled=true;
 try{jar=await request('jar',{picks});try{localStorage.setItem('club.jar.own:'+selectedSeason()+':'+person,JSON.stringify(picks));}catch{}drawJar();status('Deine Vorhersagen wurden auf dem Server versiegelt.');}
 catch(error){status('Nicht gespeichert: '+error.message);}finally{drawJar();}
};
$('draftSave').onclick=async()=>{
 if(!person||!Identity.canAct(person)){status('Bitte zuerst deine Person bestätigen.');return;}
 if(!selected.length){status('Wähle mindestens einen Anime für dein Team.');return;}
 $('draftSave').disabled=true;
 try{draft=await request('draft',{ids:selected});draftSaveError='';try{sessionStorage.removeItem('club.draft.draft:'+draftSelectionOwner);}catch{}drawDraft();status('Dein Team ist gruppenweit gespeichert.');}
 catch(error){draftSaveError=error.message;status('Team nicht gespeichert: '+error.message+' · aktualisiere die Liste.');}
 finally{drawDraft();}
};
start().catch(e=>status('Season Club konnte nicht gestartet werden: '+e.message));
