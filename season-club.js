'use strict';
// Shared Season Club. The server owns predictions, deadlines and draft uniqueness.
// This browser is never the source of truth for a group submission.
// The shared common.js already provides the $() element helper.
let catalog={},entries=[],jar=null,draft=null,api='',selected=[],person='',updating=false,clubConnected=false,clubConnectionError='',draftSelectionOwner='',sequelIds={};
const excludedSequels=new Set();
// sequels per season (AniList PREQUEL), worked out on GitHub: season-sequels.json; the helper checks again on save
let draftSaveError='',draftTakenNote='';
const safeError=async res=>{const data=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(new Error(data.error||'HTTP '+res.status),{status:res.status});return data;};
function status(text){$('clubStatus').textContent=text;}
function options(select,value=''){
 select.replaceChildren(new Option('Anime wählen',''));
 for(const e of entries)select.add(new Option(label(e),String(e.id)));
 select.value=value;
}
function selectedSeason(){return $('clubSeason').value;}
function catalogFor(key){
 const club=clubEntries(catalog,key,sequelIds);
 entries=club.entries;
 for(const id of club.sequels)excludedSequels.add(id);
}
// the votes helper's club data (jar, draft) and the tabs; lost in 1855f0d, which broke the whole page
function groupHeaders(body=false){
 return memberHeaders({...(body&&{'Content-Type':'application/json'}),...(person&&Identity.headers(person))});
}
async function request(kind,body){
 const season=yearSeason(selectedSeason());
 const url=api+'/club';
 const res=await fetch(body?url:url+'?kind='+encodeURIComponent(kind)+'&season='+encodeURIComponent(season)+(person&&Identity.canAct(person)?'&person='+encodeURIComponent(person):''),
  body?{method:'POST',headers:groupHeaders(true),body:JSON.stringify({...body,kind,season,person})}:{headers:groupHeaders(),cache:'no-store',signal:AbortSignal.timeout(15000)});
 return safeError(res);
}
function toggleTab(which){
 for(const [tab,panel,name] of [['tabJar','jarPanel','jar'],['tabDraft','draftPanel','draft'],['tabBets','betsPanel','bets']]){
  $(panel).hidden=which!==name;$(tab).setAttribute('aria-selected',String(which===name));
 }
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
   // decided at the Awards' Auflösen (votes helper): ✓ for a hit, the right answer after a miss
   const result=jar?.result;
   for(const [id,title] of questions){
    const line=document.createElement('p');
    line.textContent=title+' — '+label(entries.find(e=>e.id===picks[id]));
    if(result?.[id]){const mark=document.createElement('b');const hit=picks[id]===result[id];mark.className=hit?'club-hit':'club-miss';
     mark.textContent=hit?' ✓':' ✕ richtig: '+label(entries.find(e=>e.id===result[id]));line.append(mark);}
    card.append(line);
   }
   if(result?.hits&&p in result.hits){const sum=document.createElement('small');sum.textContent=result.hits[p]+' von 4 richtig'+(result.hits[p]?' · +'+result.hits[p]*result.paid+' Taler':'');card.append(sum);}
   list.append(card);
  }
  if(!list.children.length){const empty=document.createElement('p');empty.textContent='Keine eingereichten Vorhersagen.';list.append(empty);}
  const how=document.createElement('p');how.className='club-foot';
  how.textContent=jar?.result?'Entschieden beim Auflösen der Awards: Liebling = Anime der Season, Überraschung = Größte Überraschung, Enttäuschung = eure schwächste Wertung, Geheimtipp = eure beste Wertung unter den weniger bekannten Anime. Jeder Treffer bringt '+jar.result.paid+' Taler.'
   :'Wer richtig lag, entscheidet sich beim Auflösen der Awards dieser Season.';
  $('jarResults').append(list,how);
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
   const data=(await anilist(query,{ids:missing.slice(i,i+50)}))?.Page?.media||[];
   for(const e of data)scoreCache.set(e.id,Number(e.averageScore)||0);
  }catch{}
 }
 drawDraftStandings();
}
// Anime Draft (weekly snake draft): you keep one ranked list. Every Tuesday at midnight the server settles the round
// in a drawn snake order: the top of your list that is still free becomes your pick; the rest is your fallback wish list.
// A show can belong to at most two teams. Lists stay secret until the round locks; only the results are shown.
const berlinDate=(ms,opts)=>new Date(ms).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',...opts});
const lastDay=ms=>ms-1; // a lock is Berlin midnight: the last day to pick is the day before
let draftTake=null,draftDirty=false,draftTimer=0,draftSaving=false;
function draftOwners(id){return Number(draft?.owners?.[id])||0;}
function draftTeam(p=person){return draft?.teams?.[p]||[];}
function draftAllowed(){
 if(draft?.mine)return draft.mine.allowed;
 return Math.max(0,Math.min(draft?.round||0,draft?.teamSize||4)-draftTeam().length);
}
function drawDraftStandings(){
 const node=$('draftStandings');node.replaceChildren();
 const teams=Object.entries(draft?.teams||{}).filter(([,ids])=>ids.length).sort(([a,idsA],[b,idsB])=>{
   return teamScore(idsB,scoreCache).avg-teamScore(idsA,scoreCache).avg||a.localeCompare(b,'de');
 });
 for(const [owner,ids] of teams){
  const box=document.createElement('article');box.className='club-team';
  const title=document.createElement('strong');const who=document.createElement('a');who.href='profil.html?p='+encodeURIComponent(owner);who.className='club-who';who.textContent=owner;title.append('★ ',who);box.append(title);
  if(Date.now()>=seasonStart(selectedSeason())){
   const score=document.createElement('span');score.className='club-score';
   const team=teamScore(ids,scoreCache);
   score.textContent=team.count?String(Math.round(team.avg)):'–';
   const small=document.createElement('small');small.textContent=team.count?'Ø AniList Score aus '+team.count+' bewerteten Picks':'Noch kein AniList-Score verfügbar';
   box.append(score,small);
  }
  const list=document.createElement('ul');
  for(const id of ids){const li=document.createElement('li');li.textContent=label(entries.find(e=>e.id===id));list.append(li);}
  box.append(list);node.append(box);
 }
 if(!node.children.length)node.textContent=draft?.settled?'Noch keine Picks.':'Die Teams erscheinen, sobald die erste Runde am Dienstag feststeht.';
}
function drawDraftInfo(){
 const info=$('draftTimer'),d=draft;
 if(!d){info.textContent=countdown(selectedSeason(),'draft');return;}
 if(!d.locks?.length){info.textContent='Der Draft startet, sobald der erste Starttermin der Season feststeht.';return;}
 const n=d.locks.length,now=Date.now();
 if(now<d.opens)info.textContent='✦ Der Draft öffnet am '+berlinDate(d.opens,{weekday:'long',day:'numeric',month:'long'})+' · '+n+' Runden, jeden Dienstag eine.';
 else if(d.open)info.textContent='✦ Runde '+d.round+' von '+n+' · Picks bis '+berlinDate(lastDay(d.locks[d.round-1]),{weekday:'short',day:'numeric',month:'short'})+' 23:59 · Die Runde wird in der Nacht auf Dienstag ausgelost.';
 else info.textContent='Draft abgeschlossen · '+d.settled+' von '+n+' Runden ausgewertet.';
 const people=$('draftJoined');people.replaceChildren();
 for(const p of d.joined||[]){const pill=document.createElement('a');pill.href='profil.html?p='+encodeURIComponent(p);pill.className='club-who';pill.textContent='✓ '+p;people.append(pill);}
 const rounds=$('draftRounds');rounds.replaceChildren();
 for(const r of [...(d.rounds||[])].reverse()){
  const box=document.createElement('details');box.className='club-round';box.open=r.round===d.settled;
  const head=document.createElement('summary');head.textContent='Runde '+r.round+' · ausgelost am '+berlinDate(r.lockedAt,{day:'numeric',month:'short'})+' · Reihenfolge: '+r.order.join(' → ');
  const list=document.createElement('ol');
  for(const pick of r.picks){const li=document.createElement('li');li.textContent=pick.person+': '+label(entries.find(e=>e.id===pick.id))+(pick.granted?' (nachgetragen)':pick.extra?' (nachgeholt)':'');
   // the owner can take a pick added by hand off again
   if(pick.granted&&d.owner&&person===d.owner&&Identity.canAct(person)&&clubConnected){const b=document.createElement('button');b.type='button';b.className='club-button club-ungrant';b.textContent='Entfernen';
    b.onclick=async()=>{if(!(await askConfirm(label(entries.find(e=>e.id===pick.id))+' bei '+pick.person+' wieder entfernen?','Entfernen')))return;
     try{draft=await request('draft',{action:'ungrant',to:pick.person,id:pick.id});status('Entfernt.');}catch(error){status(failText(error,'Nicht entfernt'));}finally{drawDraft();}};li.append(' ',b);}
   list.append(li);}
  if(!r.picks.length){const li=document.createElement('li');li.textContent='Keine Picks in dieser Runde.';list.append(li);}
  box.append(head,list);rounds.append(box);
 }
}
// "Pick nachtragen": only the owner (confirmed), once a round is settled; the helper checks it again
function drawDraftGrant(){
 const box=$('draftGrantBox'),d=draft;
 box.hidden=!(d?.owner&&person===d.owner&&Identity.canAct(person)&&clubConnected&&d.rounds?.length);
 if(box.hidden)return;
 const fill=(id,options)=>{const sel=$(id),keep=sel.value;sel.replaceChildren(...options.map(([v,t])=>new Option(t,String(v))));if(keep&&options.some(([v])=>String(v)===keep))sel.value=keep;};
 fill('draftGrantTo',[...$('clubPerson').options].map(o=>[o.value,o.textContent]).filter(([v])=>v));
 fill('draftGrantAnime',entries.map(e=>[e.id,label(e)]));
 fill('draftGrantRound',d.rounds.map(r=>[r.round,String(r.round)]));
}
// leaving with a list that was changed but not saved: the browser asks first (Marvin's lost list, Dec 2026)
addEventListener('beforeunload',event=>{if(draftDirty&&draft?.open&&Identity.canAct(person)){event.preventDefault();event.returnValue='';}});
$('draftGrant').onsubmit=async event=>{
 event.preventDefault();
 const to=$('draftGrantTo').value,id=Number($('draftGrantAnime').value),round=Number($('draftGrantRound').value);
 try{
  draft=await request('draft',{action:'grant',to,id,round});
  status('Nachgetragen: '+label(entries.find(e=>e.id===id))+' für '+to+' in Runde '+round+'.');
 }catch(error){status(failText(error,'Nicht nachgetragen'));}
 finally{drawDraft();}
};
function drawDraft(){
 const key=selectedSeason(),ownerKey=key+':'+person;
 if(draftSelectionOwner!==ownerKey||!draftDirty){
  if(draftSelectionOwner!==ownerKey){draftDirty=false;draftSaveError='';}
  draftSelectionOwner=ownerKey;
  selected=[...(draft?.mine?.list||[])];draftTake=draft?.mine?.take??null;
  // a list not sent yet (closed tab, no connection) comes back, unless the server has a newer one (another device)
  try{const local=JSON.parse(localStorage.getItem('club.draft.list:'+ownerKey)||'null');
   if(local&&Array.isArray(local.list)&&draft?.open&&!(Date.parse(draft?.mine?.at||0)>=(local.at||0))){selected=local.list;draftTake=local.take??null;draftDirty=true;queueDraftSave(1000);}
   else if(local)localStorage.removeItem('club.draft.list:'+ownerKey);}catch{}
 }
 // shows you already have, or that two teams already took, leave the list: the server would skip them anyway
 const mine=new Set(draftTeam()),max=draft?.maxOwners||2;
 const gone=selected.filter(id=>!mine.has(id)&&draftOwners(id)>=max);
 selected=selected.filter(id=>entries.some(e=>e.id===id)&&!excludedSequels.has(id)&&!mine.has(id)&&draftOwners(id)<max);
 draftTakenNote=gone.map(id=>label(entries.find(e=>e.id===id))).join(', ');
 drawDraftInfo();drawDraftStandings();drawDraftGrant();
 const open=!!draft?.open,can=open&&!!person&&Identity.canAct(person)&&clubConnected;
 // your ranked list
 const listNode=$('draftList');listNode.replaceChildren();
 const allowed=draftAllowed(),take=draftTake==null?allowed:Math.min(draftTake,allowed);
 selected.forEach((id,i)=>{
  const e=entries.find(x=>x.id===id),li=document.createElement('li');
  li.className='club-list-item'+(i<take?' is-pick':'');
  const rank=document.createElement('b');rank.textContent=i<take?'Pick':String(i+1);
  const name=document.createElement('span');name.textContent=label(e)+(draftOwners(id)?' · 1× vergeben':'');
  const tools=document.createElement('span');tools.className='club-list-tools';
  for(const [text,title,fn,off] of [['↑','Nach oben',()=>{[selected[i-1],selected[i]]=[selected[i],selected[i-1]];},i===0],
   ['↓','Nach unten',()=>{[selected[i+1],selected[i]]=[selected[i],selected[i+1]];},i===selected.length-1],
   ['✕','Entfernen',()=>{selected.splice(i,1);},false]]){
   const b=document.createElement('button');b.type='button';b.textContent=text;b.title=title;b.setAttribute('aria-label',title+': '+label(e));b.disabled=off||!can;
   b.onclick=()=>{fn();draftChanged();};tools.append(b);
  }
  li.append(rank,name,tools);listNode.append(li);
 });
 if(!selected.length){const li=document.createElement('li');li.className='club-list-empty';li.textContent=open?'Noch leer: unten Anime antippen, um sie in deiner Wunsch-Reihenfolge hinzuzufügen.':'Keine Liste.';listNode.append(li);}
 // this week's picks: bank them for later rounds with 0
 $('draftTake').hidden=!open||allowed<1;
 $('draftTakeValue').textContent=String(take);
 $('draftTakeMinus').disabled=!can||take<=0;$('draftTakePlus').disabled=!can||take>=allowed;
 $('draftTakeHint').textContent=allowed>1?'Du hast '+(allowed-1)+' Pick'+(allowed>2?'s':'')+' gespart. Zusätzliche Picks kommen nach den regulären Picks aller anderen.'
  :take===0?'Diese Woche pausierst du und sparst den Pick für später.':'Mit 0 sparst du den Pick für eine spätere Runde.';
 // all new shows: tap to add or remove
 const box=$('draftChoices');box.replaceChildren();
 for(const e of entries){
  if(excludedSequels.has(e.id))continue;
  const owned=draftOwners(e.id),full=owned>=max,have=mine.has(e.id);
  const btn=document.createElement('button');btn.type='button';btn.className='club-draft-choice';btn.dataset.id=String(e.id);
  btn.setAttribute('aria-pressed',String(selected.includes(e.id)));
  btn.disabled=!can||full||have;
  const picture=cover(e);
  if(picture){const img=document.createElement('img');img.src=picture;img.alt='';img.loading='lazy';btn.append(img);}
  const text=document.createElement('span');text.textContent=label(e);
  if(owned||have){const tag=document.createElement('small');tag.textContent=have?'in deinem Team':full?'vergeben ('+owned+'/'+max+')':'1× vergeben';text.append(tag);}
  btn.append(text);
  btn.onclick=()=>{
   if(selected.includes(e.id))selected=selected.filter(id=>id!==e.id);
   else if(selected.length<40)selected.push(e.id);
   else{status('Die Liste hat höchstens 40 Anime.');return;}
   draftChanged();
  };
  box.append(btn);
 }
 drawDraftSave();
}
function draftChanged(){
 draftDirty=true;draftSaveError='';
 try{localStorage.setItem('club.draft.list:'+draftSelectionOwner,JSON.stringify({list:selected,take:draftTake,at:Date.now()}));}catch{}
 drawDraft();
 queueDraftSave(3000);
}
// saved by itself a few seconds after the last change; a failed send is tried again every 30 s while the page is open

