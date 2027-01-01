'use strict';
// 'Default' denotes an untouched vote in Google Sheets; it is not a selectable choice.
const INFO = 'Ein Trailer pro neuer Serie, automatisch gewählt: bevorzugt offizielle Trailer (Crunchyroll, Netflix & Co.), mit Untertiteln, wenn es sie gibt. Sequels bekommen keinen Trailer, Serien aus der vorherigen Season erscheinen hier nicht.';
const PV_OPTIONS = ['Ja','Nein','Vielleicht','Demons','Allein','Wenn Belly dabei ist','Okinawa 3'];
const PV_SEASONS = /^(Winter|Frühling|Sommer|Herbst)\s+(20\d{2})$/i;
const PV_MONTHS = {winter:0,'frühling':3,sommer:6,herbst:9};
const pv = id => document.getElementById(id);
const clean = s => String(s || '').trim();
const safeText = s => clean(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let seasonTabs = [], seasonIndex = {seasons:{}}, animeIndex = {seasons:{}}, current = null, shows = [], people = [];
// the vote columns not hidden in the Sheet (null when the Sheets API can't say): all of them go in the overview
let voterCols = [], shownPeople = null;
let voteApi = '', member = null, memberError = '', saving = new Set();
let voteAccessHeaders = null, accessChecking = false, accessRequest = 0;
let carryoverNotice = '', seasonRequest = 0;
const pendingVotes = new Map(); // show key → the choice being saved (shown right away)
const checkedNewTitles = new Map();
const voteFeedback = new Map();
const voteFeedbackKey = (gid,key,person)=>gid+'|'+key+'|'+person;
// W13: the shared retry (tries again by itself after a minute, "Neuer Versuch in einer Minute")
function retryState(msg,retry) {
 const box=pv('previewStatus');
 box.replaceChildren(document.createTextNode(msg));
 retrySoon(box,retry);box.hidden=false;
}
// U42: a vote that didn't reach the Sheet stays on its card as a draft (also after a reload) until it's sent
const draftKey=(gid,key,person)=>'previewVoteDraft:'+gid+'|'+key+'|'+person;
const voteDraft=(gid,key,person)=>{try{return localStorage.getItem(draftKey(gid,key,person))||'';}catch{return '';}};
const setDraft=(gid,key,person,choice)=>{try{choice?localStorage.setItem(draftKey(gid,key,person),choice):localStorage.removeItem(draftKey(gid,key,person));}catch{}};
// U27: after a vote, a pill to the next show this voter hasn't voted on
let nextOpen='';
function state(msg) {pv('previewStatus').textContent=msg;pv('previewStatus').hidden=!msg;}
function seasonKey(tab){const m=tab?.name.match(PV_SEASONS);if(!m)return '';const name={winter:'winter','frühling':'spring',sommer:'summer',herbst:'fall'}[m[1].toLowerCase()];return name+'-'+m[2];}
function parseSeasonRows(rows, updatePeople=true){
  const h = rows.findIndex(r=>r.some(c=>clean(c)==='Anime Titel'));
  if(h<0)throw Error('Die Season-Liste enthält keine Spalte „Anime Titel“.');
  const cols=rows[h].map(clean), title=cols.indexOf('Anime Titel'), english=cols.indexOf('Eng Anime Titel'), startCol=cols.indexOf('Startdatum'),woCol=cols.indexOf('Wo');
  const reserved=new Set(['Anime Titel','Eng Anime Titel','Wo','Tag','Uhrzeit','Startdatum','Sort','Slot','Genre','Studio','Staffel','Episode','Folgen']);
  const firstPerson=cols.indexOf('Uhrzeit')+1;
  const voters=cols.map((name,i)=>({name,i})).filter(x=>x.i>=firstPerson&&x.name&&!reserved.has(x.name));
  if(updatePeople){people=voters.map(v=>v.name);voterCols=voters;}
  return rows.slice(h+1).filter(r=>{const name=clean(r[title]);return name && !(name.toLowerCase()==='amount'&&/^\d+$/.test(clean(r[english])));}).map((r,i)=>({
    key:clean(r[title]).toLocaleLowerCase(),title:clean(r[title]),english:english<0?'':clean(r[english]),order:i+1,start:startCol<0?null:startDate(r[startCol]),wo:woCol<0?'':clean(r[woCol]),
    votes:voters.flatMap(({name,i})=>clean(r[i])?[{name,value:clean(r[i]).replace(/,$/,'')}]:[])
  }));
}
// "07.01.2027" → that day (local), or null
function startDate(text){
 const m=clean(text).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
 return m?new Date(+m[3],+m[2]-1,+m[1]):null;
}
// Start-Leiste: one pill per start week (Monday–Sunday) and one for shows without a date; a pill filters the list
let startFilter='';
const weekOf=d=>{const x=new Date(d);x.setDate(x.getDate()-(x.getDay()+6)%7);return x;};
const weekKey=d=>{const x=weekOf(d);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const shortDate=(d,opts)=>d.toLocaleDateString('de-DE',opts);
function drawStarts(){
 const box=pv('previewStarts');
 const weeks=new Map();let none=0;
 for(const s of shows){if(!s.start){none++;continue;}const k=weekKey(s.start);weeks.set(k,[...(weeks.get(k)||[]),s]);}
 box.hidden=!weeks.size;
 if(!weeks.size){startFilter='';return;}
 if(startFilter&&startFilter!=='none'&&!weeks.has(startFilter))startFilter='';
 const pill=(key,label,list,title)=>'<button type="button" class="preview-start-week" data-start-week="'+key+'" aria-pressed="'+(startFilter===key)+'" title="'+safeText(title)+'"><b>'+list+'</b><span>'+safeText(label)+'</span></button>';
 box.innerHTML='<span class="preview-starts-label">Start</span>'+[...weeks].sort(([a],[b])=>a.localeCompare(b)).map(([k,list])=>{
  const from=weekOf(list[0].start),to=new Date(from);to.setDate(to.getDate()+6);
  const label=from.getMonth()===to.getMonth()?from.getDate()+'.–'+shortDate(to,{day:'numeric',month:'short'}):shortDate(from,{day:'numeric',month:'short'})+' – '+shortDate(to,{day:'numeric',month:'short'});
  return pill(k,label,list.length,list.map(s=>s.english||s.title).join('\n'));
 }).join('')+(none?pill('none','ohne Termin',none,none+' Serien ohne Startdatum in der Liste'):'');
}
async function listSeasonTabs(){
 // A4: the tab list and the lists come from the morning's copy (backup/sheet) when Google does not answer, as in the Plan
 const {all}=await sheetTabs().catch(()=>{throw Error('Google antwortet gerade nicht');});
 return [...all].map(([name,gid])=>({name:clean(name),gid})).filter(x=>PV_SEASONS.test(x.name))
 .sort((a,b)=>{const ma=a.name.match(PV_SEASONS),mb=b.name.match(PV_SEASONS);return (+mb[2]*12+PV_MONTHS[mb[1].toLowerCase()])-(+ma[2]*12+PV_MONTHS[ma[1].toLowerCase()]);});
}
// Trailers are picked automatically by tools/trailers.mjs (auto: true) and only for new shows (no sequels).
// Older hand-checked entries (verified + footageVerified) still count.
function verifiedTrailer(entry) {
 if(!entry || Array.isArray(entry) || entry.sequelStatus!=='not_sequel' ||
    !(entry.auto===true || (entry.verified===true && entry.footageVerified===true)))return null;
 const teaser=entry.type==='teaser';
 if(entry.type!=='full_trailer' && !(teaser&&entry.fallbackApproved===true&&entry.fullTrailerUnavailable===true))return null;
 const id=clean(entry.youtubeId);
 return /^[a-zA-Z0-9_-]{11}$/.test(id)?{
  id,type:entry.type, subtitles:entry.subtitles==='de'?'DE':entry.subtitles==='en'?'EN':null,
  title:clean(entry.title)||(teaser?'Offizieller Teaser':'Offizieller Trailer'),
  seconds:Number.isInteger(entry.seconds)&&entry.seconds>0&&entry.seconds<3600?entry.seconds:0
 }:null;
}
// Covers (idea 87): from seasons.json (looked up once a week by tools/season-covers.mjs, which also asks
// MyAnimeList); a show the Sheet names differently from LiveChart from AniList, by MAL ID or title; kept for a week
let covers=new Map();
// A blank URL does not count as successfully cached: retries must be allowed.
const hasCover=(key)=>typeof covers.get(key)==='string' && /^https:\/\//.test(covers.get(key));
// true: covers are missing because AniList didn't answer
async function loadCovers(tab,list){
 const cacheKey='previewCovers:'+tab.gid;
 covers=new Map(); // Never reuse a different season's covers while loading.
 try{
  const saved=JSON.parse(localStorage.getItem(cacheKey)||'null');
  if(saved && Date.now()-saved.time<7*86400000 && Array.isArray(saved.covers))
   covers=new Map(saved.covers.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&typeof x[1]==='string'&&/^https:\/\//.test(x[1])));
 }catch{}
 for(const s of list){const url=indexEntry(s)?.cover;if(/^https:\/\//.test(url||''))covers.set(s.key,url);}
 const want=list.filter(s=>!hasCover(s.key));
 if(!want.length)return false;
 let failed=false;
 const malId=s=>malLink(s).url.match(/myanimelist\.net\/anime\/(\d+)/)?.[1];
 const byMal=want.filter(malId),byTitle=want.filter(s=>!malId(s));
 // A MAL entry can be missing in AniList; fall back to the English title
 // instead of permanently treating that title as coverless.
 for(let i=0;i<byMal.length;i+=50){
  const part=byMal.slice(i,i+50);
  try{
   const data=await anilist('query ($ids: [Int]) { Page(perPage: 50) { media(idMal_in: $ids, type: ANIME) { idMal coverImage { medium } } } }',
    {ids:part.map(s=>Number(malId(s)))},undefined,{retries:0,timeout:10000});
   for(const show of part){
    const url=data.Page?.media?.find(m=>String(m.idMal)===malId(show))?.coverImage?.medium;
    if(url)covers.set(show.key,url);
    else byTitle.push(show);
   }
  }catch{failed=true;byTitle.push(...part);}
 }
 // A failed batch must not prevent later batches from succeeding.
 for(let i=0;i<byTitle.length;i+=10){
  const part=byTitle.slice(i,i+10);
  const query='query ('+part.map((_,j)=>'$t'+j+': String').join(', ')+') {'+
   part.map((_,j)=>' s'+j+': Page(perPage: 1) { media(search: $t'+j+', type: ANIME, sort: SEARCH_MATCH) { coverImage { medium } } }').join('')+' }';
  try{
   // "Sekiro: No Defeat (TV)" → "Sekiro: No Defeat": an ending in brackets keeps AniList's search from finding it
   const term=show=>String(show.english||show.title||'').trim().replace(/\s*\((?:TV|ONA|OVA|Movie|\d{4})\)\s*$/i,'');
   const data=await anilist(query,Object.fromEntries(part.map((show,j)=>['t'+j,term(show)])),
    undefined,{retries:0,timeout:10000});
   for(const [j,show] of part.entries()){
    const url=data['s'+j]?.media?.[0]?.coverImage?.medium;
    if(url)covers.set(show.key,url);
   }
  }catch{failed=true;} // A later visit can retry only the missing covers.
 }
 try{localStorage.setItem(cacheKey,JSON.stringify({time:Date.now(),covers:[...covers].filter(([,url])=>/^https:\/\//.test(url))}));}catch{}
 return failed&&list.some(s=>!hasCover(s.key));
}
// the show's LiveChart entry in seasons.json (MyAnimeList link, cover picture)
function indexEntry(show){
 const key=seasonKey(current).replace(/^herbst-/,'fall-').replace(/^frühling-/,'spring-').replace(/^sommer-/,'summer-');
 const normTitle=title=>clean(title).toLocaleLowerCase().normalize('NFKC');
 const title=normTitle(show.title),english=normTitle(show.english);
 const entries=[...(animeIndex.seasons?.[key]||[]),...(animeIndex.extras?.[key]||[])];
 const exact=entries.find(e=>normTitle(e.romaji)===title || (english && normTitle(e.english)===english));
 if(exact)return exact;
 // The Sheet often spells it a little differently from LiveChart ("Veil Lift"/"VeilLift", "Dankatsu"/"Dan-katsu",
 // "(Sequel)"/"Season2"): same letters, else one title starting with the other (8+ letters) when only one entry does
 const mine=[show.title,show.english].map(listTitle).filter(Boolean);
 const theirs=e=>[e.romaji,e.english].map(listTitle).filter(Boolean);
 const same=entries.find(e=>theirs(e).some(t=>mine.includes(t)));
 if(same)return same;
 // a Part or Season the Sheet names must be in LiveChart's title too: never Part 2 to Part 1's page
 const named=m=>m.match(/(?:part|season)\d+$/)?.[0]||'';
 const starts=entries.filter(e=>theirs(e).some(t=>mine.some(m=>Math.min(m.length,t.length)>=8&&(m.startsWith(t)||t.startsWith(m))&&t.includes(named(m)))));
 return starts.length===1?starts[0]:undefined;
}
// a title without case, marks, spacing and the Sheet's "(Sequel)"/"(TV)"; "2nd Season" = "Season 2"
function listTitle(title){
 return withoutBracketSuffix(title).normalize('NFKD').toLowerCase().replace(/\b(\d+)(?:st|nd|rd|th) season\b/g,'season $1').replace(/\b(\d+)(?:st|nd|rd|th) cour\b|\bcour (\d+)\b/g,(_,a,b)=>'part '+(a||b)).replace(/[^a-z0-9]/g,'');
}
function withoutBracketSuffix(title){return clean(title).replace(/\s*\((?:sequel|tv|ona|ova|movie|\d{4})\)\s*$/i,'');}
function malLink(show){
 const direct=indexEntry(show)?.mal;
 if(typeof direct==='string' && /^https:\/\/myanimelist\.net\/anime\/\d+(?:\/[^?#]*)?$/.test(direct))return {url:direct,label:'MyAnimeList'};
 // MAL's search knows the romaji title best; "(Sequel)" would make it find nothing
 return {url:'https://myanimelist.net/anime.php?q='+encodeURIComponent(withoutBracketSuffix(show.title||show.english))+'&cat=anime',label:'Auf MyAnimeList suchen'};
}
function carryoverStatus(show){
 // false: checked against the previous season's list and new; null: not checked
 return checkedNewTitles.get(current?.gid)?.has(show.key)?false:null;
}
// Hide continuing titles from the preview, not from the Google Sheet.
function previousTab(tab){
 const match=tab?.name.match(PV_SEASONS);
 if(!match)return null;
 const month=PV_MONTHS[match[1].toLowerCase()],year=Number(match[2]);
 const previousMonth=(month+9)%12,previousYear=year-(month===0?1:0);
 return seasonTabs.find(t=>{
  const candidate=t.name.match(PV_SEASONS);
  return candidate&&Number(candidate[2])===previousYear&&PV_MONTHS[candidate[1].toLowerCase()]===previousMonth;
 })||null;
}
function comparableTitles(show){
 return [show.title,show.english].map(s=>clean(s).normalize('NFKC').toLocaleLowerCase()
  .replace(/[\s\p{P}\p{S}]+/gu,' ').trim()).filter(Boolean);
}
function catalogIds(tab,show){
 if(!tab)return [];
 const season=seasonKey(tab);
 const entries=animeIndex.seasons?.[season]||[];
 const names=new Set(comparableTitles(show));
 return entries.filter(e=>[e.romaji,e.english].some(name=>comparableTitles({title:name}).some(value=>names.has(value))))
  .map(e=>String(e.mal||'').match(/^https:\/\/myanimelist\.net\/anime\/(\d+)/)?.[1])
  .filter(Boolean);
}
function withoutCarryovers(items,previous,tab,priorTab){
 const oldTitles=new Set(previous.flatMap(comparableTitles));
 const oldIds=new Set(previous.flatMap(show=>catalogIds(priorTab,show)));
 return items.filter(item=>{
  if(comparableTitles(item).some(name=>oldTitles.has(name)))return false;
  return !catalogIds(tab,item).some(id=>oldIds.has(id));
 });
}
// a show that started more than a month before the season (Startdatum) runs on from an earlier season
function runsOn(tab,start){
 const m=tab?.name.match(PV_SEASONS);
 return !!(m&&start&&start<new Date(+m[2],PV_MONTHS[m[1].toLowerCase()],1)-30*864e5);
}
async function prepareShows(tab){
 const oldTab=previousTab(tab);
 const [items,previous,hidden]=await Promise.all([
  sheetCsvOrBackup(tab.gid).then(parseCsv).then(parseSeasonRows),
  oldTab?sheetCsvOrBackup(oldTab.gid).then(parseCsv).then(rows=>parseSeasonRows(rows,false)).catch(error=>{
   console.warn('Previous season list unavailable:',error);
   return null;
  }):Promise.resolve(null),
  hiddenRows(tab).catch(()=>null)
 ]);
 shownPeople=hidden?voterCols.filter(v=>!hidden.cols.has(v.i)).map(v=>v.name):null;
 // without the previous season's list nothing is hidden: that isn't proof a show is new or old
 const fresh=items.filter(item=>!runsOn(tab,item.start));
 const eligible=previous?withoutCarryovers(fresh,previous,tab,oldTab):fresh;
 const excluded=items.length-eligible.length;
 if(previous)checkedNewTitles.set(tab.gid,new Set(eligible.map(item=>item.key)));
 else checkedNewTitles.delete(tab.gid);
 carryoverNotice=previous===null?'vorherige Season nicht abgeglichen':
  excluded?excluded+' weiterlaufende ausgeblendet':'';
 return eligible.map((show,i)=>({...show,order:i+1}));
}
function detailsFor(show){
 const data=seasonIndex.seasons?.[seasonKey(current)] || {};
 return data.trailers?.[show.key] || null;
}
// The playlist still contains ONE canonical video per show. Alternate videos
// are verified options for viewers, not additional playlist entries.
function trailerCandidates(show){
 const entry=detailsFor(show);
 if(carryoverStatus(show)!==false || !entry || entry.sequelStatus==='sequel')return [];
 const all=[entry,...(Array.isArray(entry.candidates)?entry.candidates:[])];
 const seen=new Set();
 const videos=all.flatMap(item=>{
  const video=verifiedTrailer(item);
  const availability=seasonIndex.seasons?.[seasonKey(current)]?.videoStatus?.[video?.id];
  if(!video||availability?.available===false||seen.has(video.id))return [];
  if(shows.some(s=>s!==show && verifiedTrailer(detailsFor(s))?.id===video.id))return [];
  seen.add(video.id);return [video];
 });
 // Full trailers always take precedence, regardless of source ordering or saved preference.
 const full=videos.filter(video=>video.type==='full_trailer');
 return full.length?full:videos.filter(video=>video.type==='teaser');
}
function pickedTrailer(show){
 const list=trailerCandidates(show);
 let saved='';
 try{saved=localStorage.getItem('seasonTrailerChoice:'+seasonKey(current)+':'+show.key)||'';}catch{}
 return list.find(v=>v.id===saved)||list[0]||null;
}
const trailerLength=t=>(t>=3600?Math.floor(t/3600)+':'+String(Math.floor(t/60)%60).padStart(2,'0'):Math.floor(t/60))+':'+String(t%60).padStart(2,'0');
function trailerFor(show){return trailerCandidates(show)[0]||null;}
// Personal alternative video links do not change the shared catalog or YouTube playlist.
function externalKey(show){return 'seasonExternalTrailer:'+seasonKey(current)+':'+show.key;}
function externalUrl(input){
 try {
  const url=new URL(clean(input));
  const host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.href.length>1500||
     !host.includes('.')||host==='localhost'||host.endsWith('.local')||host.endsWith('.internal')||
     /^(\d+\.){3}\d+$/.test(host))return '';
  return url.href;
 }catch{return '';}
}
// Vote suggestions (#84): a sequel whose direct AniList prequel this person completed → "Ja", dropped → "Nein",
// never started (not on the list, or only planned) → "Nein"; still watching or paused → no suggestion.
// Only a suggestion: it's saved when clicked, and a vote already in the Sheet always wins.
const PREQUEL_NODE='relations { edges { relationType node { id format title { romaji english } startDate { year } } } }';
const SEQUEL_GRAPH_QUERY = `query ($ids:[Int]) { Page(page:1,perPage:50) { media(idMal_in:$ids,type:ANIME) { idMal ${PREQUEL_NODE} } } }`;
const PREQUEL_QUERY = `query ($ids:[Int]) { Page(page:1,perPage:50) { media(id_in:$ids,type:ANIME) { id ${PREQUEL_NODE} } } }`;
const SEQUEL_LIST_QUERY = `query ($user:String) { MediaListCollection(userName:$user,type:ANIME) { lists { entries { status score(format:POINT_100) media { id } } } } }`;
// Only explicit AniList PREQUEL relations. These are non-persisted suggestions;
// saved votes from Google Sheets always take priority.
const sequelGraphs=new Map();
let sequelProfiles=null,sequelSuggestions=new Map(),sequelRequest=0,seenStatuses=new Map();
// E3: every AniList prequel met so far (title, format, year) and, once looked up, its own prequels
const prequelInfo=new Map(),prequelsOf=new Map();
const prequelEdges=media=>(media.relations?.edges||[]).filter(e=>e.relationType==='PREQUEL'&&Number.isSafeInteger(e.node?.id))
 .map(e=>{const n=e.node;if(!prequelInfo.has(n.id))prequelInfo.set(n.id,{title:clean(n.title?.english||n.title?.romaji),format:n.format,year:n.startDate?.year||0});return n.id;});
function sequelSuggestion(prequels,statuses){
 const why={COMPLETED:['Ja','abgeschlossen'],DROPPED:['Nein','abgebrochen'],NEVER:['Nein','nie angefangen']};
 if(!prequels?.length)return null;
 // not on the list or only planned = never started; watching, paused, rewatching or two accounts that disagree = no hint
 const values=new Set(prequels.map(id=>{const x=statuses.get(id);return !x||x==='PLANNING'?'NEVER':x;}));
 const [only]=values;
 return values.size===1&&why[only]?{vote:why[only][0],why:why[only][1]}:null;
}
async function sequelGraph(tab,items){
 if(!sequelGraphs.has(tab.gid))sequelGraphs.set(tab.gid,(async()=>{
  const ids=[...new Set(items.flatMap(show=>catalogIds(tab,show)).map(Number).filter(Number.isSafeInteger))];
  const graph=new Map();
  for(let i=0;i<ids.length;i+=40){
   const data=await anilist(SEQUEL_GRAPH_QUERY,{ids:ids.slice(i,i+40)});
   for(const media of data.Page?.media||[])graph.set(media.idMal,prequelEdges(media));
  }
  return graph;
 })().catch(error=>{sequelGraphs.delete(tab.gid);throw error;}));
 return sequelGraphs.get(tab.gid);
}
// E3: the whole prequel chain of each sequel ("Vorher: Staffel 1, Film, Staffel 2"), looked up round by round
let prequelChains=new Map(),chainRequest=0;
async function loadPrequelChains(){
 const tab=current,request=++chainRequest;
 if(!tab)return;
 try{
  const graph=await sequelGraph(tab,shows);
  for(let round=0;round<6;round++){
   const todo=[...prequelInfo.keys()].filter(id=>!prequelsOf.has(id));
   if(!todo.length)break;
   for(let i=0;i<todo.length;i+=50){
    const data=await anilist(PREQUEL_QUERY,{ids:todo.slice(i,i+50)});
    for(const media of data.Page?.media||[])prequelsOf.set(media.id,prequelEdges(media));
    for(const id of todo.slice(i,i+50))if(!prequelsOf.has(id))prequelsOf.set(id,[]);
   }
  }
  if(request!==chainRequest||current?.gid!==tab.gid)return;
  const chains=new Map();
  for(const show of shows){
   const ids=catalogIds(tab,show);
   if(ids.length!==1)continue;
   const chain=prequelChain(graph.get(Number(ids[0])));
   if(chain.length)chains.set(show.key,chain);
  }
  prequelChains=chains;
  if(chains.size)render();
 }catch(error){console.warn('Vorherige Staffeln nicht verfügbar:',error);}
}
// every ancestor once, oldest first; specials and music videos are walked through but not listed as needed
function prequelChain(direct){
 const seen=new Set(),todo=[...(direct||[])];
 while(todo.length){const id=todo.shift();if(seen.has(id))continue;seen.add(id);todo.push(...(prequelsOf.get(id)||[]));}
 return [...seen].filter(id=>!['SPECIAL','MUSIC'].includes(prequelInfo.get(id)?.format)&&prequelInfo.get(id)?.title)
  .sort((a,b)=>(prequelInfo.get(a).year||9999)-(prequelInfo.get(b).year||9999)||a-b);
}
function prequelLine(s){
 const chain=prequelChains.get(s.key);
 if(!chain)return '';
 const shown=chain.slice(-5),more=chain.length-shown.length;
 const seenMark=id=>['COMPLETED','REPEATING'].includes(seenStatuses.get(id));
 const score=id=>(seenStatuses.scores?.get(id)||[]).map(n=>(n/10).toLocaleString('de-DE')).join(' / ');
 const items=shown.map(id=>{const x=prequelInfo.get(id),label=x.title+(x.format==='MOVIE'?' (Film)':x.format==='OVA'?' (OVA)':'');
  return '<a href="https://anilist.co/anime/'+id+'" target="_blank" rel="noopener"'+(seenMark(id)?' class="seen" title="Auf deiner AniList abgeschlossen'+(score(id)?', deine Note: '+score(id)+' von 10':'')+'"':'')+'>'+safeText(label)+(seenMark(id)?' ✓'+(score(id)?' <b>'+score(id)+'</b>':''):'')+'</a>';});
 return '<p class="preview-before">Vorher: '+(more?more+' frühere · ':'')+items.join(' · ')+'</p>';
}
const isSequel=s=>detailsFor(s)?.sequelStatus==='sequel'||prequelChains.has(s.key);
async function sequelStatuses(person){
 if(!sequelProfiles)sequelProfiles=(async()=>{
  if(typeof Identity!=='undefined'&&Identity.profiles){
   const cached=await Identity.profiles;
   if(cached&&Object.keys(cached).length)return cached;
  }
  const r=await fetch('wrapped-profiles.json',{cache:'no-cache'});
  if(!r.ok)throw Error('Profile nicht verfügbar');
  return r.json();
 })().catch(error=>{sequelProfiles=null;throw error;});
 const profiles=await sequelProfiles;
 const accounts=(Object.entries(profiles).find(([name])=>name.toLowerCase()===person.toLowerCase())?.[1]||[])
  .filter(a=>a.provider==='anilist'&&clean(a.name)).map(a=>a.name);
 if(!accounts.length)return new Map();
 // Fetch current access status rather than reusing a previous public profile snapshot.
 const records=await Promise.all(accounts.map(async user=>{
   const data=await anilist(SEQUEL_LIST_QUERY,{user});
   if(!Array.isArray(data?.MediaListCollection?.lists))
     throw new Error('AniList-Profil nicht öffentlich verfügbar.');
   return data.MediaListCollection.lists.flatMap(list=>list.entries||[]);
 }));
 const statuses=new Map();
 // U8: this person's own scores (0 = none), for the "Vorher" line; two accounts can give two
 statuses.scores=new Map();
 for(const entry of records.flat()){
   const id=entry.media?.id,status=entry.status;
   if(!Number.isSafeInteger(id)||!status)continue;
   if(entry.score>0)statuses.scores.set(id,[...new Set([...(statuses.scores.get(id)||[]),entry.score])]);
   const old=statuses.get(id);
   statuses.set(id,old&&old!==status?'CONFLICT':old||status);
 }
 return statuses;
}
async function loadSequelSuggestions(){
 const tab=current,person=member?currentVoter():'',request=++sequelRequest;
 sequelSuggestions=new Map();seenStatuses=new Map();
 // Immediately remove any old AniList-derived voting hints while rechecking
 // profile visibility; never keep showing suggestions from a revoked list.
 if(tab)render();
 if(!tab||!person)return;
 try{
  const [graph,statuses]=await Promise.all([sequelGraph(tab,shows),sequelStatuses(person)]);
  if(request!==sequelRequest||current?.gid!==tab.gid||currentVoter()!==person||!member)return;
  const hints=new Map();
  for(const show of shows){
   const ids=catalogIds(tab,show);
   if(ids.length!==1)continue;
   const choice=sequelSuggestion(graph.get(Number(ids[0])),statuses);
   if(choice)hints.set(show.key,choice);
  }
  sequelSuggestions=hints;seenStatuses=statuses;
  render();
 }catch(error){console.warn('Sequel-Vorschläge nicht verfügbar:',error);}
}
// Troddl (the group's reviews): a sequel shows the Troddlrating of the season before it, from the same AniList
// prequel links as the vote suggestion, for a signed-in member. A link to those reviews.
let troddlHints=new Map(),troddlRequest=0;
async function loadTroddlHints(){
 const tab=current,request=++troddlRequest;
 if(!tab||!voteApi||!isMember())return;
 try{
  const [graph,res]=await Promise.all([sequelGraph(tab,shows),fetch(voteApi+'/troddl',{cache:'no-store',headers:memberHeaders()})]);
  if(!res.ok)return;
  const scores=new Map();
  for(const r of (await res.json()).reviews||[])if(Number.isSafeInteger(r.mediaId)&&Number.isFinite(r.score))scores.set(r.mediaId,[...(scores.get(r.mediaId)||[]),r.score]);
  if(request!==troddlRequest||current?.gid!==tab.gid)return;
  const hints=new Map();
  for(const show of shows){
   const ids=catalogIds(tab,show);
   if(ids.length!==1)continue;
   const id=(graph.get(Number(ids[0]))||[]).find(p=>scores.has(p));
   if(!id)continue;
   const list=scores.get(id);
   hints.set(show.key,{id,count:list.length,rating:list.length>=2?Math.round(list.reduce((a,b)=>a+b,0)/list.length):null});
  }
  troddlHints=hints;
  if(hints.size)render();
 }catch(error){console.warn('Troddl nicht verfügbar:',error);}
}
function troddlChip(s){
 const h=troddlHints.get(s.key);
 if(!h)return '';
 const cls=h.rating==null?'tbd':h.rating>=75?'good':h.rating>=50?'mixed':'bad';
 return '<a class="preview-troddl" href="troddl.html#m='+h.id+'" target="_blank" rel="noopener" title="Troddlrating der Staffel davor ('+h.count+(h.count===1?' Review':' Reviews')+(h.rating==null?', ab 2 Reviews':'')+')">Staffel davor · Troddl <span class="troddl-score '+cls+'">'+(h.rating??'tbd')+'</span></a>';
}
// Season start check: from two weeks before the season until two weeks into it, the shows with at least two "Ja"
// that have no day and time in the season's Guckplan yet, so none is forgotten.
const SLOT_WINDOW=14*864e5;
async function loadSlotCheck(){
 const tab=current,box=pv('previewSlots'),m=tab?.name.match(PV_SEASONS);
 box.hidden=true;
 if(!m||!shows.length)return;
 const begins=new Date(+m[2],PV_MONTHS[m[1].toLowerCase()],1).getTime(),now=Date.now();
 if(now<begins-SLOT_WINDOW||now>begins+SLOT_WINDOW)return;
 try{
  const plan=(await guckplanTabs()).find(t=>t.name.replace(/^Guckplan\s+/i,'').toLowerCase()===tab.name.toLowerCase());
  const planned=plan?(await loadPlan(plan,false,{skipCatalog:true,skipColors:true})).shows:[];
  if(current!==tab)return;
  const slots=new Map(planned.flatMap(p=>[[norm(p.romaji),p],...(p.english?[[norm(p.english),p]]:[])]));
  const yes=s=>s.votes.filter(v=>/^ja$/i.test(v.value)).reduce((n,v)=>n+(v.name==='MaRyo'?2:1),0); // MaRyo: two people, one column
  const open=shows.map(s=>({s,ja:yes(s)})).filter(({s,ja})=>{const p=slots.get(norm(s.title))||(s.english&&slots.get(norm(s.english)));return ja>=2&&!(p?.tag&&p?.time);})
   .sort((a,b)=>b.ja-a.ja||(a.s.english||a.s.title).localeCompare(b.s.english||b.s.title,'de'));
  if(!open.length)return;
  box.innerHTML='<b>Noch ohne Platz im Guckplan</b> ('+safeText(plan?plan.name:'Guckplan '+tab.name+' fehlt noch')+'): '+open.map(({s,ja})=>safeText(s.english||s.title)+' <small>'+ja+'× Ja</small>').join(' · ')
   + ' <a class="pill" href="planner.html?seasonTab='+encodeURIComponent(tab.gid)+'">Im Planer öffnen</a>';
  box.hidden=false;
 }catch(error){console.warn('Guckplan-Abgleich nicht verfügbar:',error);}
}
function draftButton(s,voter){
 const draft=voter&&!saving.has(s.key)?voteDraft(current.gid,s.key,voter):'';
 if(!draft||voteValue(s,voter)===draft){if(draft)setDraft(current.gid,s.key,voter,'');return '';}
 return '<button type="button" class="preview-auto preview-draft" data-retry-vote="'+safeText(draft)+'" data-anime="'+safeText(s.key)+'" title="Diese Stimme kam nicht im Sheet an. Antippen sendet sie erneut.">Nicht gesendet: '+safeText(draft)+' · erneut senden</button>';
}
function autoVote(s,voter){
 const hint=voter&&voteValue(s,voter)==='Default'&&!saving.has(s.key)?sequelSuggestions.get(s.key):null;
 return hint?'<button type="button" class="preview-auto" data-auto-vote="'+hint.vote+'" data-anime="'+safeText(s.key)+'" title="AniList: vorherige Staffel '+hint.why+'. Antippen speichert den Vorschlag.">Vorschlag: '+hint.vote+' · '+hint.why+'</button>':'';
}
function voteValue(show,person){
 const vote=show.votes.find(v=>v.name===person)?.value||'';
 return !vote||vote.toLowerCase()==='default'?'Default':vote;
}
function validChoices(person){
 return PV_OPTIONS.filter(option=>option!=='Okinawa 3'||['quecks','rei','terra'].includes(person.toLowerCase()));
}
function currentVoter(){return pv('previewPerson').value||'';}
// the column this browser votes in, from its list login (Ryo and Marvin vote in MaRyo) or its PIN person; then
// there is nothing to choose
function signedColumn(verifiedPerson=''){
 const who=verifiedPerson?[verifiedPerson]:[...(typeof Identity!=='undefined'?Identity.myPeople():[]),memberLogin()?.['X-Person']].filter(Boolean);
 return people.find(c=>who.some(p=>c===p||(c==='MaRyo'&&(p==='Ryo'||p==='Marvin'))))||'';
}
// without one (an old group code, or open voting): the name chosen here before, else the person from the schedule's Solo view
function selectedGroupPerson(){
 try{return localStorage.getItem('previewVotePerson')||localStorage.getItem('ownPerson')||localStorage.getItem('soloPerson')||'';}catch{return '';}
}
function updateMemberUI(){
 const info=pv('previewVotingInfo'),selector=pv('previewPerson'),label=pv('previewPersonLabel');
 // signed in (or open voting, or an old group code)
 const unlocked=!!member;
 const fixed=unlocked?signedColumn(member?.person):'';
 const previous=fixed||selector.value||selectedGroupPerson();
 // columns hidden in the Sheet are left out, as in the overview
 const available=fixed?[fixed]:unlocked&&!member?.person?shownPeople||people:[];
 selector.replaceChildren(...available.map(p=>new Option(p,p)));
 if(available.includes(previous))selector.value=previous;
 else if(available.length)selector.value=available[0];
 label.hidden=selector.hidden=!available.length||!!fixed;
 const filter=pv('previewVoteFilter');
 filter.hidden=!available.length;
 if(!unlocked)pv('previewVoteFilter').value='all';
 else{let saved='';try{saved=localStorage.getItem('previewVoteFilter')||'';}catch{}if([...filter.options].some(o=>o.value===saved))filter.value=saved;}
 // without the voting service there is nothing to show: votes still go into the Google Sheet directly
 pv('previewMember').hidden=!voteApi;
 info.replaceChildren();
 if(unlocked&&!available.length)info.textContent=member?.person?'Für '+member.person+' fehlt in dieser Season eine Abstimmungsspalte.':'Für diese Season ist keine Abstimmungsspalte verfügbar.';
 else if(accessChecking&&!unlocked)info.textContent='Abstimmungszugang wird geprüft…';
 else if(memberError&&!unlocked){
  info.append(document.createTextNode(memberError+' '));
  const retry=document.createElement('button');retry.type='button';retry.className='pill';retry.textContent='Zugang erneut prüfen';
  retry.onclick=()=>configureVoting();info.append(retry);
  if(typeof Identity!=='undefined'){
   const signIn=document.createElement('div');info.append(signIn);
   Identity.askSignIn(signIn,()=>configureVoting(),true);
  }
 }
}
// Prefer an already linked account over an unrelated or expired first account in browser storage.
// The service still verifies each candidate; no column is unlocked on local identity alone.
function votingAccessCandidates(){
 const known=typeof Identity!=='undefined'?Identity.myPeople():[];
 const preferred=selectedGroupPerson();
 const column=p=>p==='Ryo'||p==='Marvin'?'MaRyo':p;
 const preferredPeople=known.filter(p=>column(p)===preferred||p===preferred);
 const people=preferredPeople.length?preferredPeople:known;
 const candidates=people.map(person=>({person,headers:Identity.headers(person)})).filter(c=>Object.keys(c.headers).length);
 const discord=typeof discordLogin==='function'?discordLogin():null;
 if(discord?.person&&(!preferredPeople.length||preferredPeople.includes(discord.person)))
  candidates.push({person:discord.person,headers:{'X-Discord-Token':discord.token}});
 // Never silently switch to another member's token while recovering a chosen, linked person.
 if(!preferredPeople.length)candidates.push({person:'',headers:memberLogin()||{}});
 const seen=new Set();
 return candidates.flatMap(candidate=>{
  const headers=memberHeaders(candidate.headers),key=JSON.stringify(headers);
  if(seen.has(key))return [];
  seen.add(key);return [{person:candidate.person,headers}];
 });
}
async function checkAccess(){
 let firstError;
 for(const candidate of votingAccessCandidates()){
  const response=await fetch(voteApi+'/access',{headers:candidate.headers,cache:'no-store'});
  if(response.ok)return candidate;
  const data=await response.json().catch(()=>({}));
  const error=new Error(data.error||(
   response.status===401?'Zum Abstimmen auf der Hauptseite AniList oder MyAnimeList verbinden.':
   response.status===503?'Abstimmen ist noch nicht eingerichtet. Sag Ryo Bescheid.':'Verbindung fehlgeschlagen (HTTP '+response.status+').'
  ));
  if(response.status!==401&&response.status!==403)throw error;
  firstError??=error;
 }
 throw firstError||new Error('Nicht angemeldet.');
}
async function configureVoting(){
 const request=++accessRequest;
 const settings=await config();
 if(request!==accessRequest)return;
 voteApi=typeof settings.previewVotesUrl==='string' && /^https:\/\//.test(settings.previewVotesUrl)?
  settings.previewVotesUrl.replace(/\/$/,''):'';
 member=null;memberError='';voteAccessHeaders=null;accessChecking=!!voteApi;
 updateMemberUI();
 if(voteApi){
  try{
   if(typeof Identity!=='undefined')await Identity.ready;
   const access=await checkAccess();
   if(request!==accessRequest)return;
   member={account:'Gruppe',person:access.person};voteAccessHeaders=access.headers;
  }catch(error){if(request!==accessRequest)return;memberError=failText(error,'Abstimmen gerade nicht möglich');}
 }
 if(request!==accessRequest)return;
 accessChecking=false;updateMemberUI();
 if(current)render();
}
function votingControls(show){
 if(!member)return '';
 const person=currentVoter();
 if(!person)return '';
 // while saving, the clicked choice shows at once and the control only dims: its size never changes
 const disabled=saving.has(show.key),picked=disabled&&pendingVotes.has(show.key)?pendingVotes.get(show.key):voteValue(show,person);
 const feedback=voteFeedback.get(voteFeedbackKey(current.gid,show.key,person));
 const allChoices=validChoices(person),quick=['Ja','Vielleicht','Nein'];
 const button=(choice,label=choice)=>'<button type="button" class="'+(picked===choice?'on':'')+'" data-vote="'+safeText(choice)+'" data-anime="'+safeText(show.key)+'" aria-pressed="'+(picked===choice)+'"'+(disabled?' disabled':'')+'>'+safeText(label)+'</button>';
 const more=allChoices.filter(c=>!quick.includes(c));
 const moreOn=more.includes(picked);
 const error=!disabled&&feedback?.error;
 const status=disabled?'Wird gespeichert':error?feedback.message:picked==='Default'?'Noch offen':picked;
 return '<div class="preview-vote'+(disabled?' saving':'')+(error?' error':'')+'" role="group" title="'+(error?safeText(feedback.message):'')+'" aria-label="Stimme von '+safeText(person)+' für '+safeText(show.english||show.title)+': '+safeText(status)+'">'+
  quick.filter(c=>allChoices.includes(c)).map(c=>button(c)).join('')+
  '<span class="preview-more"><button type="button" class="'+(moreOn?'on':'')+'" data-more aria-expanded="false" title="Weitere Optionen"'+(disabled?' disabled':'')+'>'+(moreOn?safeText(picked):'…')+'</button><span class="preview-more-menu" hidden>'+more.map(c=>button(c)).join('')+(picked!=='Default'?button('Default','Zurücksetzen'):'')+'</span></span></div>';
}
// the old sheet's tally, one line per person: "Dabei" = (Ja + Vielleicht + Allein) / all shows, and a bar of the
// answers (in this order; "offen" is the empty rest) that names the counts on hover
const OVERVIEW_ROWS=[['Ja',['ja'],'ov-yes'],['Vielleicht',['vielleicht'],'ov-maybe'],['Allein',['allein'],'ov-alone'],['Nein',['nein'],'ov-no'],
 ['Belly',['wenn belly dabei ist'],'ov-other'],['Sonst',['demons','okinawa 3'],'ov-other'],['offen',['default'],'']];
function overviewHtml(list,shown=null){
 // every column not hidden in the Sheet; without that answer, who has voted at all this season
 const who=shown||people.filter(name=>list.some(s=>voteValue(s,name)!=='Default'));
 if(!who.length||!list.length)return '';
 const count=(name,keys)=>list.filter(s=>keys.includes(voteValue(s,name).toLowerCase())).length;
 return who.map(name=>{
  const counts=OVERVIEW_ROWS.map(([label,keys,kind])=>({label,kind,n:count(name,keys)})).filter(c=>c.n);
  const dabei=(Math.round(1000*count(name,['ja','vielleicht','allein'])/list.length)/10).toLocaleString('de-DE')+'\u00a0%';
  const text=counts.map(c=>c.n+' '+c.label).join(' · ');
  return '<li><span class="ov-name">'+safeText(name)+'</span><b>'+dabei+'</b><span class="ov-meter" role="img" title="'+text+'" aria-label="'+text+'">'+
   counts.filter(c=>c.kind).map(c=>'<i class="'+c.kind+'" data-css="width:'+(100*c.n/list.length)+'%"></i>').join('')+'</span></li>';
 }).join('');
}
// the old sheet's service tally as one more line: a bar split by service ("Wo"), in the plan's service colours,
// each part its share of all shows (shows without "Wo" are the empty rest); service and count on hover
const SERVICES=[['C','Crunchyroll','#ff5e00'],['N','Netflix','#e50914'],['AM','Amazon','#0578ff'],['Y','YouTube','#ff0000'],
 ['D+','Disney+','var(--disney)'],['P','Pirate','var(--muted)']];
function servicesHtml(list){
 const parts=SERVICES.map(([code,name,color])=>({name,color,n:list.filter(s=>s.wo===code).length})).filter(p=>p.n).sort((a,b)=>b.n-a.n);
 if(!parts.length)return '';
 const text=parts.map(p=>p.name+' '+p.n).join(' · ');
 return '<li><span class="ov-name">Dienste</span><b></b><span class="ov-meter" role="img" title="'+text+'" aria-label="'+text+'">'+
  parts.map(p=>'<i data-css="width:'+(100*p.n/list.length)+'%;background:'+p.color+'" title="'+p.name+': '+p.n+(p.n===1?' Serie':' Serien')+'"></i>').join('')+'</span></li>';
}
// the group's votes from the sheet, counted ("3 Ja · 1 Vielleicht"), names on hover
function voteSummary(show){
 const counts=new Map();
 for(const v of show.votes){const value=v.value&&v.value.toLowerCase()!=='default'?v.value:'';if(value)counts.set(value,[...(counts.get(value)||[]),v.name]);}
 // always one line, so a first vote doesn't make the card taller
 if(!counts.size)return '<p class="preview-tally">Noch keine Stimmen</p>';
 const order=['Ja','Vielleicht','Nein'];
 return '<p class="preview-tally">'+[...counts].sort((a,b)=>(order.indexOf(a[0])+1||9)-(order.indexOf(b[0])+1||9)).map(([value,names])=>'<span title="'+safeText(names.join(', '))+'">'+names.length+' '+safeText(value)+'</span>').join(' · ')+'</p>';
}
async function refreshSheet(silent=false){
 if(!current||saving.size)return;
 const gid=current.gid;
 try{
  const latest=await prepareShows(current);
  if(current?.gid!==gid)return;
  shows=latest;
  if(!silent)state('Google Sheets aktualisiert.');
  updateMemberUI();render();
 }catch(error){if(!silent)state(failText(error,'Aktualisierung fehlgeschlagen'));}
}
async function saveVote(show,choice){
 if(!member||!voteApi||saving.has(show.key))return;
 const person=currentVoter();
 if(!person||(!validChoices(person).includes(choice)&&choice!=='Default'))return;
 const old=voteValue(show,person),gid=current.gid;
 if(old===choice)return;
 const feedbackKey=voteFeedbackKey(gid,show.key,person);
 voteFeedback.delete(feedbackKey);
 saving.add(show.key);pendingVotes.set(show.key,choice);render();
 let conflict=false;
 try{
  const response=await fetch(voteApi+'/vote',{
   method:'POST',headers:{...voteAccessHeaders,'Content-Type':'application/json'},
   body:JSON.stringify({gid,title:show.title,person,choice,expected:old})
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok){conflict=response.status===409;if(response.status===401){member=null;voteAccessHeaders=null;memberError=data.error||'Nicht angemeldet. Bitte Zugang erneut prüfen.';updateMemberUI();}throw new Error(data.error||('Speichern fehlgeschlagen (HTTP '+response.status+')'));}
  if(current?.gid===gid){
   const existing=show.votes.find(v=>v.name===person);
   if(existing)existing.value=choice;else show.votes.push({name:person,value:choice});
  }
  voteFeedback.set(feedbackKey,{success:true,message:choice==='Default'?'Stimme zurückgesetzt.':'Stimme gespeichert.'+(data.earned?` +${data.earned} Taler für die Börse.`:'')});
  setDraft(gid,show.key,person,'');
  nextOpen=show.key;
  state(''); // the highlighted button on the card shows it; no box that pushes the list down
 }catch(error){
  voteFeedback.set(feedbackKey,{error:true,message:notSaved(error)});
  if(!conflict)setDraft(gid,show.key,person,choice);
  state(notSaved(error));
 }
 finally{
  saving.delete(show.key);pendingVotes.delete(show.key);
  render();
  if(conflict&&current?.gid===gid){
   setDraft(gid,show.key,person,'');
   await refreshSheet(true);
   voteFeedback.set(feedbackKey,{error:true,message:'Zwischenzeitlich geändert. Bitte erneut abstimmen.'});
   render();
   state('Deine Stimme wurde inzwischen im Sheet geändert. Hier steht jetzt der neue Stand, wähl bitte nochmal.');
  }
 }
}
pv('previewList').addEventListener('submit',event=>{
 const form=event.target.closest('form[data-external-anime]');
 if(!form)return;
 event.preventDefault();
 const show=shows.find(s=>s.key===form.dataset.externalAnime);
 if(!show||carryoverStatus(show)===true||detailsFor(show)?.sequelStatus==='sequel'||trailerFor(show))return;
 const link=externalUrl(form.querySelector('input[name="externalTrailer"]')?.value);
 if(!link){state('Bitte einen gültigen HTTPS-Link zu einem echten Trailer angeben.');return;}
 try{localStorage.setItem(externalKey(show),link);}
 catch{state('Der Browser konnte den Link nicht speichern.');return;}
 state('Dein alternativer Trailer-Link wurde für '+show.title+' gespeichert.');
 render();
});
pv('previewList').addEventListener('click',event=>{
 // "…": the special vote options in a small menu; any other click closes open menus
 const more=event.target.closest('button[data-more]');
 for(const menu of pv('previewList').querySelectorAll('.preview-more-menu:not([hidden])'))if(menu.previousElementSibling!==more){menu.hidden=true;menu.previousElementSibling.setAttribute('aria-expanded','false');}
 if(more){const menu=more.nextElementSibling;menu.hidden=!menu.hidden;more.setAttribute('aria-expanded',String(!menu.hidden));return;}
 const remove=event.target.closest('button[data-remove-external]');
 if(remove){
  const show=shows.find(s=>s.key===remove.dataset.removeExternal);
  if(show){try{localStorage.removeItem(externalKey(show));}catch{}render();}
  return;
 }
 const retry=event.target.closest('button[data-retry-vote]');
 if(retry){
  const show=shows.find(s=>s.key===retry.dataset.anime);
  if(show)saveVote(show,retry.dataset.retryVote);
  return;
 }
 const auto=event.target.closest('button[data-auto-vote]');
 if(auto){
  const show=shows.find(s=>s.key===auto.dataset.anime);
  if(show&&voteValue(show,currentVoter())==='Default'&&sequelSuggestions.get(show.key)?.vote===auto.dataset.autoVote)
   saveVote(show,auto.dataset.autoVote);
  return;
 }
 const vote=event.target.closest('button[data-vote]');
 if(vote){
  const show=shows.find(s=>s.key===vote.dataset.anime);
  if(show)saveVote(show,vote.dataset.vote);
  return;
 }
 const video=event.target.closest('button[data-trailer]');
 if(video){
  const show=shows.find(s=>s.key===video.dataset.anime);
  if(!show||!trailerCandidates(show).some(v=>v.id===video.dataset.trailer))return;
  try{localStorage.setItem('seasonTrailerChoice:'+seasonKey(current)+':'+show.key,video.dataset.trailer);}catch{}
  render();
 }
});
pv('previewPerson').addEventListener('change',()=>{
 try{localStorage.setItem('previewVotePerson',pv('previewPerson').value);}catch{}
 render();loadSequelSuggestions();collectVoteTaler();
});
pv('previewVoteFilter').addEventListener('change',()=>{
 try{localStorage.setItem('previewVoteFilter',pv('previewVoteFilter').value);}catch{}
 if(current)render();
});
pv('previewRefresh').addEventListener('click',()=>{refreshSheet(false);if(!member&&!accessChecking)configureVoting();});
function render(){
 const q=clean(pv('previewSearch').value).toLocaleLowerCase();
 const voter=member?currentVoter():'';
 const voteFilter=voter?pv('previewVoteFilter').value:'all';
 const data=seasonIndex.seasons?.[seasonKey(current)]||{}, trailers=shows.filter(x=>trailerFor(x)).length;
 pv('previewTitle').textContent=current?.name||'';
 // sequels get no trailer on purpose; the rest without one is what is really missing
 const sequels=shows.filter(s=>!trailerFor(s)&&isSequel(s)).length;
 // one line: counts, carry-overs, and a "?" with how the trailers are picked
 const missing=shows.length-trailers-sequels;
 pv('previewIntro').innerHTML='<span>'+[shows.length+' Serien',trailers+' Trailer',sequels+' Sequels',...(missing?['<span title="Neue Serien, für die noch kein passender Trailer gefunden wurde">'+missing+' fehlend</span>']:[]),...(carryoverNotice?[safeText(carryoverNotice)]:[])].join('&nbsp;· ')+'</span>'+ // one piece: a line ends with "·", never starts with it
  ' <button type="button" class="preview-help" title="'+safeText(INFO)+'" aria-label="So werden die Trailer gewählt">?</button>';
 // voting progress for the chosen name
 const open=voter?shows.filter(x=>voteValue(x,voter)==='Default').length:0;
 pv('previewOpen').hidden=!voter;
 pv('previewOpen').textContent=open?'noch '+open+' offen':'alles abgestimmt ✓';
 // A1: everything voted for the next season: the Plan's Season-Preview pill goes away
 if(voter&&!open&&shows.length&&current?.name===nextSeasonName())markSeasonDone('preview');
 const playlistId=clean(data.youtubePlaylistId),playlist=pv('previewPlaylist');
 playlist.hidden=!/^[\w-]{10,}$/.test(playlistId);
 if(!playlist.hidden)playlist.href='https://www.youtube.com/playlist?list='+encodeURIComponent(playlistId);
 // U52: the playlist's length, from the trailers whose runtime is known
 const lengths=shows.map(s=>trailerFor(s)?.seconds||0).filter(Boolean),total=lengths.reduce((a,b)=>a+b,0);
 playlist.querySelector('span').innerHTML='<span class="preview-yt">YouTube </span>Playlist'+(total?' · '+Math.max(1,Math.round(total/60))+' Min.':''); // phones: "Playlist · 56 Min."
 playlist.title=total?(lengths.length<trailers?'Länge von '+lengths.length+' der '+trailers+' Trailer: ':'Alle Trailer zusammen: ')+trailerLength(total):'';
 const owner=ownerHere();
 pv('previewTrailerRefresh').hidden=playlist.hidden||!owner;
 drawWatch(owner);
 const rows=overviewHtml(shows,shownPeople)+servicesHtml(shows),overview=rows&&'<ul class="preview-overview-list">'+rows+'</ul>';pv('previewOverview').hidden=!overview;pv('previewOverviewTable').innerHTML=overview;
 drawStarts();
 const inWeek=s=>!startFilter||(startFilter==='none'?!s.start:!!s.start&&weekKey(s.start)===startFilter);
 const shown=shows.filter(s=>inWeek(s)&&(!q||(s.title+' '+s.english).toLocaleLowerCase().includes(q))&&
  (voteFilter==='all'||(voteFilter==='open')===(voteValue(s,voter)==='Default')));
 const hasFilter=!!q||voteFilter!=='all'||!!startFilter;
 pv('previewResults').textContent=hasFilter?shown.length+' von '+shows.length+' Serien angezeigt':'';pv('previewResults').parentElement.hidden=!hasFilter;
 pv('previewClear').hidden=!hasFilter;
 const parent=pv('previewList');parent.replaceChildren();
 if(!shown.length){const empty=document.createElement('p');empty.className='preview-empty';empty.textContent=hasFilter?'Keine passenden Serien. Suche oder Filter zurücksetzen.':'Keine Serien in dieser Season gefunden.';parent.append(empty);drawNextOpen(voter);return;}
 for(const s of shown){
  // compact card: number, title (romaji below), and why a show has no trailer
  const trailer=pickedTrailer(s),mal=malLink(s),article=document.createElement('article');article.className='preview-item'+(voter&&voteValue(s,voter)==='Default'?' open':'');
  const sequel=isSequel(s);
  // the trailers are streamed as one playlist; a card only notes when a show has none
  // above the title, so the vote buttons line up on every card
  const start=s.start?'ab '+shortDate(s.start,{weekday:'short',day:'numeric',month:'short'}):'';
  const note=trailer&&!start?'':'<span class="preview-none">'+[trailer?'':(sequel?'Sequel':'Noch kein Trailer'),start].filter(Boolean).join(' · ')+'</span>';
  const cover=covers.get(s.key);
  article.innerHTML=(cover?'<div class="preview-order has-cover"><img src="'+safeText(cover)+'" alt="" loading="lazy"><span>'+s.order+'</span></div>':'<div class="preview-order">'+s.order+'</div>')+'<div>'+note+'<h2><a class="preview-title-link" href="'+safeText(mal.url)+'" target="_blank" rel="noopener noreferrer" title="'+(mal.label==='MyAnimeList'?'MyAnimeList-Seite öffnen':'Auf MyAnimeList nach diesem Anime suchen')+'">'+safeText(s.english||s.title)+'</a></h2>'+(s.english&&s.english!==s.title?'<p class="preview-eng">'+safeText(s.title)+'</p>':'')+prequelLine(s)+troddlChip(s)+voteSummary(s)+'</div><div class="preview-side">'+(draftButton(s,voter)||autoVote(s,voter))+votingControls(s)+'</div>';
  article.dataset.show=s.key;
  parent.append(article);
 }
 drawNextOpen(voter);
}
// U27: after a vote is saved, "Nächste offene Serie ↓" jumps to the next show this voter hasn't voted on
function drawNextOpen(voter){
 const pill=pv('previewNext');
 const open=voter?shows.filter(x=>voteValue(x,voter)==='Default'&&!saving.has(x.key)):[];
 const from=shows.findIndex(x=>x.key===nextOpen);
 const target=nextOpen&&open.length?(open.find(x=>shows.indexOf(x)>from)||open[0]):null;
 pill.hidden=!target;
 if(!target)return;
 pill.textContent='Nächste offene Serie ↓ · noch '+open.length;
 pill.title=target.english||target.title;
 pill.onclick=()=>{
  nextOpen='';pill.hidden=true;
  if(pv('previewVoteFilter').value!=='all'&&pv('previewVoteFilter').value!=='open'){pv('previewVoteFilter').value='all';render();}
  const card=[...document.querySelectorAll('#previewList article')].find(a=>a.dataset.show===target.key);
  if(!card){pv('previewSearch').value='';startFilter='';render();}
  const el=[...document.querySelectorAll('#previewList article')].find(a=>a.dataset.show===target.key);
  if(el){el.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});el.classList.add('preview-flash');setTimeout(()=>el.classList.remove('preview-flash'),1600);}
 };
}
// Börse-Taler for votes cast before (each show pays once; the helper keeps track): once per season and person here
async function collectVoteTaler(){
 const person=currentVoter(),gid=current?.gid,key='voteTaler:'+gid+':'+person;
 if(!member||!voteApi||!person||!gid||stash.get(key))return;
 try{
  const res=await fetch(voteApi+'/vote/earn',{method:'POST',headers:{...voteAccessHeaders,'Content-Type':'application/json'},body:JSON.stringify({gid,person})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)return;
  stash.set(key,'1');
  if(data.earned&&current?.gid===gid)state(`+${data.earned} Taler für die Börse: für deine bisherigen Stimmen.`);
 }catch{}
}
async function selectSeason(gid){
 const next=seasonTabs.find(t=>t.gid===gid);if(!next)return;
 current=next;
 try{sessionStorage.setItem('preview.seasonTab',String(next.gid));}catch{}
 startFilter='';
 const request=++seasonRequest;
 state(' ');showLoading(pv('previewStatus'),'cards','Lade '+next.name+' …');
 try{
  const latest=await prepareShows(next);
  if(request!==seasonRequest||current?.gid!==gid)return;
  shows=latest;
  state('');
  updateMemberUI();
  render();
  loadCovers(next,latest).then(missing=>{
   if(current?.gid!==gid)return;
   render();
   if(missing&&pv('previewStatus').hidden)state('Einige Cover fehlen, weil AniList gerade nicht antwortet.');
  });
  loadSequelSuggestions();
  loadTroddlHints();
  loadPrequelChains();
  loadSlotCheck();
  collectVoteTaler();
 }catch(e){
  if(request!==seasonRequest)return;
  shows=[];pv('previewList').replaceChildren();
  retryState(failText(e,'Season konnte nicht geladen werden'),()=>selectSeason(gid));
 }
}
async function start(){
 // a cover that doesn't load (gone, blocked): the plain number instead of a broken picture
 pv('previewList').addEventListener('error',e=>{
  const img=e.target;if(img.tagName!=='IMG'||!img.closest('.has-cover'))return;
  for(const [key,url] of covers)if(url===img.getAttribute('src'))covers.delete(key);
  img.parentElement.classList.remove('has-cover');img.remove();
 },true);
 try{
  const [tabs,metadata,animeData]=await Promise.all([
   listSeasonTabs(),
   fetch('season-trailers.json',{cache:'no-cache'}).then(r=>r.ok?r.json():{seasons:{}}).catch(()=>({seasons:{}})),
   fetch('seasons.json',{cache:'no-cache'}).then(r=>r.ok?r.json():{seasons:{}}).catch(()=>({seasons:{}}))
  ]);
  seasonTabs=tabs;seasonIndex=metadata&&typeof metadata==='object'?metadata:{seasons:{}};
  animeIndex=animeData&&typeof animeData==='object'?animeData:{seasons:{}};
  const sel=pv('previewSeason');
  if(!tabs.length){state('Noch keine eigenständige Season-Liste gefunden. Sobald z. B. „Winter 2027“ im Google Sheet angelegt wird, erscheint sie hier.');return;}
  // the season head and search only once there is a season to show (empty select and kicker before that)
  document.querySelector('.preview-hero').hidden=document.querySelector('.preview-toolbar').hidden=false;
  for(const t of tabs){const opt=document.createElement('option');opt.value=t.gid;opt.textContent=t.name;sel.append(opt);}
  const future=tabs.filter(t=>{const m=t.name.match(PV_SEASONS);return m&&(+m[2]*12+PV_MONTHS[m[1].toLowerCase()])>=(new Date().getFullYear()*12+new Date().getMonth());});
  let remembered='';
  try{remembered=sessionStorage.getItem('preview.seasonTab')||'';}catch{}
  const requested=new URLSearchParams(location.search).get('seasonTab');
  const chosen=tabs.find(t=>String(t.gid)===requested)||tabs.find(t=>String(t.gid)===remembered)||(future.length?future.at(-1):tabs[0]);
  sel.value=chosen.gid;await selectSeason(chosen.gid);
  await configureVoting();
  loadSequelSuggestions();
  loadTroddlHints();
  loadPrequelChains();
  sel.addEventListener('change',()=>selectSeason(sel.value));
 }catch(e){retryState(failText(e,'Season-Listen sind gerade nicht verfügbar'),()=>location.reload());}
}
pv('previewSearch').addEventListener('input',()=>{if(current)render();});
pv('previewStarts').addEventListener('click',e=>{
 const b=e.target.closest('[data-start-week]');if(!b||!current)return;
 startFilter=startFilter===b.dataset.startWeek?'':b.dataset.startWeek;render();
});
pv('previewClear').addEventListener('click',()=>{
 pv('previewSearch').value='';
 pv('previewVoteFilter').value='all';
 try{localStorage.setItem('previewVoteFilter','all');}catch{}
 startFilter='';
 if(current)render();
 pv('previewSearch').focus();
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshSheet(true);if(!member&&!accessChecking)configureVoting();}});
addEventListener('storage',e=>{
 if(e.key===null||['anilistAccounts','malAccounts','discordLogin','previewGroupCode'].includes(e.key)||e.key?.startsWith('personPin:'))configureVoting();
});
setInterval(()=>{if(!document.hidden)refreshSheet(true);},90000);
start();

// Trailer watch (trailer-watch.json): everyone sees the day and time (or "Uhrzeit tba"); for the site's
// owner (signed in) the pill opens a form that writes the file (the Plan, the bell and the daily post read it)
let trailerWatch=null;
fetch('trailer-watch.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(v=>{trailerWatch=v;if(current)render();}).catch(()=>{});
// the owner's tools show once identity.js knows who is signed in (it loads after this script)
addEventListener('DOMContentLoaded',()=>Identity.ready.then(()=>{if(current&&ownerHere())render();}));
function drawWatch(owner){
 const button=pv('previewWatch'),tw=trailerWatch,set=NotifyCore.watchValid(tw)&&tw.season===current?.name;
 button.hidden=!set&&!owner;
 button.querySelector('span').textContent=set?'Trailer watch · '+NotifyCore.watchWhen(tw):'Trailer watch festlegen';
 button.toggleAttribute('data-readonly',!owner);
 button.title=owner?'Tag und Uhrzeit des Trailer watch festlegen':'Trailer watch '+(current?.name||'');
 if(!owner)pv('previewWatchForm').hidden=true;
}
pv('previewWatch').addEventListener('click',()=>{
 if(pv('previewWatch').hasAttribute('data-readonly'))return;
 const form=pv('previewWatchForm'),tw=trailerWatch;
 form.hidden=!form.hidden;
 if(!form.hidden){pv('previewWatchDay').value=tw?.season===current?.name?tw.day||'':'';pv('previewWatchTime').value=tw?.season===current?.name?tw.time||'':'';pv('previewWatchDay').focus();}
});
async function saveWatch(value){
 if(!ownerHere())return;
 const api='https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/trailer-watch.json';
 const text=JSON.stringify(value||{})+'\n',content=btoa(String.fromCharCode(...new TextEncoder().encode(text)));
 const form=pv('previewWatchForm');form.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{
  const old=await githubCall(api+'?ref=main&_='+Date.now());
  const sha=old.ok?(await old.json()).sha:undefined;
  const res=await githubCall(api,{method:'PUT',body:JSON.stringify({message:value?'Trailer watch '+value.season+': '+value.day+' '+(value.time||'tba'):'Trailer watch removed',branch:'main',content,...(sha&&{sha})})});
  if(!res.ok)throw new Error(githubRefused(res.status));
  trailerWatch=value;form.hidden=true;render();
  state(value?'Trailer watch gespeichert. Plan, Glocke und Tagespost haben es in ein paar Minuten.':'Trailer watch entfernt.');
 }catch(error){state(failText(error,'Trailer watch konnte nicht gespeichert werden'));}
 form.querySelectorAll('button').forEach(b=>b.disabled=false);
}
pv('previewWatchForm').addEventListener('submit',event=>{
 event.preventDefault();
 const day=pv('previewWatchDay').value,time=pv('previewWatchTime').value;
 if(current&&/^\d{4}-\d{2}-\d{2}$/.test(day))saveWatch({season:current.name,day,time:/^\d{2}:\d{2}$/.test(time)?time:''});
});
pv('previewWatchClear').addEventListener('click',()=>saveWatch(null));

// "Trailer neu suchen" (only for the owner, through the delays helper): writing .github/trailer-refresh.txt starts the
// trailer workflow with refresh
pv('previewTrailerRefresh').addEventListener('click',async()=>{
 const button=pv('previewTrailerRefresh');
 if(!ownerHere())return;
 const api='https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/.github/trailer-refresh.txt';
 button.disabled=true;
 try{
  const old=await githubCall(api+'?ref=main&_='+Date.now());
  const sha=old.ok?(await old.json()).sha:undefined;
  const res=await githubCall(api,{method:'PUT',body:JSON.stringify({message:'Search trailers again',branch:'main',content:btoa(new Date().toISOString()+'\n'),...(sha&&{sha})})});
  if(!res.ok)throw new Error(githubRefused(res.status));
  state('Trailer werden neu gesucht. Die Playlist ist in ein paar Minuten aktuell.');
 }catch(error){state(failText(error,'Trailer-Suche konnte nicht gestartet werden'));button.disabled=false;}
});
// Q22: J / V / N vote Ja, Vielleicht or Nein for the show in focus (or in the middle of the screen), then the
// next show without a vote comes into view
document.addEventListener('keydown',e=>{
 const choice={j:'Ja',v:'Vielleicht',n:'Nein'}[e.key];
 if(!choice||e.ctrlKey||e.metaKey||e.altKey||document.querySelector('dialog[open]')||e.target.closest?.('input,textarea,select'))return;
 const cards=[...document.querySelectorAll('#previewList article')];
 const mid=innerHeight/2;
 const card=document.activeElement?.closest?.('#previewList article')||cards.find(a=>{const r=a.getBoundingClientRect();return r.top<=mid&&r.bottom>=mid;});
 const vote=card?.querySelector('.preview-vote button[data-vote="'+choice+'"]:not(:disabled)');
 if(!vote)return;
 e.preventDefault();
 const nextKey=cards.slice(cards.indexOf(card)+1).find(a=>a.querySelector('.preview-vote')&&!a.querySelector('.preview-vote button.on'))?.dataset.show;
 vote.click();
 // the list may be drawn anew by the vote: look the card up again
 setTimeout(()=>{
  const next=[...document.querySelectorAll('#previewList article')].find(a=>a.dataset.show===nextKey);
  if(next){next.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});next.tabIndex=-1;next.focus({preventScroll:true});}
 });
});
