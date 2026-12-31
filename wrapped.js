// A separate read-only recap, so Wrapped never gets in the way of the schedule.
// Jahres-Wrapped: besides the seasons, one entry per year ("year:2026") with that year's season tabs
let wrappedYears = [];
const wrappedTab = value => wrappedYears.find(y => y.gid === value) || wrappedTabs.find(t => t.gid === value);
// a year reads "Jahr" where a season reads "Season" (with the right article)
const WRAPPED_YEAR_WORDS = [['Eure Season.', 'Euer Jahr.'], ['Deine Season.', 'Dein Jahr.'], ['eure gemeinsame Season', 'euer gemeinsames Jahr'],
  ['deine Season', 'dein Jahr'], ['eurer Season', 'eurem Jahr'], ['deiner Season', 'deinem Jahr'], ['letzte Season', 'letztes Jahr'],
  ['dieser Season', 'diesem Jahr'], ['diese Season', 'dieses Jahr'], ['der gewählten Season', 'dem gewählten Jahr'], ['Momentaufnahme der Season', 'Momentaufnahme des Jahres']];
const wrappedYearText = text => WRAPPED_YEAR_WORDS.reduce((t, [a, b]) => t.split(a).join(b), String(text ?? ''));
let wrappedTabs = [], wrappedPlan = null, wrappedRecords = [], wrappedProfiles = {}, wrappedAccounts = [];
let wrappedTabNote = '', wrappedPlanNote = '', wrappedMediaNote = '';
let wrappedVotes = {};
let wrappedCards = [], wrappedIndex = 0, wrappedGeneration = 0, wrappedLoadGeneration = 0;
try { wrappedProfiles = JSON.parse(localStorage.getItem('wrappedProfiles') || '{}') || {}; } catch {}
for (const storage of ['anilistAccounts','malAccounts']) {
  try { wrappedAccounts.push(...JSON.parse(localStorage.getItem(storage) || '[]')); } catch {}
}
wrappedAccounts = wrappedAccounts.filter(a => a?.name && (!a.expires || a.expires > Date.now()));
// Shared defaults contain only identities explicitly supplied by the group owner.
if (!wrappedProfiles.MaRyo) wrappedProfiles.MaRyo = [{provider:'anilist',name:'RyoTsushigawa'},{provider:'anilist',name:'MilkyWay95'}];
const wrappedSafe = text => String(text ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const wrappedTitle = show => show.english || show.romaji;
const wrappedHours = minutes => new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(minutes/60);
const wrappedMetrics = items => `<div class="metrics">${items.map(([n,label])=>`<div class="metric"><b>${wrappedSafe(n)}</b><span>${wrappedSafe(label)}</span></div>`).join('')}</div>`;
// a label is a text, or {person} for the name in its colour
const wrappedLabel = x => x?.person?wrappedPerson(x.person):wrappedSafe(x);
const wrappedRank = items => `<ol class="rank">${items.map(([label,n],i)=>`<li><small>${String(i+1).padStart(2,'0')}</small><span>${wrappedLabel(label)}</span><b>${wrappedLabel(n)}</b></li>`).join('')}</ol>`;
// rows with a bar: [label, value text, 0 to 1, colour]
const wrappedMeter = items => `<ol class="rank meter${items.length>6?' titles':''}">${items.map(([label,n,part,color],i)=>`<li data-css="--part:${part.toFixed(3)}${color?';--bar:'+color:''}"><small>${String(i+1).padStart(2,'0')}</small><span>${wrappedLabel(label)}</span><b>${wrappedSafe(n)}</b></li>`).join('')}</ol>`;
// Hidden until "Auflösen" (or a click on the card): the lowest step opens first
const wrappedSecret = (html,step,cls='') => `<span class="secret ${cls}" data-step="${step}"><span>${html}</span></span>`;
const wrappedPerson = name => `<span class="wrap-person" data-css="${personStyle(name)}">${wrappedSafe(name)}</span>`;
const wrappedCover = url => /^https:\/\/[a-z0-9]+\.anilist\.co\//.test(url||'')?wrappedSafe(url):'';
const wrappedAccountKey = a => `${a.provider || 'anilist'}:${String(a.name).toLowerCase()}`;
const wrappedQuery = `query ($user:String) { MediaListCollection(userName:$user,type:ANIME) {
  lists { entries { status progress score:score(format:POINT_100) completedAt { year month day }
    media { id idMal episodes duration genres season seasonYear title { romaji english } } } }
} }`;
async function wrappedReadProfiles() {
  try {
    const defaults=await MemberMappings.load();
    let local={};try{local=JSON.parse(localStorage.getItem('wrappedProfiles')||'{}')||{};}catch{}
    // Upgrade the old single-account default once, without undoing later personal choices.
    const version='group-map-2026-11';
    if(localStorage.getItem('wrappedProfileMappingVersion')!==version){
      const old=local.MaRyo;
      if(defaults.MaRyo&&old?.length===1&&old[0].provider==='anilist'&&old[0].name.toLowerCase()==='ryotsushigawa'){
        delete local.MaRyo;try{localStorage.setItem('wrappedProfiles',JSON.stringify(local));}catch{}
      }
      try{localStorage.setItem('wrappedProfileMappingVersion',version);}catch{}
    }
    wrappedProfiles={...defaults,...local};
  }catch{} // Previously linked/local identities remain usable offline.
}
async function wrappedSheetApi(path) {
  const {sheetsKey}=await config();if(!sheetsKey)throw new Error('kein Sheets-API-Schlüssel');
  const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+SHEET_ID+path+(path.includes('?')?'&':'?')+'key='+encodeURIComponent(sheetsKey),{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error('Sheets-API antwortet '+response.status);
  return response.json();
}
async function wrappedReadTabs() {
  const cacheKey='wrappedTabs:'+SHEET_ID;wrappedTabNote='';
  try {
    const data=await wrappedSheetApi('?fields=sheets(properties(sheetId,title))');
    const all=new Map(data.sheets.map(s=>[s.properties.title,String(s.properties.sheetId)]));
    const tabs=[];
    for(const [name,gid] of all){
      // Winter 2026 was still called "Aniplan"; without it the year 2026 would miss a season
      const m=name.match(/^(?:Guckplan|Aniplan(?=\s+Winter\s+2026$))\s+(\S+)\s+(\d{4})/i),month=m&&SEASON_MONTH[m[1].toLowerCase()];
      if(month===undefined||month===null)continue;
      const season=name.replace(/^(?:Guckplan|Aniplan)\s+/i,'');
      tabs.push({name,gid,start:new Date(+m[2],month,1).getTime(),catalogGid:all.get(season)});
    }
    if(!tabs.length)throw new Error('keine Guckplan-Tabs');
    tabs.sort((a,b)=>b.start-a.start);try{localStorage.setItem(cacheKey,JSON.stringify(tabs));}catch{}return tabs;
  }catch{}
  try {
    const tabs=await guckplanTabs();if(!tabs.length)throw new Error('keine Guckplan-Tabs'); // hidden tabs too, like the API above
    try{localStorage.setItem(cacheKey,JSON.stringify(tabs));}catch{}return tabs;
  }catch(error){
    let cached=null;
    try{cached=JSON.parse(localStorage.getItem(cacheKey)||'null');
      if(!cached&&SHEET_ID==='1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ')cached=JSON.parse(localStorage.getItem('tabs')||'null');
    }catch{}
    if(Array.isArray(cached)&&cached.length){wrappedTabNote='Season-Auswahl aus der gespeicherten Kopie.';return cached;}
    throw new Error('Die Season-Auswahl konnte nicht geladen werden. Bitte neu laden.');
  }
}
async function wrappedReadPlan(tab) {
  const key='wrappedPlan:'+SHEET_ID+':'+tab.gid+':'+(tab.catalogGid||'');wrappedPlanNote='';
  const remember=plan=>{try{localStorage.setItem(key,JSON.stringify({time:Date.now(),plan}));}catch{}return plan;};
  try{
    const range=name=>'/values/'+encodeURIComponent("'"+name.replace(/'/g,"''")+"'!A1:AZ300");
    const [data,hidden,colors,catalog]=await Promise.all([
      wrappedSheetApi(range(tab.name)),hiddenRows(tab),headerColors(tab).catch(()=>({})),
      tab.catalogGid?wrappedSheetApi(range(tab.name.replace(/^(?:Guckplan|Aniplan)\s+/i,''))).catch(()=>null):null
    ]);
    if(!Array.isArray(data.values))throw new Error('keine Tabellenwerte');
    const plan=sheetFromRows(data.values,hidden);plan.colors=colors;
    plan.catalog=catalog?.values?sheetFromRows(catalog.values).shows:[];
    return remember(plan);
  }catch{}
  try{return remember(await loadPlan(tab,true));}catch(error){
    let snapshot=null;
    try{snapshot=JSON.parse(localStorage.getItem(key)||'null');}catch{}
    if(snapshot?.plan?.people&&snapshot.plan.shows){wrappedPlanNote='Gespeicherter Guckplan vom '+new Date(snapshot.time).toLocaleString('de-DE')+'.';return snapshot.plan;}
    let saved=null;
    if(SHEET_ID==='1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ')try{saved=JSON.parse(localStorage.getItem('sheet:'+tab.gid+':'+(tab.catalogGid||''))||'null');}catch{}
    if(saved?.people&&saved.shows){wrappedPlanNote='Guckplan wie zuletzt im Zeitplan gespeichert; Live-Daten nicht erreichbar.';return saved;}
    throw error;
  }
}
async function wrappedList(profile, fresh) {
  const key='wrappedList2:'+wrappedAccountKey(profile);   // 2: with each show's season (watch time)
  let cached=null;
  try { cached=JSON.parse(localStorage.getItem(key)); } catch {}
  if (!fresh && cached && Date.now()-cached.time<3600000) return {...cached,stale:false};
  try {
    let entries;
    if (profile.provider==='mal') {
      const account=wrappedAccounts.find(a=>a.provider==='mal'&&a.name===profile.name);
      if (!account) throw new Error('MAL-Konto in diesem Browser nicht verbunden');
      const result=await MAL.list(account,!!fresh);
      if (result.stale) throw new Error('MyAnimeList nicht erreichbar');
      entries=result.entries.map(e=>({...e,score:e.score*10}));
    } else {
      const data=await anilist(wrappedQuery,{user:profile.name},undefined,{retries:0,timeout:12000});
      // Custom AniList lists can contain the same entry more than once.
      entries=[...new Map(data.MediaListCollection.lists.flatMap(l=>l.entries).map(e=>[e.media.id,e])).values()];
    }
    const snapshot={time:Date.now(),entries};
    stash.set(key,JSON.stringify(snapshot));
    return {...snapshot,stale:false};
  } catch(error) {
    if (cached) return {...cached,stale:true};
    throw error;
  }
}
// Cover, genres, length and popularity of the planned shows: AniList's public season lists, nobody's own list.
// Also the season before, for shows that ran on. Without AniList the pictures come from the
// site's season lists and the genres are missing; the status line says so.
const WRAPPED_MEDIA_QUERY = `query ($season: MediaSeason, $year: Int, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage }
  media(season: $season, seasonYear: $year, type: ANIME, isAdult: false, sort: POPULARITY_DESC) { episodes duration genres popularity synonyms title { romaji english } coverImage { large extraLarge } } } }`;
async function wrappedMedia(tab, records, fresh) {
  const cacheKey='wrappedMedia:'+tab.gid, wanted=new Map(), found=new Map();
  for(const r of records)if(!wanted.has(r.key))wanted.set(r.key,r.names);
  const saved=stash.json(cacheKey,null);wrappedMediaNote='';
  if(!fresh&&saved&&Date.now()-saved.time<86400000&&saved.asked===wanted.size)return new Map(saved.media);
  const starts=new Set((tab.parts||[tab]).flatMap(t=>[0,-3].map(n=>{const d=new Date(t.start);d.setMonth(d.getMonth()+n);return d.getTime();})));
  const all=new Map();let whole=true;
  try{
    for(const start of starts)for(let page=1;page<=4;page++){
      const d=new Date(start);
      const data=(await anilist(WRAPPED_MEDIA_QUERY,{season:['WINTER','SPRING','SUMMER','FALL'][Math.floor(d.getMonth()/3)],year:d.getFullYear(),page},undefined,{retries:0,timeout:12000})).Page;
      for(const m of data.media)for(const name of [m.title.romaji,m.title.english,...(m.synonyms||[])])
        for(const k of [WrappedStats.key(name),looseTitle(name)])if(k&&!all.has(k))all.set(k,m);
      if(!data.pageInfo?.hasNextPage)break;
    }
  }catch{if(saved)return new Map(saved.media);whole=false;}
  for(const [key,names] of wanted){
    const m=names.flatMap(n=>[WrappedStats.key(n),looseTitle(n)]).map(k=>all.get(k)).find(Boolean);
    if(m)found.set(key,{cover:m.coverImage?.large||'',big:m.coverImage?.extraLarge||m.coverImage?.large||'',genres:m.genres||[],episodes:m.episodes||0,duration:m.duration||0,popularity:m.popularity||0});
  }
  if(!whole){
    wrappedMediaNote=' AniList antwortet gerade nicht: Genres und einige Cover fehlen.';
    const spare=new Map((await savedCovers()).flatMap(c=>c.names.map(n=>[looseTitle(n),c.cover])));
    for(const [key,names] of wanted){
      const url=!found.has(key)&&names.map(n=>spare.get(looseTitle(n))).find(Boolean);
      if(url)found.set(key,{cover:url.replace('/small/','/medium/'),big:url.replace('/small/','/large/'),genres:[],episodes:0,duration:0,popularity:0});
    }
  }
  if(whole&&found.size)stash.set(cacheKey,JSON.stringify({time:Date.now(),asked:wanted.size,media:[...found]}));
  return found;
}
// Complete recipes are assigned by profile so shared watch habits don't repeat the same dish.
function wrappedFoodTaste(person, people, season) {
 // no fish in either list (prawns are fine): MaRyo don't eat it, and the group's dish is for them too
 const recipes=[
  ['Teriyaki-Hähnchen','Sesambrot','gegartes Hähnchen','Karotten und Frühlingszwiebeln','Teriyaki-Sauce'],
  ['Falafel-Tahini','Fladenbrot','Falafel','Gurke und Rotkohl','Zitronen-Tahini'],
  ['Caprese','Ciabatta','Mozzarella','Tomaten und Rucola','Basilikum-Pesto'],
  ['BBQ-Pulled-Pork','Brioche','gegartes Pulled Pork','Krautsalat und Gewürzgurken','rauchige BBQ-Sauce'],
  ['Pilz-Cheesesteak','Weizenbrot','gebratene Portobello-Pilze','Paprika, Zwiebeln und Provolone','Knoblauch-Aioli'],
  ['Hähnchen-Dill','Roggenbrötchen','gezupftes Hähnchen','Gurke, Sellerie und Dill','Zitronen-Mayonnaise'],
  ['Gochujang-Tofu','Vollkornbrot','gebratener Tofu','Karotten und eingelegter Rettich','Gochujang-Sauce'],
  ['Pute-Cranberry','Mehrkornbrot','Putenbrust-Aufschnitt','Babyspinat und Apfel','Cranberry-Senf'],
  ['Shawarma-Kichererbse','Sesamfladenbrot','geröstete Kichererbsen','Tomaten und eingelegte Zwiebeln','Minz-Joghurt'],
  ['Chipotle-Rind','Maisbrötchen','gegartes Rindfleisch','Mais und rote Zwiebeln','Chipotle-Creme'],
  ['Curry-Ei','Dinkelbrötchen','gekochte Eier','Kresse und Gurke','Curry-Mayonnaise'],
  ['Roastbeef-Meerrettich','Pumpernickel','Roastbeef-Aufschnitt','Gewürzgurken und Radieschen','Meerrettich-Frischkäse'],
  ['Ofengemüse-Feta','Focaccia','Feta','geröstete Zucchini, Auberginen und Paprika','Paprika-Aufstrich']
 ];
 // [title, 100 g of, vegetables, sauce]: the wrap is its own dish, not the sub rolled up
 const wraps=[
  ['Bulgogi','gebratenes Rindfleisch in Sojasauce und Sesamöl','Kimchi ohne Fischsauce und Salatblätter','Sesam-Mayonnaise'],
  ['Halloumi-Granatapfel','gebratener Halloumi','Blattsalat, Minze und Granatapfelkerne','Joghurt-Dressing'],
  ['Chicken-Caesar','gebratenes Hähnchenfilet','Römersalat und gehobelter Parmesan','Caesar-Dressing ohne Sardellen'],
  ['Schwarze-Bohnen','gekochte schwarze Bohnen','Avocado, Mais und Koriander','Limetten-Salsa'],
  ['Garnelen-Mango','gebratene Garnelen','Mango, Eisbergsalat und Chili','Sweet-Chili-Sauce'],
  ['Tandoori-Blumenkohl','gerösteter Tandoori-Blumenkohl','Spinat und rote Zwiebeln','Mango-Chutney'],
  ['Crispy-Schnitzel','knuspriges Hähnchenschnitzel','Weißkohl und Frühlingszwiebeln','Tonkatsu-Sauce'],
  ['Hummus-Rote-Bete','gekochte Rote Bete','Feldsalat und Walnüsse','Hummus'],
  ['Saté-Tempeh','gebratener Tempeh','Gurke, Karotten und Sojasprossen','Erdnuss-Sauce'],
  ['Frühstück','Rührei','Tomaten, Schnittlauch und Cheddar','Kräuter-Frischkäse'],
  ['Pastrami-Sauerkraut','Pastrami','Sauerkraut und Emmentaler','Russian Dressing'],
  ['Ziegenkäse-Birne','Ziegenkäse','Birne, Rucola und Pinienkerne','Honig-Senf-Sauce'],
  ['Crunchy-Taco','gewürztes Hackfleisch','Eisbergsalat, Tomaten, Käse und zerbröselte Tortilla-Chips','Sauerrahm']
 ];
 const roster=[...new Set([...people, person].filter(Boolean))].sort();
 // everyone moves on by one dish per season, so nothing repeats for 13 of them
 const turn=wrappedTurn(season);
 const seat=person?roster.indexOf(person):recipes.length-1;
 const [title,bread,protein,vegetables,sauce]=recipes[(seat+turn)%recipes.length];
 const [wrapTitle,wrapProtein,wrapVegetables,wrapSauce]=wraps[(seat+turn*5)%wraps.length];
 return {title,bread,protein,vegetables,sauce,wrap:{title:wrapTitle,protein:wrapProtein,vegetables:wrapVegetables,sauce:wrapSauce}};
}
function wrappedFoodCards(season,name,person,people) {
 const f=wrappedFoodTaste(person,people,season);
 const fillings=f.protein+', '+f.vegetables;
 return [{
  kicker:season+' · Anime trifft Sandwich',title:f.title+' Sub',scene:'tafel',art:'sub',
  html:'<p><b>Brot:</b> '+wrappedSafe(f.bread)+'</p><p><b>Belag:</b> '+wrappedSafe(fillings)+'</p><p><b>Sauce:</b> '+wrappedSafe(f.sauce)+'</p>',
  note:'Spielerischer Subway-inspirierter Vorschlag für '+name+'. Keine offizielle Bestellung oder Garantie für ein erhältliches Menü.'
 },{
  kicker:season+' · Anime Wrap für zu Hause',title:f.wrap.title+'-Wrap',scene:'picknick',art:'wrap',
  html:'<p><b>Zutaten für 1 Wrap:</b> 1 große Tortilla, ca. 100 g '+wrappedSafe(f.wrap.protein)+', '+wrappedSafe(f.wrap.vegetables)+', 1–2 EL '+wrappedSafe(f.wrap.sauce)+'.</p>'+
   '<p><b>1.</b> Belag vorbereiten: Gemüse waschen und schneiden. Den Belag wie in der Zutatenliste angegeben vorbereiten.</p>'+
   '<p><b>2.</b> Tortilla kurz erwärmen, Sauce darauf verstreichen und Gemüse und Belag darauf verteilen.</p>'+
   '<p><b>3.</b> Seiten einklappen, fest einrollen und nach Wunsch kurz in einer Pfanne anrösten.</p>',
  note:'Einfaches selbstgemachtes Rezept, kein offizielles Subway-Produkt.'
 }];
}
// counts on by one per season (the year is a fifth one), so recipes and jokes change but stay the same on every device
function wrappedTurn(season) {
 const [,name,year]=String(season).match(/(\S+)\s+(\d{4})/)||[];
 return (Number(year)||0)*5+Math.max(0,['Winter','Frühling','Sommer','Herbst','Jahr'].indexOf(name));
}
// Just for fun, for the evening together. Invented things say so in their note.
const WRAPPED_FAKES=[
 'I Was Reincarnated as the Skip Intro Button, but Nobody Ever Presses Me',
 'My Childhood Friend Is the Final Boss, So I Do Her Tax Returns',
 'Banished from the Hero Party for Snoring, I Now Run a Mattress Shop for Dragons',
 'The Demon Lord Moved In Next Door and Keeps Borrowing My Rice Cooker',
 'Level 999 Librarian: Even the Overdue Books Fear Me',
 'I Only Wanted to Buy Milk, but the Convenience Store Was a Dungeon',
 'The Retired Sage Would Rather Water His Tomatoes Than Save the World Again'
];
const WRAPPED_ROLES=[
 ['Hauptrolle am Fenster','Letzte Reihe, Fensterplatz, Schicksal inklusive'],
 ['Ewige Rivalität','Taucht immer dann auf, wenn die Musik wechselt'],
 ['Weiser Mentor','Hat für alles einen Rat und überlebt Folge 3 nicht'],
 ['Geheimer Endboss','War die ganze Zeit nett. Verdächtig nett'],
 ['Tsundere','Schaut das nicht wegen euch. Nur damit das klar ist'],
 ['Anwalt der Strandfolge','Fordert sie in jeder Serie, auch im Mecha-Anime'],
 ['Maskottchen','Klein, laut und das meistverkaufte Merchandise'],
 ['Erzählstimme','Erklärt jede Attacke, während sie passiert'],
 ['Truck-kun','Schickt alle anderen in eine andere Welt'],
 ['Neu in der Klasse','Kommt in Folge 4 dazu und hat eine geheime Kraft'],
 ['Schülerrat','Hat mehr Macht als die Regierung'],
 ['Rückblende','Traurige Musik, Kirschblüten, drei Folgen lang'],
 ['Nebenrolle mit Fanclub','Zwei Sätze Text, Platz 1 der Beliebtheitsumfrage']
];
const WRAPPED_FUSION=['Die Fusion','Zwei Menschen, ein Guckplan. Die Verwandlung dauert eine halbe Folge'];
const WRAPPED_ORACLE=[
 'sagt „nur noch eine Folge“. Es werden vier.',
 'schläft vor dem Ending ein und bestreitet alles.',
 'verteidigt die schlechteste Serie im Plan mit vollem Einsatz.',
 'kennt den Manga und verrät alles durch auffälliges Schweigen.',
 'droppt eine Serie und schaut heimlich weiter.',
 'singt ein Opening mit und trifft kein einziges Wort.',
 'weint. Bei einer Comedy.',
 'trägt „Vielleicht“ ein und meint „Nein“.',
 'sagt „gib der Serie drei Folgen“ und droppt sie selbst nach zwei.',
 'holt nur kurz Snacks und verpasst den Plot-Twist.',
 'erkennt eine Synchronstimme nach zwei Sekunden.',
 'hält eine Nebenrolle für die Hauptrolle. Bis zum Finale.',
 'pausiert, um eine Theorie zu erklären. Sie ist falsch.'
];
// three real titles and an invented one of the same kind; the invented one opens last
function wrappedLieCard(season,titles) {
 const turn=wrappedTurn(season),real=[...new Set(titles)].filter(t=>t.length>=45&&t.length<=110).sort((a,b)=>b.length-a.length||a.localeCompare(b)).slice(0,9);
 if(real.length<3)return [];
 const rows=[0,1,2].map(i=>[real[(turn+i*Math.floor(real.length/3))%real.length],i+1]);
 rows.splice(turn*3%4,0,[WRAPPED_FAKES[turn%WRAPPED_FAKES.length],4]);
 return [{kicker:'Drei Titel und eine Lüge',title:'Einen dieser Anime gibt es nicht. Welchen?',scene:'lupe',party:true,
  html:'<ol class="rank lie">'+rows.map(([t,step],i)=>'<li><small>'+'ABCD'[i]+'</small><span>'+wrappedSafe(t)+'</span><b>'+wrappedSecret(step===4?'Erfunden!':'Echt',step)+'</b></li>').join('')+'</ol>',
  bets:[{from:1,to:4,q:'Welchen dieser Anime gibt es nicht?',options:rows.map(([t])=>t),right:rows.find(([,step])=>step===4)[0]}],
  note:'Die drei echten standen wirklich auf eurem Plan. Der vierte ist frei erfunden, noch.'}];
}
function wrappedBreathCard(titles,person,shared) {
 const longest=[...titles].sort((a,b)=>b.length-a.length)[0];
 if(!longest||longest.length<60)return [];
 return [{kicker:'Einmal tief Luft holen',title:person?'Der längste Titel auf '+(shared?'eurem':'deinem')+' Plan.':'Wer liest das in einem Atemzug vor?',scene:'manga',
  html:'<div class="big">'+longest.length+'</div><p>Zeichen hat der längste Titel:</p><p class="lead">'+wrappedSafe(longest)+'</p>',
  note:'Regeln: laut, fehlerfrei, ohne Luft zu holen. Wer lacht, ist raus.'}];
}
// what else the time of all shows in a row is good for
function wrappedTimeCard(minutes,episodes,person,shared) {
 if(!minutes)return [];
 const n=x=>x.toLocaleString('de-DE',{maximumFractionDigits:x<10?1:0});
 return [{kicker:'Zeit, gut angelegt',title:'Was in der Zeit sonst noch ginge.',scene:'weltall',
  html:'<p>'+n(minutes/60)+' Stunden dauert '+(person?(shared?'euer':'dein'):'euer')+' ganzer Plan am Stück. Oder:</p>'+wrappedRank([['Erdumrundungen mit der ISS',n(minutes/93)],['Flüge von Frankfurt nach Tokio',n(minutes/840)],['Mal „Der Herr der Ringe“, alle drei Teile, Langfassung',n(minutes/682)],['selbst gerollte Wraps',n(minutes/5)]])+
   '<p>Allein die Openings: '+n(episodes*1.5/60)+' Stunden, falls niemand überspringt.</p>',
  note:'Folgen mal Länge laut AniList, sonst 12 Folgen mit 24 Minuten. ISS 93 Minuten, Flug 14 Stunden, Langfassung 11,4 Stunden, Wrap 5 Minuten, Opening 90 Sekunden.'}];
}
function wrappedCastCard(season,people,shows,person) {
 const turn=wrappedTurn(season),sorted=[...people].sort(),solo=sorted.filter(p=>!WrappedStats.shared(p));
 const role=p=>WrappedStats.shared(p)?WRAPPED_FUSION:WRAPPED_ROLES[(solo.indexOf(p)*5+turn*4)%WRAPPED_ROLES.length];
 // in the order of the roles: by name it would give the answers away
 const cast=[...sorted].sort((a,b)=>WRAPPED_ROLES.indexOf(role(a))-WRAPPED_ROLES.indexOf(role(b)));
 const note='Frei erfunden und ausgelost. Beschwerden bitte an das Produktionskomitee.';
 if(person){const [title,text]=role(person);return sorted.includes(person)?[{kicker:'Wenn diese Gruppe ein Anime wäre',title,scene:'himmel',html:'<p class="lead">'+wrappedSafe(text)+'.</p>',note}]:[];}
 if(sorted.length<2)return [];
 return [{kicker:'Wenn ihr ein Anime wärt',title:'„Wir wollten nur eine Folge schauen und hatten plötzlich '+shows+' Serien auf dem Plan“',scene:'himmel',party:true,
  html:'<p>Die Besetzung. Wer spielt wen?</p><ol class="rank titles">'+cast.map((p,i)=>{const [title,text]=role(p);return '<li><span><strong>'+wrappedSafe(title)+'</strong> <small>'+wrappedSafe(text)+'</small></span><b>'+wrappedSecret(wrappedPerson(p),i+1)+'</b></li>';}).join('')+'</ol>',note}];
}
function wrappedOracleCard(season,people,person) {
 const turn=wrappedTurn(season),[,name,year]=String(season).match(/(\S+)\s+(\d{4})/)||[],sorted=[...people].sort();
 if(!year||!sorted.length)return [];
 const order=['Winter','Frühling','Sommer','Herbst'],at=order.indexOf(name);
 const next=at<0||at===3?(at<0?'':'Winter ')+(Number(year)+1):order[at+1]+' '+year;
 // everyone's line moves on by 3 per season; who comes first changes too
 const line=p=>WRAPPED_ORACLE[(sorted.indexOf(p)+turn*3)%WRAPPED_ORACLE.length];
 const seen=person?sorted.filter(p=>p===person):sorted.map((_,i)=>sorted[(i+turn)%sorted.length]);
 if(!seen.length)return [];
 return [{kicker:'Das Orakel spricht',title:'Die Vorhersage für '+next+'.',scene:'orakel',party:!person,
  html:person?'<p class="lead">'+wrappedSafe(person+' '+line(person))+'</p>':'<ol class="rank oracle'+(seen.length>6?' titles':'')+'">'+seen.map((p,i)=>'<li><span>'+wrappedSecret(wrappedSafe(line(p)),i+1)+'</span><b>'+wrappedPerson(p)+'</b></li>').join('')+'</ol>',
  note:'Trefferquote bisher: unbekannt. Beim nächsten Wrapped wird abgerechnet.'}];
}
const wrappedCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// whole numbers count up when their card opens
function wrappedCount(card) {
  if(wrappedCalm())return;
  for(const el of card.querySelectorAll('.big,.metric b')){
    const text=el.dataset.count||el.textContent;if(!/^\d{1,5}$/.test(text)||text==='0')continue;
    el.dataset.count=text;
    const begin=performance.now(),tick=now=>{
      const part=Math.min(1,Math.max(0,now-begin)/750);
      el.textContent=part<1&&!card.hidden?String(Math.round(text*(1-(1-part)**3))):text;
      if(part<1&&!card.hidden)requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}
function wrappedConfetti(card) {
  if(wrappedCalm())return;
  const box=document.createElement('div');box.className='confetti';box.setAttribute('aria-hidden','true');
  for(let i=0;i<40;i++){const bit=document.createElement('i');bit.style.cssText=`left:${Math.random()*100}%;--x:${Math.random()*160-80}px;--turn:${Math.random()*900-450}deg;--c:${['#d6ff79','#c8a6ff','#ffb78d','#94dce0','#f4a9d1','#ffc764'][i%6]};animation-delay:${Math.random()*.5}s`;box.append(bit);}
  card.append(box);setTimeout(()=>box.remove(),3600);
}
// What is open already and the card on screen, for one season and person. While the Publikumswette is on, a reload
// goes on from here (for as long as the room keeps its points: EVENING_MS in bets.js).
let wrappedPlace={key:'',card:'',open:{}},wrappedReady=false; // ready: all cards are there
// the card a link (#karte-5) or a reload wants to open, until all cards are there or someone moves on
let wrappedGoal=null;
function wrappedKeepPlace() {
  const kicker=wrappedCards[wrappedIndex]?.kicker;if(!kicker)return;
  wrappedPlace.card=kicker;wrappedPlace.at=Date.now();
  wrappedPlace.open[kicker]=$('stories').children[wrappedIndex].querySelectorAll('.secret.open').length;
  if(wrappedBet&&wrappedReady)try{sessionStorage.setItem('wrappedPlace',JSON.stringify(wrappedPlace));}catch{}
}
function wrappedFindPlace() {
  const key=$('season').value+'|'+$('person').value;
  if(wrappedPlace.key===key)return;
  wrappedPlace={key,card:'',open:{}};
  try{
    const saved=sessionStorage.getItem('wrappedBet')&&JSON.parse(sessionStorage.getItem('wrappedPlace'));
    if(saved?.key===key&&Date.now()-saved.at<6*3600000){wrappedPlace=saved;wrappedGoal={card:saved.card};}
  }catch{}
}
const wrappedReopen = (el,kicker) => [...el.querySelectorAll('.secret')].sort((a,b)=>a.dataset.step-b.dataset.step).slice(0,wrappedPlace.open[kicker]||0).forEach(x=>x.classList.add('open'));
const wrappedClosed = card => [...(card?.querySelectorAll('.secret:not(.open)')||[])];
function wrappedControls() {
  const closed=wrappedClosed($('stories').children[wrappedIndex]).length;
  $('previous').disabled=wrappedIndex===0;
  $('next').disabled=!closed&&wrappedIndex===wrappedCards.length-1;
  $('next').textContent=closed?'Auflösen':'→';
  $('next').setAttribute('aria-label',closed?'Nächste Antwort zeigen':'Nächste Karte');
}
// one step on: first the card's hidden answers, then the next card
function wrappedNext() {
  const card=$('stories').children[wrappedIndex],closed=wrappedClosed(card);
  if(!closed.length)return wrappedShow(wrappedIndex+1);
  // with sound a drum roll comes first; another click during it opens the answer at once
  if(!wrappedRoll)wrappedBet?.lock();
  if(wrappedRoll)wrappedHush();
  else if(wrappedSounds?.soundsOn()){
    const stop=wrappedSounds.playSound('roll'),timer=setTimeout(()=>{wrappedRoll=null;wrappedReveal();},850);
    wrappedRoll=()=>{clearTimeout(timer);stop();};
    return;
  }
  wrappedReveal();
}
let wrappedSounds=null,wrappedRoll=null;
import('./game-sounds.mjs').then(m=>{wrappedSounds=m;m.soundButton($('sound'));}).catch(()=>{});
function wrappedHush() {wrappedRoll?.();wrappedRoll=null;}
function wrappedReveal() {
  const card=$('stories').children[wrappedIndex],closed=wrappedClosed(card);
  if(!closed.length)return;
  wrappedSounds?.playSound('hit');
  const step=Math.min(...closed.map(el=>+el.dataset.step)),bet=wrappedBet&&wrappedOpenBet();
  for(const el of closed)if(+el.dataset.step===step){el.classList.add('open');el.scrollIntoView?.({block:'nearest'});}
  const last=closed.every(el=>+el.dataset.step===step);
  if(last&&wrappedCards[wrappedIndex].party)wrappedConfetti(card);
  if(last&&wrappedCards[wrappedIndex].board)wrappedSounds?.playSound('applause');
  if(bet?.to===step)wrappedBet.answer(bet);
  wrappedKeepPlace();
  wrappedControls();
  wrappedBet?.sync();
}
// ---- Publikumswette (wrapped-bets.mjs): a card's bets are {from,to,q,options,right}: tapped before step `from` opens,
// decided when step `to` does. Drawn lots (cast, oracle) have none: nobody can know them.
let wrappedBet=null; // the host's side while it is on
function wrappedOpenBet() {
  const card=wrappedCards[wrappedIndex],steps=wrappedClosed($('stories').children[wrappedIndex]).map(el=>+el.dataset.step);
  if(!steps.length)return null;
  const step=Math.min(...steps),bet=card.bets?.find(b=>b.to>=step);
  return bet?{...bet,id:[$('season').value,card.kicker,bet.to].join('|'),open:step<=bet.from}:null;
}
// place 5 first; the wrong ones are other shows near that place that are not open yet and have another number of plans
function wrappedCountdownBets(five,audience) {
  return five.map((s,i)=>{
    const others=audience.slice(0,12).filter(x=>x.count!==s.count&&!five.slice(i+1).includes(x))
      .sort((a,b)=>Math.abs(audience.indexOf(a)-i)-Math.abs(audience.indexOf(b)-i)).slice(0,3);
    return {from:five.length-i,to:five.length-i,q:'Welche Serie steht auf Platz '+(i+1)+'? Sie war auf '+s.count+' Plänen.',options:[s,...others].map(x=>x.title).sort((a,b)=>a.localeCompare(b,'de')),right:s.title};
  }).filter(b=>b.options.length>1).reverse(); // in the order they open
}
function wrappedPairBets([right,most],records,people) {
  const grid=WrappedStats.overlap(records,people),pairs=grid.flatMap((row,i)=>row.flatMap((c,j)=>j>i&&c.both<most?[[people[i]+' + '+people[j],c.both]]:[]));
  const options=[right,...pairs.sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'de')).slice(0,3).map(([p])=>p)].sort((a,b)=>a.localeCompare(b,'de'));
  return options.length>1?[{from:1,to:2,q:'Welche zwei Pläne haben am meisten gemeinsam?',options,right}]:[];
}
// the last card but one while the bet is on; equal points open together, the winner last
function wrappedBoardCard(score) {
  const places=[...new Set(score.map(s=>s.points))];
  return {kicker:'Die Publikumswette',title:'Wer kennt die Gruppe am besten?',scene:'buehne',party:true,board:true,
    html:'<div class="bet-board">'+(score.length?'<ol class="rank'+(score.length>6?' titles':'')+'">'+score.map(s=>'<li><small>'+(score.findIndex(x=>x.points===s.points)+1)+'</small><span>'+wrappedSecret(wrappedPerson(s.person),places.length-places.indexOf(s.points))+'</span><b>'+s.points+(s.points===1?' Punkt':' Punkte')+'</b></li>').join('')+'</ol>':'<p>Noch hat niemand getippt.</p>')+'</div>',
    note:'Ein Punkt für jeden richtigen Tipp vor dem Auflösen. Besetzung und Orakel sind ausgelost und zählen nicht.'};
}
async function wrappedBetSwitch(on) {
  try{sessionStorage.setItem('wrappedBet',on?'on':'');}catch{}
  wrappedBet?.close();wrappedBet=null;
  $('bets').setAttribute('aria-pressed',String(on));
  if(on){
    const {startHost}=await import('./wrapped-bets.mjs');
    wrappedBet=startHost({box:$('betHost'),current:()=>wrappedReady?wrappedOpenBet():undefined,restart(){wrappedPlace.open={};wrappedGoal={index:0};wrappedDraw(wrappedCards);},scored(){
      // only this card: a redraw would cut off the confetti of the answer that just opened
      const i=wrappedCards.findIndex(c=>c.board);if(i<0)return;
      wrappedCards[i]=wrappedBoardCard(wrappedBet.score());
      const board=document.createElement('div');board.innerHTML=wrappedCards[i].html;
      wrappedReopen(board,wrappedCards[i].kicker);
      $('stories').children[i].querySelector('.bet-board').replaceWith(board.firstElementChild);
      wrappedControls();
    }});
  }
  $('betHost').hidden=!on;
  if(wrappedCards.length)wrappedDraw(wrappedCards);
}
function wrappedShow(index,quiet=false) {
  const before=wrappedIndex;if(!quiet)wrappedHush();
  wrappedIndex=Math.max(0,Math.min(wrappedCards.length-1,index));wrappedGoal=null;
  for(const [i,card] of [...$('stories').children].entries()) {
    card.hidden=i!==wrappedIndex;
    card.classList.toggle('story-enter',i===wrappedIndex&&!quiet);
  }
  for(const [i,dot] of [...$('dots').children].entries()) dot.setAttribute('aria-current',String(i===wrappedIndex));
  wrappedControls();
  const card=$('stories').children[wrappedIndex];
  if(card&&!quiet){card.scrollTop=0;wrappedCount(card);if(wrappedIndex>before&&wrappedCards[wrappedIndex].finale){wrappedConfetti(card);wrappedSounds?.playSound('applause');}}
  history.replaceState(history.state,'',location.pathname+location.search+'#karte-'+(wrappedIndex+1));
  wrappedKeepPlace();
  wrappedBet?.sync();
}
function wrappedDraw(cards) {
  cards=cards.filter(c=>!c.board);
  if(wrappedBet&&!$('person').value)cards.splice(cards.findIndex(c=>c.finale)<0?cards.length:cards.findIndex(c=>c.finale),0,wrappedBoardCard(wrappedBet.score()));
  if(wrappedTab($('season').value)?.parts)cards=cards.map(c=>({...c,kicker:wrappedYearText(c.kicker),title:wrappedYearText(c.title),html:wrappedYearText(c.html),note:wrappedYearText(c.note)}));
  const beside=c=>c.cover?`<img class="story-cover" src="${c.cover}" alt="">`:c.fan?.length?`<div class="story-cover fan" aria-hidden="true">${c.fan.map(u=>`<img src="${u}" alt="">`).join('')}</div>`:c.art?`<svg class="story-cover art" viewBox="0 0 240 240" aria-hidden="true"><use href="wrapped-art.svg#${c.art}"/></svg>`:'';
  // a redraw (AniList, Börse and Awards arrive later) stays on the open card with what is already revealed
  const openKicker=wrappedCards[wrappedIndex]?.kicker;
  wrappedFindPlace();
  const first=!wrappedCards.length||$('stories').hidden;
  wrappedCards=cards;
  $('stories').innerHTML=cards.map((c,i)=>`<article class="story scene-${c.scene}${beside(c)?' has-cover':''}" aria-label="${i+1} von ${cards.length}"><img class="scene" src="wrapped-scenes/${c.scene}.svg" alt="">${c.wall?.length>5?`<div class="wall" aria-hidden="true">${c.wall.map(u=>`<img src="${u}" alt="" loading="lazy">`).join('')}</div>`:''}<p class="kicker">${wrappedSafe(c.kicker)}</p><h2>${wrappedSafe(c.title)}</h2>${beside(c)}${c.html}<p class="caption">${wrappedSafe(c.note||'')}</p></article>`).join('');
  $('dots').replaceChildren(...cards.map((c,i)=>{
    const b=document.createElement('button');b.className='dot';b.setAttribute('aria-label',`Karte ${i+1}: ${c.title}`);b.onclick=()=>wrappedShow(i);return b;
  }));
  $('stories').hidden=$('actions').hidden=false;
  for(const [i,el] of [...$('stories').children].entries())wrappedReopen(el,cards[i].kicker);
  // Q27: #karte-5 opens that card, so a link to it can be shared
  const goal=wrappedGoal,same=cards.findIndex(c=>c.kicker===openKicker),wanted=goal?.card?cards.findIndex(c=>c.kicker===goal.card):goal?.index??-1;
  const index=wanted>=0?wanted:Math.max(same,0);
  wrappedShow(index,!first&&index===same);
  if(!wrappedReady)wrappedGoal=goal;
}
// Börse and Awards from the votes helper (only what everyone may see: the ranking, and the ballots after "Auflösen").
// MaRyo is one plan for two people, who trade and vote each on their own.
const wrappedParticipants=person=>MemberMappings.individualParticipants(person,{alphabetical:true});
const WRAPPED_POINTS=[12,10,8];
async function wrappedHelper(path){
  const settings=await config();
  const base=typeof settings.previewVotesUrl==='string'&&/^https:\/\//.test(settings.previewVotesUrl)?settings.previewVotesUrl.replace(/\/$/,''):'';
  if(!base)return null;
  const res=await fetch(base+path,{cache:'no-store',headers:memberHeaders()});
  return res.ok?res.json():null;
}
// the winner per category: most points (12/10/8), ties by more 12s, then 10s, then as decided at Auflösen (ties)
function wrappedAwardWinners(ballots,ties){
  const won=new Map(),cats=new Set(ballots.flatMap(b=>Object.keys(b.picks||{})));
  for(const id of cats){
    const score=new Map();
    for(const b of ballots)(Array.isArray(b.picks[id])?b.picks[id]:[b.picks[id]]).forEach((t,i)=>{if(!t||i>2)return;const s=score.get(t)||{p:0,c:[0,0,0]};s.p+=WRAPPED_POINTS[i];s.c[i]++;score.set(t,s);});
    const best=[...score].sort((a,b)=>b[1].p-a[1].p||b[1].c[0]-a[1].c[0]||b[1].c[1]-a[1].c[1]||a[0].localeCompare(b[0],'de'))[0];
    const titles=ties?.[id]?.winners||(best?[best[0]]:[]);
    if(best)won.set(id,{title:titles.join(' / '),titles,points:best[1].p});
  }
  return won;
}
// Troddl (the group's reviews) for one season: the best and worst rated shows (from two reviews), the most
// generous and the strictest critic (pen names only, from two reviews) and the show the critics disagreed on most.
function wrappedTroddl(reviews,season){
  const mine=(reviews||[]).filter(r=>[].concat(season).includes(r.season)&&Number.isFinite(r.score));
  const avg=list=>list.reduce((a,b)=>a+b,0)/list.length;
  const shows=new Map(),pens=new Map();
  for(const r of mine){
    shows.set(r.mediaId,{title:r.title,scores:[...(shows.get(r.mediaId)?.scores||[]),r.score]});
    pens.set(r.pen,[...(pens.get(r.pen)||[]),r.score]);
  }
  const rated=[...shows.values()].filter(s=>s.scores.length>=2).map(s=>({title:s.title,rating:Math.round(avg(s.scores)),count:s.scores.length,gap:Math.max(...s.scores)-Math.min(...s.scores)}))
    .sort((a,b)=>b.rating-a.rating||a.title.localeCompare(b.title,'de'));
  const critics=[...pens].filter(([,l])=>l.length>=2).map(([pen,l])=>({pen,mean:Math.round(avg(l)),count:l.length})).sort((a,b)=>b.mean-a.mean||a.pen.localeCompare(b.pen,'de'));
  const debate=[...rated].sort((a,b)=>b.gap-a.gap||a.title.localeCompare(b.title,'de'))[0];
  return {reviews:mine.length,rated,critics,debate:debate&&debate.gap>=15?debate:null};
}
// A year: the trading profits of its seasons added up, and every season's ballots with their own categories
function wrappedYearStocks(list){
  const sums=new Map();
  for(const s of list)for(const r of s?.ranking||[])sums.set(r.person,(sums.get(r.person)||0)+(r.profit??r.value-1000));
  return {over:list.every(s=>!s?.ranking?.length||s.over),ranking:[...sums].map(([person,profit])=>({person,profit})).sort((a,b)=>b.profit-a.profit||a.person.localeCompare(b.person,'de'))};
}
async function wrappedGroupCards(season,person,shared,seasons=[season]){
  const who=person?wrappedParticipants(person):null,cards=[],year=seasons.length>1;
  const ask=path=>Promise.all(seasons.map(s=>wrappedHelper(path+encodeURIComponent(s)).catch(()=>null)));
  const [stockList,awardList,troddl]=await Promise.all([ask('/stocks?season='),ask('/awards?season='),who?null:wrappedHelper('/troddl').catch(()=>null)]);
  const stocks=year?wrappedYearStocks(stockList):stockList[0];
  const decided=awardList.map((a,i)=>[seasons[i],a]).filter(([,a])=>a?.revealed&&a.ballots?.length);
  const awards=year?{revealed:decided.length>0,ties:Object.assign({},...decided.map(([s,a])=>Object.fromEntries(Object.entries(a.ties||{}).map(([id,t])=>[s+':'+id,t])))),ballots:decided.flatMap(([s,a])=>a.ballots.map(b=>({person:b.person,picks:Object.fromEntries(Object.entries(b.picks||{}).map(([id,v])=>[s+':'+id,v]))})))}:awardList[0];
  const board=stocks?.ranking||[];
  if(board.length){
    const gain=v=>(v>=1000?'+':'−')+Math.abs(Math.round((v/1000-1)*1000)/10).toLocaleString('de-DE')+' %';
    // the ranking goes by trading profit (Taler from games don't count)
    const profitOf=r=>r.profit??r.value-1000,profitText=r=>(profitOf(r)<0?'−':'+')+Math.round(Math.abs(profitOf(r))).toLocaleString('de-DE')+' Taler';
    const mine=who?board.map((r,i)=>({...r,place:i+1})).filter(r=>who.includes(r.person)):[];
    if(!who)cards.push({kicker:season+' · Anime-Börse',title:board[0].person+' hat am besten gehandelt.',scene:'boerse',html:wrappedRank(board.slice(0,5).map(r=>[{person:r.person},profitText(r)])),note:(stocks.over?'Endstand':'Stand heute')+' der Rangliste nach Handelsgewinn'+(year?', alle Seasons des Jahres zusammen':'')+'. Gestartet sind alle mit 1.000 Taler Spielgeld.'});
    else if(mine.length)cards.push({kicker:season+' · Anime-Börse',title:mine.length>1?'Zwei Depots, ein Plan.':mine[0].place===1?'Platz 1 an der Börse.':'Platz '+mine[0].place+' von '+board.length+' an der Börse.',scene:'boerse',
      html:mine.length>1?wrappedRank(mine.map(r=>[r.person+' · Platz '+r.place,profitText(r)])):'<div class="big">'+profitText(mine[0])+'</div><p>Handelsgewinn'+(year?' aus allen Seasons':', '+gain(1000+profitOf(mine[0]))+' auf die 1.000 Start-Taler')+' (Taler aus Spielen zählen nicht).</p>',
      note:(stocks.over?'Endstand':'Stand heute')+' der Anime-Börse. Spielgeld, echte Anime; gestartet sind alle mit 1.000 Taler.'});
  }
  if(awards?.revealed&&awards.ballots?.length){
    const won=wrappedAwardWinners(awards.ballots,awards.ties),best=won.get('best');
    const champions=seasons.flatMap(s=>won.has(s+':best')?[[s,won.get(s+':best')]]:[]);
    if(!who&&year)cards.push({kicker:season+' · Seasonal Anime Awards',title:champions.length===1?champions[0][1].title:'Eure Anime der Seasons.',scene:'gala',champions:champions.flatMap(([,c])=>c.titles),
      html:wrappedRank(champions.map(([s,c])=>[c.title,s]))+wrappedMetrics([[won.size,'Kategorien entschieden'],[awards.ballots.length,'Stimmzettel']]),note:'Aus den aufgelösten Awards dieses Jahres: 12, 10 und 8 Punkte pro Kategorie, wie beim Eurovision Song Contest.'});
    else if(!who)cards.push({kicker:season+' · Seasonal Anime Awards',title:best?best.title:'Die Awards sind entschieden.',scene:'gala',champions:best?.titles||[],
      html:(best?'<p>'+(best.titles.length>1?'teilen sich euren':'ist euer')+' Anime der Season, mit '+best.points+' Punkten.</p>':'')+wrappedMetrics([[won.size,'Kategorien entschieden'],[awards.ballots.length,'Stimmzettel']]),note:'Aus den aufgelösten Awards: 12, 10 und 8 Punkte pro Kategorie, wie beim Eurovision Song Contest.'});
    else{
      const mine=awards.ballots.filter(b=>who.includes(b.person));
      const tops=mine.flatMap(b=>Object.entries(b.picks||{}).map(([id,v])=>[id,(Array.isArray(v)?v:[v])[0]])).filter(([,t])=>t);
      const hits=tops.filter(([id,t])=>won.get(id)?.titles.includes(t)).length;
      if(tops.length)cards.push({kicker:season+' · Seasonal Anime Awards',title:hits?(hits===1?'Eine 12 lag richtig.':hits+' Mal lag die 12 richtig.'):'Ein eigener Geschmack.',scene:'gala',
        html:'<div class="big">'+hits+'</div><p>von '+tops.length+' '+(shared?'euren':'deinen')+' 12-Punkte-Tipps '+(hits===1?'hat':'haben')+' die Kategorie gewonnen.'+(best?' Anime der Season wurde'+(best.titles.length>1?'n ':' ')+wrappedSafe(best.title)+'.':'')+'</p>',note:'Aus den aufgelösten Awards. Gezählt wird, ob die Serie mit '+(shared?'euren':'deinen')+' 12 Punkten die Kategorie gewonnen hat.'});
    }
  }
  // Troddl: only in the group view (a person's own reviews would give away whose pen name it is)
  const t=wrappedTroddl(troddl?.reviews,seasons);
  if(t.rated.length){
    const top=t.rated[0],low=t.rated.at(-1);
    cards.push({kicker:season+' · Troddl',title:top.title,scene:'gala',champions:[top.title],
      html:'<div class="big">'+top.rating+'</div><p>ist euer bestes Troddlrating der Season ('+top.count+' Reviews).</p>'+wrappedRank(t.rated.slice(0,3).map(s=>[s.title,'Troddl '+s.rating]))+(t.rated.length>3?'<p>Und ganz unten: '+wrappedSafe(low.title)+' mit '+low.rating+'.</p>':''),
      note:'Das Troddlrating ist der Schnitt eurer Reviews, ab zwei Reviews pro Serie. '+t.reviews+' Reviews in dieser Season.'});
  }
  if(t.critics.length>=2){
    const soft=t.critics[0],hard=t.critics.at(-1);
    cards.push({kicker:season+' · Die Kritiker',title:soft.pen+' war am großzügigsten.',scene:'zeitung',
      html:wrappedRank([[soft.pen,'Schnitt '+soft.mean],[hard.pen,'Schnitt '+hard.mean]])+'<p>Am strengsten bewertete '+wrappedSafe(hard.pen)+'. Wer hinter den Namen steckt, bleibt euer Geheimnis.</p>',
      note:'Durchschnitt der eigenen Reviews in dieser Season, ab zwei Reviews pro Kritiker-Name.'});
  }
  if(t.debate)cards.push({kicker:season+' · Troddl-Streitfall',title:t.debate.title,scene:'ring',champions:[t.debate.title],
    html:'<div class="big">'+t.debate.gap+'</div><p>Punkte lagen zwischen der besten und der schlechtesten Review. Hier wart ihr euch wirklich nicht einig.</p>',
    note:'Größter Abstand zwischen zwei Troddl-Wertungen derselben Serie in dieser Season.'});
  return cards;
}
async function wrappedRender(fresh=false) {
  if(!wrappedPlan)return;
  wrappedReady=false;
  const generation=++wrappedGeneration, person=$('person').value, tab=wrappedTab($('season').value);
  const season=tabSeason(tab);
  const selected=person?[person]:wrappedPlan.people;
  const stats=WrappedStats.plan(wrappedRecords,wrappedPlan.people,person||null);
  const name=person||'Die ganze Gruppe';
  const shared=!!person&&WrappedStats.shared(person);
  const plural=!person||shared;
  const yours=plural?'eurem':'deinem', you=plural?'ihr':'du';
  const activeDays=stats.days.filter(([,n])=>n>0).length;
  const days={'Mo.':'Montag','Di.':'Dienstag','Mi.':'Mittwoch','Do.':'Donnerstag','Fr.':'Freitag','Sa.':'Samstag','So.':'Sonntag'};
  const biggestDay=days[stats.busiest?.[0]]||'Abend';
  const allowLists=WrappedStats.listsAllowed(tab);
  $('profileButton').hidden=!allowLists;
  $('introHeading').innerHTML=(tab.parts?(plural?'Euer Jahr.':'Dein Jahr.'):(plural?'Eure Season.':'Deine Season.'))+'<br><em>Eine Menge Anime.</em>';
  $('introText').textContent=shared?'MaRyo: zwei Menschen, ein gemeinsamer Guckplan. Hier geht es um eure Auswahl zusammen.':person?'Ein kleiner Rückblick auf deine Auswahl und die Leute, mit denen sie sich überschneidet.':'Ein kleiner Rückblick auf eure Pläne, gemeinsamen Serien und gut gefüllten Abende.';
  // people without a single show (a column still on "Default") are not part of the round
  const active=wrappedPlan.people.filter(p=>stats.perPerson.some(([n,count])=>n===p&&count));
  const names=pair=>pair.split(' + ');
  const seasonName=tab.parts?String(new Date(tab.start).getFullYear()):season;
  const colorOf=p=>/^#[0-9a-f]{6}$/i.test(personColor.get(p)||'')?personColor.get(p):'';
  const coverOf=(media,key,size='big')=>wrappedCover(media.get(key)?.[size]);
  // all shows one after another, as if someone had watched the whole plan
  const episodesOf=(media,k)=>Math.min(media.get(k)?.episodes||12,26);
  const daysInARow=media=>stats.keys.reduce((n,k)=>n+episodesOf(media,k)*(media.get(k)?.duration||24),0)/1440;
  const oneDigit=n=>n.toLocaleString('de-DE',{maximumFractionDigits:1});
  const topShow=stats.popular&&stats.popular.count>1?stats.popular:null;
  function planCards(media){
  const covers=shows=>shows.map(s=>coverOf(media,s.key,'cover')).filter(Boolean).slice(0,3);
  const cards=[{
    kicker:season+' · '+name+(shared?' · euer gemeinsamer Plan':''),
    title:person?(shared?'Zwei Menschen. Ein Guckplan.':'Das war dein Anime-Programm.'):'Da kam einiges zusammen.',scene:'kino',
    wall:stats.audience.map(s=>coverOf(media,s.key,'cover')).filter(Boolean).slice(0,20),
    html:'<div class="big">'+stats.shows+'</div><p>Serien standen auf '+yours+' Plan. '+(shared?'Eure gemeinsame Auswahl zählt dabei einmal, schließlich teilt ihr euch den Plan.':person?'Von den gemeinsamen Runden bis zu deinen eigenen kleinen Entdeckungen.':'Manche für die große Runde, andere nur für ein paar von euch.')+'</p>'+wrappedMetrics([[wrappedHours(stats.minutes)+' h','geplant pro Woche'],person?[activeDays,'Tage mit Anime im Plan']:[WrappedStats.peopleCount(active),'Menschen · MaRyo zählt zwei'],['≈ '+oneDigit(daysInARow(media)),'Tage, alles am Stück']]),
    note:'Aus dem Guckplan, nicht aus gemessener Watchtime. Pro Slot sind 30 Minuten angesetzt; parallele Serien zählen zeitlich einmal. „Am Stück“: Folgen mal Länge laut AniList, sonst 12 Folgen mit 24 Minuten.'
  }];
  if(tab.parts){
    // Jahres-Wrapped: shows per season, and the ones that stayed for more than one
    const mineRecords=wrappedRecords.filter(r=>selected.includes(r.person));
    const perSeason=tab.parts.map(t=>tabSeason(t)).reverse().map(n=>[n,new Set(mineRecords.filter(r=>r.season===n).map(r=>r.key)).size]);
    const seasonsOf=new Map();for(const r of mineRecords)seasonsOf.set(r.key,new Set([...(seasonsOf.get(r.key)||[]),r.season]));
    const stayed=[...seasonsOf.values()].filter(x=>x.size>1).length,most=Math.max(1,...perSeason.map(([,c])=>c));
    cards.push({kicker:season+' · Season für Season',title:stayed?(stayed===1?'Eine Serie blieb über mehrere Seasons.':stayed+' Serien blieben über mehrere Seasons.'):'Jede Season ein neues Programm.',scene:'jahreszeiten',
      html:wrappedMeter(perSeason.map(([n,c])=>[n,c+' Serien',c/most])),note:'Aus den Guckplänen der Seasons dieses Jahres. Eine Serie, die in mehreren Guckplänen steht, zählt im Jahr einmal.'});
  }
  const max=Math.max(1,...stats.days.map(d=>d[1]));
  if(stats.shows)cards.push({kicker:person?(shared?'Eure Woche':'Deine Woche'):'Eure Woche',title:'Am '+biggestDay+' war am meisten geplant.',scene:'kalender',
    html:'<p>'+(tab.parts?'Im Schnitt ':'')+oneDigit(stats.busiest[1])+' Slots, also ungefähr '+wrappedHours(stats.busiest[1]*30)+' Stunden Anime. '+(stats.busiest[1]>=5?'Da konnte man es sich ruhig etwas länger gemütlich machen.':'Ein guter Anlass, es sich zusammen gemütlich zu machen.')+'</p><div class="bars">'+stats.days.map(([d,n])=>'<div class="bar-item'+(d===stats.busiest[0]?' top':'')+'"><b>'+oneDigit(n)+'</b><div class="bar-fill" data-css="--height:'+Math.round(n/max*170)+'px"></div>'+d+'</div>').join('')+'</div>',
    note:(tab.parts?'Geplante Slots pro Woche, Durchschnitt der Seasons.':'Geplante Slots pro Woche.')+' Das sagt nichts darüber aus, wie viele Folgen tatsächlich geschaut wurden.'});
  const genres=WrappedStats.genres(stats.keys,media).slice(0,5);
  if(genres.length>2)cards.push({kicker:person?(shared?'Euer Geschmack':'Dein Geschmack'):'Euer Geschmack',title:genres[0][0]+' ging immer.',scene:'regal',
    html:'<p>'+genres[0][2]+' % der Serien auf '+yours+' Plan hatten dieses Genre. Dicht dahinter: '+wrappedSafe(genres[1][0])+' und '+wrappedSafe(genres[2][0])+'.</p>'+wrappedMeter(genres.map(([g,n])=>[g,n+' Serien',n/genres[0][1]])),
    note:'Genres laut AniList für die Serien im Plan. Eine Serie kann mehrere Genres haben.'});
  if(topShow&&!person){
    // the countdown: place 5 first, the most popular show last
    const five=stats.audience.filter(s=>s.count>1).slice(0,5);
    cards.push({kicker:'Hier kamen viele zusammen',title:'Welche Serie hatten die meisten auf dem Plan?',scene:'konzert',party:true,
      html:'<ol class="rank countdown">'+five.map((s,i)=>'<li><small>'+(i+1)+'</small>'+wrappedSecret((coverOf(media,s.key,'cover')?'<img src="'+coverOf(media,s.key,'cover')+'" alt="">':'')+wrappedSafe(s.title),five.length-i)+'<b>'+s.count+' Pläne</b></li>').join('')+'</ol>',bets:wrappedCountdownBets(five,stats.audience),
      note:'Gezählt werden Plan-Einträge. MaRyo ist ein Eintrag für zwei Menschen; Vielleicht und bedingte Zusagen sind eingeschlossen. Bei Gleichstand nach Alphabet.'});
  }
  if(!person)cards.push(...wrappedLieCard(season,stats.audience.map(s=>s.title)));
  if(topShow&&person)cards.push({kicker:shared?'Eure größte Runde':'Deine größte Runde',title:topShow.title,scene:'konzert',cover:coverOf(media,topShow.key),
    html:'<div class="big">'+topShow.count+'</div><p>Plan-Einträge hatten diese Serie dabei. Eine von '+(shared?'euren':'deinen')+' Serien mit besonders viel Gesellschaft.</p>',note:'Gezählt werden Plan-Einträge. MaRyo ist ein Eintrag für zwei Menschen; Vielleicht und bedingte Zusagen sind eingeschlossen.'});
  if(stats.partner&&person)cards.push({kicker:shared?'Oft an eurer Seite':'Oft an deiner Seite',title:stats.partner[0],scene:'sakura',
    html:'<p>'+stats.partner[1]+' gemeinsame Serien im Plan. Da gab es einige Gelegenheiten für ein „Schauen wir die zusammen?“</p>'+wrappedMeter(stats.ranking.slice(0,5).map(([p,n])=>[{person:p},n+' gemeinsam',n/stats.partner[1],colorOf(p)])),note:'Verglichen werden Serien in den Plänen, keine Anwesenheitslisten. MaRyo ist hier ein gemeinsamer Plan für zwei Menschen.'});
  if(stats.partner&&!person){
    cards.push({kicker:'Besonders viel gemeinsam',title:'Zwei Pläne, eine Wellenlänge. Wer ist es?',scene:'sakura',party:true,
      html:'<div class="big">'+stats.partner[1]+'</div><p>gemeinsame Serien im Plan. Gute Voraussetzungen für gemeinsame Anime-Abende.</p><div class="duo">'+names(stats.partner[0]).map(wrappedPerson).map((p,i)=>wrappedSecret(p,i+1)).join('<i>+</i>')+'</div>',bets:wrappedPairBets(stats.partner,wrappedRecords,active),note:'Verglichen werden Serien in den Plänen, keine Anwesenheitslisten. MaRyo ist hier ein gemeinsamer Plan für zwei Menschen.'});
    const grid=WrappedStats.overlap(wrappedRecords,active);
    let far=null;grid.forEach((row,i)=>row.forEach((c,j)=>{if(j>i&&(!far||c.share<far.share))far={share:c.share,both:c.both,pair:[active[i],active[j]]};}));
    if(active.length>2)cards.push({kicker:'Wer passt zu wem?',title:'Die Karte eurer Geschmäcker.',scene:'sterne',
      html:'<div class="matrix-scroll"><table class="matrix"><tr><td></td>'+active.map(p=>'<th scope="col">'+wrappedSafe(p)+'</th>').join('')+'</tr>'+grid.map((row,i)=>'<tr><th scope="row">'+wrappedSafe(active[i])+'</th>'+row.map((c,j)=>i===j?'<td class="self"></td>':'<td data-css="--v:'+Math.max(.06,Math.min(1,c.share/60)).toFixed(2)+'" title="'+wrappedSafe(active[i]+' + '+active[j]+': '+c.both+' gemeinsame Serien')+'">'+c.share+'</td>').join('')+'</tr>').join('')+'</table></div><p>Am weitesten auseinander: '+wrappedSafe(far.pair.join(' und '))+' mit '+(far.both>1?far.both+' gemeinsamen Serien':(far.both?'einer':'keiner')+' gemeinsamen Serie')+'. Gegensätze ziehen sich an.</p>',
      note:'Überschneidung zweier Pläne in Prozent: gemeinsame Serien geteilt durch alle Serien der beiden.'});
  }
  if(!person&&stats.parallel)cards.push({kicker:'Alle haben etwas gefunden',title:'Zusammen da. Unterschiedliche Serien.',scene:'fenster',fan:covers(stats.audience.slice(5)),html:'<div class="big">'+stats.parallel+'</div><p>Slots mit parallelen Serien. So war für verschiedene Geschmäcker Platz, ohne dass der Abend für alle länger werden musste.</p>',note:'Parallelität laut Guckplan. Ein Slot ohne Uhrzeit wird nur mit expliziter Slotnummer zusammengelegt.'});
  if(stats.exclusive.length)cards.push({kicker:person?(shared?'Nur auf eurem Plan':'Nur auf deinem Plan'):'Die kleinen Eigenprogramme',title:person?'Ein bisschen was nur für '+(shared?'euch.':'dich.'):'Nicht alles muss die ganze Runde schauen.',scene:'schatz',fan:covers(stats.exclusive),
    html:'<div class="big">'+stats.exclusive.length+'</div><p>'+(stats.exclusive.length===1?'Serie stand':'Serien standen')+' auf genau einem Gruppenplan. '+(person?'Auch schön, etwas ganz Eigenes dabei zu haben.':'Für persönliche Vorlieben war also ebenfalls Platz.')+'</p>'+wrappedRank(stats.exclusive.slice(0,3).map(s=>[s.title,person?'nur '+(shared?'ihr':'du'):{person:wrappedRecords.find(r=>r.key===s.key).person}])),note:shared?'Diese Auswahl gehört eurem gemeinsamen MaRyo-Plan, das sind keine Einzelpicks nur einer Person.':'Verglichen wird nur diese Gruppe, nicht die allgemeine Beliebtheit der Serien.'});
  // the least known show on AniList that at least two (for a person: they themselves) had in the plan
  const hidden=stats.audience.filter(s=>(person||s.count>1)&&media.get(s.key)?.popularity).sort((a,b)=>media.get(a.key).popularity-media.get(b.key).popularity)[0];
  if(hidden)cards.push({kicker:person?(shared?'Euer Geheimtipp':'Dein Geheimtipp'):'Euer Geheimtipp',title:hidden.title,scene:'schatz',cover:coverOf(media,hidden.key),
    html:'<div class="big">'+media.get(hidden.key).popularity.toLocaleString('de-DE')+'</div><p>Menschen auf ganz AniList haben diese Serie in ihrer Liste. Bei euch stand sie auf '+(hidden.count===1?'einem Plan.':hidden.count+' Plänen.')+'</p>',note:'Die Serie aus dem Plan mit den wenigsten AniList-Einträgen'+(person?'.':', die mindestens zwei von euch hatten.')});
  cards.push(...wrappedBreathCard(stats.audience.map(s=>s.title),person,shared));
  cards.push(...wrappedTimeCard(daysInARow(media)*1440,stats.keys.reduce((n,k)=>n+episodesOf(media,k),0),person,shared));
  if(stats.night)cards.push({kicker:stats.night.minutes>=1320?'Für die späte Runde':'Der letzte geplante Start',title:stats.night.minutes>=1320?'Eine ging noch.':'So klang der Abend aus.',scene:'nacht',html:'<div class="big">'+stats.night.time.split(':').map(v=>v.padStart(2,'0')).join(':')+'</div><p>'+wrappedSafe(stats.night.title)+' war '+(stats.night.minutes>=1320?'für die späte Runde':'als spätester Start')+' eingetragen ('+wrappedSafe(stats.night.day+(tab.parts?', '+stats.night.season:''))+'). '+(stats.night.minutes>=1320?'Wer noch wach war, hatte also noch etwas vor.':'Ein schöner Punkt, um den Abend ausklingen zu lassen.')+'</p>',note:'Späteste Startzeit im Plan. Serien ohne Uhrzeit zählen hier nicht; eine tatsächliche Schlafenszeit wird nicht erfasst.'});
  if(person){const total=WrappedStats.plan(wrappedRecords,wrappedPlan.people).shows;cards.push({kicker:shared?'Eure eigene Mischung':'Deine eigene Mischung',title:shared?'Ein Plan nach eurem Geschmack.':'Ein Plan nach deinem Geschmack.',scene:'zug',html:wrappedMetrics([[stats.shows,shared?'Serien auf eurem Plan':'Serien auf deinem Plan'],[total,'Serien in der ganzen Gruppe'],[stats.partners,'andere Pläne mit Überschneidungen']])+'<p>'+ (shared?'Euer gemeinsamer Plan':'Deine Auswahl')+' muss keine Rangliste gewinnen. Hauptsache, es ist etwas dabei, auf das '+you+(plural?' Lust habt.':' Lust hast.')+'</p>',note:'Es geht um die Auswahl im Plan, nicht darum, wer mehr geschafft hat.'});}
  else {const full=stats.perPerson.filter(([,count])=>count);if(full.length)cards.push({kicker:'Für jeden etwas dabei',title:'Viele Pläne. Nicht alle gleich voll.',scene:'zug',html:wrappedMeter(full.map(([n,count])=>[{person:n},count+' Serien',count/full[0][1],colorOf(n)])),note:'Serien pro Plan-Eintrag, MaRyo ist ein gemeinsamer Plan für zwei Menschen. Keine persönliche Leistungsrangliste und keine tatsächlich gesehenen Folgen.'});}
  return cards;
  }
  // one title per person; in the group view the names stay hidden until someone has guessed
  function titleCards(media){
    const given=WrappedStats.titles(wrappedRecords,active,wrappedVotes,media);
    if(given.length<2)return [];
    const note='Jeder Titel wird einmal vergeben, an die Person, die im Vergleich zur Gruppe am meisten heraussticht. Alles aus dem Guckplan, mit einem Augenzwinkern.';
    if(!person)return [{kicker:'Die Verleihung',title:'Jeder bekommt einen Titel. Wer ist wer?',scene:'urkunde',party:true,
      html:'<ol class="rank titles">'+given.map((g,i)=>'<li><span><strong>'+wrappedSafe(g.title)+'</strong> <small>'+wrappedSafe(g.reason)+'</small></span><b>'+wrappedSecret(wrappedPerson(g.person),i+1)+'</b></li>').join('')+'</ol>',
      // the last name is no guess any more
      bets:given.slice(0,-1).map((g,i)=>({from:i+1,to:i+1,q:'Wer hat den Titel „'+g.title+'“? '+g.reason+'.',options:given.slice(i).map(x=>x.person).sort((a,b)=>a.localeCompare(b,'de')),right:g.person})),note:note+' Eine Urkunde gibt es auf der eigenen Titelkarte: oben unter „Für wen?“ den Namen wählen.'}];
    const mine=given.find(g=>g.person===person);
    return mine?[{kicker:shared?'Euer Titel':'Dein Titel',title:mine.title,scene:'urkunde',html:'<p class="lead">'+wrappedSafe(mine.reason)+'.</p><p>Damit '+(shared?'stecht ihr':'stichst du')+' in der Gruppe am meisten heraus. Den Titel gibt es nur einmal.</p><button type="button" class="pill certificate" data-certificate>Urkunde speichern</button>',note,award:{...mine,season}}]:[];
  }
  function finaleCard(media){
    const genre=WrappedStats.genres(stats.keys,media)[0];
    const row=(label,text,value)=>'<li><span><small>'+label+'</small> '+wrappedSafe(text)+'</span><b>'+wrappedSafe(value)+'</b></li>';
    return {kicker:season+' · zum Schluss',title:person?(shared?'Das war eure gemeinsame Season.':'Das war deine Season.'):'Das war '+seasonName+'.',scene:'fuji',finale:true,
      html:'<ol class="rank recap">'+row('Auf dem Plan',stats.shows+' Serien','≈ '+oneDigit(daysInARow(media))+' Tage')+(topShow?row(person?(shared?'Eure größte Runde':'Deine größte Runde'):'Eure Nummer 1',topShow.title,topShow.count+' Pläne'):'')+(stats.partner?row(person?(shared?'Oft an eurer Seite':'Oft an deiner Seite'):'Eine Wellenlänge',stats.partner[0],stats.partner[1]+' gemeinsam'):'')+(genre?row('Lieblingsgenre',genre[0],genre[2]+' %'):'')+'</ol><p>'+(person?'Ob gemeinsame Serien oder die eigene Auswahl: Schön, dass '+(shared?'ihr':'du')+' dabei '+(shared?'seid.':'bist.'):WrappedStats.peopleCount(active)+' verschiedene Geschmäcker müssen nicht denselben Anime mögen, um einen schönen gemeinsamen Abend zu haben.')+'</p>',
      note:allowLists?'Der Plan ist eine Momentaufnahme der Season.':'Für '+season+' bleibt es beim Guckplan, persönliche AniList- und MAL-Listen kommen erst ab Winter 2027 dazu. Der Plan ist eine Momentaufnahme der Season.'};
  }
  const months=tab.parts?12:3;
  const seasonStart=tab.start || new Date().getTime(), endDate=new Date(seasonStart);endDate.setMonth(endDate.getMonth()+months);
  let cards=planCards(new Map());
  wrappedDraw(cards);
  $('status').textContent='Plan geladen · Cover und '+(allowLists?'Listen-Statistiken':'Genres')+' werden gelesen…';
  const media=await wrappedMedia(tab,wrappedRecords,fresh).catch(()=>new Map());
  if(generation!==wrappedGeneration)return;
  cards=planCards(media);
  // the evening's end: Börse and Awards, the titles, something to eat, and the look back
  const finish=async()=>{
    const more=await wrappedGroupCards(season,person,shared,(tab.parts||[tab]).map(tabSeason).reverse()).catch(()=>[]);
    const covers=new Map(wrappedRecords.map(r=>[WrappedStats.key(r.title),wrappedCover(media.get(r.key)?.big)]));
    cards.push(...more.map(c=>({...c,cover:c.champions?.length===1?covers.get(WrappedStats.key(c.champions[0]))||'':''})));
    cards.push(...titleCards(media),...wrappedCastCard(season,active,stats.shows,person));
  };
  if(!allowLists){
    wrappedDraw(cards);
    await finish();
    if(generation!==wrappedGeneration)return;
    cards.push(...wrappedFoodCards(season,name,person,wrappedPlan.people));
    cards.push(...wrappedOracleCard(season,active,person));
    cards.push(finaleCard(media));
    wrappedReady=true;
    wrappedDraw(cards);
    $('status').textContent=wrappedTabNote||wrappedPlanNote?'Gespeicherter Guckplan · Neu laden versucht es erneut.':season+' · aus eurem Guckplan.';
    $('status').textContent+=wrappedMediaNote;
    $('sources').textContent=(wrappedTabNote+' '+wrappedPlanNote+' Dieser Rückblick basiert auf dem aktuellen Guckplan, einschließlich Vielleicht und bedingter Zusagen. MaRyo zählt als zwei Menschen mit einem gemeinsamen Plan. Cover, Genres und Folgenzahlen von AniList. Keine persönlichen Listen, keine Watch-Historie, keine temporären Wochenverschiebungen.').trim();
    return;
  }
  let profiles=[...new Map(selected.flatMap(p=>Array.isArray(wrappedProfiles[p])?wrappedProfiles[p]:[]).filter(p=>p?.name).map(p=>[wrappedAccountKey(p),p])).values()];
  // Explicitly synced AniList/MAL accounts represent one list, not two people.
  let sync={};try{sync=JSON.parse(localStorage.getItem('listSyncPairs')||'{}');}catch{}
  const present=new Set(profiles.map(wrappedAccountKey));
  profiles=profiles.filter(profile=>{
    if(profile.provider!=='mal')return true;
    const id=wrappedAccountKey(profile);
    return !Object.entries(sync).some(([source,pair])=>pair?.enabled &&
      ((source.toLowerCase()===id && String(pair.target).toLowerCase().startsWith('anilist:') && present.has(String(pair.target).toLowerCase())) ||
      (String(pair.target).toLowerCase()===id && source.toLowerCase().startsWith('anilist:') && present.has(source.toLowerCase()))));
  });
  const covered=selected.filter(p=>(wrappedProfiles[p]||[]).length).length;
  const results=[],failures=[];let undated=0;
  // Keep public APIs happy: one list at a time, each at most once per group.
  for(const profile of profiles) {
    if(generation!==wrappedGeneration)return;
    try {const data=await wrappedList(profile,fresh);results.push({profile,...data});} catch {failures.push(profile.name);}
  }
  if(generation!==wrappedGeneration)return;
  if(results.length) {
    const entries=results.flatMap(r=>r.entries.map(e=>({...e,media:{...e.media,id:wrappedAccountKey(r.profile)+':'+e.media.id}})));
    const summary=WrappedStats.list(entries,seasonStart,endDate.getTime());
    const coverage=person?`${results.map(r=>r.profile.name).join(', ')}`:`${covered} von ${selected.length} Plan-Personen zugeordnet · ${results.length} Konten lesbar`;
    cards.push({kicker:`Listen-Rückblick · ${coverage}`,title:summary.completed?(plural?'Diese Geschichten habt ihr abgeschlossen.':'Diese Geschichten hast du abgeschlossen.'):'Ein paar Geschichten laufen noch.',scene:'fuji',html:`<div class="big">${summary.completed}</div><p>Serien mit Abschlussdatum in ${wrappedSafe(season)}.</p>${wrappedMetrics([[summary.current,'aktuell Watching / Rewatching'],[summary.episodes,'Folgen dieser abgeschlossenen Serien'],['≈ '+wrappedHours(summary.minutes)+' h','Laufzeit der abgeschlossenen Serien']])}`,note:'Abschlussdatum aus der Liste. Laufzeit ≠ in dieser Season verbrachte Zeit; Folgen können früher gesehen worden sein. Fehlende Laufzeit: 24 Min. geschätzt.'});
    if(summary.rated)cards.push({kicker:'Die Kritikerloge',title:summary.mean>=80?'Da waren viele schöne Treffer dabei.':summary.mean>=60?'Eine Season mit Licht und Schatten.':'Nicht jede Serie konnte überzeugen.',scene:'zeitung',html:'<div class="big">'+(summary.mean/10).toLocaleString('de-DE',{maximumFractionDigits:1})+'</div><p>von 10 Punkten im Schnitt. Basierend auf '+summary.rated+' bewerteten Abschlüssen in dieser Season.</p>',note:'Nur zugeordnete Listen mit vollständigem Abschlussdatum. Unbewertete Serien zählen nicht als 0.'});
    if(summary.finishDay){const [date,count]=summary.finishDay;const [y,m,d]=date.split('-').map(Number);cards.push({kicker:'Tag der Endings',title:'An diesem Tag gingen Geschichten zu Ende.',scene:'kalender',html:'<div class="big">'+count+'</div><p>Listen-Abschlüsse am '+new Date(y,m-1,d).toLocaleDateString('de-DE')+'. Vielleicht war da auch ein Lieblings-Ending dabei.</p>',note:'Der Tag mit den meisten eingetragenen Abschlüssen, keine Messung eines Binges. Gruppenwerte zählen Abschlüsse pro verknüpfter Person.'});}
    if(!person&&summary.debate)cards.push({kicker:'Geschmacksgericht',title:summary.debate.title,scene:'ring',html:'<div class="big">'+(summary.debate.gap/10).toLocaleString('de-DE')+'</div><p>Punkte Unterschied zwischen der höchsten und niedrigsten Bewertung. Da hattet ihr offenbar unterschiedliche Eindrücke.</p>',note:'Größte Bewertungsdifferenz bei derselben in dieser Season abgeschlossenen Serie. Nur die zugeordneten Konten mit Wertung zählen.'});
    if(summary.genre)cards.push({kicker:plural?'Euer häufigstes Genre':'Dein häufigstes Genre',title:summary.genre[0],scene:'regal',html:`<div class="big">${summary.genre[1]}</div><p>abgeschlossene Serien mit diesem Genre. Das hat diese Season einen guten Teil der Auswahl ausgemacht.</p>`,note:'Aus Serien mit Abschlussdatum in der gewählten Season. Serien können mehrere Genres haben; fehlende Metadaten zählen nicht.'});
    if(summary.favourites.length)cards.push({kicker:'Die Favoritenliste',title:plural?'Die kamen bei euch besonders gut an.':'Die kamen bei dir besonders gut an.',scene:'gala',html:wrappedRank(summary.favourites.map(f=>[f.title,(f.score/10).toLocaleString('de-DE')+'/10'])),note:'Bewertungen der in dieser Season abgeschlossenen Serien. AniList/MAL auf 10 Punkte umgerechnet; gleich bewertete Serien sind gleichauf.'});
    // Watch time this season, and the comparison with the season before (same lists, the three months before)
    if(summary.watchEpisodes)cards.push({kicker:'Watch-Time',title:plural?'So viel Zeit steckt in eurer Season.':'So viel Zeit steckt in deiner Season.',scene:'weltall',
      html:`<div class="big">≈ ${wrappedHours(summary.watchMinutes)} Std.</div><p>${summary.watchEpisodes} Folgen aus ${summary.watchShows} Serien.</p>${summary.watchMinutes>=1440?wrappedMetrics([[new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(summary.watchMinutes/1440),'Tage am Stück']]):''}`,
      note:'Abgeschlossene Serien dieser Season mit allen Folgen, dazu der Fortschritt bei laufenden, pausierten und abgebrochenen Serien aus dieser Season. Ältere Serien ohne Abschluss zählen nicht; fehlende Folgenlängen als 24 Min. Bei MAL nur Abschlüsse.'});
    const before=new Date(seasonStart);before.setMonth(before.getMonth()-months);
    const prev=WrappedStats.list(entries,before.getTime(),seasonStart);
    if(prev.completed||prev.watchEpisodes){
      const prevName=tab.parts?'Jahr '+before.getFullYear():['Winter','Frühling','Sommer','Herbst'][Math.floor(before.getMonth()/3)]+' '+before.getFullYear();
      const delta=(now,then,fmt=n=>String(n))=>now===then?'gleich':(now>then?'+':'−')+fmt(Math.abs(now-then));
      const hours=n=>new Intl.NumberFormat('de-DE',{maximumFractionDigits:0}).format(n/60);
      const more=summary.watchMinutes-prev.watchMinutes, change=prev.watchMinutes?more/prev.watchMinutes:1;
      const metrics=[[`${hours(summary.watchMinutes)} Std. (${delta(summary.watchMinutes,prev.watchMinutes,n=>hours(n)+' Std.')})`,'Watch-Time'],
        [`${summary.completed} (${delta(summary.completed,prev.completed)})`,'Abschlüsse']];
      if(summary.rated&&prev.rated)metrics.push([`${(summary.mean/10).toLocaleString('de-DE',{maximumFractionDigits:1})} (${delta(Math.round(summary.mean),Math.round(prev.mean),n=>(n/10).toLocaleString('de-DE',{maximumFractionDigits:1}))})`,'Punkte im Schnitt']);
      const genre=summary.genre&&prev.genre&&summary.genre[0]!==prev.genre[0]?`<p>Häufigstes Genre: ${wrappedSafe(summary.genre[0])} statt ${wrappedSafe(prev.genre[0])}.</p>`:'';
      cards.push({kicker:'Im Vergleich zu '+prevName,title:change>0.1?'Mehr Anime als letzte Season.':change<-0.1?'Etwas ruhiger als letzte Season.':'Ungefähr wie letzte Season.',scene:'jahreszeiten',
        html:wrappedMetrics(metrics)+genre,note:`Dieselben Listen, gezählt für ${prevName} wie für diese Season.`});
    }
    undated=summary.undated;
  } else cards.push({kicker:'Noch mehr Wrapped?',title:'Dein Plan kennt nur die halbe Story.',scene:'himmel',html:'<p>Ordne unter <button class="inline-action" data-open-profiles>Profile</button> einer Person ihre AniList- oder MAL-Konten zu. Dann kommen Abschlüsse, Favoriten und Genres dazu.</p>',note:'Persönliche Plan-Statistiken funktionieren auch ohne Konto. Gruppen-Listenstatistiken sind nur so vollständig wie die zugeordneten Konten.'});
  await finish();
  if(generation!==wrappedGeneration)return;
  cards.push(...wrappedFoodCards(season,name,person,wrappedPlan.people));
  cards.push(...wrappedOracleCard(season,active,person));
  cards.push(finaleCard(media));
  wrappedReady=true;
  wrappedDraw(cards);
  $('status').textContent=failures.length?`Teilweise Daten: ${failures.join(' · ')}`:(wrappedTabNote||wrappedPlanNote?'Gespeicherte Daten · Neu laden versucht es erneut.':'Dein Wrapped ist bereit.');
  $('status').textContent+=wrappedMediaNote;
  const stale=results.filter(r=>r.stale);
  $('sources').textContent=`${wrappedTabNote} ${wrappedPlanNote} Guckplan-Snapshot: ${new Date().toLocaleDateString('de-DE')}. Season: ${season}. Plan-Daten sind keine Watch-Historie; temporäre Wochenverschiebungen sind nicht eingerechnet. ${person?'Persönliche Serienauswahl.':'Konten zählen einmal; ausdrücklich gekoppelte AniList/MAL-Listen werden nicht doppelt gezählt.'} ${undated?undated+' undatierte Abschlüsse aus der gesamten Liste wurden nicht dieser Season zugeordnet. ':''}${stale.length?'Gespeicherte Listen statt Live-Daten: '+stale.map(r=>r.profile.name+' ('+new Date(r.time).toLocaleDateString('de-DE')+')').join(', '):''}`;
}
async function wrappedLoad(fresh = false) {
  const loadGeneration=++wrappedLoadGeneration; ++wrappedGeneration;wrappedReady=false;
  const previous=$('person').value;
  $('status').className='wrap-note';$('status').textContent='Guckplan wird geladen…';$('refresh').disabled=true;
  try {
    const tab=wrappedTab($('season').value);
    // a year: every season's Guckplan, people and records together (each record knows its season)
    const parts=tab.parts||[tab];
    const plans=await Promise.all(parts.map(wrappedReadPlan)); if(loadGeneration!==wrappedLoadGeneration)return;
    wrappedPlan=plans.length===1?plans[0]:{people:[...new Set(plans.flatMap(p=>p.people))],shows:plans.flatMap(p=>p.shows),colors:Object.assign({},...plans.map(p=>p.colors||{})),catalog:[]};
    rememberColors(plans);
    wrappedRecords=[];wrappedVotes={};
    plans.forEach((plan,i)=>{const seasonName=tabSeason(parts[i]);
    for(const show of plan.shows)if(!show.hidden)for(const person of plan.people){
      const v=show.votes[person]||'',mine=wrappedVotes[person]||={maybe:0,alone:0,belly:0};
      if(/^vielleicht$/i.test(v))mine.maybe++;else if(/^allein$/i.test(v))mine.alone++;else if(/^wenn belly/i.test(v))mine.belly++;
    }
    for(const person of plan.people)for(const [show,slot] of picks(plan,person))wrappedRecords.push({season:seasonName,person,key:WrappedStats.key(show.romaji||show.english),title:wrappedTitle(show),names:[show.romaji,show.english].filter(Boolean),day:WrappedStats.days?.find(d=>norm(d).slice(0,2)===norm(slot.tag).slice(0,2))||slot.tag,time:parseTime(slot.time)?.join(':')||'',slot:slot.slot});});
    $('person').replaceChildren(new Option('Die ganze Gruppe',''),...wrappedPlan.people.map(p=>new Option(p,p)));
    if(wrappedPlan.people.includes(previous))$('person').value=previous;
    $('profilePerson').replaceChildren(...wrappedPlan.people.map(p=>new Option(p,p)));
    await wrappedRender(fresh);
  }catch(error){if(loadGeneration!==wrappedLoadGeneration)return;$('status').className='status-box';$('status').textContent='Wrapped konnte nicht geladen werden: '+error.message;$('stories').hidden=$('actions').hidden=true;}
  finally{if(loadGeneration===wrappedLoadGeneration)$('refresh').disabled=false;}
}
function wrappedFillProfiles() {
  const linked=wrappedProfiles[$('profilePerson').value]||[];
  $('profileNames').value=linked.filter(p=>p.provider!=='mal').map(p=>p.name).join(', ');
  const accounts=wrappedAccounts.filter(a=>a.provider==='mal');
  $('malChoices').replaceChildren(...accounts.map(a=>{
    const label=document.createElement('label');label.className='mal-choice';
    const input=document.createElement('input');input.type='checkbox';input.value=a.name;input.checked=linked.some(p=>p.provider==='mal'&&p.name===a.name);
    const linked = AccountLinks.get('mal', a.name);
    label.append(input,document.createTextNode('MyAnimeList · '+a.name+(linked ? ' ↔ AniList · '+linked.name : '')));return label;
  }));
  $('profileMessage').textContent='';
}
function wrappedOpenProfiles() {
  if(!wrappedPlan)return;
  if($('person').value)$('profilePerson').value=$('person').value;
  wrappedFillProfiles();$('profiles').showModal();
}
$('profilePerson').onchange=wrappedFillProfiles;
$('profileButton').onclick=wrappedOpenProfiles;
$('stories').onclick=e=>{
  if(e.target.closest('[data-open-profiles]'))return wrappedOpenProfiles();
  if(e.target.closest('[data-certificate]'))return void wrappedCertificate(wrappedCards[wrappedIndex].award);
  if(!e.target.closest('a,button')&&!String(getSelection()||''))wrappedNext();
};
// "Vollbild" for watching it together; phones without it (iPhone) don't get the button
$('fullscreen').hidden=!document.fullscreenEnabled;
$('fullscreen').onclick=()=>(document.fullscreenElement?document.exitFullscreen():$('stage').requestFullscreen()).catch(()=>{});
document.addEventListener('fullscreenchange',()=>{$('stage').style.setProperty('--zoom',Math.min(1.7,Math.max(1,innerWidth/1420)).toFixed(2));$('fullscreen').textContent=document.fullscreenElement?'Vollbild beenden':'Vollbild';});
$('saveProfiles').onclick=()=>{
  const names=$('profileNames').value.split(',').map(n=>n.trim()).filter(Boolean);
  if(names.some(n=>!/^[-\w]{1,50}$/.test(n))){$('profileMessage').textContent='Bitte gültige AniList-Namen eingeben.';return;}
  const linked=names.map(name=>({provider:'anilist',name}));
  for(const input of $('malChoices').querySelectorAll('input:checked'))linked.push({provider:'mal',name:input.value});
  wrappedProfiles[$('profilePerson').value]=[...new Map(linked.map(p=>[wrappedAccountKey(p),p])).values()];
  try{localStorage.setItem('wrappedProfiles',JSON.stringify(wrappedProfiles));}catch{$('profileMessage').textContent='Browser-Speicher nicht verfügbar.';return;}
  $('profiles').close();wrappedRender();
};
$('season').onchange=()=>{
  // a link's ?season= follows, or a reload would go back to the season of the link
  const url=new URL(location.href);
  if(url.searchParams.has('season')){url.searchParams.set('season',$('season').selectedOptions[0].textContent);history.replaceState(history.state,'',url);}
  wrappedLoad();
};
$('person').onchange=()=>wrappedRender();
$('refresh').onclick=async()=>{if($('refresh').disabled)return;await wrappedInitialize(true);};
$('previous').onclick=()=>wrappedShow(wrappedIndex-1);
$('next').onclick=wrappedNext;
document.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,select,textarea,dialog')||$('profiles').open)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.key==='ArrowLeft'?wrappedShow(wrappedIndex-1):wrappedNext();}
});
// Local image generation contains no account tokens, usernames beyond those on the shown card,
// or remote images. Nothing is sent or posted anywhere.
$('download').onclick=()=>{
  const card=$('stories').children[wrappedIndex],data=wrappedCards[wrappedIndex];if(!card||!data)return;
  const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350;
  const ctx=canvas.getContext('2d');
  // the scene, toned down behind the text
  const look=getComputedStyle(card),scene=card.querySelector('.scene');
  ctx.filter='blur(2px)';if(scene.complete&&scene.naturalWidth)ctx.drawImage(scene,1120-2480,-5,2480,1395);ctx.filter='none';
  ctx.globalAlpha=.7;ctx.fillStyle=look.getPropertyValue('--card');ctx.fillRect(0,0,1080,1350);ctx.globalAlpha=1;ctx.fillStyle=look.color;
  const draw=(value,x,y,width,size,bold=false,maxLines=4)=>{
    ctx.font=(bold?'700':'400')+' '+size+'px sans-serif';
    const lines=[];let line='';
    for(const word of String(value).split(/\s+/)){
      if(ctx.measureText(line+' '+word).width>width&&line){lines.push(line);line=word;}else line+=(line?' ':'')+word;
    }
    if(line)lines.push(line);
    const shown=lines.slice(0,maxLines);
    if(lines.length>maxLines)shown[maxLines-1]=shown[maxLines-1].replace(/\s+\S*$/,'')+'…';
    shown.forEach((line,i)=>ctx.fillText(line,x,y+i*size*1.25));
    return y+shown.length*size*1.25;
  };
  draw('ANIME WRAPPED',80,90,920,25,true,1);
  draw(data.kicker,80,140,920,22,false,2);
  let y=draw(data.title,80,240,920,62,true,4)+40;
  const number=card.querySelector('.big');
  if(number){y+=135;ctx.fillStyle=look.getPropertyValue('--pop');draw(number.dataset.count||number.textContent,75,y,940,170,true,1);ctx.fillStyle=look.color;y+=75;}
  for(const p of card.querySelectorAll('p:not(.kicker):not(.caption)'))y=draw(p.textContent,80,y,920,32,false,4)+28;
  const metrics=[...card.querySelectorAll('.metric')];
  if(metrics.length){
    const top=Math.max(800,y+30);
    metrics.forEach((metric,i)=>{
      const x=80+i*315;ctx.globalAlpha=.25;ctx.fillRect(x,top-25,275,2);ctx.globalAlpha=1;
      draw(metric.querySelector('b').dataset.count||metric.querySelector('b').textContent,x,top+50,275,50,true,1);
      draw(metric.querySelector('span').textContent,x,top+95,275,23,false,3);
    });
  }
  const bars=[...card.querySelectorAll('.bar-item')];
  if(bars.length){
    const values=bars.map(b=>Number(b.querySelector('b').textContent.replace(',','.')));const max=Math.max(1,...values);
    bars.forEach((bar,i)=>{const x=80+i*133,h=values[i]/max*230;ctx.globalAlpha=.7;ctx.fillRect(x,940-h,100,h||3);ctx.globalAlpha=1;draw(bars[i].querySelector('b').textContent,x,910-h,100,25,true,1);draw(bar.childNodes[bar.childNodes.length-1].textContent,x,985,110,25,false,1);});
  }
  const duo=[...card.querySelectorAll('.duo .wrap-person')].map(p=>p.textContent);
  if(duo.length)y=draw(duo.join(' + '),80,y+40,920,54,true,2)+20;
  const grid=[...card.querySelectorAll('.matrix tr')].slice(1);
  if(grid.length){
    const size=Math.min(74,(1110-y)/(grid.length+1));
    grid.forEach((row,i)=>{
      const cells=[...row.querySelectorAll('td')];
      draw(row.querySelector('th').textContent,80,y+(i+1)*size+size*.6,190,24,true,1);
      draw(row.querySelector('th').textContent.slice(0,4),280+i*size,y+size*.6,size,20,true,1);
      cells.forEach((cell,j)=>{ctx.globalAlpha=Number(cell.style.getPropertyValue('--v'))||.05;ctx.fillRect(280+j*size,y+(i+1)*size,size-5,size-5);ctx.globalAlpha=1;});
    });
  }
  const rows=[...card.querySelectorAll('.rank li')],room=Math.min(115,Math.max(62,(1110-Math.max(y,430))/(rows.length||1)));
  for(const row of rows){
    y=Math.max(y,430);if(y>1110)break;
    ctx.globalAlpha=.25;ctx.fillRect(80,y-25,920,2);ctx.globalAlpha=1;
    const label=row.querySelector('span'),lead=label.firstElementChild?.matches('strong,small')?label.firstElementChild.textContent:'';
    draw(lead?lead+': '+label.textContent.slice(lead.length).trim():label.textContent,80,y+18,680,room<90?25:29,false,room<90?1:2);
    draw(row.querySelector('b').textContent,780,y+18,220,28,true,1);y+=room;
  }
  draw(data.note||'',80,1160,920,20,false,4);
  draw('Simulcast-Plan · '+$('season').selectedOptions[0].textContent,80,1290,920,22,false,1);
  canvas.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='anime-wrapped.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},'image/png');
};
async function wrappedCertificate(award){
  try{
    await (await import('./certificate.mjs')).saveCertificate(award);
  }catch{$('status').textContent='Die Urkunde konnte nicht erstellt werden. Bitte nochmal versuchen.';}
}
async function wrappedInitialize(fresh = false){
  const selectedTab=$('season').value;
  $('refresh').disabled=true;
  try{
    await wrappedReadProfiles();
    wrappedTabs=await wrappedReadTabs();
    const years=new Map();for(const t of wrappedTabs){const y=new Date(t.start).getFullYear();years.set(y,[...(years.get(y)||[]),t]);}
    wrappedYears=[...years].sort((a,b)=>b[0]-a[0]).map(([y,parts])=>({gid:'year:'+y,name:'Jahr '+y,start:new Date(y,0,1).getTime(),parts:parts.sort((a,b)=>b.start-a.start)}));
    const group=(label,list)=>{const g=document.createElement('optgroup');g.label=label;g.append(...list.map(t=>new Option(tabSeason(t),t.gid)));return g;};
    $('season').replaceChildren(group('Season',wrappedTabs),group('Ganzes Jahr',wrappedYears));
    const season = new URLSearchParams(location.search).get('season');
    const linked = [...wrappedTabs,...wrappedYears].find(tab=>tabSeason(tab)===season);
    $('season').value=wrappedTab(selectedTab)?selectedTab:(linked || tabFor(wrappedTabs,new Date())).gid;
    if(!selectedTab)pickSeason($('season'));
    await wrappedLoad(fresh);
    if(isSeasonFinalWeek())markSeasonDone('wrapped'); // the Plan's banner has done its job
  }catch(error){$('status').className='status-box';$('status').textContent='Wrapped konnte nicht geladen werden: '+error.message;}
  finally{$('refresh').disabled=false;}
}
// #tippen: only the guessing, on a phone; nothing of the Wrapped is loaded there, so nothing gives an answer away
addEventListener('hashchange',e=>{if([e.oldURL,e.newURL].some(u=>u.endsWith('#tippen')))location.reload();});
$('bets').onclick=()=>{if(wrappedBet)wrappedBetSwitch(false);else $('betStart').showModal();};
// answers someone looked at before are hidden again, or nobody could guess them
$('betLead').onclick=()=>{wrappedPlace.open={};wrappedBetSwitch(true);};
if(location.hash==='#tippen'){
  document.body.classList.add('betting');
  $('betPlayer').hidden=false;
  import('./wrapped-bets.mjs').then(m=>m.startPlayer());
}else{
  if(/^#karte-\d+$/.test(location.hash))wrappedGoal={index:+location.hash.slice(7)-1};
  wrappedInitialize();
  try{if(sessionStorage.getItem('wrappedBet'))wrappedBetSwitch(true);}catch{}
}
