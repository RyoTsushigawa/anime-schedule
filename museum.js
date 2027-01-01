'use strict';
{ // own scope: common.js (loaded for the bell) declares $ and norm as well
// Museum exhibit claims come exclusively from the group's own Guckpläne, read from the Season Chronicle.
// A plan is evidence of a planned watch, never proof that people finished it.
const $=id=>document.getElementById(id);
const sheetId='1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ';
const norm=t=>String(t||'').toLocaleLowerCase('de').normalize('NFKD').replace(/[^a-z0-9]+/g,'');
const validCover=u=>/^https:\/\/s4\.anilist\.co\//.test(u||'')?u:'';
const stripSeason=s=>String(s||'').replace(/^(?:Guckplan|Aniplan|Wochenplan|Liste)\s+/i,'');
let archive=[],regulars=[],covers=new Map(),selected=null,allLoaded=false,perspective='',partner='';
function museumStatus(text){$('museumStatus').textContent=text;}
const WEEKDAY={mo:'Mo.',di:'Di.',mi:'Mi.',do:'Do.',fr:'Fr.',sa:'Sa.',so:'So.'};
// The Museum shows each finished season's plan from the Season Chronicle (chronicle.json): only the group's own
// plans, never another group's tab, a draft or a season list. "Im Plan" = what the Chronicle reads as Ja, Allein, try,
// Okinawa 3, a fulfilled "Wenn Belly dabei ist" or Vielleicht, one name per column ("Rei (feat Rene)" is Rei).
// Seasons that only had their list with the votes keep the shows someone wanted.
function fromChronicle(chronicle,currentSeason){
 const seasons=[];
 for(const s of chronicle.seasons||[]){
  const plan=s.plan,start=Date.parse(s.start+'T00:00:00Z');
  if(!plan||!(start<currentSeason))continue;
  const shows=plan.shows.map(x=>({title:x.title,english:x.alt||'',day:WEEKDAY[x.weekday]||'',weekday:x.weekday||'',start:x.start||'',time:x.time||'',dropped:!!x.dropped,
   people:[...new Set((x.m||[]).flatMap((m,i)=>['yes','alone','try','group','maybe'].includes(m)?[(plan.who||plan.people)[i]]:[]))]}))
   .filter(x=>plan.source!=='list'||x.people.length);
  if(shows.length)seasons.push({key:s.key,title:s.name,gid:plan.gid,start,source:plan.source,timed:plan.timed,notes:s.notes||[],legacy:plan.source!=='plan',shows});
 }
 return seasons.sort((a,b)=>a.start-b.start);
}
// The perspective offers the group as it is now: the active columns of the newest plan. MaRyo also gets the two
// separate columns Marvin and Ryo had in older plans; other past names stay in the plans but aren't offered.
const FORMER={MaRyo:['Marvin','Ryo']};
function currentPeople(chronicle){
 const plan=[...(chronicle.seasons||[])].reverse().find(s=>s.plan)?.plan;
 return plan?plan.people.flatMap((p,i)=>plan.hiddenPeople.includes(p)?[]:[(plan.who||plan.people)[i]]).flatMap(p=>[p,...(FORMER[p]||[])]):[];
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
 // F2: with a second person, only what both had in the plan
 return (tab.shows||[]).filter(show=>!person||show.people.includes(person)&&(!partner||show.people.includes(partner)));
}
function perspectiveLabels(tabs){
 return [...new Set(tabs.flatMap(tab=>tab.shows.flatMap(show=>show.people)))].filter(name=>typeof name==='string'&&name.trim()&&!/[:：]/.test(name)).sort((a,b)=>a.localeCompare(b,'de'));
}
function setupPerspective(){
 const select=$('museumPerson');
 const offered=new Set(regulars);
 for(const name of perspectiveLabels(archive).filter(name=>offered.has(name))){const option=document.createElement('option');option.value=name;option.textContent=name;select.append(option);}
 select.disabled=false;
 $('museumWith').replaceChildren(new Option('niemand',''),...[...select.options].slice(1).map(o=>new Option(o.value,o.value)));
}
function getShows(tab,person=perspective){
 const unique=new Set();
 return perspectiveShows(tab,person).filter(show=>{
  const key=norm(show.title);
  if(!key||unique.has(key))return false;unique.add(key);return true;
 });
}
// N3: one Reihe for the seasons of a series ("Frieren S2" and "Frieren: Beyond Journey's End"). The Chronicle has no
// AniList ids, so by title: the part before ":" or " - " when it is long enough, without the season marker.
const SEASON_MARK=/\b(\d+(st|nd|rd|th)\s+season|season\s*\d+|s\d+|part\s*\d+|cour\s*\d+|(the\s+)?final\s+season|ii|iii|iv|vi?|movie|ova)\b.*$/i;
const seriesName=t=>String(t||'').replace(/\(.*?\)/g,' ').replace(SEASON_MARK,'').replace(/\s+\d+\s*$/,'').replace(/[\s:：-]+$/,'').trim();
function seriesKey(t){
 const cut=String(t||'').replace(/\(.*?\)/g,' ').split(/\s*[:：]\s+|\s+[-–]\s+/)[0];
 return norm(seriesName(norm(cut).length>=5?cut:t));
}
const sameSeries=(show,key)=>seriesKey(label(show))===key||seriesKey(show.title)===key;
const yearOf=tab=>new Date(tab.start).getUTCFullYear();
// Reihen that came back over at least two calendar years (not just one show running across New Year), most
// seasons first. The English and the Japanese title each give a key; shows sharing either are one Reihe.
function franchises(){
 const owner=new Map(),groups=[];
 for(const tab of [...archive].sort((a,b)=>a.start-b.start))for(const show of getShows(tab)){
  const keys=[...new Set([seriesKey(label(show)),seriesKey(show.title)])].filter(k=>k.length>=3);if(!keys.length)continue;
  const found=[...new Set(keys.map(k=>owner.get(k)).filter(Boolean))];
  const g=found[0]||{titles:new Map(),names:new Map(),seasons:[],keys:new Set()};if(!found.length)groups.push(g);
  for(const other of found.slice(1)){ // a show links two Reihen: merge them
   for(const [k,v] of other.titles)g.titles.set(k,v);for(const [k,v] of other.names)g.names.set(k,(g.names.get(k)||0)+v);for(const t of other.seasons)if(!g.seasons.includes(t))g.seasons.push(t);
   for(const k of other.keys){g.keys.add(k);owner.set(k,g);}groups.splice(groups.indexOf(other),1);
  }
  for(const k of keys){g.keys.add(k);owner.set(k,g);}
  g.titles.set(norm(label(show)),label(show));{const n=seriesName(label(show));if(n)g.names.set(n,(g.names.get(n)||0)+1);}
  if(!g.seasons.includes(tab))g.seasons.push(tab);
 }
 return groups.map(g=>({...g,seasons:g.seasons.sort((a,b)=>a.start-b.start)}))
  .map(g=>({...g,years:new Set(g.seasons.map(yearOf))}))
  .filter(g=>g.years.size>1&&g.seasons.at(-1).start-g.seasons[0].start>200*864e5)
  // the name most of its entries share ("My Hero Academia", not one plan's "My Hero")
  .map(g=>({...g,name:[...g.names].sort((a,b)=>b[1]-a[1]||a[0].length-b[0].length)[0]?.[0]||[...g.titles.values()][0]}))
  .sort((a,b)=>b.seasons.length-a.seasons.length||b.years.size-a.years.size||a.name.localeCompare(b.name,'de'));
}
const yearSpan=g=>{const y=[...g.years].sort();return y[0]+' bis '+y.at(-1);};
const make=(tag,cls,text='')=>{const e=document.createElement(tag);if(cls)e.className=cls;e.textContent=text;return e;};
// S8 + V7: what became of each season. "Gedroppt" is reliably marked in the plans from Herbst 2024 on.
const DROPS_SINCE=Date.UTC(2024,9,1);
const FEW_YES=2;
function outcomes(){
 const seasons=archive.filter(t=>t.source==='plan'&&t.start>=DROPS_SINCE).map(tab=>{
  const shows=getShows(tab);return {tab,planned:shows.length,dropped:shows.filter(s=>s.dropped).length};
 }).filter(s=>s.planned).sort((a,b)=>b.tab.start-a.tab.start);
 const all=seasons.flatMap(s=>getShows(s.tab));
 const share=list=>({planned:list.length,dropped:list.filter(s=>s.dropped).length});
 return {seasons,few:share(all.filter(s=>s.people.length<=FEW_YES)),many:share(all.filter(s=>s.people.length>FEW_YES))};
}
// V2 + V3: today's members through the seasons, and what each first had in the plan: the earliest premiere of their
// first season (not a leftover from the season before). MaRyo includes Marvin's and Ryo's own columns.
function groupTimeline(){
 const tabs=archive.filter(t=>t.shows.some(s=>s.people.length)).sort((a,b)=>a.start-b.start);
 const parts=new Set(Object.entries(FORMER).filter(([p])=>regulars.includes(p)).flatMap(([,old])=>old));
 const people=regulars.filter(p=>!parts.has(p)).map(person=>{
  const names=[person,...(FORMER[person]||[])];
  const cells=tabs.map(tab=>({tab,shows:getShows(tab,'').filter(s=>s.people.some(p=>names.includes(p)))}));
  const begin=cells.find(c=>c.shows.length);if(!begin)return null;
  const from=new Date(begin.tab.start-14*864e5).toISOString().slice(0,10);
  const dated=begin.shows.map(s=>({title:label(s),at:startIso(s.start,begin.tab)})).filter(s=>s.at>=from).sort((a,b)=>a.at.localeCompare(b.at));
  return {person,cells:cells.map(c=>({tab:c.tab,count:c.shows.length})),since:begin.tab,first:dated.filter(s=>s.at===dated[0].at).map(s=>s.title)};
 }).filter(Boolean).sort((a,b)=>a.since.start-b.since.start||a.person.localeCompare(b.person,'de'));
 return {tabs,people};
}
function renderOutcomes(box){
 const {seasons,few,many}=outcomes();if(!seasons.length)return;
 const list=make('ol','museum-outcome'),max=Math.max(...seasons.map(s=>s.planned));
 for(const {tab,planned,dropped} of seasons){
  const li=make('li'),bar=make('span','museum-outcome-bar'),kept=make('i','kept'),gone=make('i','gone');
  bar.setAttribute('aria-hidden','true');bar.dataset.css='width:'+Math.round(planned/max*100)+'%';
  kept.dataset.css='flex-grow:'+(planned-dropped);gone.dataset.css='flex-grow:'+dropped;
  bar.append(kept,gone);
  const track=make('span','museum-outcome-track');track.append(bar);
  li.append(make('strong','',stripSeason(tab.title)),track,make('span','museum-outcome-n',planned+' geplant, '+dropped+' gedroppt'));
  list.append(li);
 }
 box.append(make('h3','','Was aus der Season wurde'),list);
 const percent=x=>Math.round(x.dropped/x.planned*100)+' %';
 if(!perspective&&few.planned&&many.planned)box.append(make('p','museum-fact','Mit höchstens '+FEW_YES+' Zusagen wurden '+few.dropped+' von '+few.planned+' Anime gedroppt ('+percent(few)+'), ab '+(FEW_YES+1)+' Zusagen '+many.dropped+' von '+many.planned+' ('+percent(many)+').'));
 box.append(make('p','club-foot','Ab Herbst 2024, vorher sind Drops im Plan nicht verlässlich markiert.'+(perspective?'':' Zusagen wie sie zuletzt im Plan standen: Wer beim Droppen auf Nein geht, zählt nicht mehr mit.')));
}
// The graveyard: dropped shows of the finished seasons at least two people still had in the plan. The line on a stone
// comes from this list, one after another within a season, so nobody has to write one. A plan with the show again
// later is a resurrection.
const GRAVE_YES=2;
const EPITAPHS=['Wir wollten nur noch das Opening hören.','Es lag nicht an dir. Doch, eigentlich schon.','Nur noch eine Folge, sagten wir. Es war gelogen.','Hier ruht, was mit einem Ja begann.','Im Manga wird es bestimmt noch besser.','Die Drei-Folgen-Regel kannte keine Gnade.','Der Slot ist längst neu vermietet.','Unvergessen. Wie hieß es noch mal?','Der Trailer war wirklich gut.','Wir hatten Hoffnung. Das war der Fehler.','Es starb, wie es lebte: im Hintergrund.','Ein Moment der Stille. Dann der nächste Isekai.','Zu gut für diese Welt. Oder andersherum.','Irgendwann schauen wir das zu Ende. Bestimmt.','Bitte keine Blumen, nur Untertitel.','Das Ending haben wir nie übersprungen. Wir kamen nie so weit.'];
function graves(){
 const tabs=archive.filter(t=>t.source==='plan'&&t.start>=DROPS_SINCE).sort((a,b)=>b.start-a.start);
 return tabs.map(tab=>({tab,stones:getShows(tab).filter(s=>s.dropped&&s.people.length>=GRAVE_YES).map((show,i)=>{
  const names=[norm(show.title),norm(label(show))];
  const back=tabs.filter(t=>t.start>tab.start&&getShows(t).some(s=>!s.dropped&&s.people.length&&(names.includes(norm(s.title))||names.includes(norm(label(s)))))).at(-1);
  return {show,back,text:EPITAPHS[(tab.start/864e5+i)%EPITAPHS.length]};
 })})).filter(g=>g.stones.length);
}
let graveSeason='',graveList=false,graveOpen='';
// Grabreden (Taler-Shop): someone's own words instead of the line from the list, { "Season|Title": { person, text } }
const EPITAPH_PRICE=200,EPITAPH_MAX=120; // as EPITAPH in shop-core.mjs, which the votes helper checks
let epitaphs=null;
const graveKey=(tab,show)=>stripSeason(tab.title)+'|'+show.title;
function refreshGraves(){
 const old=$('museumStory').querySelector('.museum-graves');if(!old)return;
 const next=make('div');renderGraves(next);old.replaceWith(...next.children);
}
async function loadEpitaphs(){
 const api=isMember()&&await votesApi();if(!api)return;
 await Identity.ready;
 epitaphs=(await helperCall(api,'/shop/epitaphs')).epitaphs;refreshGraves();
}
async function epitaphCall(person,body){
 epitaphs=(await helperCall(await votesApi(),'/shop',{person,...body},Identity.headers(person))).epitaphs;refreshGraves();
}
function openEpitaph(person,name,key){
 const dlg=make('dialog','dlg'),form=make('form'),field=make('label','museum-epitaph','Deine Worte'),text=make('textarea'),error=make('p','museum-epitaph-error'),row=make('div','dlg-row dlg-foot'),save=make('button','pill primary','Für '+EPITAPH_PRICE+' Taler halten'),cancel=make('button','pill','Abbrechen');
 dlg.setAttribute('aria-label','Grabrede');text.maxLength=EPITAPH_MAX;text.rows=3;text.required=true;
 error.setAttribute('role','alert');error.hidden=true;cancel.type='button';cancel.value='cancel';cancel.onclick=()=>dlg.close();
 field.append(text);row.append(save,cancel);
 form.append(make('h2','','Grabrede für '+name),field,make('p','muted','Steht mit deinem Namen für alle auf dem Grab. Jedes Grab bekommt nur eine Rede, und sie bleibt.'),error,row);
 form.onsubmit=async e=>{
  e.preventDefault();if(save.disabled)return;save.disabled=true;error.hidden=true;
  try{await epitaphCall(person,{action:'epitaph',grave:key,text:text.value});dlg.close();}
  catch(e){error.textContent=e.message;error.hidden=false;save.disabled=false;}
 };
 dlg.append(form);dlg.onclose=()=>dlg.remove();document.body.append(dlg);dlg.showModal();
}
function renderGraves(box){
 const all=graves();if(!all.length)return;
 const count=all.reduce((n,g)=>n+g.stones.length,0);
 const {tab,stones}=all.find(g=>g.tab.key===graveSeason)||all[0];
 const section=make('section','museum-graves');section.id='friedhof';section.setAttribute('aria-label','Anime-Friedhof');
 const redraw=(change,again)=>{change();const next=make('div');renderGraves(next);section.replaceWith(...next.children);$('museumStory').querySelector(again)?.focus();};
 const head=make('div','museum-graves-head'),seasons=make('select'),view=make('div','segmented'),named=make('label','','Season ');
 seasons.id='graveSeason';
 for(const g of all)seasons.append(new Option(stripSeason(g.tab.title)+' ('+g.stones.length+')',g.tab.key,false,g.tab===tab));
 seasons.onchange=()=>redraw(()=>{graveSeason=seasons.value;},'#graveSeason');
 view.setAttribute('role','group');view.setAttribute('aria-label','Ansicht');
 for(const [text,list] of [['Grabsteine',false],['Liste',true]]){
  const b=make('button','',text);b.type='button';b.setAttribute('aria-pressed',String(graveList===list));
  b.onclick=()=>redraw(()=>{graveList=list;},'.museum-graves .segmented [aria-pressed=true]');view.append(b);
 }
 named.append(seasons);head.append(named,view);
 const yard=make('div',graveList?'museum-grave-list':'museum-yard'),detail=make('div','museum-grave');detail.setAttribute('aria-live','polite');
 const open=(stone,button)=>{
  const key=graveOpen=graveKey(tab,stone.show),speech=epitaphs?.[key];
  for(const b of yard.children)b.setAttribute('aria-pressed',String(b===button));
  const info=make('div'),url=covers.get(norm(label(stone.show)))||covers.get(norm(stone.show.title));
  info.append(make('strong','',label(stone.show)),make('q','',speech?.text||stone.text),...(speech?[make('small','','Grabrede von '+speech.person)]:[]),make('small','',stripSeason(tab.title)+': gedroppt, zuletzt zugesagt: '+stone.show.people.join(', ')));
  if(stone.back)info.append(make('small','','Auferstanden: '+stripSeason(stone.back.title)+' wieder im Plan'));
  const mine=epitaphs?Identity.myPeople():[],person=ownPersonIn(mine)||mine[0]||(epitaphs&&memberLogin()?.['X-Person']);
  if(person&&!speech){const b=make('button','pill','Grabrede halten ('+EPITAPH_PRICE+' Taler)');b.type='button';b.onclick=()=>openEpitaph(person,label(stone.show),key);info.append(b);}
  if(speech&&ownerHere()){const b=make('button','pill','Grabrede entfernen');b.type='button';b.onclick=async()=>{
   if(await askConfirm('Die Grabrede von '+speech.person+' entfernen? Die Taler gehen zurück.','Entfernen'))epitaphCall(PLAN_OWNER,{action:'epitaph-clear',grave:key}).catch(e=>askConfirm('Nicht entfernt: '+e.message,'OK',false));};info.append(b);}
  detail.replaceChildren(info);
  if(url){const img=make('img');img.src=url;img.alt='';detail.prepend(img);}
 };
 for(const stone of stones){
  const b=make('button',stone.back?'risen':'');b.type='button';b.title=label(stone.show);
  const name=label(stone.show);
  b.append(make('b','',graveList||name.length<=60?name:name.slice(0,57).trimEnd()+'…'),make('small','',(stone.back?'Auferstanden':stone.show.people.length+' Zusagen')+(epitaphs?.[graveKey(tab,stone.show)]?' · Grabrede':'')));
  // on a phone the details are below the last stone
  b.onclick=()=>{open(stone,b);detail.scrollIntoView({block:'nearest'});};yard.append(b);
 }
 const at=Math.max(0,stones.findIndex(s=>graveKey(tab,s.show)===graveOpen));open(stones[at],yard.children[at]);
 section.append(make('h3','','Der Anime-Friedhof'),make('p','museum-fact','Hier '+(count===1?'ruht 1 Anime, den':'ruhen '+count+' Anime, die')+' ihr gemeinsam begraben habt.'),head,yard,detail,
  make('p','club-foot','Laut Guckplan gedroppt, mit mindestens zwei verbliebenen Zusagen, aus beendeten Seasons ab Herbst 2024. Geplant, kein Beleg fürs Gesehene.'));
 box.append(section);
}
// The Jeopardy cup's holders (given on jeopardy.html, kept by the votes helper), newest first
let cups=[];
function renderCups(box){
 if(perspective||!cups.length)return;
 const list=make('ol','museum-series'),day=c=>new Date(c.at).toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric'});
 list.reversed=true;
 for(const cup of [...cups].reverse()){
  const li=make('li');
  li.append(make('strong','',cup.names.join(' und ')),make('span','',Number(cup.points).toLocaleString('de-DE')+' Punkte'),make('small','',[day(cup),cup.title].filter(Boolean).join(' · ')));
  list.append(li);
 }
 const head=make('div','museum-cup'),img=make('img');img.src='pokal.svg';img.alt='';
 head.append(img,make('p','museum-fact','Der Wanderpokal steht gerade bei '+cups.at(-1).names.join(' und ')+', bis ihn beim nächsten Jeopardy jemand abnimmt.'));
 box.append(make('h3','','Der Jeopardy-Wanderpokal'),head,list);
}
async function loadCups(){
 try{
  const api=await votesApi();if(!api)return;
  const res=await fetch(api+'/profiles',{cache:'no-store',headers:memberHeaders(),signal:AbortSignal.timeout(15000)});
  if(res.ok)cups=(await res.json()).cups||[];
  if(cups.length&&allLoaded)renderStory();
 }catch{}
}
function renderGroup(box){
 if(perspective)return;
 const {tabs,people}=groupTimeline();if(!people.length)return;
 const max=Math.max(...people.flatMap(p=>p.cells.map(c=>c.count))),list=make('ol','museum-group');
 for(const {person,cells,since,first} of people){
  const li=make('li'),strip=make('span','museum-group-strip'),active=cells.filter(c=>c.count).length;
  strip.setAttribute('role','img');strip.setAttribute('aria-label',person+' in '+active+' von '+tabs.length+' Seasons im Plan');
  for(const {tab,count} of cells){
   const cell=make('i',count?'on':'');cell.title=stripSeason(tab.title)+': '+(count?count+' Anime':'nicht im Plan');
   if(count)cell.dataset.css='opacity:'+(0.35+0.65*count/max).toFixed(2);
   strip.append(cell);
  }
  li.append(make('strong','',person),strip,make('small','','Seit '+stripSeason(since.title)+(first.length?' · als Erstes: '+first.slice(0,2).join(' und ')+(first.length>2?' und '+(first.length-2)+' weitere':''):'')));
  list.append(li);
 }
 const axis=make('p','museum-group-axis');axis.append(make('span','',stripSeason(tabs[0].title)),make('span','',stripSeason(tabs.at(-1).title)));
 box.append(make('h3','','Die Gruppe im Lauf der Zeit'),list,axis,
  make('p','club-foot','Ein Kästchen je Season, kräftiger bei mehr Anime. Nur wer heute im Plan steht; vor '+stripSeason(tabs[0].title)+' stehen keine Namen in den Plänen.'));
}
// N1 + N3: how many different Anime each year's plans held, and the Reihen that came back over the years
function renderStory(){
 const box=$('museumStory');box.replaceChildren();
 const perYear=new Map();
 for(const tab of archive)for(const show of getShows(tab)){const y=yearOf(tab);if(!perYear.has(y))perYear.set(y,new Set());perYear.get(y).add(norm(show.title));}
 const years=[...perYear].sort((a,b)=>a[0]-b[0]);
 box.hidden=years.length<2;if(box.hidden)return;
 const eyebrow=document.createElement('span');eyebrow.className='club-eyebrow';eyebrow.textContent='EURE ANIME-GESCHICHTE';
 const h=document.createElement('h2');h.textContent=partner?'Gemeinsam im Plan, Jahr für Jahr':'Anime im Plan, Jahr für Jahr';
 const max=Math.max(...years.map(([,s])=>s.size));
 const chart=document.createElement('ol');chart.className='museum-years';chart.setAttribute('aria-label','Verschiedene Anime im Plan pro Jahr');
 for(const [year,set] of years){
  const li=document.createElement('li');li.title=set.size+' verschiedene Anime in den Guckplänen von '+year;
  const n=document.createElement('span');n.className='museum-year-n';n.textContent=set.size;
  const bar=document.createElement('span');bar.className='museum-year-bar';bar.dataset.css='height:'+Math.max(4,Math.round(set.size/max*120))+'px';bar.setAttribute('aria-hidden','true');
  const y=document.createElement('span');y.className='museum-year';y.textContent=year;
  li.append(n,bar,y);chart.append(li);
 }
 const first=archive.reduce((a,b)=>a.start<b.start?a:b);
 const chartFoot=document.createElement('p');chartFoot.className='club-foot';chartFoot.textContent='Verschiedene Anime in den Guckplänen eines Jahres, ab '+stripSeason(first.title)+'. Geplant, kein Beleg fürs Gesehene.';
 box.append(eyebrow,h,chart,chartFoot);
 renderOutcomes(box);renderGraves(box);renderCups(box);renderGroup(box);
 const series=franchises();if(!series.length)return;
 const sh=document.createElement('h3');sh.textContent='Reihen, die euch begleitet haben';
 const row=g=>{
  const li=document.createElement('li');
  const name=document.createElement('strong');name.textContent=g.name;
  const meta=document.createElement('span');meta.textContent=g.seasons.length+' Seasons · '+yearSpan(g);
  const titles=document.createElement('small');titles.textContent=g.seasons.map(t=>stripSeason(t.title)).join(', ');
  li.append(name,meta,titles);return li;
 };
 const list=document.createElement('ol');list.className='museum-series';list.append(...series.slice(0,8).map(row));
 box.append(sh,list);
 if(series.length>8){
  const more=document.createElement('details');more.className='museum-series-more';
  const summary=document.createElement('summary');summary.textContent='Alle '+series.length+' Reihen';
  const rest=document.createElement('ol');rest.className='museum-series';rest.start=9;rest.append(...series.slice(8).map(row));
  more.append(summary,rest);box.append(more);
 }
 const foot=document.createElement('p');foot.className='club-foot';foot.textContent='Seasons einer Serie über mindestens zwei Jahre, nach dem Titel zusammengefasst.';
 box.append(foot);
}
function museumStats(){
 $('museumExhibits').replaceChildren();
 if(!archive.length)return;
 if(perspective){
  const plans=archive.filter(tab=>getShows(tab).length).sort((a,b)=>a.start-b.start);
  if(!plans.length)return;
  const first=plans[0];
  if(partner){
   const total=new Set(plans.flatMap(tab=>getShows(tab).map(x=>norm(x.title)))).size;
   exhibit(1,'Gemeinsam ausgewählt',total+' Anime',perspective+' und '+partner+' hatten diese Anime beide im Plan, in '+plans.length+' Seasons. Geplant, kein Beleg fürs Gesehene.',plans.at(-1));
   const fullest=[...plans].sort((a,b)=>getShows(b).length-getShows(a).length)[0];
   exhibit(2,'Die gemeinsamste Season',stripSeason(fullest.title),getShows(fullest).length+' Anime hatten beide im Plan.',fullest);
   return;
  }
  exhibit(1,'Die früheste erhaltene Auswahl',stripSeason(first.title),getShows(first).length+' Anime mit dem Eintrag '+perspective+' in diesem lesbaren Plan. Keine Aussage über frühere oder tatsächlich gesehene Anime.',first);
  const fullest=[...plans].sort((a,b)=>getShows(b).length-getShows(a).length)[0];
  exhibit(2,'Ein besonders volles Programm',stripSeason(fullest.title),getShows(fullest).length+' unterschiedliche Anime mit diesem Eintrag im Originalplan.',fullest);
  return;
 }
 const timeline=[...archive].sort((a,b)=>a.start-b.start);
 const earliest=timeline[0],mostShows=[...archive].sort((a,b)=>getShows(b).length-getShows(a).length)[0];
 const recurrent=franchises()[0];
 const groupSize=[...archive].map(tab=>({
  tab,top:Math.max(0,...tab.shows.map(show=>show.people.length))
 })).sort((a,b)=>b.top-a.top)[0];
 $('museumExhibits').replaceChildren();
 exhibit(1,'Das älteste erhaltene Programm',stripSeason(earliest.title),
  getShows(earliest).length+' Anime stehen im ältesten derzeit lesbaren archivierten Season-Plan.',earliest);
 if(recurrent)exhibit(2,'Der Wiederholungsgast',recurrent.name,
  'Diese Reihe stand in '+recurrent.seasons.length+' Guckplan-Seasons, von '+yearSpan(recurrent)+'.',recurrent.seasons.at(-1));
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
  // W35: a soft tint per season of the year (Frühling, Sommer, Herbst, Winter)
  button.dataset.season=((stripSeason(tab.title).match(/Frühling|Sommer|Herbst|Winter/)||[''])[0]).toLowerCase();
  const title=document.createElement('strong');title.textContent=stripSeason(tab.title);
  const meta=document.createElement('span');meta.textContent=shows.length+' Anime · '+(perspective?(partner?'gemeinsam im Plan':'Auswahl im Plan'):new Set(tab.shows.flatMap(s=>s.people)).size+' Einträge');
  button.append(title,meta);
  button.onclick=()=>{selected=tab.gid;renderSeasons();renderDetails(tab);$('museumDetails').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});};
  $('museumSeasons').append(button);
 }
 if(!$('museumSeasons').children.length)$('museumSeasons').textContent='Keine passenden Archiveinträge gefunden.';
}
// Zeitmaschine: the same weekday in this calendar week 1, 2, 3 … years ago (52 weeks back each, so the weekday stays),
// from that season's plan. Planned, not proof of a watched episode; shows that only started later that season are left out.
const DAY_KEYS=['so','mo','di','mi','do','fr','sa'];
let timeYears=1,timeDate='';
// a show's first episode as YYYY-MM-DD: newer plans write it so, older ones "4.10" (day.month, in the season's year
// or, for a month before the season, the next one); anything else ("TBA", "Juli") counts as from the season's start
function startIso(start,tab){
 if(/^\d{4}-\d{2}-\d{2}$/.test(start))return start;
 const m=/^(\d{1,2})\.(\d{1,2})\.?$/.exec(start||'');if(!m)return '';
 const begin=new Date(tab.start),year=begin.getUTCFullYear()+(+m[2]<begin.getUTCMonth()+1-2?1:0);
 return year+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
}
// F1: any day from the archive (timeDate, YYYY-MM-DD) instead of "this day n years ago"
function timeMachineAt(date){
 const iso=date.toISOString().slice(0,10);
 const tab=[...archive].reverse().find(t=>t.start<=date.getTime());
 if(!tab||date.getTime()-tab.start>92*864e5)return null;
 const key=DAY_KEYS[date.getUTCDay()],seen=new Set(),named=tab.shows.some(x=>x.people.length);
 const shows=getShows(tab).filter(x=>x.weekday===key&&(!named||x.people.length)&&!(startIso(x.start,tab)>iso)&&!seen.has(norm(x.title))&&seen.add(norm(x.title)))
  .sort((a,b)=>(a.time||'99').localeCompare(b.time||'99'));
 return shows.length?{date,tab,shows}:null;
}
function timeMachineDay(yearsBack,now=new Date()){
 return timeMachineAt(new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()-364*yearsBack)));
}
function renderTimeMachine(){
 const box=$('museumTime');box.replaceChildren();
 const years=[1,2,3,4,5,6].filter(n=>timeMachineDay(n));
 box.hidden=!years.length&&!timeDate;if(box.hidden)return;
 if(!timeDate&&!years.includes(timeYears))timeYears=years[0];
 const day=timeDate?timeMachineAt(new Date(timeDate+'T00:00:00Z')):timeMachineDay(timeYears);
 const eyebrow=document.createElement('span');eyebrow.className='club-eyebrow';eyebrow.textContent='ZEITMASCHINE';
 const h=document.createElement('h2');
 const shown=day?.date||new Date(timeDate+'T00:00:00Z');
 h.textContent='Ein '+shown.toLocaleDateString('de-DE',{weekday:'long',timeZone:'UTC'})+' im '+shown.toLocaleDateString('de-DE',{month:'long',...(timeDate&&{year:'numeric'}),timeZone:'UTC'});
 const picks=document.createElement('div');picks.className='museum-time-years';picks.setAttribute('role','group');picks.setAttribute('aria-label','Jahre zurück');
 for(const n of years){
  const b=document.createElement('button');b.type='button';b.className='pill';b.textContent=String(timeMachineDay(n).date.getUTCFullYear());
  b.setAttribute('aria-pressed',String(!timeDate&&n===timeYears));b.onclick=()=>{timeYears=n;timeDate='';renderTimeMachine();};picks.append(b);
 }
 const pick=document.createElement('label');pick.className='museum-time-date';pick.textContent='Datum ';
 const input=document.createElement('input');input.type='date';input.value=timeDate;
 const oldest=Math.min(...archive.map(t=>t.start));
 if(Number.isFinite(oldest))input.min=new Date(oldest).toISOString().slice(0,10);
 input.max=new Date(Date.now()-864e5).toISOString().slice(0,10);
 input.onchange=()=>{timeDate=input.validity.valid?input.value:'';renderTimeMachine();$('museumTime').querySelector('input[type=date]')?.focus();};
 pick.append(input);picks.append(pick);
 box.append(eyebrow,h,picks);
 if(!day){
  const none=document.createElement('p');none.className='club-foot';
  none.textContent='An diesem Tag stand nichts im archivierten Guckplan.';
  box.append(none);return;
 }
 const list=document.createElement('ol');list.className='museum-time-list';
 for(const show of day.shows){
  const li=document.createElement('li');
  const time=document.createElement('time');time.textContent=show.time||'–';
  const info=document.createElement('div');
  const name=document.createElement('strong');name.textContent=label(show);
  const who=document.createElement('small');who.textContent=[show.people.join(', '),show.dropped&&'später gedroppt'].filter(Boolean).join(' · ')||'Keine Zusagen eingetragen';
  info.append(name,who);li.append(time,info);list.append(li);
 }
 const foot=document.createElement('p');foot.className='club-foot';
 foot.append(day.date.toLocaleDateString('de-DE',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})+' laut '+stripSeason(day.tab.title)+'. Geplant, kein Beleg fürs Gesehene. ',link(day.tab.legacy?'Historischer Plan ↗':'Original-Guckplan ↗',linkTo(day.tab)));
 box.append(list,foot);
}
// "Wie sich der Plan entwickelt hat": the season's changes from its archive file (chronicle/<season>.json, built
// nightly from the sheet backup's history). Only seasons whose running time was recorded have any.
const historyCache=new Map();
const dayLabel=iso=>new Date(iso).toLocaleDateString('de-DE',{day:'numeric',month:'short',timeZone:'Europe/Berlin'});
const slotLabel=x=>[WEEKDAY[x.weekday],x.time].filter(Boolean).join(' ');
const entryLabel=v=>v||'leer';
function changeLines(change,name){
 const lines=[],list=(n,one,many,titles)=>({text:n===1?one(name(titles[0])):many(n),more:n>1?titles.map(name):null});
 if(change.dropped)lines.push(list(change.dropped.length,t=>t+' gedroppt',n=>n+' Anime gedroppt',change.dropped));
 if(change.returned)lines.push(list(change.returned.length,t=>t+' wieder im Plan',n=>n+' Anime wieder im Plan',change.returned));
 if(change.added)lines.push(list(change.added.length,t=>t+' neu im Plan',n=>n+' Anime neu im Plan',change.added));
 if(change.removed)lines.push(list(change.removed.length,t=>t+' aus dem Plan entfernt',n=>n+' Anime aus dem Plan entfernt',change.removed));
 for(const m of (change.moved||[]).filter(m=>slotLabel(m.from)!==slotLabel(m.to)))lines.push({text:name(m.title)+': '+(slotLabel(m.from)||'ohne Termin')+' → '+(slotLabel(m.to)||'ohne Termin')});
 const entries=change.entries||[],entry=e=>e.person+' · '+name(e.title)+': '+entryLabel(e.from)+' → '+entryLabel(e.to);
 if(entries.length>3)lines.push({text:entries.length+' Einträge geändert',more:entries.map(entry)});
 else for(const e of entries)lines.push({text:entry(e)});
 const p=change.people||{};
 for(const [key,word] of [['added','neu im Plan'],['removed','nicht mehr im Plan'],['hidden','inaktiv'],['shown','wieder aktiv']])for(const who of p[key]||[])lines.push({text:who+' '+word});
 return lines;
}
async function drawHistory(tab,container,before){
 if(!tab.key)return;
 if(!historyCache.has(tab.key))historyCache.set(tab.key,fetch('chronicle/'+tab.key+'.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).catch(()=>null));
 const archived=await historyCache.get(tab.key);
 if(!archived?.changes?.length||selected!==tab.gid||!container.contains(before))return;
 const names=new Map(tab.shows.map(s=>[s.title,label(s)])),name=t=>names.get(t)||t;
 const section=document.createElement('section');section.className='museum-history';
 const eyebrow=document.createElement('span');eyebrow.className='club-eyebrow';eyebrow.textContent='ÄNDERUNGEN IM LAUF DER SEASON';
 const h=document.createElement('h4');h.textContent='Wie sich der Plan entwickelt hat';
 const ol=document.createElement('ol');
 for(const change of archived.changes)for(const line of changeLines(change,name)){
  const li=document.createElement('li'),time=document.createElement('time');
  time.dateTime=change.at;time.textContent=dayLabel(change.at);
  let body;
  if(line.more){body=document.createElement('details');const summary=document.createElement('summary');summary.textContent=line.text;const p=document.createElement('p');p.textContent=line.more.join(', ');body.append(summary,p);}
  else{body=document.createElement('span');body.textContent=line.text;}
  li.append(time,body);ol.append(li);
 }
 if(!ol.children.length)return;
 const foot=document.createElement('p');foot.className='club-foot';
 const since=archived.history?.recordedSince;
 foot.textContent=since&&Date.parse(since)>Date.parse(archived.start)-42*86400000?'Erfasst seit '+new Date(since).toLocaleDateString('de-DE',{day:'numeric',month:'short',year:'numeric',timeZone:'Europe/Berlin'})+' (Beginn der nächtlichen Sicherung); davor ist nur der letzte Stand bekannt.':'Aus den nächtlichen Sicherungen der Tabelle.';
 section.append(eyebrow,h,ol,foot);
 container.insertBefore(section,before);
}
// The season's main Awards (awards.html), once revealed: one request to the votes helper when a season is opened.
// Winner as on the Awards page: most points (12/10/8), ties by more 12s, then 10s, then as decided at Auflösen (ties).
const MUSEUM_AWARDS=[['best','Anime der Season'],['new','Beste neue Serie'],['ceddl','Ceddl of the Year']];
function awardWinner(ballots,id,ties){
 if(ties?.[id])return ties[id].winners.join(' / ');
 const score=new Map();
 for(const b of ballots)(Array.isArray(b.picks?.[id])?b.picks[id]:b.picks?.[id]?[b.picks[id]]:[]).forEach((t,i)=>{if(!t||i>2)return;const x=score.get(t)||{p:0,c:[0,0,0]};x.p+=[12,10,8][i];x.c[i]++;score.set(t,x);});
 return [...score].sort((a,b)=>b[1].p-a[1].p||b[1].c[0]-a[1].c[0]||b[1].c[1]-a[1].c[1]||a[0].localeCompare(b[0],'de'))[0]?.[0]||'';
}
const awardsCache=new Map();
async function drawAwards(tab,box){
 const season=stripSeason(tab.title);
 if(!awardsCache.has(season))awardsCache.set(season,(async()=>{
  const api=await votesApi();if(!api)return null;
  const res=await fetch(api+'/awards?season='+encodeURIComponent(season),{cache:'no-store',headers:memberHeaders(),signal:AbortSignal.timeout(15000)});
  return res.ok?res.json():null;
 })().catch(()=>null));
 const data=await awardsCache.get(season);
 const rows=data?.revealed?MUSEUM_AWARDS.map(([id,name])=>[name,awardWinner(data.ballots||[],id,data.ties)]).filter(([,w])=>w):[];
 if(!rows.length||selected!==tab.gid)return;
 const h=document.createElement('h4');h.textContent='Awards dieser Season';
 const list=document.createElement('ol');
 for(const [name,winner] of rows){
  const li=document.createElement('li');const k=document.createElement('span');k.textContent=name;const v=document.createElement('strong');v.textContent=winner;
  // N5: the winner's Reihe came back in a later Guckplan
  const key=seriesKey(winner),next=key.length>=3&&[...archive].sort((a,b)=>a.start-b.start).find(t=>t.start>tab.start&&t.shows.some(x=>sameSeries(x,key)&&norm(label(x))!==norm(winner)&&norm(x.title)!==norm(winner)));
  if(next){const s=document.createElement('small');s.textContent='Fortsetzung im Plan: '+stripSeason(next.title);v.append(document.createElement('br'),s);}
  li.append(k,v);list.append(li);
 }
 box.append(h,list,link('Alle Kategorien auf der Awards-Seite ↗','awards.html?season='+encodeURIComponent(season)));
 box.hidden=false;
}
function renderDetails(tab){
 const container=$('museumDetails');container.hidden=false;container.replaceChildren();
 const title=document.createElement('h3');title.textContent='◈ '+stripSeason(tab.title);
 container.append(title);
 const hint=document.createElement('p');hint.className='club-foot';hint.textContent=perspective?'Auswahl für '+perspective+' anhand der exakten Originalspalte. Gemeinsame und historische Namen bleiben getrennt. Eintragungen belegen keine tatsächliche Teilnahme.':'Der originale Season-Plan: Zusagen, Wochentag und Uhrzeit. Eintragungen belegen keine tatsächliche Teilnahme.';
 container.append(hint);
 for(const text of tab.notes||[]){const note=document.createElement('p');note.className='club-foot';note.textContent=text[0].toUpperCase()+text.slice(1)+'.';container.append(note);}
 const awards=document.createElement('section');awards.className='museum-awards';awards.hidden=true;container.append(awards);drawAwards(tab,awards);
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
 drawHistory(tab,container,grid);
 container.append(link('Original-Tabelle für '+stripSeason(tab.title)+' öffnen ↗',linkTo(tab)));
}
async function loadArchive(){
 showLoading($('museumStatus'),'tiles','Lade das Archiv …');
 const res=await fetch('chronicle-lite.json',{cache:'no-cache'});
 if(!res.ok)throw Error('Season-Chronik nicht erreichbar (HTTP '+res.status+').');
 const now=new Date(),currentSeason=Date.UTC(now.getFullYear(),Math.floor(now.getMonth()/3)*3,1);
 const chronicle=await res.json();
 archive=fromChronicle(chronicle,currentSeason);regulars=currentPeople(chronicle);allLoaded=true;
 if(!archive.length)throw Error('Keine abgeschlossenen Guckplan-Seasons in der Chronik.');
 museumStatus(archive.length+' Guckplan-Seasons · '+archive.reduce((n,t)=>n+getShows(t).length,0).toLocaleString('de-DE')+' archivierte Anime-Einträge · aus der Season-Chronik.');
 setupPerspective();renderTimeMachine();museumStats();renderStory();renderSeasons();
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
  if(allLoaded)renderStory();
 }catch{}
}
$('museumSearch').oninput=renderSeasons;
// Q37: a random old season from the hall, opened like a click on it
$('museumRandom').onclick=()=>{
 const buttons=[...$('museumSeasons').querySelectorAll('.museum-season[aria-pressed="false"]')];
 buttons[Math.floor(Math.random()*buttons.length)]?.click();
};
$('museumPerson').onchange=$('museumWith').onchange=()=>{
 perspective=$('museumPerson').value;
 const withSelect=$('museumWith');
 withSelect.disabled=!perspective;
 for(const o of withSelect.options)o.hidden=!!o.value&&o.value===perspective;
 if(!perspective||withSelect.value===perspective)withSelect.value='';
 partner=withSelect.value;
 selected=null;$('museumDetails').hidden=true;$('museumDetails').replaceChildren();
 $('museumPerspectiveNote').textContent=partner?'Was '+perspective+' und '+partner+' beide im Plan hatten · exakter historischer Planeintrag.':perspective?'Mein Museum · exakter historischer Planeintrag. Gemeinsame Namen bleiben gemeinsame Einträge.':'Die Original-Guckpläne bleiben unverändert.';
 renderTimeMachine();museumStats();renderStory();renderSeasons();
};
Promise.all([loadArchive(),loadCovers(),loadCups()]).then(()=>{
 loadEpitaphs().catch(()=>{}); // without them the graves keep the lines from the list
 if(location.hash==='#friedhof')$('museumStory').querySelector('#friedhof')?.scrollIntoView();
}).catch(e=>{
 $('museumStatus').className='status-box';
 museumStatus(failText(e,'Das Museum konnte nicht geladen werden'));
 retrySoon($('museumStatus'),()=>location.reload());
});
}
