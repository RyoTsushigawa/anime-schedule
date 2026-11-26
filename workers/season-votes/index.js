import {solverOwner,solveWordle} from './wordle-solver.mjs';
import {gameTaler} from '../../game-rewards.mjs';
// Cloudflare Worker for Season Preview voting.
// No browser-supplied member mapping, sheet range or anime row is trusted.
const OPTIONS = ['Ja','Nein','Vielleicht','Demons','Allein','Wenn Belly dabei ist','Okinawa 3','Default'];
const SEASON_TAB = /^(Winter|Frühling|Sommer|Herbst) (20\d{2})$/i;
const DEFAULT_ORIGIN='https://ryotsushigawa.github.io';
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}});
const str=v=>typeof v==='string'?v.trim():'';
const fail=(status,error)=>{throw Object.assign(new Error(error),{status});};
function originHeaders(origin,env){
 const allowed=env.SITE_ORIGIN||DEFAULT_ORIGIN;
 if(origin!==allowed)return null;
 return {'Access-Control-Allow-Origin':allowed,'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':'X-Group-Code, X-AniList-Token, X-MAL-Token, X-Person-Pin, X-Owner-Key, Content-Type','Vary':'Origin'};
}
// Shared access code is a group-level permission, NOT verified individual identity.
// Never expose GROUP_ACCESS_CODE or Google service-account credentials to the static site.
async function authorized(request,env){
 const expected=str(env.GROUP_ACCESS_CODE);
 // No code set: voting is open (the owner's choice for a small friend group). Writes stay limited to the
 // season lists' existing name columns and valid choices.
 if(!expected)return true;
 if(expected.length<16)fail(503,'Gruppenzugang wurde noch nicht eingerichtet.');
 const supplied=str(request.headers.get('X-Group-Code'));
 if(supplied.length<16||supplied.length>256)fail(401,'Gruppencode fehlt oder ist ungültig.');
 const bytes=new TextEncoder();
 const [a,b]=await Promise.all([expected,supplied].map(s=>crypto.subtle.digest('SHA-256',bytes.encode(s))));
 const left=new Uint8Array(a),right=new Uint8Array(b);
 let diff=0;
 for(let i=0;i<left.length;i++)diff|=left[i]^right[i];
 if(diff!==0)fail(401,'Gruppencode fehlt oder ist ungültig.');
 return true;
}
function base64url(data){
 const bytes=data instanceof Uint8Array?data:new TextEncoder().encode(data);
 let binary='';for(const b of bytes)binary+=String.fromCharCode(b);
 return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function pemToBytes(pem){
 // the key itself comes from the Worker's secret store (env); this only strips the PEM header and footer lines
 const raw=pem.replace(/-----(BEGIN|END) [A-Z ]+-----|\s/g,'');
 const binary=atob(raw);
 return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
async function googleToken(env){
 // The sheet owner's own Google login (client ID/secret + refresh token with the Sheets permission, made once
 // with tools/youtube-login.mjs --sheets). Google blocks service-account key files by default, so this is the usual way.
 if(env.GOOGLE_REFRESH_TOKEN){
  if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET)fail(503,'Google Sheets-Zugang noch nicht konfiguriert.');
  const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',
   headers:{'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({grant_type:'refresh_token',refresh_token:env.GOOGLE_REFRESH_TOKEN,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET})});
  if(!response.ok)fail(503,'Google-Zugang konnte nicht bestätigt werden.');
  return (await response.json()).access_token;
 }
 // or a service account (key file), if the organisation allows one
 if(!env.GOOGLE_SERVICE_ACCOUNT_EMAIL||!env.GOOGLE_PRIVATE_KEY)fail(503,'Google Sheets-Zugang noch nicht konfiguriert.');
 const now=Math.floor(Date.now()/1000);
 const header=base64url(JSON.stringify({alg:'RS256',typ:'JWT'}));
 const payload=base64url(JSON.stringify({iss:env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  scope:'https://www.googleapis.com/auth/spreadsheets',aud:'https://oauth2.googleapis.com/token',
  iat:now,exp:now+1800}));
 const unsigned=header+'.'+payload;
 const key=await crypto.subtle.importKey('pkcs8',pemToBytes(env.GOOGLE_PRIVATE_KEY.replace(/\\n/g,'\n')),
  {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
 const sig=new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(unsigned)));
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',
  headers:{'Content-Type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:unsigned+'.'+base64url(sig)})});
 if(!response.ok)fail(503,'Google-Zugang konnte nicht bestätigt werden.');
 const data=await response.json();return data.access_token;
}
async function google(path,token,options={}){
 const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+path,{
  ...options,headers:{Authorization:'Bearer '+token,...options.headers}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)fail(response.status===403?503:502,'Google Sheets konnte die Anfrage nicht ausführen.');
 return data;
}
const columnName=index=>{
 let letters='';for(let n=index;n>0;n=Math.floor((n-1)/26))letters=String.fromCharCode(65+(n-1)%26)+letters;return letters;
};
// Resolve one explicitly identified current-season watch-plan cell. No catalog,
 // historical tab, guessed title, or arbitrary range may be written by this operation.
export function dropTarget(tabs,body,person,now){
 const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date(now));
 const year=day.slice(0,4),quarter=Math.floor((Number(day.slice(5,7))-1)/3);
 const season=['winter','(?:frühling|fruehling|frühjahr|spring)','(?:sommer|summer)','(?:herbst|fall)'][quarter];
 const pattern=new RegExp('^Guckplan\\s+'+season+'\\s+'+year+'
 const gid=str(body.gid),title=str(body.title),person=str(body.person),choice=str(body.choice);
 if(!/^\d{1,12}$/.test(gid)||!title||title.length>250||!person||person.length>100||
    !OPTIONS.includes(choice)||!['string','undefined'].includes(typeof body.expected))
  fail(400,'Ungültige Abstimmung.');
 if(title.toLowerCase()==='amount')fail(403,'Die Summenzeile ist keine Anime-Abstimmung.');
 if(choice==='Okinawa 3'&&!['quecks','rei','terra'].includes(person.toLowerCase()))
  fail(403,'Okinawa 3 ist nur für Quecks, Rei und Terra erlaubt.');
 const {token,tab,quoted,rows,headerRow,animeCol,personCol}=await voteSheet(env,gid,person);
 const matching=[];
 for(let i=headerRow+1;i<rows.length;i++){
  if(str(rows[i]?.[animeCol])===title)matching.push(i);
 }
 if(matching.length!==1)fail(409,'Anime-Titel wurde nicht eindeutig in dieser Season gefunden.');
 const index=matching[0],current=str(rows[index]?.[personCol]).replace(/,$/,'')||'Default';
 if(body.expected!==undefined&&(str(body.expected).replace(/,$/,'')||'Default')!==current)
  fail(409,'Die Stimme wurde inzwischen im Google Sheet geändert. Bitte aktualisieren.');
 const cell=quoted+'!'+columnName(personCol+1)+(index+1);
 const endpoint=encodeURIComponent(env.SHEET_ID)+'/values/'+encodeURIComponent(cell);
 const written=await google(endpoint+'?valueInputOption=RAW',token,{
  method:'PUT',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({range:cell,majorDimension:'ROWS',values:[[choice]]})
 });
 if(written.updatedCells!==1)
  fail(502,'Google Sheets hat die Stimme nicht bestätigt. Bitte aktualisieren.');
 const confirmed=await google(endpoint,token);
 if(str(confirmed.values?.[0]?.[0])!==choice)
  fail(409,'Die gespeicherte Stimme stimmt nicht mit der Tabelle überein. Bitte aktualisieren.');
 // Börse-Taler for every filled-in show of this person not paid yet (earlier votes too); a vote is saved even when paying fails
 rows[index][personCol]=choice;
 const reward=()=>earnVotes(env,gid,tab.title,votedTitles(rows,headerRow,animeCol,personCol),person);
 const earned=await (env.walletBatch ? env.walletBatch(reward) : reward()).catch(()=>0);
 return {ok:true,person,choice,...(earned&&{earned})};
}
// the shows this person has a vote for (not "Default", not the sum row)
const votedTitles=(rows,headerRow,animeCol,personCol)=>rows.slice(headerRow+1).filter(r=>{const t=str(r?.[animeCol]),v=str(r?.[personCol]).replace(/,$/,'');return t&&t.toLowerCase()!=='amount'&&v&&v!=='Default';}).map(r=>str(r[animeCol]));
async function voteSheet(env,gid,person){
 if(!env.SHEET_ID)fail(503,'Google Sheet ist noch nicht konfiguriert.');
 const token=await googleToken(env);
 const metadata=await google(encodeURIComponent(env.SHEET_ID)+'?fields=sheets(properties(sheetId,title))',token);
 const tab=metadata.sheets?.find(s=>String(s.properties?.sheetId)===gid)?.properties;
 if(!tab||!SEASON_TAB.test(tab.title))fail(403,'Abstimmungen sind nur in eigenständigen Season-Listen erlaubt.');
 const quoted="'"+tab.title.replace(/'/g,"''")+"'";
 const range=quoted+'!A1:AZ2000';
 const content=await google(encodeURIComponent(env.SHEET_ID)+'/values/'+encodeURIComponent(range),token);
 const rows=content.values||[];
 const headerRow=rows.findIndex(row=>row.some(v=>str(v)==='Anime Titel'));
 if(headerRow<0)fail(409,'Spaltenüberschriften fehlen.');
 const header=rows[headerRow],animeCol=header.findIndex(v=>str(v)==='Anime Titel');
 const timeCol=header.findIndex(v=>str(v)==='Uhrzeit');
 const personCol=header.findIndex((v,i)=>i>timeCol&&str(v)===person);
 if(timeCol<0||personCol<0)fail(409,'Die Person ist nicht als Abstimmungsspalte eingetragen.');
 return {token,tab,quoted,rows,headerRow,animeCol,personCol};
}
// opening the Season Preview: pay for votes cast before (each show once)
async function voteEarn(body,env){
 const gid=str(body.gid),person=str(body.person);
 if(!/^\d{1,12}$/.test(gid)||!AWARD_NAME.test(person))fail(400,'Ungültige Anfrage.');
 const {tab,rows,headerRow,animeCol,personCol}=await voteSheet(env,gid,person);
 return {ok:true,earned:await earnVotes(env,gid,tab.title,votedTitles(rows,headerRow,animeCol,personCol),person)};
}
// Who is acting: a person with an AniList or MAL account in
// "Wer ist wer" (wrapped-profiles.json on the site) proves it with their provider login; the helper
// verifies the MAL session with /me or checks the AniList account). A person without one uses a PIN, set the
// first time; only a salted SHA-256 is kept ("pin:<person>"), and 5 wrong tries lock it for 15 minutes. The owner
// can reset a PIN with the site's GitHub key (X-Owner-Key, checked against GitHub). MaRyo's two accounts are
// two people.
const ACCOUNT_PERSON={ryotsushigawa:'Ryo',milkyway95:'Marvin'};
const SHARED_COLUMN={MaRyo:['Marvin','Ryo']};
let profilesCache=null;
async function accountPeople(env){
 const url=(env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'wrapped-profiles.json';
 if(!profilesCache||profilesCache.url!==url||Date.now()-profilesCache.at>300000){
  const res=await fetch(url+'?'+Date.now());
  if(!res.ok)fail(503,'"Wer ist wer" ist gerade nicht erreichbar.');
  const map=new Map();
  for(const [person,accounts] of Object.entries(await res.json()))for(const a of accounts||[])
   if(['anilist','mal'].includes(a?.provider)&&typeof a.name==='string'){const key=a.provider+':'+a.name.toLowerCase();map.set(key,ACCOUNT_PERSON[a.name.toLowerCase()]||(SHARED_COLUMN[person]?null:person));}
  profilesCache={url,at:Date.now(),map};
 }
 return profilesCache.map;
}
const pinHash=async (salt,pin)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt+':'+pin)))].map(b=>b.toString(16).padStart(2,'0')).join('');
// Who an AniList login belongs to. A confirmed login is remembered for 12 hours (only a hash of it is kept, never
// the login), so a short AniList outage doesn't block trading or voting. Only AniList's own "invalid token" answer
// means the login has expired; when AniList is slow or down that is said instead (after one more try).
// AniList blocks requests from Cloudflare (403), so asking AniList "who is this login?" doesn't work from here.
// AniList logins are JWTs that carry the user ID ("sub") and the expiry ("exp"): the ID is looked up in
// anilist-ids.json (written daily by tools/anilist-ids.mjs on GitHub). The signature can't be checked here (AniList
// doesn't publish its key), which the owner accepted for the group. A login without an ID still tries AniList.
let idsCache=null;
async function aniListIds(env){
 const url=(env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'anilist-ids.json';
 if(!idsCache||idsCache.url!==url||Date.now()-idsCache.at>300000){
  const res=await fetch(url+'?'+Date.now());
  idsCache={url,at:Date.now(),ids:res.ok?((await res.json().catch(()=>({})))?.ids||{}):{}};
 }
 return idsCache.ids;
}
function loginClaims(token){
 const part=token.split('.')[1];
 if(token.split('.').length!==3||!part)return null;
 try{
  const json=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')));
  return /^\d{1,12}$/.test(String(json?.sub))?{id:String(json.sub),exp:Number(json.exp)||0}:null;
 }catch{return null;}
}
async function aniListViewer(env,token){
 const claims=loginClaims(token);
 if(claims){
  if(claims.exp&&claims.exp*1000<Date.now())fail(401,'Die AniList-Anmeldung ist abgelaufen: auf der Hauptseite neu verbinden.');
  const name=(await aniListIds(env))[claims.id];
  if(!name)fail(403,'Dieses AniList-Konto steht nicht in „Wer ist wer“ (neue Konten kommen beim nächsten täglichen Abgleich dazu).');
  return name;
 }
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('anilist-login:'+token)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 const store=env.AWARDS,key='login:'+hash;
 const known=store&&await store.get(key).catch(()=>null);
 if(known)return known;
 let res=null;
 for(let attempt=0;attempt<2;attempt++){
  if(attempt)await new Promise(r=>setTimeout(r,1500));
  try{res=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'anime-season-preview-votes (Cloudflare Worker)',Authorization:'Bearer '+token},body:JSON.stringify({query:'{ Viewer { name } }'})});}
  catch{res=null;continue;}
  if(res.ok||res.status===400||res.status===401)break;
 }
 const body=res?await res.json().catch(()=>({})):{};
 const name=res?.ok?body?.data?.Viewer?.name:null;
 const invalid=res&&(res.status===400||res.status===401||(res.ok&&!name)||(body?.errors||[]).some(e=>/invalid token|unauthorized/i.test(e?.message||'')));
 if(!name){
  if(invalid)fail(401,'Die AniList-Anmeldung ist abgelaufen: auf der Hauptseite neu verbinden.');
  // the code (e.g. AniList 403, 429, 500 or "kein Netz") says where it's stuck
  fail(503,'AniList antwortet gerade nicht ('+(res?'AniList '+res.status:'kein Netz')+'), deshalb kann die Anmeldung nicht geprüft werden. Bitte gleich nochmal versuchen.');
 }
 if(store)await store.put(key,name,{expirationTtl:43200}).catch(()=>{});
 return name;
}
// Verify MAL's opaque session against the same authenticated /me endpoint used by the main page.
// Never trust a local username or a client-supplied person as proof.
async function malViewer(token){
 let res;
 try{
  res=await fetch('https://anime-schedule-mal.shigeruhagano.workers.dev/me',{
   headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)
  });
 }catch{fail(503,'MyAnimeList-Anmeldung kann gerade nicht geprüft werden.');}
 if(res.status===401)fail(401,'MyAnimeList-Anmeldung abgelaufen: bitte neu verbinden.');
 if(!res.ok)fail(503,'MyAnimeList-Anmeldung kann gerade nicht geprüft werden.');
 const profile=await res.json().catch(()=>({}));
 if(!profile?.name||typeof profile.name!=='string')fail(503,'MyAnimeList hat keine Kontoidentität geliefert.');
 return profile.name;
}
async function verifiedPerson(request,env,claimed){
 const person=str(claimed);
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 const token=str(request.headers.get('X-AniList-Token'));
 const malToken=str(request.headers.get('X-MAL-Token'));
 const people=await accountPeople(env);
 const hasAccount=[...people.values()].includes(person);
 if(token||malToken){
  if(token&&malToken)fail(400,'Nur eine Kontoanmeldung pro Anfrage.');
  const provider=malToken?'mal':'anilist';
  const selected=malToken||token;
  if(selected.length>4000)fail(400,'Ungültige Anmeldung.');
  const name=provider==='mal'?await malViewer(selected):await aniListViewer(env,selected);
  const who=people.get(provider+':'+name.toLowerCase());
  if(!who)fail(403,'Das '+(provider==='mal'?'MyAnimeList':'AniList')+'-Konto '+name+' steht nicht in „Wer ist wer“.');
  if(who!==person)fail(403,'Mit dem Konto '+name+' kannst du nur als '+who+' handeln.');
  return person;
 }
 if(hasAccount)fail(403,person+' verbindet ein hinterlegtes AniList- oder MyAnimeList-Konto auf der Hauptseite.');
 const pin=str(request.headers.get('X-Person-Pin'));
 if(!/^\S{4,32}$/.test(pin))fail(401,'PIN nötig (4 bis 32 Zeichen).');
 const store=awardsStore(env),key='pin:'+person;
 const saved=JSON.parse(await store.get(key)||'null');
 if(!saved){
  const salt=crypto.randomUUID();
  await store.put(key,JSON.stringify({salt,hash:await pinHash(salt,pin),at:new Date().toISOString()}));
  return person;
 }
 if(saved.lockedUntil&&Date.parse(saved.lockedUntil)>Date.now())fail(429,'Zu viele falsche PINs: in 15 Minuten nochmal.');
 if(await pinHash(saved.salt,pin)!==saved.hash){
  const fails=(saved.fails||0)+1;
  await store.put(key,JSON.stringify({...saved,fails:fails>=5?0:fails,...(fails>=5&&{lockedUntil:new Date(Date.now()+900000).toISOString()})}));
  fail(403,'Falsche PIN.');
 }
 if(saved.fails||saved.lockedUntil)await store.put(key,JSON.stringify({salt:saved.salt,hash:saved.hash,at:saved.at}));
 return person;
}
// the owner (the site's GitHub key, checked with GitHub) resets a forgotten PIN
async function pinReset(request,body,env){
 const key=str(request.headers.get('X-Owner-Key'));
 if(!key)fail(401,'Nur mit dem GitHub-Schlüssel der Seite.');
 const res=await fetch('https://api.github.com/repos/RyoTsushigawa/anime-schedule',{headers:{Authorization:'Bearer '+key,Accept:'application/vnd.github+json','User-Agent':'anime-season-preview-votes'}});
 if(!res.ok||!(await res.json().catch(()=>({})))?.permissions?.push)fail(403,'Dieser Schlüssel darf die Seite nicht ändern.');
 const person=str(body.person);
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 await awardsStore(env).delete?.('pin:'+person);
 return {ok:true,person};
}
// who needs what: AniList (with the account) or a PIN (and whether one is set)
async function identityInfo(url,env){
 const people=await accountPeople(env),person=str(url.searchParams.get('person'));
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 const accounts=[...people].filter(([,p])=>p===person).map(([a])=>a);
 return {person,anilist:accounts.filter(a=>a.startsWith('anilist:')).map(a=>a.slice(8)),mal:accounts.filter(a=>a.startsWith('mal:')).map(a=>a.slice(4)),pinSet:!accounts.length&&!!(await awardsStore(env).get('pin:'+person))};
}
// Seasonal Anime Awards (awards.html): one secret ballot per person and season in KV (binding AWARDS),
// "ballot:<season>:<person>" = { person, picks: { category: [12 points, 10 points, 8 points] }, at } (a pick from
// before the points system is one title: it counts as 12 points). Before "Auflösen" only the names of who voted
// are given out; "meta:<season>" = { revealed: true, revealedAt } then shows everything and closes voting.
// "ceddl:<season>" = [{ id, name, anime, by, at }]: the Ceddl of the Year candidates, collected over the season.
const AWARD_CATEGORIES=['best','new','sequel','surprise','finale','action','comedy','romance','drama','fantasy','sliceoflife',
 'protagonist','supporting','villain','couple','animation','soundtrack','design','fight','opening','ending','ceddl'];