function queueDraftSave(ms){clearTimeout(draftTimer);draftTimer=setTimeout(()=>saveDraft(true),ms);}
async function saveDraft(auto){
 const ready=draft?.open&&person&&Identity.canAct(person)&&clubConnected&&(draftDirty||draftTakenNote);
 if(!ready||draftSaving)return;
 draftSaving=true;$('draftSave').disabled=true;
 const owner=draftSelectionOwner;
 try{
  draft=await request('draft',{list:selected,take:draftTake});
  draftDirty=false;draftSaveError='';try{localStorage.removeItem('club.draft.list:'+owner);}catch{}
  if(!auto||draft?.earned>0)status('Deine Liste ist gespeichert und bleibt geheim bis zur Auslosung.'+(draft?.earned>0?` +${draft.earned} Taler für dein Börsen-Konto.`:''));
 }catch(error){draftSaveError=failText(error,'Nicht gespeichert');if(!auto)status(failText(error,'Liste nicht gespeichert'));queueDraftSave(30000);}
 finally{draftSaving=false;drawDraft();}
}
function drawDraftSave(){
 const verified=!!person&&Identity.canAct(person),open=!!draft?.open;
 const hint=$('draftSaveHint'),retry=$('draftRetry');
 const problem=!api?'Keine Verbindung zum Season-Worker konfiguriert.'
   : !clubConnected?'Die gemeinsame Speicherung ist gerade nicht erreichbar. '+(clubConnectionError||'Verbindung prüfen.')
   : draft&&!open&&!draft.meError?(Date.now()<draft.opens?'Der Draft ist noch nicht geöffnet. Deine Liste kannst du ab dem '+berlinDate(draft.opens,{day:'numeric',month:'long'})+' bearbeiten.':'Der Draft ist abgeschlossen.')
   : !person?'Bitte oben zuerst „Du bist“ auswählen.'
   : !verified?'Bitte deine Identität oben bestätigen oder dein verbundenes Konto auf der Hauptseite anmelden.'
   : person&&!verified&&draft?.joined?.includes(person)?person+' hat eine gespeicherte Liste: bitte oben deine Identität bestätigen, um sie zu sehen.'
   : draft?.meError?'Deine gespeicherte Liste konnte nicht geladen werden: '+draft.meError
   : draftSaveError?draftSaveError+' Deine Liste bleibt in diesem Browser (auch nach dem Schließen) und wird in 30 s erneut gesendet.'
   : draftSaving?'Wird gespeichert …'
   : draftDirty?'Wird gleich gespeichert'+(draftTakenNote?' · Schon zweimal vergeben und entfernt: '+draftTakenNote:'')+'.'
   : draftTakenNote?'Schon zweimal vergeben und aus deiner Liste genommen: '+draftTakenNote+'.'
   : draft?.mine?'Automatisch gespeichert'+(draft.mine.at?' am '+berlinDate(Date.parse(draft.mine.at),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' Uhr':'')+' · nur du siehst deine Liste, bis die Runde ausgelost ist.'
   : 'Stell deine Liste zusammen: oben steht, was du diese Woche picken willst.';
 $('draftSave').disabled=draftSaving||!open||!verified||!clubConnected||(!draftDirty&&!draftTakenNote);
 $('draftSave').textContent=!open?'Draft geschlossen':draftSaveError?'Jetzt erneut senden':'Liste speichern';
 hint.textContent=problem;
 retry.hidden=!api||clubConnected;
}

// Season bets: at the start of the season, one tip each: the big bet on the AniList score at the end of the season,
// the small one on the score after 3 weeks. Stakes and winnings: the season's Börse account (votes helper /stocks).
let stocks=null,betsError='';
const betShows=key=>betShowsOf(catalog[key]);
async function loadBets(){
 stocks=null;betsError='';
 if(!api)return;
 try{
  const url=api+'/stocks?season='+encodeURIComponent(yearSeason(selectedSeason()))+(person&&Identity.canAct(person)?'&person='+encodeURIComponent(person):'');
  stocks=await safeError(await fetch(url,{headers:groupHeaders(),cache:'no-store',signal:AbortSignal.timeout(15000)}));
 }catch(error){betsError=failText(error,'Season-Wetten nicht erreichbar');}
}
function drawBets(){
 const key=selectedSeason(),b=stocks?.betting,open=!!b?.open,verified=!!person&&Identity.canAct(person),account=stocks?.account;
 const closeDay=b?new Date(Date.parse(b.close)-1).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',weekday:'short',day:'numeric',month:'short'}):'';
 $('betsTimer').textContent=!stocks?'Season-Wetten: Daten werden geladen …'
  :open?'✦ Wetten offen bis '+closeDay+' (Ende der ersten Season-Woche) · Auswertung nach 3 Wochen und am Season-Ende.'
  :'Die Season-Wetten für '+yearSeason(key)+' sind geschlossen. Gewettet wird bis zum Ende der ersten Season-Woche.';
 const wallet=$('betsWallet');wallet.replaceChildren();
 const pill=text=>{const x=document.createElement('span');x.textContent=text;wallet.append(x);};
 if(account)pill('Verfügbar: '+taler(account.cash)+' Taler');
 const betOn=new Set((account?.bets||[]).filter(x=>x.type==='score'&&x.legs?.length===1).map(x=>x.legs[0].title));
 if(account)pill('Wetten auf '+betOn.size+' von '+BET_SHOWS+' Anime');
 if(stocks?.betCount)pill(stocks.betCount+' offene '+(stocks.betCount===1?'Wette':'Wetten')+' in der Gruppe');
 const shows=betShows(key),select=$('betShow'),prev=select.value;
 const mine=(account?.bets||[]).filter(x=>x.type==='score');
 const has=(title,id,phase)=>mine.some(x=>(x.phase==='early')===(phase==='early')&&x.legs?.length===1&&(x.legs[0].title===title||(id&&x.legs[0].mediaId===id)));
 select.replaceChildren(...shows.map(x=>new Option(x.title+(has(x.title,x.id,'end')||has(x.title,x.id,'early')?' ✓':''),x.title)));
 if(shows.some(x=>x.title===prev))select.value=prev;
 const show=shows.find(x=>x.title===select.value);
 const can=open&&verified&&!!account&&!!show;
 for(const card of document.querySelectorAll('.club-bet-card')){
  const phase=card.dataset.phase,pick=card.querySelector('[data-pick]'),stake=card.querySelector('[data-stake]');
  if(!pick.options.length)pick.replaceChildren(...BET_TARGETS.map(([kind,target,odds])=>new Option(targetLabel(kind,target)+' ('+taler(odds)+'×)',kind+':'+target)));
  const odds=BET_TARGETS.find(([k,t])=>k+':'+t===pick.value)?.[2]||0,amount=Math.round(Number(stake.value)||0);
  const done=show&&has(show.title,show.id,phase),max=BET_LIMITS[phase];
  const full=show&&!has(show.title,show.id,'end')&&!has(show.title,show.id,'early')&&betOn.size>=BET_SHOWS;
  const problem=done?'Auf diesen Anime hast du diese Wette schon.':full?'Du wettest schon auf '+BET_SHOWS+' Anime: mehr gibt es nicht.':amount<BET_MIN||amount>max?'Einsatz: '+BET_MIN+' bis '+max+' Taler.':account&&amount>account.cash?'Nicht genug verfügbare Taler.':'';
  card.querySelector('[data-calc]').textContent=problem||('Möglicher Gewinn: '+taler(amount*odds)+' Taler');
  pick.disabled=stake.disabled=!can||done||full;
  card.querySelector('[data-place]').disabled=!can||!!problem;
 }
 $('betsHint').textContent=betsError?betsError
  :!person?'Bitte oben zuerst „Du bist“ auswählen.'
  :!verified?'Bitte deine Identität oben bestätigen oder dein verbundenes Konto auf der Hauptseite anmelden.'
  :stocks?.meError?'Dein Konto konnte nicht geladen werden: '+stocks.meError:'';
 const list=$('betsMine');list.replaceChildren();
 for(const x of [...mine].reverse()){
  const li=document.createElement('li');li.className=x.status;
  const legs=x.legs||[],what=legs.map(l=>l.title+': '+(l.kind==='trend'?'Verlauf':targetLabel(l.kind,l.target))).join(' + ');
  const head=document.createElement('b');head.textContent=(x.phase==='early'?'3 Wochen':'Season-Ende')+' · '+what;
  const state=document.createElement('span');
  state.className=x.status==='won'?'up':x.status==='lost'?'down':'';
  state.textContent=x.status==='won'?'Gewonnen +'+taler(x.payout)+' Taler':x.status==='lost'?'Verloren (−'+taler(x.stake)+')':x.status==='void'?'Erstattet ('+taler(x.payout)+')':'Offen · möglich '+taler(x.potential)+' Taler';
  const small=document.createElement('small');
  const score=legs.length===1?(x.phase==='early'?legs[0].earlyScore:legs[0].endScore):null;
  small.textContent=taler(x.stake)+' Taler zu '+taler(x.effectiveOdds||x.odds)+'×'+(score!=null?' · Score '+score+' %':'')+' · '+(x.settledDay?'ausgewertet':x.phase==='early'?'Auswertung nach 3 Wochen':'Auswertung am Season-Ende');
  li.append(head,state,small);list.append(li);
 }
 if(!list.children.length){const li=document.createElement('li');li.textContent=verified?'Noch keine Wetten für '+yearSeason(key)+'.':'Bestätige deine Identität, um deine Wetten zu sehen.';list.append(li);}
}
async function placeBet(card){
 const phase=card.dataset.phase,show=betShows(selectedSeason()).find(x=>x.title===$('betShow').value);
 const [kind,target]=card.querySelector('[data-pick]').value.split(':'),stake=Math.round(Number(card.querySelector('[data-stake]').value)||0);
 if(!show||!person||!Identity.canAct(person))return;
 if(!(await askConfirm((phase==='early'?'3-Wochen-Wette':'Season-Ende-Wette')+' auf '+show.title+': '+targetLabel(kind,Number(target))+' mit '+stake+' Taler?','Wetten')))return;
 card.querySelector('[data-place]').disabled=true;
 try{
  const res=await fetch(api+'/stocks/bet',{method:'POST',headers:groupHeaders(true),body:JSON.stringify({season:yearSeason(selectedSeason()),person,type:'score',phase,stake,
   legs:[{title:show.title,...(show.id&&{mediaId:show.id}),kind,target:Number(target)}]})});
  const data=await safeError(res);
  stocks={...stocks,account:data.account,betCount:(stocks?.betCount||0)+1};
  status('Wette abgegeben: '+show.title+', '+targetLabel(kind,Number(target))+' · möglicher Gewinn '+taler(data.bet.potential)+' Taler.');
 }catch(error){status(failText(error,'Nicht gewettet'));}
 drawBets();
}
for(const card of document.querySelectorAll('.club-bet-card')){
 card.querySelector('[data-pick]').onchange=card.querySelector('[data-stake]').oninput=()=>drawBets();
 card.querySelector('[data-place]').onclick=()=>placeBet(card);
}
async function load(){
 if(updating)return;updating=true;
 showLoading($('clubStatus'),'cards','Lade Gruppenspiele …');
 clubConnected=false;clubConnectionError='';
 catalogFor(selectedSeason());scoreCache.clear();draft=null;stocks=null;
 drawDraft();drawBets();
 try{
  if(!api)throw Error('Der Season-Worker ist nicht konfiguriert.');
  const [j,d]=await Promise.all([request('jar'),request('draft'),$('betsPanel').hidden?null:loadBets()]);
  jar=j;draft=d;clubConnected=true;
  drawJar();drawDraft();drawBets();
  status('Aktueller Gruppenstand geladen · '+yearSeason(selectedSeason()));
  void loadScores();
 }catch(error){
  clubConnected=false;clubConnectionError=passing(error)?'Versuchs in einer Minute nochmal.':error.message;drawJar();drawDraft();drawBets();
  if(error.status===401){Identity.askSignIn($('clubAccess'),()=>load());status('Nicht angemeldet: oben anmelden.');}
  else{status(failText(error,'Gruppenspiele noch nicht erreichbar')+(error.status===404?' · Der Worker muss zuerst aktualisiert werden.':''));if(passing(error))retrySoon($('clubStatus'),()=>load());}
  $('jarSave').disabled=true;drawDraft();
 }finally{updating=false;}
}
async function setupPeople(prefetched,reload=load){
 await Identity.ready;
 const [data,index]=prefetched||await Promise.all([
  (typeof Identity!=='undefined'&&Identity.profiles?Identity.profiles:fetch('wrapped-profiles.json').then(r=>r.json())).catch(()=>({})),
  fetch('backup/sheet/index.json').then(r=>r.json()).catch(()=>null),
 ]);
 const members=new Set(Object.keys(data||{}).flatMap(p=>p==='MaRyo'?['Ryo','Marvin']:[p]));
 for(const tab of index?.tabs||[])if(tab.name.startsWith('Guckplan '))for(const name of Object.keys(tab.colors||{}))
  if(!['Sort','Slot','Anime Titel','Eng Anime Titel','Startdatum','Wo','Tag','Uhrzeit'].includes(name))
   (name==='MaRyo'?['Ryo','Marvin']:[name]).forEach(p=>members.add(p));
 for(const p of [...members].sort((a,b)=>a.localeCompare(b,'de'))) $('clubPerson').add(new Option(p,p));
 person=ownPersonIn([...members]);
 if(!members.has(person))person='';
 // W8: nobody picked yet: a placeholder instead of an empty field
 if(!person&&!$('clubPerson').querySelector('option[value=""]'))$('clubPerson').add(new Option('Wählen …',''),0);
 $('clubPerson').value=person;
 renderIdentity(reload);
}
function renderIdentity(reload=load){
 person=$('clubPerson').value;
 Identity.draw($('clubIdentity'),person,()=>reload());
}
async function start(reload=load){
 const profilesReq=(async()=>{
  if(typeof Identity!=='undefined'&&Identity.profiles){
   const cached=await Identity.profiles;
   if(cached&&Object.keys(cached).length)return cached;
  }
  return fetch('wrapped-profiles.json').then(r=>r.json());
 })().catch(()=>({}));
 const [data,sequels,settings,profiles,backupIndex]=await Promise.all([
  fetch('seasons.json').then(r=>r.json()),
  fetch('season-sequels.json').then(r=>r.ok?r.json():null).catch(()=>null),
  config(),
  profilesReq,
  fetch('backup/sheet/index.json').then(r=>r.json()).catch(()=>null),
  Identity.ready,
 ]);
 catalog=data?.seasons||{};sequelIds=sequels?.seasons||{};
 const now=Date.now();
 const keys=Object.keys(catalog).filter(key=>/^(winter|spring|summer|fall)-\d{4}$/.test(key)).sort((a,b)=>seasonStart(a)-seasonStart(b));
 const next=keys.find(key=>seasonStart(key)+7*86400000>now&&catalog[key]?.length)||keys.findLast(key=>catalog[key]?.length);
 for(const key of keys.filter(key=>catalog[key]?.length))$('clubSeason').add(new Option(yearSeason(key),key));
 $('clubSeason').value=next||'';pickSeason($('clubSeason'));
 api=settings.previewVotesUrl||'';
 await setupPeople([profiles,backupIndex],reload);
 await reload();
}

/* Draft overview: independent read-only path. It must not depend on other
 * Season Club panels, their network requests, or their save handlers. */
let draftOverviewRun=0;
function showDraftOverview(){
 $('jarPanel').hidden=true;$('betsPanel').hidden=true;$('draftPanel').hidden=false;
 $('tabJar').setAttribute('aria-selected','false');
 $('tabDraft').setAttribute('aria-selected','true');
 $('tabBets').setAttribute('aria-selected','false');
 $('tabDraft').parentElement.hidden=true;
 const mast=document.querySelector('.club-mast');
 mast.querySelector('h2').textContent='Anime-Draft';
 mast.querySelector('p').textContent='Teams, Auslosungen und aktuelle AniList-Wertungen deiner Gruppe.';
 $('draftPanel').setAttribute('aria-label','Anime Draft');
 $('draftGrantBox').hidden=true;$('draftTake').hidden=true;
 $('draftChoices').hidden=true;$('draftChoices').previousElementSibling.hidden=true;
 $('draftSave').hidden=true;
 $('draftSaveHint').textContent='Übersicht · Wunschlisten können hier angesehen werden.';
 $('clubReload').onclick=()=>loadDraftOverview();
 $('draftRetry').onclick=()=>loadDraftOverview();
 $('clubSeason').onchange=()=>loadDraftOverview();
 $('clubPerson').onchange=()=>{renderIdentity(loadDraftOverview);void loadDraftOverview();};
}
async function loadDraftOverview(){
 const run=++draftOverviewRun,key=selectedSeason(),who=person;
 if(!key)return;
 showLoading($('clubStatus'),'cards','Lade Anime-Draft …');
 $('draftRetry').hidden=true;
 for(const id of ['draftJoined','draftRounds','draftStandings','draftList'])$(id).replaceChildren();
 $('draftTimer').textContent='Lade Draft-Runden …';
 draft=null;scoreCache.clear();catalogFor(key);
 const title=id=>label(entries.find(e=>e.id===id));
 try{
  if(!api)throw Error('Der Season-Worker ist nicht konfiguriert.');
  const url=new URL(api.replace(/\/$/,'')+'/club');
  url.searchParams.set('kind','draft');url.searchParams.set('season',key);
  if(who)url.searchParams.set('person',who);
  const own=who?{'X-Person':who,...Identity.headers(who)}:{};
  const data=await safeError(await fetch(url,{headers:memberHeaders(own),cache:'no-store'}));
  if(run!==draftOverviewRun)return;
  if(data.kind!=='draft'||data.season!==key)throw Error('Ungültige Draft-Antwort.');
  draft=data;
  // Never enable the combined club's mutation controls in this view.
  drawDraftInfo();drawDraftStandings();
  const ids=data.mine?.list||[];
  for(const id of ids){const li=document.createElement('li');li.textContent=title(id);$('draftList').append(li);}
  if(!ids.length){const li=document.createElement('li');li.className='club-list-empty';
   li.textContent=data.meError?'Bitte bestätige deine Identität, um deine Wunschliste zu sehen.':'Keine gespeicherte Wunschliste sichtbar.';$('draftList').append(li);}
  status('Draft-Übersicht geladen · '+yearSeason(key));
  if(data.meError)$('draftSaveHint').textContent='Deine Wunschliste ist nicht sichtbar: '+data.meError;
  else $('draftSaveHint').textContent='Übersicht · Wunschlisten können hier angesehen werden.';
  const scores=new Map();
  if(Date.now()>=seasonStart(key)){
   const all=[...new Set(Object.values(data.teams||{}).flat())].filter(Number.isSafeInteger);
   for(let i=0;i<all.length;i+=50){
    try{
     const result=await anilist('query($ids:[Int]){ Page(perPage:50){ media(id_in:$ids,type:ANIME){ id averageScore } } }',{ids:all.slice(i,i+50)});
     for(const e of result?.Page?.media||[])scores.set(e.id,Number(e.averageScore)||0);
    }catch{}
    if(run!==draftOverviewRun)return;
   }
   for(const [id,score] of scores)scoreCache.set(id,score);
   drawDraftStandings();
  }
 }catch(error){
  if(run!==draftOverviewRun)return;
  $('draftTimer').textContent='Draft konnte nicht geladen werden.';
  $('draftRetry').hidden=false;
  status(error.status===401?'Bitte melde dich an, um den Draft zu sehen.':'Draft konnte nicht geladen werden: '+error.message);
  if(error.status===401)Identity.askSignIn($('clubAccess'),()=>loadDraftOverview());
 }
}
async function startDraftOverview(){
 showDraftOverview();
 try{
  $('clubSeason').replaceChildren();$('clubPerson').replaceChildren();
  await start(loadDraftOverview);
 }catch(error){
  status('Draft konnte nicht gestartet werden: '+error.message);
  $('draftRetry').hidden=false;
  $('draftRetry').onclick=()=>startDraftOverview();
 }
}

if(location.hash==='#draft'){
 void startDraftOverview();
}else{
$('tabJar').onclick=()=>toggleTab('jar');
$('tabDraft').onclick=()=>{location.hash='#draft';location.reload();};
// the Börse is asked only once the bets are opened (it is the busiest part of the helper)
$('tabBets').onclick=async()=>{toggleTab('bets');if(!stocks&&api&&clubConnected){await loadBets();drawBets();}};
$('betShow').onchange=()=>drawBets();
if(location.hash==='#wetten')toggleTab('bets');
$('clubPerson').onchange=()=>{renderIdentity();load();};
$('clubSeason').onchange=()=>load();
$('clubReload').onclick=()=>load();
$('draftRetry').onclick=()=>load();
$('jarForm').onsubmit=async event=>{
 event.preventDefault();
 if(!person||!Identity.canAct(person)){status('Bitte zuerst deine Person bestätigen.');return;}
 const picks=Object.fromEntries([...$('jarQuestions').querySelectorAll('select')].map(s=>[s.dataset.category,Number(s.value)]));
 if(Object.values(picks).some(v=>!v)){status('Bitte alle vier Fragen beantworten.');return;}
 if(!(await askConfirm('Die vier Vorhersagen für '+yearSeason(selectedSeason())+' versiegeln? Änderungen sind nur bis Season-Start möglich.','Versiegeln')))return;
 $('jarSave').disabled=true;
 try{jar=await request('jar',{picks});markSeasonDone('jar');try{localStorage.setItem('club.jar.own:'+selectedSeason()+':'+person,JSON.stringify(picks));}catch{}drawJar();status('Deine Vorhersagen wurden auf dem Server versiegelt.'+(jar?.earned>0?` +${jar.earned} Taler für dein Börsenkonto!`:''));}
 catch(error){status(failText(error,'Nicht gespeichert'));}finally{drawJar();}
};
$('draftTakeMinus').onclick=()=>{draftTake=Math.max(0,(draftTake??draftAllowed())-1);draftChanged();};
$('draftTakePlus').onclick=()=>{draftTake=Math.min(draftAllowed(),(draftTake??draftAllowed())+1);if(draftTake===draftAllowed())draftTake=null;draftChanged();};
$('draftSave').onclick=()=>{
 if(!person||!Identity.canAct(person)){status('Bitte zuerst deine Person bestätigen.');return;}
 clearTimeout(draftTimer);saveDraft(false);
};
start().catch(e=>status(failText(e,'Season Club konnte nicht gestartet werden')));

}