const AWARD_PLACES=3;
const AWARD_SEASON=/^(Winter|Frühling|Sommer|Herbst) 20\d{2}$/;
const AWARD_NAME=/^[\p{L}\p{N} ._'-]{1,40}$/u;
function awardSeason(value){
 const season=str(value);
 if(!AWARD_SEASON.test(season))fail(400,'Ungültige Season.');
 return season;
}
function awardsStore(env){
 if(!env.AWARDS)fail(503,'Die Awards-Abstimmung ist noch nicht eingerichtet.');
 return env.AWARDS;
}
async function awardsState(env,season){
 const store=awardsStore(env);
 const meta=JSON.parse(await store.get('meta:'+season)||'{}');
 const ballots=[];
 let cursor;
 do{
  const page=await store.list({prefix:'ballot:'+season+':',cursor});
  for(const key of page.keys){
   const value=await store.get(key.name);
   try{const ballot=JSON.parse(value||'null');if(ballot?.person&&ballot.picks)ballots.push(ballot);}catch{}
  }
  cursor=page.list_complete?undefined:page.cursor;
 }while(cursor);
 ballots.sort((a,b)=>a.person.localeCompare(b.person,'de'));
 return {meta,ballots};
}
async function awardsGet(url,env){
 const season=awardSeason(url.searchParams.get('season'));
 const {meta,ballots}=await awardsState(env,season);
 const revealed=meta.revealed===true;
 // U54: voting closes by itself when the next season starts; the reveal stays a button
 const closesAt=stockWindow(season).to;
 return {season,revealed,...(revealed&&{revealedAt:meta.revealedAt}),voters:ballots.map(b=>b.person),closesAt,closed:Date.now()>=Date.parse(closesAt),
  ...(revealed&&{ballots:ballots.map(b=>({person:b.person,picks:b.picks,...(b.skipped?.length&&{skipped:b.skipped})}))})};
}
const awardTitle=v=>{const t=str(v);if(t.length>200||/[<>]/.test(t))fail(400,'Ungültiger Anime-Titel.');return t;};
async function awardsBallot(body,env,request){
 const season=awardSeason(body.season),person=await verifiedPerson(request,env,body.person);
 const picks={};
 if(!body.picks||typeof body.picks!=='object'||Array.isArray(body.picks))fail(400,'Ungültiger Stimmzettel.');
 for(const [category,value] of Object.entries(body.picks)){
  if(!AWARD_CATEGORIES.includes(category))fail(400,'Unbekannte Kategorie.');
  // 12, 10 and 8 points: up to three different picks in order (an empty place stays empty)
  const list=(Array.isArray(value)?value:[value]).map(awardTitle);
  if(list.length>AWARD_PLACES)fail(400,'Höchstens drei Plätze pro Kategorie.');
  const set=list.filter(Boolean);
  if(new Set(set).size!==set.length)fail(400,'Ein Anime kann pro Kategorie nur einmal Punkte bekommen.');
  if(set.length)picks[category]=list.slice(0,list.findLastIndex(Boolean)+1);
 }
 // U59: categories this voter skips on purpose (not the same as not answered yet)
 const skipped=[...new Set(Array.isArray(body.skipped)?body.skipped.map(str):[])];
 if(skipped.some(c=>!AWARD_CATEGORIES.includes(c)))fail(400,'Unbekannte Kategorie.');
 if(skipped.some(c=>picks[c]))fail(400,'Eine ausgelassene Kategorie hat keine Plätze.');
 if(!Object.keys(picks).length&&!skipped.length)fail(400,'Mindestens eine Kategorie wählen.');
 if(Date.now()>=Date.parse(stockWindow(season).to))fail(409,'Die Abstimmung für diese Season ist geschlossen: die nächste Season hat angefangen.');
 const store=awardsStore(env);
 const meta=JSON.parse(await store.get('meta:'+season)||'{}');
 if(meta.revealed)fail(409,'Die Awards dieser Season sind schon aufgelöst.');
 await store.put('ballot:'+season+':'+person,JSON.stringify({person,picks,...(skipped.length&&{skipped}),at:new Date().toISOString()}));
 return {ok:true,season,person};
}
// Ceddl of the Year: the group collects candidates over the season; the ballot's Ceddl category offers only these
async function ceddlList(env,season){return JSON.parse(await awardsStore(env).get('ceddl:'+season)||'[]');}
async function ceddlChange(body,env,remove){
 const season=awardSeason(body.season);
 const meta=JSON.parse(await awardsStore(env).get('meta:'+season)||'{}');
 if(meta.revealed)fail(409,'Die Awards dieser Season sind schon aufgelöst.');
 let list=await ceddlList(env,season);
 if(remove){
  const id=str(body.id);
  if(!list.some(c=>c.id===id))fail(404,'Kandidat nicht gefunden.');
  list=list.filter(c=>c.id!==id);
 }else{
  const name=awardTitle(body.name),anime=awardTitle(body.anime),by=str(body.by);
  if(!name||name.length>80)fail(400,'Name der Figur angeben.');
  if(anime.length>120)fail(400,'Anime-Titel zu lang.');
  if(by&&!AWARD_NAME.test(by))fail(400,'Ungültiger Name.');
  const key=(name+'|'+anime).toLowerCase();
  if(list.some(c=>(c.name+'|'+c.anime).toLowerCase()===key))return {ok:true,duplicate:true,candidates:list};
  if(list.length>=60)fail(429,'Schon 60 Kandidaten.');
  list.push({id:crypto.randomUUID().slice(0,8),name,anime,...(by&&{by}),at:new Date().toISOString()});
 }
 await awardsStore(env).put('ceddl:'+season,JSON.stringify(list));
 return {ok:true,candidates:list};
}
// the winner per category: most points (12/10/8), ties by more 12s, then 10s, as on the Awards page
function awardWinners(ballots){
 const won=new Map();
 for(const id of AWARD_CATEGORIES){
  const score=new Map();
  for(const b of ballots)(Array.isArray(b.picks?.[id])?b.picks[id]:b.picks?.[id]?[b.picks[id]]:[]).forEach((t,i)=>{if(!t||i>2)return;const x=score.get(t)||{p:0,c:[0,0,0]};x.p+=[12,10,8][i];x.c[i]++;score.set(t,x);});
  const best=[...score].sort((a,b)=>b[1].p-a[1].p||b[1].c[0]-a[1].c[0]||b[1].c[1]-a[1].c[1]||a[0].localeCompare(b[0],'de'))[0];
  if(best)won.set(id,best[0]);
 }
 return won;
}
// At "Auflösen": +10 Taler on that season's Börse account for every category whose winner got your 12 points
const AWARD_BONUS=10;
function creditWallet(account, payout) {
 const payouts=[...(account.payouts||[])];
 const today=payout.kind==='vote' && payouts.findLast(entry=>entry.kind==='vote' && entry.day===payout.day);
 if(today) payouts[payouts.lastIndexOf(today)]={...today,amount:cents(today.amount+payout.amount),count:(today.count||1)+payout.count};
 else if(payout.amount) payouts.push(payout);
 return {...account,cash:cents((account.cash??STOCK_CASH)+payout.amount),payouts:payouts.slice(-60)};
}
async function awardsReveal(body,env){
 const season=awardSeason(body.season);
 const {meta,ballots}=await awardsState(env,season);
 if(meta.revealed)return {ok:true,season,revealed:true};
 if(!ballots.length)fail(409,'Noch hat niemand abgestimmt.');
 await awardsStore(env).put('meta:'+season,JSON.stringify({revealed:true,revealedAt:new Date().toISOString()}));
 const won=awardWinners(ballots),day=berlinDay(Date.now()),bonus={};
 for(const b of ballots){
  const hits=[...won].filter(([id,title])=>(Array.isArray(b.picks?.[id])?b.picks[id][0]:b.picks?.[id])===title).length;
  if(!hits)continue;
  const key='stock:'+season+':'+b.person,store=awardsStore(env);
  const a=JSON.parse(await store.get(key)||'null')||newAccount(b.person),amount=hits*AWARD_BONUS;
  await store.put(key,JSON.stringify(creditWallet(a,{day,kind:'awards',hits,amount})));
  bonus[b.person]=amount;
 }
 return {ok:true,season,revealed:true,bonus};
}
// Daily game rewards and Season Preview votes go into the active Börse season.
// Each vote pays 1 Taler the first time a cell is filled (each show once per
// person, changing or resetting pays nothing), so a whole preview filled in one sitting pays in full, up to 100.
// "earnvote:<gid>:<column>" = shows already paid.
const EARN_VOTE=1,EARN_VOTE_CAP=100;
function earnSeason(now){
 const year=Number(berlinDay(now).slice(0,4)),open=[];
 for(const y of [year-1,year,year+1])for(const name of Object.keys(SEASON_MONTH)){const w=stockWindow(name+' '+y,now);if(w.open)open.push([Date.parse(w.from),name+' '+y]);}
 return open.sort((a,b)=>b[0]-a[0])[0]?.[1]||null;
}
// only the preview of the coming season (until four weeks into it): an old preview pays nothing
function earnsVotes(tabTitle,now){
 const m=String(tabTitle).match(/(Winter|Frühling|Sommer|Herbst) (20\d{2})/);
 return !!m&&now<berlinMonthStart(Number(m[2]),SEASON_MONTH[m[1]])+28*86400000;
}
async function earnVotes(env,gid,tabTitle,titles,column){
 const now=Number(env.TEST_NOW)||Date.now();
 const season=earnSeason(now);
 if(!env.AWARDS||!season||!earnsVotes(tabTitle,now))return 0;
 const store=env.AWARDS,key='earnvote:'+gid+':'+column,paid=JSON.parse(await store.get(key)||'[]');
 const fresh=[...new Set(titles)].filter(t=>!paid.includes(t)).slice(0,Math.max(0,EARN_VOTE_CAP-paid.length));
 if(!fresh.length)return 0;
 await store.put(key,JSON.stringify([...paid,...fresh]));
 // MaRyo's column: both of its people
 const people=(SHARED_COLUMN[column]||[column]).filter(person=>AWARD_NAME.test(person));
 const payout={day:berlinDay(now),kind:'vote',amount:fresh.length*EARN_VOTE,count:fresh.length};
 for(const person of people){
  const walletKey='stock:'+season+':'+person;
  const account=JSON.parse(await store.get(walletKey)||'null')||newAccount(person);
  await store.put(walletKey,JSON.stringify(creditWallet(account,payout)));
 }
 return payout.amount*people.length;
}
async function earnGame(kind,body,env,now,request){
 const day=berlinDay(now),earned=gameTaler(kind,body);
 if(body.day!==day)fail(409,'Taler gibt es nur für das Rätsel von heute.');
 if(earned===null)fail(400,'Ungültiges Ergebnis.');
 const person=await verifiedPerson(request,env,body.person);
 const season=earnSeason(now);
 if(!season)fail(409,'Gerade wird an der Börse keine Season gehandelt.');
 const store=awardsStore(env),walletKey='stock:'+season+':'+person;
 const quiz=kind==='quiz', game=kind==='wordle'?'wordle-'+body.level:kind;
 const claimKey=quiz?'quiz-last:'+person:'game-last:'+game+':'+person;
 const [stored,legacyClaim,lastClaim]=await Promise.all([
  store.get(walletKey),quiz?store.get('earnquiz:'+person+':'+day):null,store.get(claimKey)
 ]);
 const account=JSON.parse(stored||'null')||newAccount(person);
 const walletDay=quiz?account.lastQuizDay:account.lastGameDays?.[game];
 if(legacyClaim!==null||lastClaim===day||walletDay===day)fail(409,'Das heutige Ergebnis ist schon gutgeschrieben.');
 const next=creditWallet(account,{day,kind,amount:earned,...(kind==='wordle'?{level:body.level}:{score:body.score})});
 await store.put(walletKey,JSON.stringify(quiz?{...next,lastQuizDay:day}
  :{...next,lastGameDays:{...account.lastGameDays,[game]:day}}));
 await store.put(claimKey,day);
 return {ok:true,person,earned};
}
// Anime-Börse (boerse.html): play money for the season's real anime, traded the whole season at the day's close
// (boerse-prices.json on the site, written daily by tools/boerse-prices.mjs; rules as in boerse-core.mjs).
// Open from 8 to 24 German time. Everyone starts with 1000 Taler; a trade costs a 1-Taler fee; a sale's money arrives the next day (T+1);
// selling more than you hold is a short sale, up to 1000 Taler in shorts; a show whose price fell 7 % or more
// today is halted for the day (circuit breaker). "stock:<season>:<person>" = { person, cash, pending: [{ amount,
// on }], holdings: { title: shares }, trades: [...] }. Holdings stay private until the season is over; the
// ranking by value is open to all.
const STOCK_CASH=1000,STOCK_FEE=1,STOCK_SHORT=1000,STOCK_DAYS=14*86400000;
const SEASON_MONTH={Winter:0,'Frühling':3,Sommer:6,Herbst:9};
// midnight German time on the 1st of a month (summer time from April to October), as in boerse-core.mjs
const berlinMonthStart=(year,month)=>{const y=year+Math.floor(month/12),m=month%12;return Date.UTC(y,m,1)-(m>=3&&m<=9?7200000:3600000);};
function stockWindow(season,now=Date.now()){
 const [name,year]=season.split(' ');
 const start=berlinMonthStart(Number(year),SEASON_MONTH[name]);
 const from=start-STOCK_DAYS,to=berlinMonthStart(Number(year),SEASON_MONTH[name]+3);
 return {from:new Date(from).toISOString(),to:new Date(to).toISOString(),open:now>=from&&now<to,over:now>=to};
}
const berlinDay=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date(t));
// opening hours: 8:00 to 24:00 German time, every day
const berlinHour=t=>Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',hourCycle:'h23'}).format(new Date(t)));
const marketOpen=t=>{const h=berlinHour(t);return h>=8&&h<24;};
const dayAfter=d=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+1);return x.toISOString().slice(0,10);};
const cents=n=>Math.round(n*100)/100;
let pricesCache=null;
async function stockPrices(env,season){
 const url=(env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'boerse-prices.json';
 // (tests move the clock with TEST_NOW: a new time reads the file again)
 if(!pricesCache||pricesCache.url!==url||pricesCache.testNow!==env.TEST_NOW||Date.now()-pricesCache.at>120000){
  const res=await fetch(url+'?'+Date.now());
  if(!res.ok)fail(503,'Die Kurse sind gerade nicht erreichbar.');
  pricesCache={url,testNow:env.TEST_NOW,at:Date.now(),file:await res.json()};
 }
 return pricesCache.file.seasons?.[season]||{days:[],shows:{}};
}
const latest=s=>new Map(Object.entries(s.shows||{}).map(([t,x])=>[t,x.closes?.[x.closes.length-1]??100]));
function settled(a,today){
 const ready=(a.pending||[]).filter(p=>p.on<=today);
 return {...a,cash:cents((a.cash??STOCK_CASH)+ready.reduce((n,p)=>n+p.amount,0)),pending:(a.pending||[]).filter(p=>p.on>today)};
}
const accountValue=(a,prices)=>cents((a.cash??STOCK_CASH)+(a.pending||[]).reduce((n,p)=>n+p.amount,0)+Object.entries(a.holdings||{}).reduce((n,[t,c])=>n+c*(prices.get(t)??100),0));
async function stockAccounts(env,season){
 const store=awardsStore(env),list=[];let cursor;
 do{const page=await store.list({prefix:'stock:'+season+':',cursor});
  for(const key of page.keys){try{const p=JSON.parse(await store.get(key.name)||'null');if(p?.person)list.push(p);}catch{}}
  cursor=page.list_complete?undefined:page.cursor;}while(cursor);
 return list;
}
async function stocksGet(url,env,now,request){
 const season=awardSeason(url.searchParams.get('season')),window=stockWindow(season,now),today=berlinDay(now);
 const [stored,priced]=await Promise.all([stockAccounts(env,season),stockPrices(env,season)]);
 // limit orders reached by a new close are filled and Sunday dividends paid now, for everyone (so the ranking is right too)
 const accounts=await Promise.all(stored.map(async a=>{const r=catchUp(a,priced);
  if(r.changed)await awardsStore(env).put('stock:'+season+':'+a.person,JSON.stringify(r.account));return r.account;}));
 const prices=latest(priced),person=str(url.searchParams.get('person'));
 const ranking=accounts.map(a=>({person:a.person,value:accountValue(a,prices)})).sort((x,y)=>y.value-x.value||x.person.localeCompare(y.person,'de'));
 // your own account only with your AniList login or PIN
 const me=person?await verifiedPerson(request,env,person):null;
 const mine=me?accounts.find(a=>a.person===me)||newAccount(me):null;
 return {season,...window,today,market:marketOpen(now),cash:STOCK_CASH,fee:STOCK_FEE,shortLimit:STOCK_SHORT,ranking,
  account:mine?settled(mine,today):null,
  ...(window.over&&{portfolios:accounts.map(a=>({person:a.person,holdings:a.holdings||{},trades:a.trades||[]}))})};
}
// one trade on an account (settled for that day): buy from cash plus the fee, a sale's money the next day,
// shorts up to 1000 Taler; extra goes into the trade record (a filled limit order: { limit })
function applyTrade(account,{title,qty,price,day,prices,extra={}}){
 const a=settled(account,day);
 const holdings={...(a.holdings||{})},after=(holdings[title]||0)+qty;
 if(qty>0){
  const cost=cents(qty*price+STOCK_FEE);
  if(cost>a.cash+1e-9)fail(400,'Nicht genug verfügbare Taler (Verkäufe werden erst am nächsten Tag gutgeschrieben).');
  a.cash=cents(a.cash-cost);
 }else a.pending=[...a.pending,{amount:cents(-qty*price-STOCK_FEE),on:dayAfter(day)}];
 if(after)holdings[title]=after;else delete holdings[title];
 const shorts=Object.entries(holdings).reduce((n,[t,c])=>n+(c<0?-c*((t===title?price:prices.get(t))??100):0),0);
 if(shorts>STOCK_SHORT+1e-9)fail(400,'Leerverkäufe höchstens bis 1000 Taler.');
 return {...a,holdings,trades:[...(a.trades||[]),{day,title,qty,price,fee:STOCK_FEE,...extra}].slice(-200)};
}
const newAccount=person=>({person,cash:STOCK_CASH,pending:[],holdings:{},trades:[]});
// Limit orders: "buy when the close is at or below", "sell when at or above". Checked against every close from
// the day the order was placed on (a day's close is set after midnight); the first close that reaches the limit
// fills it at that close. Filled or failed orders go to orderLog (the last 20). Runs whenever the Börse is read.
const STOCK_ORDERS=10;
// Dividends (boerse-prices.json "dividends": [{ day: a Sunday, rates: { title: 0.005–0.02 } }]): paid once per
// account and Sunday on the shares held at that day's close (from the trades), at that close; a short pays it.
// The payouts are kept in "payouts" (the last 60), the paid Sundays in "paidDividends".
function payDividends(account,priced){
 const paid=new Set(account.paidDividends||[]),todo=(priced.dividends||[]).filter(d=>d?.day&&!paid.has(d.day));
 if(!todo.length)return {account,changed:false};
 let cash=account.cash??STOCK_CASH;const payouts=[...(account.payouts||[])];
 for(const d of todo){
  const held={};for(const t of account.trades||[])if(t.day<=d.day)held[t.title]=(held[t.title]||0)+t.qty;
  const i=(priced.days||[]).indexOf(d.day);
  for(const [title,rate] of Object.entries(d.rates||{})){
   const shares=held[title]||0,close=priced.shows?.[title]?.closes?.[i];
   if(!shares||!(close>0)||!(rate>0))continue;
   const amount=cents(shares*close*rate);
   if(!amount)continue;
   cash=cents(cash+amount);payouts.push({day:d.day,title,shares,amount,kind:'dividend'});
  }
  paid.add(d.day);
 }
 return {account:{...account,cash,payouts:payouts.slice(-60),paidDividends:[...paid].sort().slice(-30)},changed:true};
}
// everything due since the last visit: limit orders reached by a close, then the Sunday dividends
function catchUp(account,priced){
 const a=fillOrders(account,priced),b=payDividends(a.account,priced);
 return {account:b.account,changed:a.changed||b.changed};
}
function fillOrders(account,priced){
 if(!account.orders?.length)return {account,changed:false};
 const days=priced.days||[],prices=latest(priced);
 let a=account;const open=[],log=[...(account.orderLog||[])];
 for(const o of account.orders){
  const show=priced.shows?.[o.title];
  const i=show?days.findIndex((d,k)=>d>=o.placed&&show.closes?.[k]!=null&&(o.qty>0?show.closes[k]<=o.limit:show.closes[k]>=o.limit)):-1;
  if(i<0){open.push(o);continue;}
  const day=days[i],price=show.closes[i];
  try{a=applyTrade(a,{title:o.title,qty:o.qty,price,day,prices,extra:{limit:o.limit}});log.push({...o,status:'filled',day,price});}
  catch(e){log.push({...o,status:'failed',day,price,reason:e.message});}
 }
 return {account:{...a,orders:open,orderLog:log.slice(-20)},changed:true};
}
async function stocksTrade(body,env,now,request){
 const season=awardSeason(body.season),title=awardTitle(body.title),qty=body.qty;
 const person=await verifiedPerson(request,env,body.person);
 if(!stockWindow(season,now).open)fail(409,'Für diese Season wird gerade nicht gehandelt.');
 if(!marketOpen(now))fail(409,'Die Börse ist geschlossen: gehandelt wird von 8 bis 24 Uhr.');
 if(!Number.isInteger(qty)||qty===0||Math.abs(qty)>50)fail(400,'Ungültige Anzahl.');
 const priced=await stockPrices(env,season),show=priced.shows?.[title];
 if(!show?.closes?.length)fail(400,'Diese Serie wird nicht gehandelt.');
 const today=berlinDay(now),price=show.closes[show.closes.length-1];
 if(show.halted===today)fail(409,'Handel ausgesetzt: Kurs heute um 7 % oder mehr gefallen (Circuit Breaker).');
 const store=awardsStore(env),key='stock:'+season+':'+person;
 const {account:a}=catchUp(JSON.parse(await store.get(key)||'null')||newAccount(person),priced);
 const next={...applyTrade(a,{title,qty,price,day:today,prices:latest(priced)}),person};
 await store.put(key,JSON.stringify(next));
 // The trade is already committed. A price-statistics failure must not invite a second trade.
 await noteFlow(store,season,today,title,qty).catch(() => console.warn('Börse: trade saved, flow update failed'));
 return {ok:true,account:settled(next,today),price};
}
// U: the day's net shares per show (orders at the current price), read by the daily close (tools/boerse-prices.mjs):
// buying pushes the next close up, selling down, at most ±5 % a day (boerse-core.mjs nextClose)
async function noteFlow(store,season,day,title,qty){
 const key='flow:'+season+':'+day,flow=JSON.parse(await store.get(key)||'{}');
 flow[title]=(flow[title]||0)+qty;
 await store.put(key,JSON.stringify(flow),{expirationTtl:60*86400});
}
async function stocksFlow(url,env){
 const season=awardSeason(url.searchParams.get('season')),day=str(url.searchParams.get('day'));
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))fail(400,'Ungültiger Tag.');
 return {season,day,flow:JSON.parse(await awardsStore(env).get('flow:'+season+':'+day)||'{}')};
}
// a limit order: placed any time while the season is traded (also outside opening hours), at most 10 open
async function stocksOrder(body,env,now,request,cancel){
 const season=awardSeason(body.season),person=await verifiedPerson(request,env,body.person);
 const store=awardsStore(env),key='stock:'+season+':'+person,today=berlinDay(now);
 const priced=await stockPrices(env,season);
 let {account:a}=catchUp(JSON.parse(await store.get(key)||'null')||newAccount(person),priced);
 if(cancel){
  const id=str(body.id);
  if(!(a.orders||[]).some(o=>o.id===id))fail(404,'Diese Order gibt es nicht (mehr). Vielleicht wurde sie schon ausgeführt.');
  a={...a,orders:a.orders.filter(o=>o.id!==id)};
 }else{
  if(!stockWindow(season,now).open)fail(409,'Für diese Season wird gerade nicht gehandelt.');
  const title=awardTitle(body.title),qty=body.qty,limit=Number(body.limit);
  if(!Number.isInteger(qty)||qty===0||Math.abs(qty)>50)fail(400,'Ungültige Anzahl.');
  if(!Number.isFinite(limit)||limit<1||limit>100000)fail(400,'Ungültiges Limit.');
  const show=priced.shows?.[title];
  if(!show?.closes?.length)fail(400,'Diese Serie wird nicht gehandelt.');
  const price=show.closes[show.closes.length-1];
  if(qty>0?price<=limit:price>=limit)fail(409,'Der Kurs erreicht dein Limit schon: '+(qty>0?'kauf':'verkauf')+' einfach direkt.');
  if((a.orders||[]).length>=STOCK_ORDERS)fail(429,'Höchstens 10 offene Orders.');
  a={...a,orders:[...(a.orders||[]),{id:crypto.randomUUID().slice(0,8),title,qty,limit:cents(limit),placed:today}]};
 }
 const next={...a,person};
 await store.put(key,JSON.stringify(next));
 return {ok:true,account:settled(next,today)};
}
// Wrong streaming links (U45, reported from the weekly plan; the repair queue N55 reads them), in KV (binding
// AWARDS, prefix "report:"): { id, at, status: 'pending' | 'fixed' | 'rejected', anilistId, title, service, url,
// suggestion?, note?, resolvedAt?, resolution? }. POST /reports adds one, GET /reports[?status=] lists them
// (newest first), POST /reports/resolve { id, status, resolution? } closes one.
const REPORT_STATUS=['pending','fixed','rejected'];
const httpsUrl=v=>{const u=str(v);if(!u)return '';if(u.length>400||!/^https:\/\/[^\s<>"]+$/.test(u))fail(400,'Ungültiger Link.');return u;};
const shortText=(v,max,what)=>{const t=str(v);if(t.length>max||/[<>]/.test(t))fail(400,'Ungültige Angabe: '+what+'.');return t;};
async function reportsList(env,status){
 const store=awardsStore(env),out=[];let cursor;
 do{const page=await store.list({prefix:'report:',cursor});
  for(const key of page.keys){try{const r=JSON.parse(await store.get(key.name)||'null');if(r&&(!status||r.status===status))out.push(r);}catch{}}
  cursor=page.list_complete?undefined:page.cursor;}while(cursor);
 return out.sort((a,b)=>b.at.localeCompare(a.at));
}
async function reportAdd(body,env){
 const anilistId=Number(body.anilistId);
 if(!Number.isSafeInteger(anilistId)||anilistId<=0)fail(400,'Ungültige Serie.');
 const report={id:crypto.randomUUID().slice(0,12),at:new Date().toISOString(),status:'pending',anilistId,
  title:shortText(body.title,200,'Titel'),service:shortText(body.service,40,'Dienst'),url:httpsUrl(body.url)};
 if(!report.title||!report.service||!report.url)fail(400,'Serie, Dienst und Link angeben.');
 const suggestion=httpsUrl(body.suggestion),note=shortText(body.note,300,'Notiz');
 if(suggestion)report.suggestion=suggestion;if(note)report.note=note;
 const pending=await reportsList(env,'pending');
 if(pending.length>=200)fail(429,'Zu viele offene Meldungen.');
 if(pending.some(r=>r.anilistId===anilistId&&r.url===report.url&&(r.suggestion||'')===(report.suggestion||'')))return {ok:true,duplicate:true};
 await awardsStore(env).put('report:'+report.id,JSON.stringify(report));
 return {ok:true,id:report.id};
}
async function reportResolve(body,env){
 const id=str(body.id),status=str(body.status);
 if(!/^[a-f0-9-]{6,40}$/.test(id)||!REPORT_STATUS.includes(status))fail(400,'Ungültige Angabe.');
 const store=awardsStore(env),old=JSON.parse(await store.get('report:'+id)||'null');
 if(!old)fail(404,'Meldung nicht gefunden.');
 const resolution=shortText(body.resolution,300,'Lösung');
 const next={...old,status,...(status==='pending'?{}:{resolvedAt:new Date().toISOString()}),...(resolution&&{resolution})};
 await store.put('report:'+id,JSON.stringify(next));
 return {ok:true,report:next};
}
// Advent answers: one independent key per door and verified person, so friends never overwrite each other.
function adventDoor(year,door,now){
 if(Number(year)!==2026||!/^([0-9]|1[0-9]|2[0-4])$/.test(String(door)))fail(400,'Ungültiges Türchen.');
 const day=Number(door);
 if(day&&berlinDay(now)<'2026-12-'+String(day).padStart(2,'0'))fail(403,'Dieses Türchen ist noch geschlossen.');
 return {year:2026,door:day,prefix:'advent:2026:'+day+':'};
}
async function adventGet(url,env,now){
 const {year,door,prefix}=adventDoor(url.searchParams.get('year'),url.searchParams.get('door'),now);
 const store=awardsStore(env),answers=[];let cursor;
 do {const page=await store.list({prefix,...(cursor&&{cursor})});
  for(const key of page.keys){let a;try{a=JSON.parse(await store.get(key.name)||'null');}catch{}if(a&&typeof a.person==='string'&&typeof a.text==='string')answers.push({person:a.person,text:a.text,updatedAt:a.updatedAt});}
  cursor=page.list_complete?undefined:page.cursor;
 }while(cursor);
 return {year,door,answers:answers.sort((a,b)=>a.person.localeCompare(b.person,'de'))};
}
async function adventSave(body,env,now,request){
 const {year,door,prefix}=adventDoor(body.year,body.door,now);
 if(typeof body.text!=='string'||!body.text.trim()||body.text.length>1000)fail(400,'Bitte schreib eine Antwort mit höchstens 1000 Zeichen.');
 const person=await verifiedPerson(request,env,body.person);
 const answer={person,text:body.text.trim(),updatedAt:new Date(now).toISOString()};
 await awardsStore(env).put(prefix+person,JSON.stringify(answer));
 return {ok:true,year,door,answer};
}

// Troddl reviews (troddl.html): every person reviews under a pen name they choose. One KV record per person
// (troddl:<person>) with the pen name and their reviews, so nobody's save can overwrite someone else's.
// Reads give pen names only, never who is behind them; "mine" marks the caller's own when they are confirmed.
const REVIEW_MIN=300,REVIEW_MAX=6000,PEN=/^[\p{L}\p{N}][\p{L}\p{N} .,'’&!?:+\-]{1,30}[\p{L}\p{N}.!?']$/u;
async function troddlAll(env){
 const store=awardsStore(env),out=[];let cursor;
 do {const page=await store.list({prefix:'troddl:',...(cursor&&{cursor})});
  for(const key of page.keys){try{const r=JSON.parse(await store.get(key.name)||'null');if(r?.person)out.push(r);}catch{}}
  cursor=page.list_complete?undefined:page.cursor;
 }while(cursor);
 return out;
}
const troddlRecord=async(env,person)=>JSON.parse(await awardsStore(env).get('troddl:'+person)||'null')||{person,pen:'',reviews:[]};
// Reactions on a review (👍 😂 🤔): counts for everyone, your own for you; who reacted is never sent out.
// A review is named by a random id (never by its author): reviews from before get one on the next read.
const REACTIONS=['👍','😂','🤔'];
const newReviewId=()=>crypto.randomUUID().replace(/-/g,'').slice(0,16);
async function giveIds(env,all){
 for(const r of all)if((r.reviews||[]).some(v=>!v.id)){r.reviews=r.reviews.map(v=>v.id?v:{...v,id:newReviewId()});await awardsStore(env).put('troddl:'+r.person,JSON.stringify(r));}
}
const reactionsOut=(v,me)=>{const out={},mine=[];for(const e of REACTIONS){const who=v.reactions?.[e]||[];if(who.length)out[e]=who.length;if(me&&who.includes(me))mine.push(e);}return {reactions:out,...(mine.length&&{myReactions:mine})};};
async function troddlGet(url,env,request){
 const all=await troddlAll(env);let me='';
 await giveIds(env,all);
 const claimed=str(url.searchParams.get('person'));
 if(claimed){try{me=await verifiedPerson(request,env,claimed);}catch{me='';}}
 const reviews=[];
 for(const r of all)if(r.pen)for(const {reactions,...v} of r.reviews||[])reviews.push({...v,...reactionsOut({reactions},me),pen:r.pen,...(r.person===me&&{mine:true})});
 const mine=me?all.find(r=>r.person===me):null;
 return {reviews:reviews.sort((a,b)=>String(b.at).localeCompare(String(a.at))),...(me&&{me:{person:me,pen:mine?.pen||''}})};
}
async function troddlReact(body,env,request){
 const person=await verifiedPerson(request,env,body.person),id=str(body.id),emoji=str(body.emoji);
 if(!/^[0-9a-f]{16}$/.test(id))fail(400,'Ungültige Review.');
 if(!REACTIONS.includes(emoji))fail(400,'Ungültige Reaktion.');
 const all=await troddlAll(env);
 const record=all.find(r=>(r.reviews||[]).some(v=>v.id===id));
 if(!record)fail(404,'Die Review gibt es nicht mehr.');
 if(record.person===person)fail(400,'Auf die eigene Review kannst du nicht reagieren.');
 const review=record.reviews.find(v=>v.id===id),who=new Set(review.reactions?.[emoji]||[]);
 if(who.has(person))who.delete(person);else who.add(person);
 review.reactions={...review.reactions,[emoji]:[...who]};
 if(!who.size)delete review.reactions[emoji];
 if(!Object.keys(review.reactions).length)delete review.reactions;
 await awardsStore(env).put('troddl:'+record.person,JSON.stringify(record));
 return {ok:true,id,...reactionsOut(review,person)};
}
async function troddlPen(body,env,request){
 const person=await verifiedPerson(request,env,body.person),pen=str(body.pen).replace(/\s+/g,' ');
 if(!PEN.test(pen))fail(400,'Der Name braucht 3 bis 32 Zeichen: Buchstaben, Zahlen, Leerzeichen und . , \' & ! ? : + -');
 const taken=(await troddlAll(env)).find(r=>r.person!==person&&r.pen&&r.pen.toLocaleLowerCase('de')===pen.toLocaleLowerCase('de'));
 if(taken)fail(409,'Diesen Namen hat schon jemand.');
 const record=await troddlRecord(env,person);
 await awardsStore(env).put('troddl:'+person,JSON.stringify({...record,pen}));
 return {ok:true,pen};
}
async function troddlSave(body,env,request,now,remove){
 const person=await verifiedPerson(request,env,body.person),mediaId=Number(body.mediaId);
 if(!Number.isSafeInteger(mediaId)||mediaId<=0)fail(400,'Ungültige Serie.');
 const record=await troddlRecord(env,person),reviews=(record.reviews||[]).filter(r=>r.mediaId!==mediaId);
 if(remove){await awardsStore(env).put('troddl:'+person,JSON.stringify({...record,reviews}));return {ok:true};}
 if(!record.pen)fail(400,'Leg zuerst deinen Kritiker-Namen fest.');
 const score=Number(body.score),text=typeof body.text==='string'?body.text.trim():'',title=str(body.title).slice(0,200),season=str(body.season).slice(0,30);
 if(!Number.isInteger(score)||score<0||score>100)fail(400,'Die Wertung ist eine ganze Zahl von 0 bis 100.');
 if(text.length<REVIEW_MIN)fail(400,'Eine richtige Review hat mindestens '+REVIEW_MIN+' Zeichen.');
 if(text.length>REVIEW_MAX)fail(400,'Höchstens '+REVIEW_MAX+' Zeichen.');
 if(!title)fail(400,'Titel fehlt.');
 const cover=/^https:\/\/s4\.anilist\.co\/[\w./-]+$/.test(str(body.cover))?str(body.cover):'';
 const old=(record.reviews||[]).find(r=>r.mediaId===mediaId),at=new Date(now).toISOString();
 const review={id:old?.id||newReviewId(),mediaId,title,cover,season,score,text,at:old?.at||at,...(old&&{editedAt:at}),...(old?.reactions&&{reactions:old.reactions})};
 await awardsStore(env).put('troddl:'+person,JSON.stringify({...record,reviews:[...reviews,review]}));
 const {reactions,...shown}=review;
 return {ok:true,review:{...shown,...reactionsOut(review,person),pen:record.pen,mine:true}};
}

// Group games: sealed pre-season predictions and a one-person-one-team anime draft.
// One shared storage record per season and game; Durable Object serializes writes.
// Draft scores are computed from current public AniList ratings on the client, not stored as truth.
const CLUB_SEASON=/^(Winter|Frühling|Sommer|Herbst) (20\d{2})$/;
const CLUB_MONTH={Winter:0,'Frühling':3,Sommer:6,Herbst:9};
const CLUB_CATEGORIES=['favorite','surprise','disappointment','underdog'];
const clubSequelTitle = title => /(?:\b(?:season|staffel|part|cour|saison)\s*(?:[2-9]|1[0-9])\b|\b(?:[2-9](?:nd|rd|th)?|1[0-9](?:th)?)\s*(?:season|part|cour)\b|\b(?:second|third|fourth|fifth)\s+season\b|\b(?:II|III|IV|V)\s*$)/i.test(String(title||''));
// Sequels (AniList PREQUEL) per season come from the site's season-sequels.json, worked out on GitHub: AniList
// turns away requests from Cloudflare, so the helper can't ask it. Without that list only the titles are checked.
async function clubCheckSequels(env,season,ids){
  if(!ids.length)return new Set();
  const m=clubSeason(season).season.match(CLUB_SEASON);
  const part={Winter:'winter','Frühling':'spring',Sommer:'summer',Herbst:'fall'}[m[1]]+'-'+m[2];
  let list=null;
  try{
    const res=await fetch((env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'season-sequels.json',{signal:AbortSignal.timeout(10000)});
    if(res.ok)list=(await res.json().catch(()=>null))?.seasons?.[part];
  }catch{}
  const known=new Set(Array.isArray(list)?list.map(Number):[]);
  return new Set(ids.filter(id=>known.has(id)));
}
function clubSeason(value){
 const season=str(value),m=season.match(CLUB_SEASON);
 if(!m)fail(400,'Ungültige Season.');
 const start=Date.UTC(Number(m[2]),CLUB_MONTH[m[1]],1);
 return {season,start,end:Date.UTC(Number(m[2]),CLUB_MONTH[m[1]]+3,1)};
}
const clubKey=(kind,season)=>'club:'+kind+':'+season;
async function clubState(env,kind,season){
 const raw=await awardsStore(env).get(clubKey(kind,season));
 try{return JSON.parse(raw||'null')||{entries:{},updated:null};}catch{return {entries:{},updated:null};}
}
function clubPublic(kind,season,now,state){
 const info=clubSeason(season);
 if(kind==='jar'){
  const submitted=Object.keys(state.entries||{}).sort((a,b)=>a.localeCompare(b,'de'));
  return {kind,season,opensAt:info.end,locked:now>=info.start,revealed:now>=info.end,
   submitted,entries:now>=info.end?state.entries:{},updated:state.updated||null};
 }
 return {kind,season,locked:now>=info.start,teams:state.entries||{},updated:state.updated||null};
}
// a show only counts as started before the season when that is certain: LiveChart's precision 2 is just the month
// ("December 2026" is stored as 1 December, so the end of the month counts), 1 only the year or season
const startedBefore=(item,limit)=>{const p=Number(item?.premiere)*1000,precision=Number(item?.precision);
 if(!(p>0)||precision===1)return false;
 if(precision===2){const d=new Date(p+12*3600000);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)<=limit;}
 return p<limit;};
async function clubCatalog(env,season){
 // Validate picks against the actual site's published anime catalogue (no arbitrary IDs).
 const m=clubSeason(season).season.match(CLUB_SEASON);
 const part={Winter:'winter','Frühling':'spring',Sommer:'summer',Herbst:'fall'}[m[1]]+'-'+m[2];
 const base=env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/';
 let response;
 try{response=await fetch(base+'seasons.json',{signal:AbortSignal.timeout(10000)});}catch{fail(503,'Season-Katalog ist gerade nicht erreichbar.');}
 if(!response.ok)fail(503,'Season-Katalog ist gerade nicht erreichbar.');
 const seasons=(await response.json().catch(()=>({})))?.seasons,items=seasons?.[part];
 if(!Array.isArray(items))fail(400,'Für diese Season gibt es noch keinen Anime-Katalog.');
 const idOf=item=>Number(str(item?.cover).match(/\/cover\/(?:small|medium|large)\/bx?(\d+)-/)?.[1])||0;
 // leftovers from the season before (second cours, shows that started in the autumn) don't count, as on the page
 const order=['winter','spring','summer','fall'],[name,year]=part.split('-'),i=order.indexOf(name);
 const prior=seasons?.[i?order[i-1]+'-'+year:'fall-'+(Number(year)-1)];
 const before=new Set((Array.isArray(prior)?prior:[]).map(idOf).filter(Boolean));
 const early=clubSeason(season).start-14*86400000;
 const ids=new Map();
 for(const item of items){
  const id=idOf(item);
  if(id&&!before.has(id)&&!startedBefore(item,early))ids.set(id,item);
 }
 return ids;
}
async function clubWrite(body,request,env,now){
 if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
 const kind=str(body.kind);
 if(!['jar','draft'].includes(kind))fail(400,'Unbekanntes Gruppenspiel.');
 const {season,start}=clubSeason(body.season);
 if(now>=start)fail(409,'Diese Season hat bereits begonnen. Beiträge sind gesperrt.');
 const person=await verifiedPerson(request,env,body.person);
 const state=await clubState(env,kind,season);
 const catalog=await clubCatalog(env,season);
 if(kind==='jar'){
  const picks=body.picks;
  if(!picks||typeof picks!=='object'||Array.isArray(picks)||Object.keys(picks).some(k=>!CLUB_CATEGORIES.includes(k)))
   fail(400,'Ungültige Vorhersagen.');
  const clean={};
  for(const category of CLUB_CATEGORIES){
   const id=Number(picks[category]);
   if(!Number.isSafeInteger(id)||!catalog.has(id))fail(400,'Wähle für jede Kategorie einen Anime aus dieser Season.');
   clean[category]=id;
  }
  state.entries[person]=clean;
 }else{
  const ids=body.ids;
  if(!Array.isArray(ids)||ids.length>4||new Set(ids).size!==ids.length||
   ids.some(id=>!Number.isSafeInteger(id)||!catalog.has(id)))fail(400,'Maximal vier verschiedene Season-Anime auswählen.');
  for(const id of ids){
    const item=catalog.get(id);
    if(clubSequelTitle(item?.english)||clubSequelTitle(item?.romaji))
      fail(400,'Fortsetzungen sind vom Anime Draft ausgeschlossen.');
  }
  const sequelIds=await clubCheckSequels(env,season,ids);
  if(sequelIds.size)fail(400,'Fortsetzungen (AniList-Vorgängerbeziehung) sind vom Anime Draft ausgeschlossen.');
  for(const [owner,team] of Object.entries(state.entries))if(owner!==person)
   for(const id of ids)if((team||[]).includes(id))fail(409,'Ein Anime wurde gerade von einer anderen Person gedraftet.');
  state.entries[person]=ids;
 }
 state.updated=new Date(now).toISOString();
 await awardsStore(env).put(clubKey(kind,season),JSON.stringify(state));
 return {...clubPublic(kind,season,now,state),ok:true};
}

const handler = {
 async fetch(request,env){
  const origin=request.headers.get('Origin')||'';
  const cors=originHeaders(origin,env);
  if(!cors)return json({error:'Origin nicht zugelassen.'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  const path=new URL(request.url).pathname.replace(/\/$/,'');
  try{
   if((path==='/wordle-solver/access'&&request.method==='GET')||(path==='/wordle-solver/solve'&&request.method==='POST')){
    await solverOwner(request);
    if(request.method==='GET')return json({ok:true},200,cors);
    const raw=await request.text();if(raw.length>8192)fail(413,'Anfrage zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Eingabe.');}
    return json(await solveWordle(body,env),200,cors);
   }
   if(request.method==='GET'&&path==='/health')return json({ok:true},200,cors);
   if(request.method==='GET'&&path==='/club'){
    await authorized(request,env);
    const url=new URL(request.url),kind=str(url.searchParams.get('kind'));
    if(!['jar','draft'].includes(kind))fail(400,'Unbekanntes Gruppenspiel.');
    const season=clubSeason(url.searchParams.get('season')).season;
    const now=Number(env.TEST_NOW)||Date.now();
    return json(clubPublic(kind,season,now,await clubState(env,kind,season)),200,cors);
   }
   if(request.method==='POST'&&path==='/club'){
    if(Number(request.headers.get('Content-Length')||0)>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    return json(await clubWrite(body,request,env,Number(env.TEST_NOW)||Date.now()),200,cors);
   }

   if(request.method==='POST'&&path==='/stocks/reset'){
    const secret=env.BOERSE_RESET_KEY, supplied=request.headers.get('X-Borse-Reset-Key');
    if(!secret||supplied!==secret)fail(403,'Kein Zugriff auf den Börsen-Reset.');
    if(!env.resetWallets)fail(503,'Der Börsenspeicher ist nicht eingerichtet.');
    const season=awardSeason((await request.json())?.season);
    await env.resetWallets(season);
    return json({ok:true,season},200,cors);
   }
   if(request.method==='GET'&&path==='/access'){
    await authorized(request,env);
    return json({ok:true},200,cors);
   }
   if(request.method==='POST'&&path==='/plan/drop'){
    await authorized(request,env);
    const raw=await request.text();if(raw.length>2048)fail(413,'Anfrage zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    return json(await savePlanDrop(body,env,request),200,cors);
   }
   if(request.method==='POST'&&path==='/vote'){
    if(Number(request.headers.get('Content-Length')||0)>2048)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await saveVote(body,env),200,cors);
   }
   if(request.method==='GET'&&path==='/awards'){
    await authorized(request,env);
    return json(await awardsGet(new URL(request.url),env),200,cors);
   }
   if(request.method==='GET'&&path==='/awards/ceddl'){
    return json({candidates:await ceddlList(env,awardSeason(new URL(request.url).searchParams.get('season')))},200,cors);
   }
   if(request.method==='POST'&&(path==='/awards/ceddl'||path==='/awards/ceddl/remove')){
    if(Number(request.headers.get('Content-Length')||0)>2048)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await ceddlChange(body,env,path==='/awards/ceddl/remove'),200,cors);
   }
   if(request.method==='POST'&&(path==='/awards/ballot'||path==='/awards/reveal')){
    // a full ballot: 22 categories × 3 places
    if(Number(request.headers.get('Content-Length')||0)>32768)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(path==='/awards/ballot'?await awardsBallot(body,env,request):await awardsReveal(body,env),200,cors);
   }
   if(request.method==='GET'&&path==='/identity'){
    await authorized(request,env);
    return json(await identityInfo(new URL(request.url),env),200,cors);
   }
   if(request.method==='POST'&&(path==='/identity/check'||path==='/identity/pin-reset')){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    if(path==='/identity/pin-reset')return json(await pinReset(request,body,env),200,cors);
    return json({ok:true,person:await verifiedPerson(request,env,body.person)},200,cors);
   }
   if(path==='/advent/answers'&&(request.method==='GET'||request.method==='POST')){
    await authorized(request,env);
    const now=Number(env.TEST_NOW)||Date.now();
    if(request.method==='GET')return json(await adventGet(new URL(request.url),env,now),200,cors);
    const raw=await request.text();if(raw.length>8192)fail(413,'Anfrage zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await adventSave(body,env,now,request),200,cors);
   }
   if(request.method==='GET'&&path==='/troddl'){
    await authorized(request,env);
    return json(await troddlGet(new URL(request.url),env,request),200,cors);
   }
   if(request.method==='POST'&&(path==='/troddl/pen'||path==='/troddl/review'||path==='/troddl/review/delete'||path==='/troddl/react')){
    const raw=await request.text();if(raw.length>16384)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    const now=Number(env.TEST_NOW)||Date.now();
    return json(path==='/troddl/pen'?await troddlPen(body,env,request):path==='/troddl/react'?await troddlReact(body,env,request):await troddlSave(body,env,request,now,path==='/troddl/review/delete'),200,cors);
   }
   if(request.method==='POST'&&path==='/vote/earn'){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await voteEarn(body,env),200,cors);
   }
   const earnKind=path.match(/^\/stocks\/earn\/(quiz|cover|wordle)$/)?.[1];
   if(request.method==='POST'&&earnKind){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await earnGame(earnKind,body,env,Number(env.TEST_NOW)||Date.now(),request),200,cors);
   }
   if(request.method==='GET'&&path==='/stocks/flow'){
    await authorized(request,env);
    return json(await stocksFlow(new URL(request.url),env),200,cors);
   }
   if(request.method==='GET'&&path==='/stocks'){
    await authorized(request,env);
    return json(await stocksGet(new URL(request.url),env,Number(env.TEST_NOW)||Date.now(),request),200,cors);
   }
   if(request.method==='POST'&&(path==='/stocks/trade'||path==='/stocks/order'||path==='/stocks/order/cancel')){
    if(Number(request.headers.get('Content-Length')||0)>2048)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    const now=Number(env.TEST_NOW)||Date.now();
    return json(path==='/stocks/trade'?await stocksTrade(body,env,now,request):await stocksOrder(body,env,now,request,path==='/stocks/order/cancel'),200,cors);
   }
   if(request.method==='GET'&&path==='/reports'){
    await authorized(request,env);
    const status=new URL(request.url).searchParams.get('status');
    if(status&&!REPORT_STATUS.includes(status))fail(400,'Ungültiger Status.');
    return json({reports:await reportsList(env,status)},200,cors);
   }
   if(request.method==='POST'&&(path==='/reports'||path==='/reports/resolve')){
    if(Number(request.headers.get('Content-Length')||0)>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(path==='/reports'?await reportAdd(body,env):await reportResolve(body,env),200,cors);
   }
   return json({error:'Nicht gefunden.'},404,cors);
  }catch(error){return json({error:error?.status?error.message:'Die Abstimmung konnte nicht verarbeitet werden.'},error?.status||500,cors);}
 }
};

// Keep wallet updates, payout receipts, and Awards reveal state in one ordered,
// strongly consistent store. Existing records are read from KV until first changed.
const ledgerPaths = new Set(['/club','/vote','/vote/earn','/awards','/awards/ballot','/awards/reveal',
 '/stocks','/stocks/flow','/stocks/trade','/stocks/order','/stocks/order/cancel','/stocks/earn/quiz','/stocks/earn/cover','/stocks/earn/wordle','/stocks/reset']);
const ledgerRecord = key => /^(stock|flow|earnvote|quiz-last|game-last|meta|ballot|club):/.test(key);

export class WalletLedger {
 constructor(state, env) {
  this.storage = state.storage;
  this.env = env;
  this.queue = Promise.resolve();
 }
 fetch(request) {
  const job = this.queue.then(() => this.handle(request));
  this.queue = job.catch(() => {});
  return job;
 }
 async handle(request) {
  const storage = this.storage, legacy = this.env.AWARDS, staged = new Map();
  const isReset = key => key.startsWith('stock:') && storage.get('reset:'+key.split(':')[1]);
  const store = {
   async get(key) {
    if(!ledgerRecord(key))return legacy.get(key);
    if(staged.has(key))return staged.get(key);
    const value=await storage.get(key);
    return value ?? (await isReset(key) ? null : await legacy.get(key));
   },
   async put(key,value,options) {
    if(ledgerRecord(key))staged.set(key,value);
    else await legacy.put(key,value,options);
   },
   delete: key => legacy.delete(key),
   async list(options) {
    const {prefix}=options;
    if(!ledgerRecord(prefix))return legacy.list(options);
    const keys=new Set();
    if(!await isReset(prefix)){
     let cursor;
     do {
      const page=await legacy.list({prefix,...(cursor&&{cursor})});
      for(const {name} of page.keys)keys.add(name);
      cursor=page.list_complete ? undefined : page.cursor;
     }while(cursor);
    }
    for(const key of (await storage.list({prefix})).keys())keys.add(key);
    for(const key of staged.keys())if(key.startsWith(prefix))keys.add(key);
    return {keys:[...keys].map(name=>({name})),list_complete:true};
   }
  };
  const resetWallets = async season => {
   // A reset marker also hides wallets in the legacy KV fallback.
   const prefix='stock:'+season+':',today=berlinDay(Number(this.env.TEST_NOW)||Date.now());
   const {keys}=await store.list({prefix});
   const wallets=await Promise.all(keys.map(({name})=>store.get(name).then(value=>JSON.parse(value||'null'))));
   await storage.transaction(async txn=>{
    for(const wallet of wallets)if(wallet?.lastQuizDay===today)await txn.put('quiz-last:'+wallet.person,today);
    const localKeys=[...(await txn.list({prefix})).keys()];
    for(let i=0;i<localKeys.length;i+=128)await txn.delete(localKeys.slice(i,i+128));
    await txn.put('reset:'+season,true);
   });
  };
  const walletBatch=async action=>{
   const before=new Map(staged);
   try{return await action();}
   catch(error){staged.clear();for(const [key,value] of before)staged.set(key,value);throw error;}
  };
  const response=await handler.fetch(request,{...this.env,AWARDS:legacy&&store,resetWallets,walletBatch});
  if(response.ok&&staged.size){
   try{await storage.transaction(async txn=>{
    for(const [key,value] of staged)await txn.put(key,value);
   });}catch{
    const headers=originHeaders(request.headers.get('Origin')||'',this.env);
    if(new URL(request.url).pathname.replace(/\/$/,'')==='/vote'){
     // The sheet vote already saved. Leave its reward eligible for retry.
     const {earned,...vote}=await response.json();
     return json(vote,200,headers);
    }
    return json({error:'Die Börsenänderung konnte nicht gespeichert werden. Bitte erneut versuchen.'},503,headers);
   }
  }
  return response;
 }
}

export default {
 fetch(request,env) {
  const path=new URL(request.url).pathname.replace(/\/$/,'');
  if(env.WALLET_LEDGER && request.method!=='OPTIONS' && ledgerPaths.has(path))
   return env.WALLET_LEDGER.get(env.WALLET_LEDGER.idFromName('anime-boerse')).fetch(request);
  return handler.fetch(request,env);
 }
};



,'i');
 const active=tabs.filter(tab=>pattern.test(String(tab.title||'').trim()));
 if(active.length!==1||String(active[0].sheetId)!==String(body.gid))fail(403,'Nur der eindeutige aktuelle Guckplan darf geändert werden.');
 const column=person==='Ryo'||person==='Marvin'?'MaRyo':person;
 if(column==='MaRyo'&&body.confirmShared!==true)fail(409,'Gemeinsamen MaRyo-Eintrag ausdrücklich bestätigen.');
 return {tab:active[0],column};
}
export function dropCell(rows,body,column){
 const title=str(body.title),expected=str(body.expected);
 if(!title||title.length>250||!expected||!['Ja','Vielleicht','Wenn Belly dabei ist','Allein','Nein'].includes(expected))fail(400,'Nicht eindeutige Auswahl: bitte im Guckplan prüfen.');
 const headers=rows.map((r,i)=>({r,i})).filter(({r})=>r.some(v=>str(v)==='Anime Titel')&&r.some(v=>str(v)==='Uhrzeit'));
 if(headers.length!==1)fail(409,'Guckplan-Spalten nicht eindeutig.');
 const {r:header,i:headerRow}=headers[0];
 const animeCols=header.flatMap((v,i)=>str(v)==='Anime Titel'?[i]:[]);
 const timeCols=header.flatMap((v,i)=>str(v)==='Uhrzeit'?[i]:[]);
 if(animeCols.length!==1||timeCols.length!==1)fail(409,'Guckplan-Spalten nicht eindeutig.');
 const animeCol=animeCols[0],personCols=header.flatMap((v,i)=>i>timeCols[0]&&str(v)===column?[i]:[]);
 if(personCols.length!==1)fail(409,'Personenspalte nicht eindeutig.');
 const personCol=personCols[0],matching=[];
 for(let i=headerRow+1;i<rows.length;i++){
  if(!str(rows[i]?.[animeCol]))break;
  if(str(rows[i][animeCol])===title)matching.push(i);
 }
 if(matching.length!==1||title.toLowerCase()==='amount')fail(409,'Anime im Guckplan nicht eindeutig.');
 const index=matching[0],current=str(rows[index]?.[personCol]);
 if(current!==expected&&current!=='Nein')fail(409,'Der Guckplan wurde inzwischen geändert. Bitte aktualisieren.');
 return {address:columnName(personCol+1)+(index+1),previous:current};
}
async function savePlanDrop(body,env,request){
 // Explicit rollout switch; the existing deployed voting API stays unchanged.
 if(env.ENABLE_PLAN_DROP!=='1')fail(503,'Guckplan-Synchronisierung ist noch nicht freigeschaltet.');
 if(!body||typeof body!=='object'||Array.isArray(body)||!/^\d{1,12}$/.test(str(body.gid)))fail(400,'Ungültige Anfrage.');
 if(!request.headers.get('X-AniList-Token')&&!request.headers.get('X-MAL-Token'))fail(401,'Verbundenes Tracker-Konto erforderlich.');
 const person=await verifiedPerson(request,env,body.person);
 if(!env.SHEET_ID)fail(503,'Google Sheet ist noch nicht konfiguriert.');
 const token=await googleToken(env),root=encodeURIComponent(env.SHEET_ID);
 const metadata=await google(root+'?fields=sheets(properties(sheetId,title))',token);
 const {tab,column}=dropTarget((metadata.sheets||[]).map(s=>s.properties||{}),body,person,Number(env.TEST_NOW)||Date.now());
 const quoted="'"+tab.title.replace(/'/g,"''")+"'";
 const content=await google(root+'/values/'+encodeURIComponent(quoted+'!A1:AZ2000'),token);
 const {address,previous}=dropCell(content.values||[],body,column);
 const cell=quoted+'!'+address,endpoint=root+'/values/'+encodeURIComponent(cell);
 // FORMULA returns the original cell expression, preventing accidental formula destruction.
 const raw=await google(endpoint+'?valueRenderOption=FORMULA',token);
 if(str(raw.values?.[0]?.[0])!==previous)fail(409,'Guckplan-Zelle enthält eine Formel oder wurde geändert.');
 if(previous==='Nein')return {ok:true,column,previous,unchanged:true};
 const written=await google(endpoint+'?valueInputOption=RAW',token,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({range:cell,majorDimension:'ROWS',values:[['Nein']]})});
 if(written.updatedCells!==1)fail(502,'Google Sheets hat die Änderung nicht bestätigt.');
 const confirmed=await google(endpoint,token);
 if(str(confirmed.values?.[0]?.[0])!=='Nein')fail(409,'Guckplan-Änderung konnte nicht bestätigt werden.');
 return {ok:true,column,previous,choice:'Nein'};
}
async function saveVote(body,env){
 const gid=str(body.gid),title=str(body.title),person=str(body.person),choice=str(body.choice);
 if(!/^\d{1,12}$/.test(gid)||!title||title.length>250||!person||person.length>100||
    !OPTIONS.includes(choice)||!['string','undefined'].includes(typeof body.expected))
  fail(400,'Ungültige Abstimmung.');
 if(title.toLowerCase()==='amount')fail(403,'Die Summenzeile ist keine Anime-Abstimmung.');
 if(choice==='Okinawa 3'&&!['quecks','rei','terra'].includes(person.toLowerCase()))
  fail(403,'Okinawa 3 ist nur für Quecks, Rei und Terra erlaubt.');
 const {token,tab,quoted,rows,headerRow,animeCol,personCol}=await voteSheet(env,gid,person);
 const matching=[];
 for(let i=headerRow+1;i<rows.length;i++){
  if(str(rows[i]?.[animeCol])===title)matching.push(i);
 }
 if(matching.length!==1)fail(409,'Anime-Titel wurde nicht eindeutig in dieser Season gefunden.');
 const index=matching[0],current=str(rows[index]?.[personCol]).replace(/,$/,'')||'Default';
 if(body.expected!==undefined&&(str(body.expected).replace(/,$/,'')||'Default')!==current)
  fail(409,'Die Stimme wurde inzwischen im Google Sheet geändert. Bitte aktualisieren.');
 const cell=quoted+'!'+columnName(personCol+1)+(index+1);
 const endpoint=encodeURIComponent(env.SHEET_ID)+'/values/'+encodeURIComponent(cell);
 const written=await google(endpoint+'?valueInputOption=RAW',token,{
  method:'PUT',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({range:cell,majorDimension:'ROWS',values:[[choice]]})
 });
 if(written.updatedCells!==1)
  fail(502,'Google Sheets hat die Stimme nicht bestätigt. Bitte aktualisieren.');
 const confirmed=await google(endpoint,token);
 if(str(confirmed.values?.[0]?.[0])!==choice)
  fail(409,'Die gespeicherte Stimme stimmt nicht mit der Tabelle überein. Bitte aktualisieren.');
 // Börse-Taler for every filled-in show of this person not paid yet (earlier votes too); a vote is saved even when paying fails
 rows[index][personCol]=choice;
 const reward=()=>earnVotes(env,gid,tab.title,votedTitles(rows,headerRow,animeCol,personCol),person);
 const earned=await (env.walletBatch ? env.walletBatch(reward) : reward()).catch(()=>0);
 return {ok:true,person,choice,...(earned&&{earned})};
}
// the shows this person has a vote for (not "Default", not the sum row)
const votedTitles=(rows,headerRow,animeCol,personCol)=>rows.slice(headerRow+1).filter(r=>{const t=str(r?.[animeCol]),v=str(r?.[personCol]).replace(/,$/,'');return t&&t.toLowerCase()!=='amount'&&v&&v!=='Default';}).map(r=>str(r[animeCol]));
async function voteSheet(env,gid,person){
 if(!env.SHEET_ID)fail(503,'Google Sheet ist noch nicht konfiguriert.');
 const token=await googleToken(env);
 const metadata=await google(encodeURIComponent(env.SHEET_ID)+'?fields=sheets(properties(sheetId,title))',token);
 const tab=metadata.sheets?.find(s=>String(s.properties?.sheetId)===gid)?.properties;
 if(!tab||!SEASON_TAB.test(tab.title))fail(403,'Abstimmungen sind nur in eigenständigen Season-Listen erlaubt.');
 const quoted="'"+tab.title.replace(/'/g,"''")+"'";
 const range=quoted+'!A1:AZ2000';
 const content=await google(encodeURIComponent(env.SHEET_ID)+'/values/'+encodeURIComponent(range),token);
 const rows=content.values||[];
 const headerRow=rows.findIndex(row=>row.some(v=>str(v)==='Anime Titel'));
 if(headerRow<0)fail(409,'Spaltenüberschriften fehlen.');
 const header=rows[headerRow],animeCol=header.findIndex(v=>str(v)==='Anime Titel');
 const timeCol=header.findIndex(v=>str(v)==='Uhrzeit');
 const personCol=header.findIndex((v,i)=>i>timeCol&&str(v)===person);
 if(timeCol<0||personCol<0)fail(409,'Die Person ist nicht als Abstimmungsspalte eingetragen.');
 return {token,tab,quoted,rows,headerRow,animeCol,personCol};
}
// opening the Season Preview: pay for votes cast before (each show once)
async function voteEarn(body,env){
 const gid=str(body.gid),person=str(body.person);
 if(!/^\d{1,12}$/.test(gid)||!AWARD_NAME.test(person))fail(400,'Ungültige Anfrage.');
 const {tab,rows,headerRow,animeCol,personCol}=await voteSheet(env,gid,person);
 return {ok:true,earned:await earnVotes(env,gid,tab.title,votedTitles(rows,headerRow,animeCol,personCol),person)};
}
// Who is acting: a person with an AniList or MAL account in
// "Wer ist wer" (wrapped-profiles.json on the site) proves it with their provider login; the helper
// verifies the MAL session with /me or checks the AniList account). A person without one uses a PIN, set the
// first time; only a salted SHA-256 is kept ("pin:<person>"), and 5 wrong tries lock it for 15 minutes. The owner
// can reset a PIN with the site's GitHub key (X-Owner-Key, checked against GitHub). MaRyo's two accounts are
// two people.
const ACCOUNT_PERSON={ryotsushigawa:'Ryo',milkyway95:'Marvin'};
const SHARED_COLUMN={MaRyo:['Marvin','Ryo']};
let profilesCache=null;
async function accountPeople(env){
 const url=(env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'wrapped-profiles.json';
 if(!profilesCache||profilesCache.url!==url||Date.now()-profilesCache.at>300000){
  const res=await fetch(url+'?'+Date.now());
  if(!res.ok)fail(503,'"Wer ist wer" ist gerade nicht erreichbar.');
  const map=new Map();
  for(const [person,accounts] of Object.entries(await res.json()))for(const a of accounts||[])
   if(['anilist','mal'].includes(a?.provider)&&typeof a.name==='string'){const key=a.provider+':'+a.name.toLowerCase();map.set(key,ACCOUNT_PERSON[a.name.toLowerCase()]||(SHARED_COLUMN[person]?null:person));}
  profilesCache={url,at:Date.now(),map};
 }
 return profilesCache.map;
}
const pinHash=async (salt,pin)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt+':'+pin)))].map(b=>b.toString(16).padStart(2,'0')).join('');
// Who an AniList login belongs to. A confirmed login is remembered for 12 hours (only a hash of it is kept, never
// the login), so a short AniList outage doesn't block trading or voting. Only AniList's own "invalid token" answer
// means the login has expired; when AniList is slow or down that is said instead (after one more try).
// AniList blocks requests from Cloudflare (403), so asking AniList "who is this login?" doesn't work from here.
// AniList logins are JWTs that carry the user ID ("sub") and the expiry ("exp"): the ID is looked up in
// anilist-ids.json (written daily by tools/anilist-ids.mjs on GitHub). The signature can't be checked here (AniList
// doesn't publish its key), which the owner accepted for the group. A login without an ID still tries AniList.
let idsCache=null;
async function aniListIds(env){
 const url=(env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'anilist-ids.json';
 if(!idsCache||idsCache.url!==url||Date.now()-idsCache.at>300000){
  const res=await fetch(url+'?'+Date.now());
  idsCache={url,at:Date.now(),ids:res.ok?((await res.json().catch(()=>({})))?.ids||{}):{}};
 }
 return idsCache.ids;
}
function loginClaims(token){
 const part=token.split('.')[1];
 if(token.split('.').length!==3||!part)return null;
 try{
  const json=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')));
  return /^\d{1,12}$/.test(String(json?.sub))?{id:String(json.sub),exp:Number(json.exp)||0}:null;
 }catch{return null;}
}
async function aniListViewer(env,token){
 const claims=loginClaims(token);
 if(claims){
  if(claims.exp&&claims.exp*1000<Date.now())fail(401,'Die AniList-Anmeldung ist abgelaufen: auf der Hauptseite neu verbinden.');
  const name=(await aniListIds(env))[claims.id];
  if(!name)fail(403,'Dieses AniList-Konto steht nicht in „Wer ist wer“ (neue Konten kommen beim nächsten täglichen Abgleich dazu).');
  return name;
 }
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('anilist-login:'+token)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 const store=env.AWARDS,key='login:'+hash;
 const known=store&&await store.get(key).catch(()=>null);
 if(known)return known;
 let res=null;
 for(let attempt=0;attempt<2;attempt++){
  if(attempt)await new Promise(r=>setTimeout(r,1500));
  try{res=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'anime-season-preview-votes (Cloudflare Worker)',Authorization:'Bearer '+token},body:JSON.stringify({query:'{ Viewer { name } }'})});}
  catch{res=null;continue;}
  if(res.ok||res.status===400||res.status===401)break;
 }
 const body=res?await res.json().catch(()=>({})):{};
 const name=res?.ok?body?.data?.Viewer?.name:null;
 const invalid=res&&(res.status===400||res.status===401||(res.ok&&!name)||(body?.errors||[]).some(e=>/invalid token|unauthorized/i.test(e?.message||'')));
 if(!name){
  if(invalid)fail(401,'Die AniList-Anmeldung ist abgelaufen: auf der Hauptseite neu verbinden.');
  // the code (e.g. AniList 403, 429, 500 or "kein Netz") says where it's stuck
  fail(503,'AniList antwortet gerade nicht ('+(res?'AniList '+res.status:'kein Netz')+'), deshalb kann die Anmeldung nicht geprüft werden. Bitte gleich nochmal versuchen.');
 }
 if(store)await store.put(key,name,{expirationTtl:43200}).catch(()=>{});
 return name;
}
// Verify MAL's opaque session against the same authenticated /me endpoint used by the main page.
// Never trust a local username or a client-supplied person as proof.
async function malViewer(token){
 let res;
 try{
  res=await fetch('https://anime-schedule-mal.shigeruhagano.workers.dev/me',{
   headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)
  });
 }catch{fail(503,'MyAnimeList-Anmeldung kann gerade nicht geprüft werden.');}
 if(res.status===401)fail(401,'MyAnimeList-Anmeldung abgelaufen: bitte neu verbinden.');
 if(!res.ok)fail(503,'MyAnimeList-Anmeldung kann gerade nicht geprüft werden.');
 const profile=await res.json().catch(()=>({}));
 if(!profile?.name||typeof profile.name!=='string')fail(503,'MyAnimeList hat keine Kontoidentität geliefert.');
 return profile.name;
}
async function verifiedPerson(request,env,claimed){
 const person=str(claimed);
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 const token=str(request.headers.get('X-AniList-Token'));
 const malToken=str(request.headers.get('X-MAL-Token'));
 const people=await accountPeople(env);
 const hasAccount=[...people.values()].includes(person);
 if(token||malToken){
  if(token&&malToken)fail(400,'Nur eine Kontoanmeldung pro Anfrage.');
  const provider=malToken?'mal':'anilist';
  const selected=malToken||token;
  if(selected.length>4000)fail(400,'Ungültige Anmeldung.');
  const name=provider==='mal'?await malViewer(selected):await aniListViewer(env,selected);
  const who=people.get(provider+':'+name.toLowerCase());
  if(!who)fail(403,'Das '+(provider==='mal'?'MyAnimeList':'AniList')+'-Konto '+name+' steht nicht in „Wer ist wer“.');
  if(who!==person)fail(403,'Mit dem Konto '+name+' kannst du nur als '+who+' handeln.');
  return person;
 }
 if(hasAccount)fail(403,person+' verbindet ein hinterlegtes AniList- oder MyAnimeList-Konto auf der Hauptseite.');
 const pin=str(request.headers.get('X-Person-Pin'));
 if(!/^\S{4,32}$/.test(pin))fail(401,'PIN nötig (4 bis 32 Zeichen).');
 const store=awardsStore(env),key='pin:'+person;
 const saved=JSON.parse(await store.get(key)||'null');
 if(!saved){
  const salt=crypto.randomUUID();
  await store.put(key,JSON.stringify({salt,hash:await pinHash(salt,pin),at:new Date().toISOString()}));
  return person;
 }
 if(saved.lockedUntil&&Date.parse(saved.lockedUntil)>Date.now())fail(429,'Zu viele falsche PINs: in 15 Minuten nochmal.');
 if(await pinHash(saved.salt,pin)!==saved.hash){
  const fails=(saved.fails||0)+1;
  await store.put(key,JSON.stringify({...saved,fails:fails>=5?0:fails,...(fails>=5&&{lockedUntil:new Date(Date.now()+900000).toISOString()})}));
  fail(403,'Falsche PIN.');
 }
 if(saved.fails||saved.lockedUntil)await store.put(key,JSON.stringify({salt:saved.salt,hash:saved.hash,at:saved.at}));
 return person;
}
// the owner (the site's GitHub key, checked with GitHub) resets a forgotten PIN
async function pinReset(request,body,env){
 const key=str(request.headers.get('X-Owner-Key'));
 if(!key)fail(401,'Nur mit dem GitHub-Schlüssel der Seite.');
 const res=await fetch('https://api.github.com/repos/RyoTsushigawa/anime-schedule',{headers:{Authorization:'Bearer '+key,Accept:'application/vnd.github+json','User-Agent':'anime-season-preview-votes'}});
 if(!res.ok||!(await res.json().catch(()=>({})))?.permissions?.push)fail(403,'Dieser Schlüssel darf die Seite nicht ändern.');
 const person=str(body.person);
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 await awardsStore(env).delete?.('pin:'+person);
 return {ok:true,person};
}
// who needs what: AniList (with the account) or a PIN (and whether one is set)
async function identityInfo(url,env){
 const people=await accountPeople(env),person=str(url.searchParams.get('person'));
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 const accounts=[...people].filter(([,p])=>p===person).map(([a])=>a);
 return {person,anilist:accounts.filter(a=>a.startsWith('anilist:')).map(a=>a.slice(8)),mal:accounts.filter(a=>a.startsWith('mal:')).map(a=>a.slice(4)),pinSet:!accounts.length&&!!(await awardsStore(env).get('pin:'+person))};
}
// Seasonal Anime Awards (awards.html): one secret ballot per person and season in KV (binding AWARDS),
// "ballot:<season>:<person>" = { person, picks: { category: [12 points, 10 points, 8 points] }, at } (a pick from
// before the points system is one title: it counts as 12 points). Before "Auflösen" only the names of who voted
// are given out; "meta:<season>" = { revealed: true, revealedAt } then shows everything and closes voting.
// "ceddl:<season>" = [{ id, name, anime, by, at }]: the Ceddl of the Year candidates, collected over the season.
const AWARD_CATEGORIES=['best','new','sequel','surprise','finale','action','comedy','romance','drama','fantasy','sliceoflife',
 'protagonist','supporting','villain','couple','animation','soundtrack','design','fight','opening','ending','ceddl'];
const AWARD_PLACES=3;
const AWARD_SEASON=/^(Winter|Frühling|Sommer|Herbst) 20\d{2}$/;
const AWARD_NAME=/^[\p{L}\p{N} ._'-]{1,40}$/u;
function awardSeason(value){
 const season=str(value);
 if(!AWARD_SEASON.test(season))fail(400,'Ungültige Season.');
 return season;
}
function awardsStore(env){
 if(!env.AWARDS)fail(503,'Die Awards-Abstimmung ist noch nicht eingerichtet.');
 return env.AWARDS;
}
async function awardsState(env,season){
 const store=awardsStore(env);
 const meta=JSON.parse(await store.get('meta:'+season)||'{}');
 const ballots=[];
 let cursor;
 do{
  const page=await store.list({prefix:'ballot:'+season+':',cursor});
  for(const key of page.keys){
   const value=await store.get(key.name);
   try{const ballot=JSON.parse(value||'null');if(ballot?.person&&ballot.picks)ballots.push(ballot);}catch{}
  }
  cursor=page.list_complete?undefined:page.cursor;
 }while(cursor);
 ballots.sort((a,b)=>a.person.localeCompare(b.person,'de'));
 return {meta,ballots};
}
async function awardsGet(url,env){
 const season=awardSeason(url.searchParams.get('season'));
 const {meta,ballots}=await awardsState(env,season);
 const revealed=meta.revealed===true;
 // U54: voting closes by itself when the next season starts; the reveal stays a button
 const closesAt=stockWindow(season).to;
 return {season,revealed,...(revealed&&{revealedAt:meta.revealedAt}),voters:ballots.map(b=>b.person),closesAt,closed:Date.now()>=Date.parse(closesAt),
  ...(revealed&&{ballots:ballots.map(b=>({person:b.person,picks:b.picks,...(b.skipped?.length&&{skipped:b.skipped})}))})};
}
const awardTitle=v=>{const t=str(v);if(t.length>200||/[<>]/.test(t))fail(400,'Ungültiger Anime-Titel.');return t;};
async function awardsBallot(body,env,request){
 const season=awardSeason(body.season),person=await verifiedPerson(request,env,body.person);
 const picks={};
 if(!body.picks||typeof body.picks!=='object'||Array.isArray(body.picks))fail(400,'Ungültiger Stimmzettel.');
 for(const [category,value] of Object.entries(body.picks)){
  if(!AWARD_CATEGORIES.includes(category))fail(400,'Unbekannte Kategorie.');
  // 12, 10 and 8 points: up to three different picks in order (an empty place stays empty)
  const list=(Array.isArray(value)?value:[value]).map(awardTitle);
  if(list.length>AWARD_PLACES)fail(400,'Höchstens drei Plätze pro Kategorie.');
  const set=list.filter(Boolean);
  if(new Set(set).size!==set.length)fail(400,'Ein Anime kann pro Kategorie nur einmal Punkte bekommen.');
  if(set.length)picks[category]=list.slice(0,list.findLastIndex(Boolean)+1);
 }
 // U59: categories this voter skips on purpose (not the same as not answered yet)
 const skipped=[...new Set(Array.isArray(body.skipped)?body.skipped.map(str):[])];
 if(skipped.some(c=>!AWARD_CATEGORIES.includes(c)))fail(400,'Unbekannte Kategorie.');
 if(skipped.some(c=>picks[c]))fail(400,'Eine ausgelassene Kategorie hat keine Plätze.');
 if(!Object.keys(picks).length&&!skipped.length)fail(400,'Mindestens eine Kategorie wählen.');
 if(Date.now()>=Date.parse(stockWindow(season).to))fail(409,'Die Abstimmung für diese Season ist geschlossen: die nächste Season hat angefangen.');
 const store=awardsStore(env);
 const meta=JSON.parse(await store.get('meta:'+season)||'{}');
 if(meta.revealed)fail(409,'Die Awards dieser Season sind schon aufgelöst.');
 await store.put('ballot:'+season+':'+person,JSON.stringify({person,picks,...(skipped.length&&{skipped}),at:new Date().toISOString()}));
 return {ok:true,season,person};
}
// Ceddl of the Year: the group collects candidates over the season; the ballot's Ceddl category offers only these
async function ceddlList(env,season){return JSON.parse(await awardsStore(env).get('ceddl:'+season)||'[]');}
async function ceddlChange(body,env,remove){
 const season=awardSeason(body.season);
 const meta=JSON.parse(await awardsStore(env).get('meta:'+season)||'{}');
 if(meta.revealed)fail(409,'Die Awards dieser Season sind schon aufgelöst.');
 let list=await ceddlList(env,season);
 if(remove){
  const id=str(body.id);
  if(!list.some(c=>c.id===id))fail(404,'Kandidat nicht gefunden.');
  list=list.filter(c=>c.id!==id);
 }else{
  const name=awardTitle(body.name),anime=awardTitle(body.anime),by=str(body.by);
  if(!name||name.length>80)fail(400,'Name der Figur angeben.');
  if(anime.length>120)fail(400,'Anime-Titel zu lang.');
  if(by&&!AWARD_NAME.test(by))fail(400,'Ungültiger Name.');
  const key=(name+'|'+anime).toLowerCase();
  if(list.some(c=>(c.name+'|'+c.anime).toLowerCase()===key))return {ok:true,duplicate:true,candidates:list};
  if(list.length>=60)fail(429,'Schon 60 Kandidaten.');
  list.push({id:crypto.randomUUID().slice(0,8),name,anime,...(by&&{by}),at:new Date().toISOString()});
 }
 await awardsStore(env).put('ceddl:'+season,JSON.stringify(list));
 return {ok:true,candidates:list};
}
// the winner per category: most points (12/10/8), ties by more 12s, then 10s, as on the Awards page
function awardWinners(ballots){
 const won=new Map();
 for(const id of AWARD_CATEGORIES){
  const score=new Map();
  for(const b of ballots)(Array.isArray(b.picks?.[id])?b.picks[id]:b.picks?.[id]?[b.picks[id]]:[]).forEach((t,i)=>{if(!t||i>2)return;const x=score.get(t)||{p:0,c:[0,0,0]};x.p+=[12,10,8][i];x.c[i]++;score.set(t,x);});
  const best=[...score].sort((a,b)=>b[1].p-a[1].p||b[1].c[0]-a[1].c[0]||b[1].c[1]-a[1].c[1]||a[0].localeCompare(b[0],'de'))[0];
  if(best)won.set(id,best[0]);
 }
 return won;
}
// At "Auflösen": +10 Taler on that season's Börse account for every category whose winner got your 12 points
const AWARD_BONUS=10;
function creditWallet(account, payout) {
 const payouts=[...(account.payouts||[])];
 const today=payout.kind==='vote' && payouts.findLast(entry=>entry.kind==='vote' && entry.day===payout.day);
 if(today) payouts[payouts.lastIndexOf(today)]={...today,amount:cents(today.amount+payout.amount),count:(today.count||1)+payout.count};
 else if(payout.amount) payouts.push(payout);
 return {...account,cash:cents((account.cash??STOCK_CASH)+payout.amount),payouts:payouts.slice(-60)};
}
async function awardsReveal(body,env){
 const season=awardSeason(body.season);
 const {meta,ballots}=await awardsState(env,season);
 if(meta.revealed)return {ok:true,season,revealed:true};
 if(!ballots.length)fail(409,'Noch hat niemand abgestimmt.');
 await awardsStore(env).put('meta:'+season,JSON.stringify({revealed:true,revealedAt:new Date().toISOString()}));
 const won=awardWinners(ballots),day=berlinDay(Date.now()),bonus={};
 for(const b of ballots){
  const hits=[...won].filter(([id,title])=>(Array.isArray(b.picks?.[id])?b.picks[id][0]:b.picks?.[id])===title).length;
  if(!hits)continue;
  const key='stock:'+season+':'+b.person,store=awardsStore(env);
  const a=JSON.parse(await store.get(key)||'null')||newAccount(b.person),amount=hits*AWARD_BONUS;
  await store.put(key,JSON.stringify(creditWallet(a,{day,kind:'awards',hits,amount})));
  bonus[b.person]=amount;
 }
 return {ok:true,season,revealed:true,bonus};
}
// Daily game rewards and Season Preview votes go into the active Börse season.
// Each vote pays 1 Taler the first time a cell is filled (each show once per
// person, changing or resetting pays nothing), so a whole preview filled in one sitting pays in full, up to 100.
// "earnvote:<gid>:<column>" = shows already paid.
const EARN_VOTE=1,EARN_VOTE_CAP=100;
function earnSeason(now){
 const year=Number(berlinDay(now).slice(0,4)),open=[];
 for(const y of [year-1,year,year+1])for(const name of Object.keys(SEASON_MONTH)){const w=stockWindow(name+' '+y,now);if(w.open)open.push([Date.parse(w.from),name+' '+y]);}
 return open.sort((a,b)=>b[0]-a[0])[0]?.[1]||null;
}
// only the preview of the coming season (until four weeks into it): an old preview pays nothing
function earnsVotes(tabTitle,now){
 const m=String(tabTitle).match(/(Winter|Frühling|Sommer|Herbst) (20\d{2})/);
 return !!m&&now<berlinMonthStart(Number(m[2]),SEASON_MONTH[m[1]])+28*86400000;
}
async function earnVotes(env,gid,tabTitle,titles,column){
 const now=Number(env.TEST_NOW)||Date.now();
 const season=earnSeason(now);
 if(!env.AWARDS||!season||!earnsVotes(tabTitle,now))return 0;
 const store=env.AWARDS,key='earnvote:'+gid+':'+column,paid=JSON.parse(await store.get(key)||'[]');
 const fresh=[...new Set(titles)].filter(t=>!paid.includes(t)).slice(0,Math.max(0,EARN_VOTE_CAP-paid.length));
 if(!fresh.length)return 0;
 await store.put(key,JSON.stringify([...paid,...fresh]));
 // MaRyo's column: both of its people
 const people=(SHARED_COLUMN[column]||[column]).filter(person=>AWARD_NAME.test(person));
 const payout={day:berlinDay(now),kind:'vote',amount:fresh.length*EARN_VOTE,count:fresh.length};
 for(const person of people){
  const walletKey='stock:'+season+':'+person;
  const account=JSON.parse(await store.get(walletKey)||'null')||newAccount(person);
  await store.put(walletKey,JSON.stringify(creditWallet(account,payout)));
 }
 return payout.amount*people.length;
}
async function earnGame(kind,body,env,now,request){
 const day=berlinDay(now),earned=gameTaler(kind,body);
 if(body.day!==day)fail(409,'Taler gibt es nur für das Rätsel von heute.');
 if(earned===null)fail(400,'Ungültiges Ergebnis.');
 const person=await verifiedPerson(request,env,body.person);
 const season=earnSeason(now);
 if(!season)fail(409,'Gerade wird an der Börse keine Season gehandelt.');
 const store=awardsStore(env),walletKey='stock:'+season+':'+person;
 const quiz=kind==='quiz', game=kind==='wordle'?'wordle-'+body.level:kind;
 const claimKey=quiz?'quiz-last:'+person:'game-last:'+game+':'+person;
 const [stored,legacyClaim,lastClaim]=await Promise.all([
  store.get(walletKey),quiz?store.get('earnquiz:'+person+':'+day):null,store.get(claimKey)
 ]);
 const account=JSON.parse(stored||'null')||newAccount(person);
 const walletDay=quiz?account.lastQuizDay:account.lastGameDays?.[game];
 if(legacyClaim!==null||lastClaim===day||walletDay===day)fail(409,'Das heutige Ergebnis ist schon gutgeschrieben.');
 const next=creditWallet(account,{day,kind,amount:earned,...(kind==='wordle'?{level:body.level}:{score:body.score})});
 await store.put(walletKey,JSON.stringify(quiz?{...next,lastQuizDay:day}
  :{...next,lastGameDays:{...account.lastGameDays,[game]:day}}));
 await store.put(claimKey,day);
 return {ok:true,person,earned};
}
// Anime-Börse (boerse.html): play money for the season's real anime, traded the whole season at the day's close
// (boerse-prices.json on the site, written daily by tools/boerse-prices.mjs; rules as in boerse-core.mjs).
// Open from 8 to 24 German time. Everyone starts with 1000 Taler; a trade costs a 1-Taler fee; a sale's money arrives the next day (T+1);
// selling more than you hold is a short sale, up to 1000 Taler in shorts; a show whose price fell 7 % or more
// today is halted for the day (circuit breaker). "stock:<season>:<person>" = { person, cash, pending: [{ amount,
// on }], holdings: { title: shares }, trades: [...] }. Holdings stay private until the season is over; the
// ranking by value is open to all.
const STOCK_CASH=1000,STOCK_FEE=1,STOCK_SHORT=1000,STOCK_DAYS=14*86400000;
const SEASON_MONTH={Winter:0,'Frühling':3,Sommer:6,Herbst:9};
// midnight German time on the 1st of a month (summer time from April to October), as in boerse-core.mjs
const berlinMonthStart=(year,month)=>{const y=year+Math.floor(month/12),m=month%12;return Date.UTC(y,m,1)-(m>=3&&m<=9?7200000:3600000);};
function stockWindow(season,now=Date.now()){
 const [name,year]=season.split(' ');
 const start=berlinMonthStart(Number(year),SEASON_MONTH[name]);
 const from=start-STOCK_DAYS,to=berlinMonthStart(Number(year),SEASON_MONTH[name]+3);
 return {from:new Date(from).toISOString(),to:new Date(to).toISOString(),open:now>=from&&now<to,over:now>=to};
}
const berlinDay=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date(t));
// opening hours: 8:00 to 24:00 German time, every day
const berlinHour=t=>Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',hourCycle:'h23'}).format(new Date(t)));
const marketOpen=t=>{const h=berlinHour(t);return h>=8&&h<24;};
const dayAfter=d=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+1);return x.toISOString().slice(0,10);};
const cents=n=>Math.round(n*100)/100;
let pricesCache=null;
async function stockPrices(env,season){
 const url=(env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'boerse-prices.json';
 // (tests move the clock with TEST_NOW: a new time reads the file again)
 if(!pricesCache||pricesCache.url!==url||pricesCache.testNow!==env.TEST_NOW||Date.now()-pricesCache.at>120000){
  const res=await fetch(url+'?'+Date.now());
  if(!res.ok)fail(503,'Die Kurse sind gerade nicht erreichbar.');
  pricesCache={url,testNow:env.TEST_NOW,at:Date.now(),file:await res.json()};
 }
 return pricesCache.file.seasons?.[season]||{days:[],shows:{}};
}
const latest=s=>new Map(Object.entries(s.shows||{}).map(([t,x])=>[t,x.closes?.[x.closes.length-1]??100]));
function settled(a,today){
 const ready=(a.pending||[]).filter(p=>p.on<=today);
 return {...a,cash:cents((a.cash??STOCK_CASH)+ready.reduce((n,p)=>n+p.amount,0)),pending:(a.pending||[]).filter(p=>p.on>today)};
}
const accountValue=(a,prices)=>cents((a.cash??STOCK_CASH)+(a.pending||[]).reduce((n,p)=>n+p.amount,0)+Object.entries(a.holdings||{}).reduce((n,[t,c])=>n+c*(prices.get(t)??100),0));
async function stockAccounts(env,season){
 const store=awardsStore(env),list=[];let cursor;
 do{const page=await store.list({prefix:'stock:'+season+':',cursor});
  for(const key of page.keys){try{const p=JSON.parse(await store.get(key.name)||'null');if(p?.person)list.push(p);}catch{}}
  cursor=page.list_complete?undefined:page.cursor;}while(cursor);
 return list;
}
async function stocksGet(url,env,now,request){
 const season=awardSeason(url.searchParams.get('season')),window=stockWindow(season,now),today=berlinDay(now);
 const [stored,priced]=await Promise.all([stockAccounts(env,season),stockPrices(env,season)]);
 // limit orders reached by a new close are filled and Sunday dividends paid now, for everyone (so the ranking is right too)
 const accounts=await Promise.all(stored.map(async a=>{const r=catchUp(a,priced);
  if(r.changed)await awardsStore(env).put('stock:'+season+':'+a.person,JSON.stringify(r.account));return r.account;}));
 const prices=latest(priced),person=str(url.searchParams.get('person'));
 const ranking=accounts.map(a=>({person:a.person,value:accountValue(a,prices)})).sort((x,y)=>y.value-x.value||x.person.localeCompare(y.person,'de'));
 // your own account only with your AniList login or PIN
 const me=person?await verifiedPerson(request,env,person):null;
 const mine=me?accounts.find(a=>a.person===me)||newAccount(me):null;
 return {season,...window,today,market:marketOpen(now),cash:STOCK_CASH,fee:STOCK_FEE,shortLimit:STOCK_SHORT,ranking,
  account:mine?settled(mine,today):null,
  ...(window.over&&{portfolios:accounts.map(a=>({person:a.person,holdings:a.holdings||{},trades:a.trades||[]}))})};
}
// one trade on an account (settled for that day): buy from cash plus the fee, a sale's money the next day,
// shorts up to 1000 Taler; extra goes into the trade record (a filled limit order: { limit })
function applyTrade(account,{title,qty,price,day,prices,extra={}}){
 const a=settled(account,day);
 const holdings={...(a.holdings||{})},after=(holdings[title]||0)+qty;
 if(qty>0){
  const cost=cents(qty*price+STOCK_FEE);
  if(cost>a.cash+1e-9)fail(400,'Nicht genug verfügbare Taler (Verkäufe werden erst am nächsten Tag gutgeschrieben).');
  a.cash=cents(a.cash-cost);
 }else a.pending=[...a.pending,{amount:cents(-qty*price-STOCK_FEE),on:dayAfter(day)}];
 if(after)holdings[title]=after;else delete holdings[title];
 const shorts=Object.entries(holdings).reduce((n,[t,c])=>n+(c<0?-c*((t===title?price:prices.get(t))??100):0),0);
 if(shorts>STOCK_SHORT+1e-9)fail(400,'Leerverkäufe höchstens bis 1000 Taler.');
 return {...a,holdings,trades:[...(a.trades||[]),{day,title,qty,price,fee:STOCK_FEE,...extra}].slice(-200)};
}
const newAccount=person=>({person,cash:STOCK_CASH,pending:[],holdings:{},trades:[]});
// Limit orders: "buy when the close is at or below", "sell when at or above". Checked against every close from
// the day the order was placed on (a day's close is set after midnight); the first close that reaches the limit
// fills it at that close. Filled or failed orders go to orderLog (the last 20). Runs whenever the Börse is read.
const STOCK_ORDERS=10;
// Dividends (boerse-prices.json "dividends": [{ day: a Sunday, rates: { title: 0.005–0.02 } }]): paid once per
// account and Sunday on the shares held at that day's close (from the trades), at that close; a short pays it.
// The payouts are kept in "payouts" (the last 60), the paid Sundays in "paidDividends".
function payDividends(account,priced){
 const paid=new Set(account.paidDividends||[]),todo=(priced.dividends||[]).filter(d=>d?.day&&!paid.has(d.day));
 if(!todo.length)return {account,changed:false};
 let cash=account.cash??STOCK_CASH;const payouts=[...(account.payouts||[])];
 for(const d of todo){
  const held={};for(const t of account.trades||[])if(t.day<=d.day)held[t.title]=(held[t.title]||0)+t.qty;
  const i=(priced.days||[]).indexOf(d.day);
  for(const [title,rate] of Object.entries(d.rates||{})){
   const shares=held[title]||0,close=priced.shows?.[title]?.closes?.[i];
   if(!shares||!(close>0)||!(rate>0))continue;
   const amount=cents(shares*close*rate);
   if(!amount)continue;
   cash=cents(cash+amount);payouts.push({day:d.day,title,shares,amount,kind:'dividend'});
  }
  paid.add(d.day);
 }
 return {account:{...account,cash,payouts:payouts.slice(-60),paidDividends:[...paid].sort().slice(-30)},changed:true};
}
// everything due since the last visit: limit orders reached by a close, then the Sunday dividends
function catchUp(account,priced){
 const a=fillOrders(account,priced),b=payDividends(a.account,priced);
 return {account:b.account,changed:a.changed||b.changed};
}
function fillOrders(account,priced){
 if(!account.orders?.length)return {account,changed:false};
 const days=priced.days||[],prices=latest(priced);
 let a=account;const open=[],log=[...(account.orderLog||[])];
 for(const o of account.orders){
  const show=priced.shows?.[o.title];
  const i=show?days.findIndex((d,k)=>d>=o.placed&&show.closes?.[k]!=null&&(o.qty>0?show.closes[k]<=o.limit:show.closes[k]>=o.limit)):-1;
  if(i<0){open.push(o);continue;}
  const day=days[i],price=show.closes[i];
  try{a=applyTrade(a,{title:o.title,qty:o.qty,price,day,prices,extra:{limit:o.limit}});log.push({...o,status:'filled',day,price});}
  catch(e){log.push({...o,status:'failed',day,price,reason:e.message});}
 }
 return {account:{...a,orders:open,orderLog:log.slice(-20)},changed:true};
}
async function stocksTrade(body,env,now,request){
 const season=awardSeason(body.season),title=awardTitle(body.title),qty=body.qty;
 const person=await verifiedPerson(request,env,body.person);
 if(!stockWindow(season,now).open)fail(409,'Für diese Season wird gerade nicht gehandelt.');
 if(!marketOpen(now))fail(409,'Die Börse ist geschlossen: gehandelt wird von 8 bis 24 Uhr.');
 if(!Number.isInteger(qty)||qty===0||Math.abs(qty)>50)fail(400,'Ungültige Anzahl.');
 const priced=await stockPrices(env,season),show=priced.shows?.[title];
 if(!show?.closes?.length)fail(400,'Diese Serie wird nicht gehandelt.');
 const today=berlinDay(now),price=show.closes[show.closes.length-1];
 if(show.halted===today)fail(409,'Handel ausgesetzt: Kurs heute um 7 % oder mehr gefallen (Circuit Breaker).');
 const store=awardsStore(env),key='stock:'+season+':'+person;
 const {account:a}=catchUp(JSON.parse(await store.get(key)||'null')||newAccount(person),priced);
 const next={...applyTrade(a,{title,qty,price,day:today,prices:latest(priced)}),person};
 await store.put(key,JSON.stringify(next));
 // The trade is already committed. A price-statistics failure must not invite a second trade.
 await noteFlow(store,season,today,title,qty).catch(() => console.warn('Börse: trade saved, flow update failed'));
 return {ok:true,account:settled(next,today),price};
}
// U: the day's net shares per show (orders at the current price), read by the daily close (tools/boerse-prices.mjs):
// buying pushes the next close up, selling down, at most ±5 % a day (boerse-core.mjs nextClose)
async function noteFlow(store,season,day,title,qty){
 const key='flow:'+season+':'+day,flow=JSON.parse(await store.get(key)||'{}');
 flow[title]=(flow[title]||0)+qty;
 await store.put(key,JSON.stringify(flow),{expirationTtl:60*86400});
}
async function stocksFlow(url,env){
 const season=awardSeason(url.searchParams.get('season')),day=str(url.searchParams.get('day'));
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))fail(400,'Ungültiger Tag.');
 return {season,day,flow:JSON.parse(await awardsStore(env).get('flow:'+season+':'+day)||'{}')};
}
// a limit order: placed any time while the season is traded (also outside opening hours), at most 10 open
async function stocksOrder(body,env,now,request,cancel){
 const season=awardSeason(body.season),person=await verifiedPerson(request,env,body.person);
 const store=awardsStore(env),key='stock:'+season+':'+person,today=berlinDay(now);
 const priced=await stockPrices(env,season);
 let {account:a}=catchUp(JSON.parse(await store.get(key)||'null')||newAccount(person),priced);
 if(cancel){
  const id=str(body.id);
  if(!(a.orders||[]).some(o=>o.id===id))fail(404,'Diese Order gibt es nicht (mehr). Vielleicht wurde sie schon ausgeführt.');
  a={...a,orders:a.orders.filter(o=>o.id!==id)};
 }else{
  if(!stockWindow(season,now).open)fail(409,'Für diese Season wird gerade nicht gehandelt.');
  const title=awardTitle(body.title),qty=body.qty,limit=Number(body.limit);
  if(!Number.isInteger(qty)||qty===0||Math.abs(qty)>50)fail(400,'Ungültige Anzahl.');
  if(!Number.isFinite(limit)||limit<1||limit>100000)fail(400,'Ungültiges Limit.');
  const show=priced.shows?.[title];
  if(!show?.closes?.length)fail(400,'Diese Serie wird nicht gehandelt.');
  const price=show.closes[show.closes.length-1];
  if(qty>0?price<=limit:price>=limit)fail(409,'Der Kurs erreicht dein Limit schon: '+(qty>0?'kauf':'verkauf')+' einfach direkt.');
  if((a.orders||[]).length>=STOCK_ORDERS)fail(429,'Höchstens 10 offene Orders.');
  a={...a,orders:[...(a.orders||[]),{id:crypto.randomUUID().slice(0,8),title,qty,limit:cents(limit),placed:today}]};
 }
 const next={...a,person};
 await store.put(key,JSON.stringify(next));
 return {ok:true,account:settled(next,today)};
}
// Wrong streaming links (U45, reported from the weekly plan; the repair queue N55 reads them), in KV (binding
// AWARDS, prefix "report:"): { id, at, status: 'pending' | 'fixed' | 'rejected', anilistId, title, service, url,
// suggestion?, note?, resolvedAt?, resolution? }. POST /reports adds one, GET /reports[?status=] lists them
// (newest first), POST /reports/resolve { id, status, resolution? } closes one.
const REPORT_STATUS=['pending','fixed','rejected'];
const httpsUrl=v=>{const u=str(v);if(!u)return '';if(u.length>400||!/^https:\/\/[^\s<>"]+$/.test(u))fail(400,'Ungültiger Link.');return u;};
const shortText=(v,max,what)=>{const t=str(v);if(t.length>max||/[<>]/.test(t))fail(400,'Ungültige Angabe: '+what+'.');return t;};
async function reportsList(env,status){
 const store=awardsStore(env),out=[];let cursor;
 do{const page=await store.list({prefix:'report:',cursor});
  for(const key of page.keys){try{const r=JSON.parse(await store.get(key.name)||'null');if(r&&(!status||r.status===status))out.push(r);}catch{}}
  cursor=page.list_complete?undefined:page.cursor;}while(cursor);
 return out.sort((a,b)=>b.at.localeCompare(a.at));
}
async function reportAdd(body,env){
 const anilistId=Number(body.anilistId);
 if(!Number.isSafeInteger(anilistId)||anilistId<=0)fail(400,'Ungültige Serie.');
 const report={id:crypto.randomUUID().slice(0,12),at:new Date().toISOString(),status:'pending',anilistId,
  title:shortText(body.title,200,'Titel'),service:shortText(body.service,40,'Dienst'),url:httpsUrl(body.url)};
 if(!report.title||!report.service||!report.url)fail(400,'Serie, Dienst und Link angeben.');
 const suggestion=httpsUrl(body.suggestion),note=shortText(body.note,300,'Notiz');
 if(suggestion)report.suggestion=suggestion;if(note)report.note=note;
 const pending=await reportsList(env,'pending');
 if(pending.length>=200)fail(429,'Zu viele offene Meldungen.');
 if(pending.some(r=>r.anilistId===anilistId&&r.url===report.url&&(r.suggestion||'')===(report.suggestion||'')))return {ok:true,duplicate:true};
 await awardsStore(env).put('report:'+report.id,JSON.stringify(report));
 return {ok:true,id:report.id};
}
async function reportResolve(body,env){
 const id=str(body.id),status=str(body.status);
 if(!/^[a-f0-9-]{6,40}$/.test(id)||!REPORT_STATUS.includes(status))fail(400,'Ungültige Angabe.');
 const store=awardsStore(env),old=JSON.parse(await store.get('report:'+id)||'null');
 if(!old)fail(404,'Meldung nicht gefunden.');
 const resolution=shortText(body.resolution,300,'Lösung');
 const next={...old,status,...(status==='pending'?{}:{resolvedAt:new Date().toISOString()}),...(resolution&&{resolution})};
 await store.put('report:'+id,JSON.stringify(next));
 return {ok:true,report:next};
}
// Advent answers: one independent key per door and verified person, so friends never overwrite each other.
function adventDoor(year,door,now){
 if(Number(year)!==2026||!/^([0-9]|1[0-9]|2[0-4])$/.test(String(door)))fail(400,'Ungültiges Türchen.');
 const day=Number(door);
 if(day&&berlinDay(now)<'2026-12-'+String(day).padStart(2,'0'))fail(403,'Dieses Türchen ist noch geschlossen.');
 return {year:2026,door:day,prefix:'advent:2026:'+day+':'};
}
async function adventGet(url,env,now){
 const {year,door,prefix}=adventDoor(url.searchParams.get('year'),url.searchParams.get('door'),now);
 const store=awardsStore(env),answers=[];let cursor;
 do {const page=await store.list({prefix,...(cursor&&{cursor})});
  for(const key of page.keys){let a;try{a=JSON.parse(await store.get(key.name)||'null');}catch{}if(a&&typeof a.person==='string'&&typeof a.text==='string')answers.push({person:a.person,text:a.text,updatedAt:a.updatedAt});}
  cursor=page.list_complete?undefined:page.cursor;
 }while(cursor);
 return {year,door,answers:answers.sort((a,b)=>a.person.localeCompare(b.person,'de'))};
}
async function adventSave(body,env,now,request){
 const {year,door,prefix}=adventDoor(body.year,body.door,now);
 if(typeof body.text!=='string'||!body.text.trim()||body.text.length>1000)fail(400,'Bitte schreib eine Antwort mit höchstens 1000 Zeichen.');
 const person=await verifiedPerson(request,env,body.person);
 const answer={person,text:body.text.trim(),updatedAt:new Date(now).toISOString()};
 await awardsStore(env).put(prefix+person,JSON.stringify(answer));
 return {ok:true,year,door,answer};
}

// Troddl reviews (troddl.html): every person reviews under a pen name they choose. One KV record per person
// (troddl:<person>) with the pen name and their reviews, so nobody's save can overwrite someone else's.
// Reads give pen names only, never who is behind them; "mine" marks the caller's own when they are confirmed.
const REVIEW_MIN=300,REVIEW_MAX=6000,PEN=/^[\p{L}\p{N}][\p{L}\p{N} .,'’&!?:+\-]{1,30}[\p{L}\p{N}.!?']$/u;
async function troddlAll(env){
 const store=awardsStore(env),out=[];let cursor;
 do {const page=await store.list({prefix:'troddl:',...(cursor&&{cursor})});
  for(const key of page.keys){try{const r=JSON.parse(await store.get(key.name)||'null');if(r?.person)out.push(r);}catch{}}
  cursor=page.list_complete?undefined:page.cursor;
 }while(cursor);
 return out;
}
const troddlRecord=async(env,person)=>JSON.parse(await awardsStore(env).get('troddl:'+person)||'null')||{person,pen:'',reviews:[]};
// Reactions on a review (👍 😂 🤔): counts for everyone, your own for you; who reacted is never sent out.
// A review is named by a random id (never by its author): reviews from before get one on the next read.
const REACTIONS=['👍','😂','🤔'];
const newReviewId=()=>crypto.randomUUID().replace(/-/g,'').slice(0,16);
async function giveIds(env,all){
 for(const r of all)if((r.reviews||[]).some(v=>!v.id)){r.reviews=r.reviews.map(v=>v.id?v:{...v,id:newReviewId()});await awardsStore(env).put('troddl:'+r.person,JSON.stringify(r));}
}
const reactionsOut=(v,me)=>{const out={},mine=[];for(const e of REACTIONS){const who=v.reactions?.[e]||[];if(who.length)out[e]=who.length;if(me&&who.includes(me))mine.push(e);}return {reactions:out,...(mine.length&&{myReactions:mine})};};
async function troddlGet(url,env,request){
 const all=await troddlAll(env);let me='';
 await giveIds(env,all);
 const claimed=str(url.searchParams.get('person'));
 if(claimed){try{me=await verifiedPerson(request,env,claimed);}catch{me='';}}
 const reviews=[];
 for(const r of all)if(r.pen)for(const {reactions,...v} of r.reviews||[])reviews.push({...v,...reactionsOut({reactions},me),pen:r.pen,...(r.person===me&&{mine:true})});
 const mine=me?all.find(r=>r.person===me):null;
 return {reviews:reviews.sort((a,b)=>String(b.at).localeCompare(String(a.at))),...(me&&{me:{person:me,pen:mine?.pen||''}})};
}
async function troddlReact(body,env,request){
 const person=await verifiedPerson(request,env,body.person),id=str(body.id),emoji=str(body.emoji);
 if(!/^[0-9a-f]{16}$/.test(id))fail(400,'Ungültige Review.');
 if(!REACTIONS.includes(emoji))fail(400,'Ungültige Reaktion.');
 const all=await troddlAll(env);
 const record=all.find(r=>(r.reviews||[]).some(v=>v.id===id));
 if(!record)fail(404,'Die Review gibt es nicht mehr.');
 if(record.person===person)fail(400,'Auf die eigene Review kannst du nicht reagieren.');
 const review=record.reviews.find(v=>v.id===id),who=new Set(review.reactions?.[emoji]||[]);
 if(who.has(person))who.delete(person);else who.add(person);
 review.reactions={...review.reactions,[emoji]:[...who]};
 if(!who.size)delete review.reactions[emoji];
 if(!Object.keys(review.reactions).length)delete review.reactions;
 await awardsStore(env).put('troddl:'+record.person,JSON.stringify(record));
 return {ok:true,id,...reactionsOut(review,person)};
}
async function troddlPen(body,env,request){
 const person=await verifiedPerson(request,env,body.person),pen=str(body.pen).replace(/\s+/g,' ');
 if(!PEN.test(pen))fail(400,'Der Name braucht 3 bis 32 Zeichen: Buchstaben, Zahlen, Leerzeichen und . , \' & ! ? : + -');
 const taken=(await troddlAll(env)).find(r=>r.person!==person&&r.pen&&r.pen.toLocaleLowerCase('de')===pen.toLocaleLowerCase('de'));
 if(taken)fail(409,'Diesen Namen hat schon jemand.');
 const record=await troddlRecord(env,person);
 await awardsStore(env).put('troddl:'+person,JSON.stringify({...record,pen}));
 return {ok:true,pen};
}
async function troddlSave(body,env,request,now,remove){
 const person=await verifiedPerson(request,env,body.person),mediaId=Number(body.mediaId);
 if(!Number.isSafeInteger(mediaId)||mediaId<=0)fail(400,'Ungültige Serie.');
 const record=await troddlRecord(env,person),reviews=(record.reviews||[]).filter(r=>r.mediaId!==mediaId);
 if(remove){await awardsStore(env).put('troddl:'+person,JSON.stringify({...record,reviews}));return {ok:true};}
 if(!record.pen)fail(400,'Leg zuerst deinen Kritiker-Namen fest.');
 const score=Number(body.score),text=typeof body.text==='string'?body.text.trim():'',title=str(body.title).slice(0,200),season=str(body.season).slice(0,30);
 if(!Number.isInteger(score)||score<0||score>100)fail(400,'Die Wertung ist eine ganze Zahl von 0 bis 100.');
 if(text.length<REVIEW_MIN)fail(400,'Eine richtige Review hat mindestens '+REVIEW_MIN+' Zeichen.');
 if(text.length>REVIEW_MAX)fail(400,'Höchstens '+REVIEW_MAX+' Zeichen.');
 if(!title)fail(400,'Titel fehlt.');
 const cover=/^https:\/\/s4\.anilist\.co\/[\w./-]+$/.test(str(body.cover))?str(body.cover):'';
 const old=(record.reviews||[]).find(r=>r.mediaId===mediaId),at=new Date(now).toISOString();
 const review={id:old?.id||newReviewId(),mediaId,title,cover,season,score,text,at:old?.at||at,...(old&&{editedAt:at}),...(old?.reactions&&{reactions:old.reactions})};
 await awardsStore(env).put('troddl:'+person,JSON.stringify({...record,reviews:[...reviews,review]}));
 const {reactions,...shown}=review;
 return {ok:true,review:{...shown,...reactionsOut(review,person),pen:record.pen,mine:true}};
}

// Group games: sealed pre-season predictions and a one-person-one-team anime draft.
// One shared storage record per season and game; Durable Object serializes writes.
// Draft scores are computed from current public AniList ratings on the client, not stored as truth.
const CLUB_SEASON=/^(Winter|Frühling|Sommer|Herbst) (20\d{2})$/;
const CLUB_MONTH={Winter:0,'Frühling':3,Sommer:6,Herbst:9};
const CLUB_CATEGORIES=['favorite','surprise','disappointment','underdog'];
const clubSequelTitle = title => /(?:\b(?:season|staffel|part|cour|saison)\s*(?:[2-9]|1[0-9])\b|\b(?:[2-9](?:nd|rd|th)?|1[0-9](?:th)?)\s*(?:season|part|cour)\b|\b(?:second|third|fourth|fifth)\s+season\b|\b(?:II|III|IV|V)\s*$)/i.test(String(title||''));
// Sequels (AniList PREQUEL) per season come from the site's season-sequels.json, worked out on GitHub: AniList
// turns away requests from Cloudflare, so the helper can't ask it. Without that list only the titles are checked.
async function clubCheckSequels(env,season,ids){
  if(!ids.length)return new Set();
  const m=clubSeason(season).season.match(CLUB_SEASON);
  const part={Winter:'winter','Frühling':'spring',Sommer:'summer',Herbst:'fall'}[m[1]]+'-'+m[2];
  let list=null;
  try{
    const res=await fetch((env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'season-sequels.json',{signal:AbortSignal.timeout(10000)});
    if(res.ok)list=(await res.json().catch(()=>null))?.seasons?.[part];
  }catch{}
  const known=new Set(Array.isArray(list)?list.map(Number):[]);
  return new Set(ids.filter(id=>known.has(id)));
}
function clubSeason(value){
 const season=str(value),m=season.match(CLUB_SEASON);
 if(!m)fail(400,'Ungültige Season.');
 const start=Date.UTC(Number(m[2]),CLUB_MONTH[m[1]],1);
 return {season,start,end:Date.UTC(Number(m[2]),CLUB_MONTH[m[1]]+3,1)};
}
const clubKey=(kind,season)=>'club:'+kind+':'+season;
async function clubState(env,kind,season){
 const raw=await awardsStore(env).get(clubKey(kind,season));
 try{return JSON.parse(raw||'null')||{entries:{},updated:null};}catch{return {entries:{},updated:null};}
}
function clubPublic(kind,season,now,state){
 const info=clubSeason(season);
 if(kind==='jar'){
  const submitted=Object.keys(state.entries||{}).sort((a,b)=>a.localeCompare(b,'de'));
  return {kind,season,opensAt:info.end,locked:now>=info.start,revealed:now>=info.end,
   submitted,entries:now>=info.end?state.entries:{},updated:state.updated||null};
 }
 return {kind,season,locked:now>=info.start,teams:state.entries||{},updated:state.updated||null};
}
// a show only counts as started before the season when that is certain: LiveChart's precision 2 is just the month
// ("December 2026" is stored as 1 December, so the end of the month counts), 1 only the year or season
const startedBefore=(item,limit)=>{const p=Number(item?.premiere)*1000,precision=Number(item?.precision);
 if(!(p>0)||precision===1)return false;
 if(precision===2){const d=new Date(p+12*3600000);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)<=limit;}
 return p<limit;};
async function clubCatalog(env,season){
 // Validate picks against the actual site's published anime catalogue (no arbitrary IDs).
 const m=clubSeason(season).season.match(CLUB_SEASON);
 const part={Winter:'winter','Frühling':'spring',Sommer:'summer',Herbst:'fall'}[m[1]]+'-'+m[2];
 const base=env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/';
 let response;
 try{response=await fetch(base+'seasons.json',{signal:AbortSignal.timeout(10000)});}catch{fail(503,'Season-Katalog ist gerade nicht erreichbar.');}
 if(!response.ok)fail(503,'Season-Katalog ist gerade nicht erreichbar.');
 const seasons=(await response.json().catch(()=>({})))?.seasons,items=seasons?.[part];
 if(!Array.isArray(items))fail(400,'Für diese Season gibt es noch keinen Anime-Katalog.');
 const idOf=item=>Number(str(item?.cover).match(/\/cover\/(?:small|medium|large)\/bx?(\d+)-/)?.[1])||0;
 // leftovers from the season before (second cours, shows that started in the autumn) don't count, as on the page
 const order=['winter','spring','summer','fall'],[name,year]=part.split('-'),i=order.indexOf(name);
 const prior=seasons?.[i?order[i-1]+'-'+year:'fall-'+(Number(year)-1)];
 const before=new Set((Array.isArray(prior)?prior:[]).map(idOf).filter(Boolean));
 const early=clubSeason(season).start-14*86400000;
 const ids=new Map();
 for(const item of items){
  const id=idOf(item);
  if(id&&!before.has(id)&&!startedBefore(item,early))ids.set(id,item);
 }
 return ids;
}
async function clubWrite(body,request,env,now){
 if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
 const kind=str(body.kind);
 if(!['jar','draft'].includes(kind))fail(400,'Unbekanntes Gruppenspiel.');
 const {season,start}=clubSeason(body.season);
 if(now>=start)fail(409,'Diese Season hat bereits begonnen. Beiträge sind gesperrt.');
 const person=await verifiedPerson(request,env,body.person);
 const state=await clubState(env,kind,season);
 const catalog=await clubCatalog(env,season);
 if(kind==='jar'){
  const picks=body.picks;
  if(!picks||typeof picks!=='object'||Array.isArray(picks)||Object.keys(picks).some(k=>!CLUB_CATEGORIES.includes(k)))
   fail(400,'Ungültige Vorhersagen.');
  const clean={};
  for(const category of CLUB_CATEGORIES){
   const id=Number(picks[category]);
   if(!Number.isSafeInteger(id)||!catalog.has(id))fail(400,'Wähle für jede Kategorie einen Anime aus dieser Season.');
   clean[category]=id;
  }
  state.entries[person]=clean;
 }else{
  const ids=body.ids;
  if(!Array.isArray(ids)||ids.length>4||new Set(ids).size!==ids.length||
   ids.some(id=>!Number.isSafeInteger(id)||!catalog.has(id)))fail(400,'Maximal vier verschiedene Season-Anime auswählen.');
  for(const id of ids){
    const item=catalog.get(id);
    if(clubSequelTitle(item?.english)||clubSequelTitle(item?.romaji))
      fail(400,'Fortsetzungen sind vom Anime Draft ausgeschlossen.');
  }
  const sequelIds=await clubCheckSequels(env,season,ids);
  if(sequelIds.size)fail(400,'Fortsetzungen (AniList-Vorgängerbeziehung) sind vom Anime Draft ausgeschlossen.');
  for(const [owner,team] of Object.entries(state.entries))if(owner!==person)
   for(const id of ids)if((team||[]).includes(id))fail(409,'Ein Anime wurde gerade von einer anderen Person gedraftet.');
  state.entries[person]=ids;
 }
 state.updated=new Date(now).toISOString();
 await awardsStore(env).put(clubKey(kind,season),JSON.stringify(state));
 return {...clubPublic(kind,season,now,state),ok:true};
}

const handler = {
 async fetch(request,env){
  const origin=request.headers.get('Origin')||'';
  const cors=originHeaders(origin,env);
  if(!cors)return json({error:'Origin nicht zugelassen.'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  const path=new URL(request.url).pathname.replace(/\/$/,'');
  try{
   if((path==='/wordle-solver/access'&&request.method==='GET')||(path==='/wordle-solver/solve'&&request.method==='POST')){
    await solverOwner(request);
    if(request.method==='GET')return json({ok:true},200,cors);
    const raw=await request.text();if(raw.length>8192)fail(413,'Anfrage zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Eingabe.');}
    return json(await solveWordle(body,env),200,cors);
   }
   if(request.method==='GET'&&path==='/health')return json({ok:true},200,cors);
   if(request.method==='GET'&&path==='/club'){
    await authorized(request,env);
    const url=new URL(request.url),kind=str(url.searchParams.get('kind'));
    if(!['jar','draft'].includes(kind))fail(400,'Unbekanntes Gruppenspiel.');
    const season=clubSeason(url.searchParams.get('season')).season;
    const now=Number(env.TEST_NOW)||Date.now();
    return json(clubPublic(kind,season,now,await clubState(env,kind,season)),200,cors);
   }
   if(request.method==='POST'&&path==='/club'){
    if(Number(request.headers.get('Content-Length')||0)>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    return json(await clubWrite(body,request,env,Number(env.TEST_NOW)||Date.now()),200,cors);
   }

   if(request.method==='POST'&&path==='/stocks/reset'){
    const secret=env.BOERSE_RESET_KEY, supplied=request.headers.get('X-Borse-Reset-Key');
    if(!secret||supplied!==secret)fail(403,'Kein Zugriff auf den Börsen-Reset.');
    if(!env.resetWallets)fail(503,'Der Börsenspeicher ist nicht eingerichtet.');
    const season=awardSeason((await request.json())?.season);
    await env.resetWallets(season);
    return json({ok:true,season},200,cors);
   }
   if(request.method==='GET'&&path==='/access'){
    await authorized(request,env);
    return json({ok:true},200,cors);
   }
   if(request.method==='POST'&&path==='/vote'){
    if(Number(request.headers.get('Content-Length')||0)>2048)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await saveVote(body,env),200,cors);
   }
   if(request.method==='GET'&&path==='/awards'){
    await authorized(request,env);
    return json(await awardsGet(new URL(request.url),env),200,cors);
   }
   if(request.method==='GET'&&path==='/awards/ceddl'){
    return json({candidates:await ceddlList(env,awardSeason(new URL(request.url).searchParams.get('season')))},200,cors);
   }
   if(request.method==='POST'&&(path==='/awards/ceddl'||path==='/awards/ceddl/remove')){
    if(Number(request.headers.get('Content-Length')||0)>2048)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await ceddlChange(body,env,path==='/awards/ceddl/remove'),200,cors);
   }
   if(request.method==='POST'&&(path==='/awards/ballot'||path==='/awards/reveal')){
    // a full ballot: 22 categories × 3 places
    if(Number(request.headers.get('Content-Length')||0)>32768)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(path==='/awards/ballot'?await awardsBallot(body,env,request):await awardsReveal(body,env),200,cors);
   }
   if(request.method==='GET'&&path==='/identity'){
    await authorized(request,env);
    return json(await identityInfo(new URL(request.url),env),200,cors);
   }
   if(request.method==='POST'&&(path==='/identity/check'||path==='/identity/pin-reset')){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    if(path==='/identity/pin-reset')return json(await pinReset(request,body,env),200,cors);
    return json({ok:true,person:await verifiedPerson(request,env,body.person)},200,cors);
   }
   if(path==='/advent/answers'&&(request.method==='GET'||request.method==='POST')){
    await authorized(request,env);
    const now=Number(env.TEST_NOW)||Date.now();
    if(request.method==='GET')return json(await adventGet(new URL(request.url),env,now),200,cors);
    const raw=await request.text();if(raw.length>8192)fail(413,'Anfrage zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await adventSave(body,env,now,request),200,cors);
   }
   if(request.method==='GET'&&path==='/troddl'){
    await authorized(request,env);
    return json(await troddlGet(new URL(request.url),env,request),200,cors);
   }
   if(request.method==='POST'&&(path==='/troddl/pen'||path==='/troddl/review'||path==='/troddl/review/delete'||path==='/troddl/react')){
    const raw=await request.text();if(raw.length>16384)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    const now=Number(env.TEST_NOW)||Date.now();
    return json(path==='/troddl/pen'?await troddlPen(body,env,request):path==='/troddl/react'?await troddlReact(body,env,request):await troddlSave(body,env,request,now,path==='/troddl/review/delete'),200,cors);
   }
   if(request.method==='POST'&&path==='/vote/earn'){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await voteEarn(body,env),200,cors);
   }
   const earnKind=path.match(/^\/stocks\/earn\/(quiz|cover|wordle)$/)?.[1];
   if(request.method==='POST'&&earnKind){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await earnGame(earnKind,body,env,Number(env.TEST_NOW)||Date.now(),request),200,cors);
   }
   if(request.method==='GET'&&path==='/stocks/flow'){
    await authorized(request,env);
    return json(await stocksFlow(new URL(request.url),env),200,cors);
   }
   if(request.method==='GET'&&path==='/stocks'){
    await authorized(request,env);
    return json(await stocksGet(new URL(request.url),env,Number(env.TEST_NOW)||Date.now(),request),200,cors);
   }
   if(request.method==='POST'&&(path==='/stocks/trade'||path==='/stocks/order'||path==='/stocks/order/cancel')){
    if(Number(request.headers.get('Content-Length')||0)>2048)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    const now=Number(env.TEST_NOW)||Date.now();
    return json(path==='/stocks/trade'?await stocksTrade(body,env,now,request):await stocksOrder(body,env,now,request,path==='/stocks/order/cancel'),200,cors);
   }
   if(request.method==='GET'&&path==='/reports'){
    await authorized(request,env);
    const status=new URL(request.url).searchParams.get('status');
    if(status&&!REPORT_STATUS.includes(status))fail(400,'Ungültiger Status.');
    return json({reports:await reportsList(env,status)},200,cors);
   }
   if(request.method==='POST'&&(path==='/reports'||path==='/reports/resolve')){
    if(Number(request.headers.get('Content-Length')||0)>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(path==='/reports'?await reportAdd(body,env):await reportResolve(body,env),200,cors);
   }
   return json({error:'Nicht gefunden.'},404,cors);
  }catch(error){return json({error:error?.status?error.message:'Die Abstimmung konnte nicht verarbeitet werden.'},error?.status||500,cors);}
 }
};

// Keep wallet updates, payout receipts, and Awards reveal state in one ordered,
// strongly consistent store. Existing records are read from KV until first changed.
const ledgerPaths = new Set(['/club','/vote','/vote/earn','/awards','/awards/ballot','/awards/reveal',
 '/stocks','/stocks/flow','/stocks/trade','/stocks/order','/stocks/order/cancel','/stocks/earn/quiz','/stocks/earn/cover','/stocks/earn/wordle','/stocks/reset']);
const ledgerRecord = key => /^(stock|flow|earnvote|quiz-last|game-last|meta|ballot|club):/.test(key);

export class WalletLedger {
 constructor(state, env) {
  this.storage = state.storage;
  this.env = env;
  this.queue = Promise.resolve();
 }
 fetch(request) {
  const job = this.queue.then(() => this.handle(request));
  this.queue = job.catch(() => {});
  return job;
 }
 async handle(request) {
  const storage = this.storage, legacy = this.env.AWARDS, staged = new Map();
  const isReset = key => key.startsWith('stock:') && storage.get('reset:'+key.split(':')[1]);
  const store = {
   async get(key) {
    if(!ledgerRecord(key))return legacy.get(key);
    if(staged.has(key))return staged.get(key);
    const value=await storage.get(key);
    return value ?? (await isReset(key) ? null : await legacy.get(key));
   },
   async put(key,value,options) {
    if(ledgerRecord(key))staged.set(key,value);
    else await legacy.put(key,value,options);
   },
   delete: key => legacy.delete(key),
   async list(options) {
    const {prefix}=options;
    if(!ledgerRecord(prefix))return legacy.list(options);
    const keys=new Set();
    if(!await isReset(prefix)){
     let cursor;
     do {
      const page=await legacy.list({prefix,...(cursor&&{cursor})});
      for(const {name} of page.keys)keys.add(name);
      cursor=page.list_complete ? undefined : page.cursor;
     }while(cursor);
    }
    for(const key of (await storage.list({prefix})).keys())keys.add(key);
    for(const key of staged.keys())if(key.startsWith(prefix))keys.add(key);
    return {keys:[...keys].map(name=>({name})),list_complete:true};
   }
  };
  const resetWallets = async season => {
   // A reset marker also hides wallets in the legacy KV fallback.
   const prefix='stock:'+season+':',today=berlinDay(Number(this.env.TEST_NOW)||Date.now());
   const {keys}=await store.list({prefix});
   const wallets=await Promise.all(keys.map(({name})=>store.get(name).then(value=>JSON.parse(value||'null'))));
   await storage.transaction(async txn=>{
    for(const wallet of wallets)if(wallet?.lastQuizDay===today)await txn.put('quiz-last:'+wallet.person,today);
    const localKeys=[...(await txn.list({prefix})).keys()];
    for(let i=0;i<localKeys.length;i+=128)await txn.delete(localKeys.slice(i,i+128));
    await txn.put('reset:'+season,true);
   });
  };
  const walletBatch=async action=>{
   const before=new Map(staged);
   try{return await action();}
   catch(error){staged.clear();for(const [key,value] of before)staged.set(key,value);throw error;}
  };
  const response=await handler.fetch(request,{...this.env,AWARDS:legacy&&store,resetWallets,walletBatch});
  if(response.ok&&staged.size){
   try{await storage.transaction(async txn=>{
    for(const [key,value] of staged)await txn.put(key,value);
   });}catch{
    const headers=originHeaders(request.headers.get('Origin')||'',this.env);
    if(new URL(request.url).pathname.replace(/\/$/,'')==='/vote'){
     // The sheet vote already saved. Leave its reward eligible for retry.
     const {earned,...vote}=await response.json();
     return json(vote,200,headers);
    }
    return json({error:'Die Börsenänderung konnte nicht gespeichert werden. Bitte erneut versuchen.'},503,headers);
   }
  }
  return response;
 }
}

export default {
 fetch(request,env) {
  const path=new URL(request.url).pathname.replace(/\/$/,'');
  if(env.WALLET_LEDGER && request.method!=='OPTIONS' && ledgerPaths.has(path))
   return env.WALLET_LEDGER.get(env.WALLET_LEDGER.idFromName('anime-boerse')).fetch(request);
  return handler.fetch(request,env);
 }
};



