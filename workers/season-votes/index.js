import {dailyProgress} from '../../game-progress.mjs';
import {solveWordle} from './wordle-solver.mjs';
import {gameTaler} from '../../game-rewards.mjs';
import {itemOf,cleanLine,cleanTitle,cleanSaying,rentDays,wearing,SLOTS,RENT,EPITAPH,GIFT_MESSAGE_MAX,LETTER,LETTERS} from '../../shop-core.mjs';
import {cleanTypes} from '../../profil-core.mjs';
export {BuzzerRoom} from './buzzer.js';
export {BetRoom} from './bets.js';
export {BoardBox} from './boards.js';
import {CARRY,AWARD_BONUS,AWARD_BONUS_CAP,BET_MIN,BET_MAX,BET_EARLY_MAX,BET_SHOWS,BET_LIMIT,betWindow,betLegOdds,betComboOdds,evaluateBetLeg,betsLockedSum} from '../../boerse-core.mjs';
// Cloudflare Worker for Season Preview voting.
// No browser-supplied member mapping, sheet range or anime row is trusted.
const OPTIONS = ['Ja','Nein','Vielleicht','Demons','Allein','Wenn Belly dabei ist','Okinawa 3','Default'];
const SEASON_TAB = /^(Winter|Frühling|Sommer|Herbst) (20\d{2})$/i;
const DEFAULT_ORIGIN='https://ryotsushigawa.github.io';
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}});
const str=v=>typeof v==='string'?v.trim():'';
// light novel titles run past 230 characters
const TITLE_MAX=400;
const fail=(status,error)=>{throw Object.assign(new Error(error),{status});};
function originHeaders(origin,env){
 const allowed=String(env.SITE_ORIGIN||DEFAULT_ORIGIN).split(',').map(s=>s.trim()).filter(Boolean);
 if(!origin||!allowed.includes(origin))return null;
 return {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':'X-Group-Code, X-AniList-Token, X-MAL-Token, X-Person, X-Person-Pin, X-Discord-Token, X-Owner-Key, Content-Type','Vary':'Origin'};
}
// Who may use the helper: a member of the group, proven by their AniList/MAL login (an account in "Wer ist wer")
// or, without one, by name (X-Person) and PIN; or the shared group code (a group-level permission, NOT individual
// identity), which only the GitHub jobs and browsers that saved it earlier still send. Gives the member's name, or
// true for the code.
// Never expose GROUP_ACCESS_CODE or Google service-account credentials to the static site.
// The people who sign in with a PIN: the Guckplan's visible columns (chronicle/<season>.json on the site, this
// season's or else the last one's, as the bot reads it) without a list account in "Wer ist wer".
let pinCache=null;
async function pinPeople(env){
 if(pinCache&&Date.now()-pinCache.at<=300000)return pinCache.list;
 const site=env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/',d=new Date(),y=d.getUTCFullYear(),i=Math.floor(d.getUTCMonth()/3);
 const names=['winter','spring','summer','fall'];
 let plan=null;
 for(const key of [names[i]+'-'+y,i?names[i-1]+'-'+y:'fall-'+(y-1)])if(!plan?.people)
  try{const res=await fetch(site+'chronicle/'+key+'.json',{signal:AbortSignal.timeout(10000)});if(res.ok)plan=(await res.json().catch(()=>null))?.plan;}catch{}
 const hidden=new Set(plan?.hiddenPeople||[]),accounts=[...(await accountPeople(env)).values()];
 const list=(Array.isArray(plan?.people)?plan.people:[]).filter(n=>typeof n==='string'&&!hidden.has(n)&&!accounts.includes(n)&&!SHARED_COLUMN[n]);
 // keeps the last good list when the site is briefly unreachable
 if(list.length||!pinCache)pinCache={at:Date.now(),list};
 return pinCache.list;
}
async function authorized(request,env){
 const expected=str(env.GROUP_ACCESS_CODE);
 // No code set: voting is open (the owner's choice for a small friend group). Writes stay limited to the
 // season lists' existing name columns and valid choices.
 if(!expected)return true;
 if(expected.length<16)fail(503,'Gruppenzugang wurde noch nicht eingerichtet.');
 const supplied=str(request.headers.get('X-Group-Code'));
 if(supplied.length>=16&&supplied.length<=256){
  const bytes=new TextEncoder();
  const [a,b]=await Promise.all([expected,supplied].map(s=>crypto.subtle.digest('SHA-256',bytes.encode(s))));
  const left=new Uint8Array(a),right=new Uint8Array(b);
  let diff=0;
  for(let i=0;i<left.length;i++)diff|=left[i]^right[i];
  if(diff===0)return true;
 }
 const who=await loginPerson(request,env);
 if(who)return who;
 const named=str(request.headers.get('X-Person'));
 // a wrong or missing PIN is "not signed in" too, so the page asks again (identity.js askSignIn)
 if(named&&(await pinPeople(env)).includes(named))return verifiedPerson(request,env,named).catch(e=>fail(e.status===429?429:401,'Nicht angemeldet: '+e.message));
 fail(401,'Nicht angemeldet: auf der Hauptseite AniList oder MyAnimeList verbinden.');
}
// a member may vote only in their own column; MaRyo's column belongs to Ryo and Marvin
function ownColumn(who,column){
 if(typeof who==='string'&&who!==column&&!SHARED_COLUMN[column]?.includes(who))fail(403,'Du kannst nur als '+who+' abstimmen.');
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
 const pattern=new RegExp('^Guckplan\\s+'+season+'\\s+'+year+'$','i');
 const active=tabs.filter(tab=>pattern.test(String(tab.title||'').trim()));
 if(active.length!==1||String(active[0].sheetId)!==String(body.gid))fail(403,'Nur der eindeutige aktuelle Guckplan darf geändert werden.');
 const column=person==='Ryo'||person==='Marvin'?'MaRyo':person;
 if(column==='MaRyo'&&body.confirmShared!==true)fail(409,'Gemeinsamen MaRyo-Eintrag ausdrücklich bestätigen.');
 return {tab:active[0],column};
}
export function dropCell(rows,body,column){
 const title=str(body.title),expected=str(body.expected),sourceTitle=str(body.sourceTitle);
 const alternate=!!sourceTitle;
 const ordinary=['Ja','Vielleicht','Wenn Belly dabei ist','Allein','Nein'];
 if(!title||title.length>TITLE_MAX||!expected||expected.length>TITLE_MAX||sourceTitle.length>TITLE_MAX||
    (alternate?(ordinary.includes(expected)||/^(default|nein|ja|vielleicht|allein|wenn belly)/i.test(expected)||sourceTitle===title):!ordinary.includes(expected)))fail(400,'Nicht eindeutige Auswahl: bitte im Guckplan prüfen.');
 const headers=rows.map((r,i)=>({r,i})).filter(({r})=>r.some(v=>str(v)==='Anime Titel')&&r.some(v=>str(v)==='Uhrzeit'));
 if(headers.length!==1)fail(409,'Guckplan-Spalten nicht eindeutig.');
 const {r:header,i:headerRow}=headers[0];
 const animeCols=header.flatMap((v,i)=>str(v)==='Anime Titel'?[i]:[]);
 const timeCols=header.flatMap((v,i)=>str(v)==='Uhrzeit'?[i]:[]);
 if(animeCols.length!==1||timeCols.length!==1)fail(409,'Guckplan-Spalten nicht eindeutig.');
 const animeCol=animeCols[0],personCols=header.flatMap((v,i)=>i>timeCols[0]&&str(v)===column?[i]:[]);
 if(personCols.length!==1)fail(409,'Personenspalte nicht eindeutig.');
 const personCol=personCols[0],matching=[],targetRows=[];
 const englishCols=header.flatMap((v,i)=>str(v)==='Eng Anime Titel'?[i]:[]);
 const exact=(a,b)=>str(a).toLowerCase()===str(b).toLowerCase();
 for(let i=headerRow+1;i<rows.length;i++){
  if(!str(rows[i]?.[animeCol]))break;
  if(str(rows[i][animeCol])===(sourceTitle||title))matching.push(i);
  if(str(rows[i][animeCol])===title)targetRows.push(i);
 }
 if(matching.length!==1||title.toLowerCase()==='amount'||sourceTitle.toLowerCase()==='amount')fail(409,'Anime im Guckplan nicht eindeutig.');
 if(alternate){
  if(targetRows.length>1||englishCols.length>1)fail(409,'Alternativer Anime nicht eindeutig.');
  const english=targetRows.length&&englishCols.length?str(rows[targetRows[0]][englishCols[0]]):'';
  if(!exact(expected,title)&&!(english&&exact(expected,english)))fail(409,'Alternativer Anime nicht eindeutig zugeordnet.');
  // Reject multiple selections of the same alternative, including direct votes.
  for(let i=headerRow+1;i<rows.length&&str(rows[i]?.[animeCol]);i++){
   if(i===matching[0])continue;
   const value=str(rows[i]?.[personCol]);
   if(exact(value,expected)||exact(value,title)||(english&&exact(value,english))||
      (str(rows[i][animeCol])===title&&value&&!/^(nein|default)$/i.test(value)))fail(409,'Mehrere mögliche Guckplan-Einträge.');
  }
 }
 const index=matching[0],current=str(rows[index]?.[personCol]);
 if(current!==expected&&current!=='Nein')fail(409,'Der Guckplan wurde inzwischen geändert. Bitte aktualisieren.');
 return {address:columnName(personCol+1)+(index+1),previous:current};
}
// Receipts are issued only for a confirmed write and are scoped to the
// authenticated participant, exact cell and original selection.
async function planUndoKey(env){
 const secret=env.GOOGLE_CLIENT_SECRET||env.GOOGLE_PRIVATE_KEY;
 if(!secret)fail(503,'Rückgängig nicht konfiguriert.');
 return crypto.subtle.importKey('raw',new TextEncoder().encode('plan-drop-undo-v1:'+secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
const undoHex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
async function issuePlanUndo(env,payload){
 const data=JSON.stringify(payload);
 const sig=await crypto.subtle.sign('HMAC',await planUndoKey(env),new TextEncoder().encode(data));
 return {data,signature:undoHex(sig)};
}
async function readPlanUndo(env,receipt,person,now){
 if(!receipt||typeof receipt.data!=='string'||receipt.data.length>1500||!/^[0-9a-f]{64}$/.test(receipt.signature||''))fail(400,'Ungültiger Rückgängig-Beleg.');
 const sig=Uint8Array.from(receipt.signature.match(/../g),x=>parseInt(x,16));
 if(!await crypto.subtle.verify('HMAC',await planUndoKey(env),sig,new TextEncoder().encode(receipt.data)))fail(403,'Ungültiger Rückgängig-Beleg.');
 let payload;try{payload=JSON.parse(receipt.data);}catch{fail(400,'Ungültiger Rückgängig-Beleg.');}
 if(payload.person!==person||!Number.isFinite(payload.expires)||payload.expires<now)fail(403,'Rückgängig-Beleg abgelaufen oder nicht zugeordnet.');
 return payload;
}
async function savePlanDrop(body,env,request,undo=false){
 // Explicit rollout switch; the existing deployed voting API stays unchanged.
 if(env.ENABLE_PLAN_DROP!=='1')fail(503,'Guckplan-Synchronisierung ist noch nicht freigeschaltet.');
 if(!body||typeof body!=='object'||Array.isArray(body)||(!undo&&!/^\d{1,12}$/.test(str(body.gid))))fail(400,'Ungültige Anfrage.');
 if(!request.headers.get('X-AniList-Token')&&!request.headers.get('X-MAL-Token'))fail(401,'Verbundenes Tracker-Konto erforderlich.');
 const person=await verifiedPerson(request,env,body.person);
 const now=Number(env.TEST_NOW)||Date.now();
 let receipt;
 if(undo){
  receipt=await readPlanUndo(env,body.receipt,person,now);
  body={...receipt,confirmShared:body.confirmShared===true};
 }
 if(!env.SHEET_ID)fail(503,'Google Sheet ist noch nicht konfiguriert.');
 const token=await googleToken(env),root=encodeURIComponent(env.SHEET_ID);
 const metadata=await google(root+'?fields=sheets(properties(sheetId,title))',token);
 const {tab,column}=dropTarget((metadata.sheets||[]).map(s=>s.properties||{}),body,person,Number(env.TEST_NOW)||Date.now());
 const quoted="'"+tab.title.replace(/'/g,"''")+"'";
 const content=await google(root+'/values/'+encodeURIComponent(quoted+'!A1:AZ2000'),token);
 const {address,previous}=dropCell(content.values||[],body,column);
 if(undo&&(receipt.address!==address||receipt.column!==column))fail(409,'Guckplan-Zelle wurde verschoben.');
 const next=undo?receipt.expected:'Nein';
 const cell=quoted+'!'+address,endpoint=root+'/values/'+encodeURIComponent(cell);
 // Query the exact target cell's dimension metadata. Missing metadata is
 // not evidence of visibility; fail closed before any write.
 const dimensions=await google(root+'?ranges='+encodeURIComponent(cell)+'&fields='+encodeURIComponent('sheets(properties(sheetId,hidden),data(startRow,startColumn,rowMetadata(hiddenByUser,hiddenByFilter),columnMetadata(hiddenByUser,hiddenByFilter)))'),token);
 const visibleSheet=dimensions.sheets?.length===1?dimensions.sheets[0]:null;
 const grid=visibleSheet?.data?.length===1?visibleSheet.data[0]:null;
 const match=/^([A-Z]+)([1-9]\d*)$/.exec(address);
 const colIndex=[...match[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
 if(!grid||String(visibleSheet.properties?.sheetId)!==String(tab.sheetId)||
    (grid.startRow??0)!==Number(match[2])-1||(grid.startColumn??0)!==colIndex||
    grid.rowMetadata?.length!==1||grid.columnMetadata?.length!==1)fail(503,'Sichtbarkeit der Guckplan-Zelle konnte nicht geprüft werden.');
 if(visibleSheet.properties.hidden||grid.rowMetadata[0]?.hiddenByUser||grid.rowMetadata[0]?.hiddenByFilter||
    grid.columnMetadata[0]?.hiddenByUser||grid.columnMetadata[0]?.hiddenByFilter)fail(409,'Guckplan-Zelle ist ausgeblendet.');
 // FORMULA returns the original cell expression, preventing accidental formula destruction.
 const raw=await google(endpoint+'?valueRenderOption=FORMULA',token);
 if(str(raw.values?.[0]?.[0])!==previous)fail(409,'Guckplan-Zelle enthält eine Formel oder wurde geändert.');
 if(previous===next)return {ok:true,column,previous,choice:next,unchanged:true};
 if(undo&&previous!=='Nein')fail(409,'Guckplan wurde inzwischen geändert.');
 const undoReceipt=undo?null:await issuePlanUndo(env,{person,gid:str(body.gid),title:str(body.title),sourceTitle:str(body.sourceTitle),expected:previous,address,column,expires:now+10*60*1000});
 const written=await google(endpoint+'?valueInputOption=RAW',token,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({range:cell,majorDimension:'ROWS',values:[[next]]})});
 if(written.updatedCells!==1)fail(502,'Google Sheets hat die Änderung nicht bestätigt.');
 const confirmed=await google(endpoint,token);
 if(str(confirmed.values?.[0]?.[0])!==next)fail(409,'Guckplan-Änderung konnte nicht bestätigt werden.');
 return {ok:true,column,previous,choice:next,...(undoReceipt&&{undoReceipt})};
}
const PLANNER_SEASON_ALIASES={
 winter:{label:'Winter',pattern:'winter'},
 'frühling':{label:'Frühling',pattern:'(?:frühling|fruehling|frühjahr|spring)'},
 fruehling:{label:'Frühling',pattern:'(?:frühling|fruehling|frühjahr|spring)'},
 'frühjahr':{label:'Frühling',pattern:'(?:frühling|fruehling|frühjahr|spring)'},
 spring:{label:'Frühling',pattern:'(?:frühling|fruehling|frühjahr|spring)'},
 sommer:{label:'Sommer',pattern:'(?:sommer|summer)'},
 summer:{label:'Sommer',pattern:'(?:sommer|summer)'},
 herbst:{label:'Herbst',pattern:'(?:herbst|fall|autumn)'},
 fall:{label:'Herbst',pattern:'(?:herbst|fall|autumn)'},
 autumn:{label:'Herbst',pattern:'(?:herbst|fall|autumn)'},
};
const PLANNER_MAL_URL=/^https:\/\/myanimelist\.net\/anime\/\d+(?:\/[^\s"'<>]*)?$/i;
export function resolvePlannerTabTarget(sheets,season,asProposal=false,sourceGid='',mode='plan'){
 const m=str(season).match(/^(Winter|Frühling|Fruehling|Frühjahr|Spring|Sommer|Summer|Herbst|Fall|Autumn)\s+(20\d{2})$/i);
 if(!m)fail(400,'Ungültige Season (z. B. „Winter 2027“).');
 const info=PLANNER_SEASON_ALIASES[m[1].toLowerCase()],year=m[2],seasonLabel=info.label+' '+year;
 const guckplanRe=new RegExp('^Guckplan\\s+'+info.pattern+'\\s+'+year+'$','i');
 const listRe=new RegExp('^'+info.pattern+'\\s+'+year+'$','i');
 const existing=sheets.find(s=>guckplanRe.test(str(s.title)));
 const listTab=sheets.find(s=>listRe.test(str(s.title)));
 if(!asProposal&&existing){
  throw Object.assign(new Error('„'+existing.title+'“ existiert bereits im Google Sheet.'),{status:409,extra:{exists:true,title:existing.title}});
 }
 const taken=new Set(sheets.map(s=>str(s.title).toLowerCase()));
 let targetTitle='Guckplan '+seasonLabel;
 if(asProposal){
  targetTitle='';
  for(let n=1;n<=50;n++){
   const candidate='Guckplan '+seasonLabel+' Vorschlag'+(n===1?'':' '+n);
   if(!taken.has(candidate.toLowerCase())){targetTitle=candidate;break;}
  }
  if(!targetTitle)fail(409,'Zu viele Vorschlag-Tabs für diese Season.');
 }
 let sourceTab=null;
 if(mode==='copy'){
  sourceTab=listTab||null;
  if(!sourceTab)fail(404,'Die Season-Liste „'+seasonLabel+'“ wurde im Google Sheet nicht gefunden.');
 }else{
  const allowed=[listTab,existing].filter(Boolean);
  const byGid=sourceGid&&/^\d{1,12}$/.test(sourceGid)?allowed.find(s=>String(s.sheetId)===sourceGid):null;
  sourceTab=byGid||listTab||existing||null;
  if(!sourceTab)fail(404,'Keine Vorlage für „'+seasonLabel+'“ im Google Sheet gefunden.');
 }
 return {seasonLabel,targetTitle,sourceTab};
}
export function locateSheetTable(rows){
 const headers=rows.map((r,i)=>({r,i})).filter(({r})=>r.some(v=>str(v)==='Anime Titel')&&r.some(v=>str(v)==='Uhrzeit'));
 if(headers.length!==1)fail(409,'Tabellen-Kopfzeile im Google Sheet nicht eindeutig.');
 const {r:header,i:headerRow}=headers[0];
 const fixedCols={};
 for(let i=0;i<header.length;i++){
  const key=str(header[i]).toLowerCase();
  if(key&&fixedCols[key]===undefined)fixedCols[key]=i;
 }
 const animeCol=fixedCols['anime titel'],timeCol=fixedCols['uhrzeit'];
 if(animeCol===undefined||timeCol===undefined)fail(409,'Tabellen-Spalten im Google Sheet nicht eindeutig.');
 const personCols=[];
 for(let i=timeCol+1;i<header.length;i++){
  const name=str(header[i]);
  if(name)personCols.push({col:i,name,key:name.toLowerCase()});
 }
 const dataStart=headerRow+1;
 let dataEnd=dataStart;
 while(dataEnd<rows.length){
  const title=str(rows[dataEnd]?.[animeCol]);
  if(!title||/^(trailer liste|amount)$/i.test(title))break;
  dataEnd++;
 }
 return {headerRow,header,fixedCols,animeCol,timeCol,personCols,dataStart,dataEnd};
}
const cleanSheetCell=(value,max=250)=>{
 if(value===null||value===undefined)return '';
 const s=String(value).replace(/[\r\n\t]+/g,' ').trim();
 return s.length>max?s.slice(0,max):s;
};
export function buildPlannerWritePlan(sheetRows,payload,newSheetId,tabTitle){
 const table=locateSheetTable(sheetRows);
 if(!Array.isArray(payload?.rows)||!payload.rows.length||payload.rows.length>400)fail(400,'Ungültige Zeilenliste für den Guckplan.');
 const existingCount=table.dataEnd-table.dataStart;
 const wantedCount=payload.rows.length;
 const resizeRequests=[];
 if(wantedCount>existingCount){
  resizeRequests.push({insertDimension:{
   range:{sheetId:newSheetId,dimension:'ROWS',startIndex:table.dataEnd,endIndex:table.dataEnd+(wantedCount-existingCount)},
   inheritFromBefore:existingCount>0
  }});
 }else if(wantedCount<existingCount){
  resizeRequests.push({deleteDimension:{
   range:{sheetId:newSheetId,dimension:'ROWS',startIndex:table.dataStart+wantedCount,endIndex:table.dataEnd}
  }});
 }
 const allCols=[...Object.values(table.fixedCols),...table.personCols.map(p=>p.col)];
 const maxCol=Math.max(table.animeCol,...allCols);
 const values=[];
 const hiddenRows=[];
 const linkRequests=[];
 const engCol=table.fixedCols['eng anime titel'];
 const setCol=(line,name,val,max=250)=>{
  const col=table.fixedCols[name];
  if(col!==undefined)line[col]=cleanSheetCell(val,max);
 };
 for(let i=0;i<wantedCount;i++){
  const r=payload.rows[i];
  if(!r||typeof r!=='object'||Array.isArray(r))fail(400,'Ungültige Guckplan-Zeile.');
  const romaji=cleanSheetCell(r.romaji||r.english,250);
  const english=cleanSheetCell(r.english||r.romaji,250);
  if(!romaji)fail(400,'Jede Guckplan-Zeile braucht einen Anime-Titel.');
  const line=Array(maxCol+1).fill('');
  setCol(line,'sort',r.sort,32);
  setCol(line,'slot',r.slot,16);
  setCol(line,'anime titel',romaji,250);
  setCol(line,'eng anime titel',english,250);
  setCol(line,'startdatum',r.start,32);
  setCol(line,'wo',r.wo,24);
  setCol(line,'tag',r.tag,16);
  setCol(line,'uhrzeit',r.time,16);
  const votes=r.votes&&typeof r.votes==='object'&&!Array.isArray(r.votes)?r.votes:{};
  const byKey=new Map();
  for(const [k,v] of Object.entries(votes)){
   const nk=str(k).toLowerCase();
   if(nk)byKey.set(nk,cleanSheetCell(v,200));
  }
  for(const p of table.personCols)line[p.col]=byKey.has(p.key)?byKey.get(p.key):'';
  values.push(line);
  if(r.hidden===true)hiddenRows.push(table.dataStart+i);
  const mal=str(r.mal);
  if(mal&&PLANNER_MAL_URL.test(mal)){
   const linkCols=engCol!==undefined&&engCol!==table.animeCol?[table.animeCol,engCol]:[table.animeCol];
   for(const col of linkCols){
    linkRequests.push({updateCells:{
     range:{sheetId:newSheetId,startRowIndex:table.dataStart+i,endRowIndex:table.dataStart+i+1,startColumnIndex:col,endColumnIndex:col+1},
     rows:[{values:[{userEnteredFormat:{textFormat:{link:{uri:mal}}}}]}],
     fields:'userEnteredFormat.textFormat.link'
    }});
   }
  }
 }
 const postBatchRequests=[{updateDimensionProperties:{
  range:{sheetId:newSheetId,dimension:'ROWS',startIndex:table.dataStart,endIndex:table.dataStart+wantedCount},
  properties:{hiddenByUser:false},
  fields:'hiddenByUser'
 }}];
 for(let i=0;i<hiddenRows.length;){
  const start=hiddenRows[i];
  let end=start+1;
  while(i+1<hiddenRows.length&&hiddenRows[i+1]===end){i++;end++;}
  postBatchRequests.push({updateDimensionProperties:{
   range:{sheetId:newSheetId,dimension:'ROWS',startIndex:start,endIndex:end},
   properties:{hiddenByUser:true},
   fields:'hiddenByUser'
  }});
  i++;
 }
 postBatchRequests.push(...linkRequests);
 const quoted="'"+tabTitle.replace(/'/g,"''")+"'";
 const range=quoted+'!A'+(table.dataStart+1)+':'+columnName(maxCol+1)+(table.dataStart+wantedCount);
 return {range,values,resizeRequests,postBatchRequests,dataStart:table.dataStart,wantedCount};
}
async function plannerCreateTab(body,request,env){
 await verifiedPerson(request,env,BOARD_OWNER);
 const mode=str(body.mode);
 if(mode!=='copy'&&mode!=='plan')fail(400,'Ungültiger Modus (copy oder plan).');
 const season=str(body.season),asProposal=body.asProposal===true,sourceGid=str(body.sourceGid);
 if(sourceGid&&!/^\d{1,12}$/.test(sourceGid))fail(400,'Ungültige Quell-Tab-ID.');
 if(mode==='plan'){
  if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>400)fail(400,'Ungültige Zeilenliste für den Guckplan.');
  if(body.people!==undefined&&(!Array.isArray(body.people)||body.people.length>30))fail(400,'Ungültige Personenliste.');
 }
 if(!env.SHEET_ID)fail(503,'Google Sheet ist noch nicht konfiguriert.');
 const token=await googleToken(env),root=encodeURIComponent(env.SHEET_ID);
 const metadata=await google(root+'?fields=sheets(properties(sheetId,title,index,gridProperties))',token);
 const sheets=(metadata.sheets||[]).map(s=>s.properties||{}).filter(s=>s.title&&s.sheetId!==undefined);
 const {seasonLabel,targetTitle,sourceTab}=resolvePlannerTabTarget(sheets,season,asProposal,sourceGid,mode);
 const dup=await google(root+':batchUpdate',token,{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({requests:[{duplicateSheet:{sourceSheetId:sourceTab.sheetId,insertSheetIndex:0,newSheetName:targetTitle}}]})
 });
 const newSheetId=dup.replies?.[0]?.duplicateSheet?.properties?.sheetId;
 if(newSheetId===undefined||newSheetId===null)fail(502,'Neuer Guckplan-Tab konnte nicht angelegt werden.');
 const url='https://docs.google.com/spreadsheets/d/'+encodeURIComponent(env.SHEET_ID)+'/edit#gid='+newSheetId;
 if(mode==='copy'){
  return {ok:true,mode:'copy',season:seasonLabel,title:targetTitle,sheetId:newSheetId,sourceTitle:sourceTab.title,url};
 }
 const quoted="'"+targetTitle.replace(/'/g,"''")+"'";
 const content=await google(root+'/values/'+encodeURIComponent(quoted+'!A1:AZ400'),token);
 const plan=buildPlannerWritePlan(content.values||[],body,newSheetId,targetTitle);
 if(plan.resizeRequests.length){
  await google(root+':batchUpdate',token,{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({requests:plan.resizeRequests})
  });
 }
 await google(root+'/values/'+encodeURIComponent(plan.range)+'?valueInputOption=RAW',token,{
  method:'PUT',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({range:plan.range,majorDimension:'ROWS',values:plan.values})
 });
 if(plan.postBatchRequests.length){
  await google(root+':batchUpdate',token,{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({requests:plan.postBatchRequests})
  });
 }
 return {ok:true,mode:'plan',season:seasonLabel,title:targetTitle,sheetId:newSheetId,sourceTitle:sourceTab.title,rowCount:plan.wantedCount,url};
}
async function saveVote(body,env){
 const gid=str(body.gid),title=str(body.title),person=str(body.person),choice=str(body.choice);
 if(!/^\d{1,12}$/.test(gid)||!title||title.length>TITLE_MAX||!person||person.length>100||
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
// (signed in with an account) can reset a PIN. MaRyo's two accounts are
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
async function malViewer(token,env={}){
 let res;
 // the MAL helper answers the site's own pages: a call from this Worker names the site as its origin, like the
 // browser does; the reason in brackets (HTTP status or network error) says where a failed check broke
 try{
  res=await fetch('https://anime-schedule-mal.shigeruhagano.workers.dev/me',{
   headers:{Authorization:'Bearer '+token,Origin:env.SITE_ORIGIN||'https://ryotsushigawa.github.io'},signal:AbortSignal.timeout(10000)
  });
 }catch(e){fail(503,'MyAnimeList-Anmeldung kann gerade nicht geprüft werden ('+(e?.name==='TimeoutError'?'Zeitüberschreitung':'keine Verbindung')+').');}
 if(res.status===401)fail(401,'MyAnimeList-Anmeldung abgelaufen: bitte neu verbinden.');
 if(!res.ok)fail(503,'MyAnimeList-Anmeldung kann gerade nicht geprüft werden (HTTP '+res.status+').');
 const profile=await res.json().catch(()=>({}));
 if(!profile?.name||typeof profile.name!=='string')fail(503,'MyAnimeList hat keine Kontoidentität geliefert.');
 return profile.name;
}
// the person behind the AniList or MAL login of this request ('' without one)
// Discord login (identity.js): the bot's "who is who on Discord" (people-ids.json, only on its host) arrives through
// schedule-delays, signed with DISCORD_LINK_KEY (both deploys derive it from the Cloudflare token), and is kept in
// "discord:people", written only when it changes. Discord confirms a login once; then the helper's own token (signed
// with a key from the client secret) stands for it, and every request looks the person up again, so taking someone
// out of the bot's list ends their login. MaRyo's two accounts are told apart by Ryo's Discord ID.
const DISCORD_CLIENT_ID='1556008897955762296';
const DISCORD_REDIRECT='https://ryotsushigawa.github.io/anime-schedule/';
const DISCORD_DAYS=180;
let discordCache=null;
async function discordPeople(env){
 if(!discordCache||Date.now()-discordCache.at>300000){
  let saved=null;try{saved=JSON.parse(await awardsStore(env).get('discord:people')||'null');}catch{}
  discordCache={at:Date.now(),saved:saved&&typeof saved.ids==='object'?saved:{at:0,ids:{}}};
 }
 return discordCache.saved;
}
// MaRyo's two accounts: Ryo's Discord ID (the same one the delays helper pings), the other one is Marvin
const DISCORD_RYO='255387990136848385';
const discordPersonOf=(column,id)=>SHARED_COLUMN[column]?(id===DISCORD_RYO?'Ryo':'Marvin'):(column||'');
async function hmacHex(secret,text){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return undoHex(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text)));
}
function sameText(a,b){
 if(a.length!==b.length)return false;
 let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
 return diff===0;
}
const discordSessionSecret=env=>{
 if(!str(env.DISCORD_CLIENT_SECRET))fail(503,'Discord-Anmeldung ist noch nicht eingerichtet.');
 return 'discord-session-v1:'+env.DISCORD_CLIENT_SECRET;
};
// a request schedule-delays passed on (server to server): signed with DISCORD_LINK_KEY, at most five minutes old
async function linkSigned(request,text,env,message){
 const key=str(env.DISCORD_LINK_KEY),time=str(request.headers.get('X-Link-Time')),signature=str(request.headers.get('X-Link-Signature'));
 if(key.length<16||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>300000||!/^[0-9a-f]{64}$/.test(signature)
  ||!sameText(signature,await hmacHex(key,time+'.'+text)))fail(403,message);
 return time;
}
// "Anime hinzufügen" on the Plan, passed on by schedule-delays once it has checked the editor code or the owner's key:
// one new row at the end of the anime list of a Guckplan tab, everyone "Default" but the adder's own vote.
// { gid, row: { romaji, english, start: "dd.mm.yyyy", wo, tag: "Sa.", time: "18:00" }, vote?: { person, value } }
const ADD_DAY_TAGS=['Mo.','Di.','Mi.','Do.','Fr.','Sa.','So.'];
const ADD_WO=new Set(['','C','N','AM','D+','Y','P']);
const ADD_VOTES=new Set(['Ja','Vielleicht','Nein','Allein']);
const addNorm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]+/gu,'');
export function planAddRow(rows,body){
 const r=body?.row||{};
 const romaji=cleanSheetCell(r.romaji,200),english=cleanSheetCell(r.english,200)||romaji;
 if(!romaji||/^[=+\-@]/.test(romaji)||/^[=+\-@]/.test(english))fail(400,'Ungültiger Titel.');
 if(r.start&&!/^\d{2}\.\d{2}\.\d{4}$/.test(r.start))fail(400,'Ungültiges Startdatum.');
 if(!ADD_DAY_TAGS.includes(r.tag))fail(400,'Ungültiger Tag.');
 if(r.time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time))fail(400,'Ungültige Uhrzeit.');
 if(!ADD_WO.has(str(r.wo)))fail(400,'Ungültiges „Wo“.');
 const table=locateSheetTable(rows);
 const known=new Set();
 for(let i=table.dataStart;i<table.dataEnd;i++)for(const k of ['anime titel','eng anime titel'])if(table.fixedCols[k]!==undefined)known.add(addNorm(rows[i]?.[table.fixedCols[k]]));
 known.delete('');
 if(known.has(addNorm(romaji))||known.has(addNorm(english)))fail(409,'„'+romaji+'“ steht schon im Guckplan.');
 const vote=body.vote;
 if(vote!==undefined&&(!vote||!ADD_VOTES.has(vote.value)||!table.personCols.some(p=>p.name===str(vote.person))))fail(400,'Ungültige Stimme.');
 const width=Math.max(table.header.length,...table.personCols.map(p=>p.col+1));
 const out=Array(width).fill('');
 const put=(name,value)=>{if(table.fixedCols[name]!==undefined)out[table.fixedCols[name]]=value;};
 put('anime titel',romaji);put('eng anime titel',english);put('startdatum',str(r.start));put('wo',str(r.wo));put('tag',r.tag);put('uhrzeit',str(r.time));
 for(const p of table.personCols)out[p.col]=vote&&p.name===str(vote.person)?vote.value:'Default';
 return {row:out,index:table.dataEnd,inherit:table.dataEnd>table.dataStart,romaji};
}
async function planAddSave(request,text,env){
 await linkSigned(request,text,env,'Nur über den Plan-Helfer.');
 let body;try{body=JSON.parse(text);}catch{fail(400,'Ungültige Anfrage.');}
 if(!body||typeof body!=='object'||!/^\d{1,12}$/.test(str(body.gid)))fail(400,'Ungültige Anfrage.');
 if(!env.SHEET_ID)fail(503,'Google Sheet ist noch nicht konfiguriert.');
 const token=await googleToken(env),root=encodeURIComponent(env.SHEET_ID);
 const metadata=await google(root+'?fields=sheets(properties(sheetId,title))',token);
 const tab=(metadata.sheets||[]).map(s=>s.properties||{}).find(t=>String(t.sheetId)===str(body.gid));
 if(!tab||!/^Guckplan\s+(winter|frühling|fruehling|frühjahr|spring|sommer|summer|herbst|fall)\s+20\d{2}$/i.test(str(tab.title)))fail(403,'Nur in einen Guckplan-Tab.');
 const quoted="'"+tab.title.replace(/'/g,"''")+"'";
 const content=await google(root+'/values/'+encodeURIComponent(quoted+'!A1:AZ2000'),token);
 const {row,index,inherit,romaji}=planAddRow(content.values||[],body);
 await google(root+':batchUpdate',token,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({requests:[{insertDimension:{range:{sheetId:tab.sheetId,dimension:'ROWS',startIndex:index,endIndex:index+1},inheritFromBefore:inherit}}]})});
 const range=quoted+'!A'+(index+1)+':'+columnName(row.length)+(index+1);
 // RAW: a title is never read as a formula
 const written=await google(root+'/values/'+encodeURIComponent(range)+'?valueInputOption=RAW',token,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({range,majorDimension:'ROWS',values:[row]})});
 if(!written.updatedCells)fail(502,'Google Sheets hat die neue Zeile nicht bestätigt.');
 return {ok:true,tab:tab.title,row:index+1,title:romaji};
}
// from schedule-delays, for the bot: {"ids":{"<discord id>":"<person>"}}; an older list than the saved one is ignored
async function discordPeopleSave(request,text,env){
 const time=await linkSigned(request,text,env,'Nicht vom Bot.');
 let body;try{body=JSON.parse(text);}catch{fail(400,'Ungültige Eingabe.');}
 const ids=body?.ids;
 if(!ids||typeof ids!=='object'||Array.isArray(ids)||Object.keys(ids).length>200)fail(400,'Ungültige Zuordnung.');
 const clean={};
 for(const [id,person] of Object.entries(ids))if(/^\d{5,25}$/.test(id)&&AWARD_NAME.test(str(person)))clean[id]=str(person);
 const saved=await discordPeople(env);
 if(Number(time)<=saved.at)return {ok:true,count:Object.keys(saved.ids).length};
 const next={at:Number(time),ids:clean};
 if(JSON.stringify(clean)!==JSON.stringify(saved.ids))await awardsStore(env).put('discord:people',JSON.stringify(next));
 discordCache={at:Date.now(),saved:next};
 return {ok:true,count:Object.keys(clean).length};
}
// the code Discord sent back to the site: who it is, and the helper's token for them
async function discordLogin(body,env){
 const code=str(body?.code),secret=discordSessionSecret(env);
 if(!/^[\w-]{10,200}$/.test(code))fail(400,'Ungültige Discord-Anmeldung.');
 let res;
 try{res=await fetch('https://discord.com/api/v10/oauth2/token',{method:'POST',signal:AbortSignal.timeout(10000),
  headers:{'Content-Type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams({client_id:DISCORD_CLIENT_ID,client_secret:env.DISCORD_CLIENT_SECRET,grant_type:'authorization_code',code,redirect_uri:DISCORD_REDIRECT})});}
 catch{fail(503,'Discord antwortet gerade nicht.');}
 const grant=await res.json().catch(()=>({}));
 if(!res.ok||typeof grant.access_token!=='string')fail(401,'Discord hat die Anmeldung nicht bestätigt. Bitte nochmal.');
 try{res=await fetch('https://discord.com/api/v10/users/@me',{headers:{Authorization:'Bearer '+grant.access_token},signal:AbortSignal.timeout(10000)});}
 catch{fail(503,'Discord antwortet gerade nicht.');}
 const user=await res.json().catch(()=>({})),id=String(user?.id||''),name=String(user?.username||'').toLowerCase();
 if(!res.ok||!/^\d{5,25}$/.test(id))fail(502,'Discord antwortet unerwartet.');
 const person=discordPersonOf((await discordPeople(env)).ids[id],id);
 if(!person)fail(403,'Dein Discord-Konto ist beim Bot noch keiner Person zugeordnet: im Discord bei „Wer bist du?“ deinen Namen wählen oder Ryo fragen.');
 const expires=Date.now()+DISCORD_DAYS*86400000,data=base64url(JSON.stringify({id,exp:expires}));
 return {token:data+'.'+await hmacHex(secret,data),person,name:user.username,expires};
}
async function discordPerson(token,env){
 const [data,signature='']=token.split('.');
 if(token.length>600||!/^[0-9a-f]{64}$/.test(signature)||!sameText(signature,await hmacHex(discordSessionSecret(env),data)))
  fail(401,'Nicht angemeldet: Discord-Anmeldung ungültig, bitte neu anmelden.');
 let claims;try{claims=JSON.parse(atob(data.replace(/-/g,'+').replace(/_/g,'/')));}catch{}
 if(!(claims?.exp>Date.now()))fail(401,'Nicht angemeldet: Discord-Anmeldung abgelaufen, bitte neu anmelden.');
 const person=discordPersonOf((await discordPeople(env)).ids[claims.id],claims.id);
 if(!person)fail(401,'Nicht angemeldet: dieses Discord-Konto ist keiner Person mehr zugeordnet.');
 return person;
}
async function loginPerson(request,env){
 const token=str(request.headers.get('X-AniList-Token'));
 const malToken=str(request.headers.get('X-MAL-Token'));
 const discord=str(request.headers.get('X-Discord-Token'));
 if(discord){
  if(token||malToken)fail(400,'Nur eine Kontoanmeldung pro Anfrage.');
  return discordPerson(discord,env);
 }
 if(!token&&!malToken)return '';
 if(token&&malToken)fail(400,'Nur eine Kontoanmeldung pro Anfrage.');
 const provider=malToken?'mal':'anilist';
 const selected=malToken||token;
 if(selected.length>4000)fail(400,'Ungültige Anmeldung.');
 const name=provider==='mal'?await malViewer(selected,env):await aniListViewer(env,selected);
 const who=(await accountPeople(env)).get(provider+':'+name.toLowerCase());
 if(!who)fail(403,'Das '+(provider==='mal'?'MyAnimeList':'AniList')+'-Konto '+name+' steht nicht in „Wer ist wer“.');
 return who;
}
async function verifiedPerson(request,env,claimed){
 const person=str(claimed);
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 const who=await loginPerson(request,env);
 if(who){
  if(who!==person)fail(403,'Mit deinem Konto kannst du nur als '+who+' handeln.');
  return person;
 }
 const people=await accountPeople(env);
 if([...people.values()].includes(person))fail(403,person+' verbindet ein hinterlegtes AniList- oder MyAnimeList-Konto auf der Hauptseite.');
 // linked to a Discord account in the bot: the PIN is over, Discord takes its place
 if(Object.values((await discordPeople(env)).ids).includes(person))fail(403,person+' meldet sich jetzt mit Discord an.');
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
// the PC's daily report (tools/weekly-run.mjs) comes with the site's GitHub key, checked with GitHub
async function ownerKey(request){
 const key=str(request.headers.get('X-Owner-Key'));
 if(!key)fail(401,'Nur mit dem GitHub-Schlüssel der Seite.');
 const res=await fetch('https://api.github.com/repos/RyoTsushigawa/anime-schedule',{headers:{Authorization:'Bearer '+key,Accept:'application/vnd.github+json','User-Agent':'anime-season-preview-votes'}});
 if(!res.ok||!(await res.json().catch(()=>({})))?.permissions?.push)fail(403,'Dieser Schlüssel darf die Seite nicht ändern.');
 // GitHub says when a key with an end date runs out ("2027-01-15 00:00:00 UTC"); none: it never does
 const ends=Date.parse(String(res.headers.get('github-authentication-token-expiration')||'').replace(' UTC','Z').replace(' ','T'));
 return Number.isFinite(ends)?new Date(ends).toISOString():'';
}
// the owner signed in with an account (Discord, AniList or MyAnimeList; never a PIN): the private Wordle solver, PIN resets
async function ownerLogin(request,env){
 const who=await loginPerson(request,env);
 if(!who)fail(401,'Nur für '+BOARD_OWNER+': bitte mit Discord, AniList oder MyAnimeList anmelden.');
 if(who!==BOARD_OWNER)fail(403,'Das darf nur '+BOARD_OWNER+'.');
 return who;
}
async function pinReset(request,body,env){
 await ownerLogin(request,env);
 const person=str(body.person);
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 await awardsStore(env).delete?.('pin:'+person);
 return {ok:true,person};
}
// the PC's German run reports each day (tools/weekly-run.mjs, with the site's GitHub key): done, skipped (why) or
// stopped; /health hands it on to Wartung. One KV write a day, outside the ledger (key "pc-run")
const PC_RUN_STATUS=['done','skipped','stopped'];
async function pcRunReport(request,body,env){
 const keyEnds=await ownerKey(request);
 const status=str(body.status),note=str(body.note).slice(0,200);
 if(!PC_RUN_STATUS.includes(status))fail(400,'Unbekannter Stand.');
 const run={at:new Date(Number(env.TEST_NOW)||Date.now()).toISOString(),status,...(note&&{note}),...(keyEnds&&{keyEnds})};
 await awardsStore(env).put('pc-run',JSON.stringify(run));
 return {ok:true,run};
}
async function ledgerCheckLast(env){try{return JSON.parse(await env.AWARDS?.get('ledger-restore-check')||'null');}catch{return null;}}
async function pcRunLast(env){try{return JSON.parse(await env.AWARDS?.get('pc-run')||'null');}catch{return null;}}
// who needs what: AniList (with the account) or a PIN (and whether one is set)
async function identityInfo(url,env){
 const people=await accountPeople(env),person=str(url.searchParams.get('person'));
 if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
 const accounts=[...people].filter(([,p])=>p===person).map(([a])=>a);
 return {person,anilist:accounts.filter(a=>a.startsWith('anilist:')).map(a=>a.slice(8)),mal:accounts.filter(a=>a.startsWith('mal:')).map(a=>a.slice(4)),pinSet:!accounts.length&&!!(await awardsStore(env).get('pin:'+person))};
}
// Benachrichtigungen (the bell): what each person wants, the same on all their devices. Only known switches;
// a missing one keeps its default (notify-core.js NOTIFY_DEFAULTS).
const NOTIFY_KEYS=new Set(['news','feature','gaps','gapsEarly','dl.draft','dl.jar','dl.bets','dl.awards','dl.preview','dl.boerse',
 'draftResult','boerse.orders','boerse.halted','boerse.bets','boerse.season','board','awards','trailer','gift']);
const NOTIFY_TIMING=new Set(['before','day','both']);
function cleanNotifyPrefs(value){
 if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'Ungültige Einstellungen.');
 const on={},timing={};
 for(const [k,v] of Object.entries(value.on||{}))if(NOTIFY_KEYS.has(k)&&typeof v==='boolean')on[k]=v;
 for(const [k,v] of Object.entries(value.timing||{}))if(NOTIFY_KEYS.has(k)&&k.startsWith('dl.')&&NOTIFY_TIMING.has(v))timing[k]=v;
 return {version:1,on,timing};
}
// Seasonal Anime Awards (awards.html): one secret ballot per person and season in KV (binding AWARDS),
// "ballot:<season>:<person>" = { person, picks: { category: [12 points, 10 points, 8 points] }, at } (a pick from
// before the points system is one title: it counts as 12 points). Before "Auflösen" only the names of who voted
// are given out; "meta:<season>" = { revealed: true, revealedAt } then shows everything and closes voting.
// "ceddl:<season>" = [{ id, name, anime, by, at }]: the Ceddl of the Year candidates, collected over the season.
const AWARD_CATEGORIES=['best','new','sequel','surprise','disappointment','underdog','finale','worst','action','comedy','romance','drama','fantasy','sliceoflife',
 'protagonist','supporting','villain','couple','waifu','husbando','group','animation','soundtrack','voicecast','design','fight','opening','ending','ceddl'];
const AWARD_PLACES=3,CUSTOM_AWARD_MAX=15,CUSTOM_AWARD_KINDS=['show','char','free'];
const STOCK_SEASON=/^(Winter|Frühling|Sommer|Herbst) 20\d{2}$/;
const AWARD_SEASON=/^(?:(Winter|Frühling|Sommer|Herbst)|Jahr) 20\d{2}$/;
const AWARD_NAME=/^[\p{L}\p{N} ._'-]{1,40}$/u;
function awardSeason(value){
 const season=str(value);
 if(!AWARD_SEASON.test(season))fail(400,'Ungültige Season.');
 return season;
}
function stockSeason(value){
 const season=str(value);
 if(!STOCK_SEASON.test(season))fail(400,'Ungültige Season.');
 return season;
}
function awardClosesAt(season){
 // a year closes with its Herbst: January 7 is the last day
 return stockWindow(season.replace('Jahr','Herbst')).to;
}
// Workers KV free plan: few list operations a day. A list of a prefix is kept 2 minutes in this isolate (the
// ledger's Durable Object handles most reads, so nearly all of them share it); a write or delete through it
// forgets the lists it touches at once. Gets and writes go straight through.
const LIST_TTL=120000,listMemos=new WeakMap();
function memoKV(kv){
 if(!kv||typeof kv!=='object'||kv.memo)return kv;
 if(!listMemos.has(kv))listMemos.set(kv,new Map());
 const lists=listMemos.get(kv);
 const forget=key=>{for(const [k,v] of lists)if(String(key).startsWith(v.prefix))lists.delete(k);};
 return {memo:true,
  get:(...a)=>kv.get(...a),
  getWithMetadata:(...a)=>kv.getWithMetadata(...a),
  put:async(key,...a)=>{forget(key);const r=await kv.put(key,...a);forget(key);return r;},
  delete:async key=>{forget(key);const r=await kv.delete(key);forget(key);return r;},
  list:async(options={})=>{
   const k=JSON.stringify(options),hit=lists.get(k);
   if(hit&&Date.now()-hit.at<LIST_TTL)return hit.value;
   const value=await kv.list(options);
   lists.set(k,{at:Date.now(),prefix:String(options.prefix||''),value});
   return value;
  }};
}
function awardsStore(env){
 if(!env.AWARDS)fail(503,'Die Awards-Abstimmung ist noch nicht eingerichtet.');
 return env.AWARDS;
}
async function customAwardsList(env,season){return JSON.parse(await awardsStore(env).get('custom:'+season)||'[]');}
async function awardsState(env,season){
 const store=awardsStore(env);
 const [metaRaw,customCategories]=await Promise.all([store.get('meta:'+season),customAwardsList(env,season)]);
 const meta=JSON.parse(metaRaw||'{}');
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
 return {meta,ballots,customCategories};
}
// Votes from before the songs were known name only the show. The page sends at Auflösen, for each show with exactly
// one opening / ending, that song ("OP1 „Song“"); the ones the ballots need stay in meta.songs and are filled in
// whenever the ballots are read (the stored ballots stay as they were cast). It can only ever be a song of the same show.
const SONG_PICKS={opening:'OP',ending:'ED'};
const pickList=v=>Array.isArray(v)?v:v?[v]:[];
function neededSongs(ballots,sent){
 const songs={};
 for(const [id,type] of Object.entries(SONG_PICKS))for(const b of ballots)for(const title of pickList(b.picks[id])){
  const song=title&&sent?.[id]&&Object.hasOwn(sent[id],title)?str(sent[id][title]):'';
  if(song.startsWith(type)&&song.length<=500)(songs[id]??={})[title]=title+' – '+song;
 }
 return songs;
}
function withSongs(ballots,songs){
 if(!songs)return ballots;
 return ballots.map(b=>{
  const picks={...b.picks};
  for(const [id,names] of Object.entries(songs)){
   const list=pickList(picks[id]);
   // the song itself on another place of the same ballot: it can't get points twice
   if(list.length)picks[id]=list.map(t=>Object.hasOwn(names,t)&&!list.includes(names[t])?names[t]:t);
  }
  return {...b,picks};
 });
}
async function awardsGet(url,env){
 const season=awardSeason(url.searchParams.get('season'));
 const {meta,ballots,customCategories}=await awardsState(env,season);
 const revealed=meta.revealed===true;
 // U54: voting closes by itself a week after the next season starts, with the Börse; the reveal stays a button
 const closesAt=awardClosesAt(season);
 return {season,revealed,...(revealed&&{revealedAt:meta.revealedAt}),voters:ballots.map(b=>b.person),closesAt,closed:Date.now()>=Date.parse(closesAt),
  ...(customCategories.length&&{customCategories}),
  ...(revealed&&meta.ties&&{ties:meta.ties}),
  ...(revealed&&{ballots:withSongs(ballots,meta.songs).map(b=>({person:b.person,picks:b.picks,...(b.skipped?.length&&{skipped:b.skipped})}))})};
}
const awardTitle=v=>{const t=str(v);if(t.length>TITLE_MAX||/[<>]/.test(t))fail(400,'Ungültiger Anime-Titel.');return t;};
async function awardsBallot(body,env,request){
 const season=awardSeason(body.season),person=await verifiedPerson(request,env,body.person);
 const custom=await customAwardsList(env,season);
 const allowed=new Set([...AWARD_CATEGORIES,...custom.map(c=>c.id)]);
 const picks={};
 if(!body.picks||typeof body.picks!=='object'||Array.isArray(body.picks))fail(400,'Ungültiger Stimmzettel.');
 for(const [category,value] of Object.entries(body.picks)){
  if(!allowed.has(category))fail(400,'Unbekannte Kategorie.');
  // 12, 10 and 8 points: up to three different picks in order (an empty place stays empty)
  // picks are only ever shown as text (escaped), so a song like "Love <3" may stay; only the length is limited
  // (a character carries its show's title, a couple two of them; the same 1000 as in awards.js)
  const list=(Array.isArray(value)?value:[value]).map(v=>{const t=str(v);if(t.length>1000)fail(400,'Zu langer Titel: '+t.slice(0,60)+'…');return t;});
  if(list.length>AWARD_PLACES)fail(400,'Höchstens drei Plätze pro Kategorie.');
  const set=list.filter(Boolean);
  if(new Set(set).size!==set.length)fail(400,'Ein Anime kann pro Kategorie nur einmal Punkte bekommen.');
  if(set.length)picks[category]=list.slice(0,list.findLastIndex(Boolean)+1);
 }
 // U59: categories this voter skips on purpose (not the same as not answered yet)
 const skipped=[...new Set(Array.isArray(body.skipped)?body.skipped.map(str):[])];
 if(skipped.some(c=>!allowed.has(c)))fail(400,'Unbekannte Kategorie.');
 if(skipped.some(c=>picks[c]))fail(400,'Eine ausgelassene Kategorie hat keine Plätze.');
 if(!Object.keys(picks).length&&!skipped.length)fail(400,'Mindestens eine Kategorie wählen.');
 if(Date.now()>=Date.parse(awardClosesAt(season)))fail(409,'Die Abstimmung für diese Season ist geschlossen: die Season ist seit einer Woche vorbei.');
 const store=awardsStore(env);
 const meta=JSON.parse(await store.get('meta:'+season)||'{}');
 if(meta.revealed)fail(409,'Die Awards dieser Season sind schon aufgelöst.');
 await store.put('ballot:'+season+':'+person,JSON.stringify({person,picks,...(skipped.length&&{skipped}),at:new Date().toISOString()}));
 return {ok:true,season,person};
}
// Custom award categories: each member can add at most 1 custom award before Auflösen (and remove their own to change it)
async function customAwardChange(body,env,request,remove){
 const season=awardSeason(body.season);
 const person=await verifiedPerson(request,env,body.person||body.by);
 const meta=JSON.parse(await awardsStore(env).get('meta:'+season)||'{}');
 if(meta.revealed)fail(409,'Die Awards dieser Season sind schon aufgelöst.');
 if(Date.now()>=Date.parse(awardClosesAt(season)))fail(409,'Die Abstimmung ist bereits geschlossen.');
 let list=await customAwardsList(env,season);
 if(remove){
  const id=str(body.id);
  if(!/^custom_[0-9a-f]{8}$/.test(id))fail(400,'Ungültige Kategorie.');
  const target=list.find(c=>c.id===id);
  if(!target)fail(404,'Kategorie nicht gefunden.');
  if(target.by&&target.by!==person)fail(403,'Du kannst nur deine eigene Kategorie entfernen.');
  list=list.filter(c=>c.id!==id);
 }else{
  const name=awardTitle(body.name||body.label),kind=str(body.kind)||'show';
  if(name.length<2||name.length>60)fail(400,'Kategoriename braucht 2 bis 60 Zeichen.');
  if(!CUSTOM_AWARD_KINDS.includes(kind))fail(400,'Ungültige Auswahlart.');
  if(list.some(c=>c.name.toLocaleLowerCase('de')===name.toLocaleLowerCase('de')))return {ok:true,duplicate:true,customCategories:list};
  if(list.some(c=>c.by===person))fail(409,'Du hast bereits eine eigene Kategorie angelegt. Entferne sie zuerst, wenn du sie ändern möchtest.');
  if(list.length>=CUSTOM_AWARD_MAX)fail(429,'Höchstens '+CUSTOM_AWARD_MAX+' eigene Kategorien.');
  list.push({id:'custom_'+crypto.randomUUID().replace(/-/g,'').slice(0,8),name,kind,by:person,at:new Date().toISOString()});
 }
 await awardsStore(env).put('custom:'+season,JSON.stringify(list));
 return {ok:true,customCategories:list};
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
// who leads per category: most points (12/10/8), ties by more 12s, then 10s, as on the Awards page; whoever is still
// level after that, all of them (awardTies)
function awardWinners(ballots,extraIds=[]){
 const won=new Map();
 for(const id of [...AWARD_CATEGORIES,...extraIds]){
  const score=new Map();
  for(const b of ballots)(Array.isArray(b.picks?.[id])?b.picks[id]:b.picks?.[id]?[b.picks[id]]:[]).forEach((t,i)=>{if(!t||i>2)return;const x=score.get(t)||{p:0,c:[0,0,0]};x.p+=[12,10,8][i];x.c[i]++;score.set(t,x);});
  const rows=[...score].sort((a,b)=>b[1].p-a[1].p||b[1].c[0]-a[1].c[0]||b[1].c[1]-a[1].c[1]||a[0].localeCompare(b[0],'de')),best=rows[0]?.[1];
  if(best)won.set(id,rows.filter(([,x])=>x.p===best.p&&x.c[0]===best.c[0]&&x.c[1]===best.c[1]).map(([t])=>t));
 }
 return won;
}
// Still level: the higher group rating of the anime behind the pick wins (the lower one for the two booby prizes); the same rating, or one without a rating,
// shares the win. Decided once at Auflösen and kept in meta.ties, which every page reads, so a rating given later
// changes nothing (seasons revealed before have none: there the alphabet decided).
async function awardRatings(env,season){
 // the Börse's daily group rating; quiz-scores.json (weekly) has the year's other shows and films
 const url=(env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'quiz-scores.json';
 const seasons=season.startsWith('Jahr')?STOCK_ORDER.map(s=>season.replace('Jahr',s)):[season];
 try{
  const res=await fetch(url+'?'+Date.now());
  if(!res.ok)throw new Error(String(res.status));
  const ratings=new Map(Object.entries((await res.json()).ratings||{}));
  for(const s of seasons)for(const [t,x] of Object.entries((await stockPrices(env,s)).shows||{}))if(Number.isFinite(x.group))ratings.set(t,x.group);
  return ratings;
 }catch{
  // not a shared win by accident: nothing is revealed yet, so it can be pressed again
  fail(503,'Eure Wertungen für einen Gleichstand sind gerade nicht erreichbar. Bitte gleich nochmal auflösen.');
 }
}
// "Name (Anime)", "Anime – OP1 …" or the title itself; a couple from two anime: the average of both
function awardRating(pick,ratings){
 const of=part=>ratings.get([...ratings.keys()].filter(t=>part===t||part.endsWith(' ('+t+')')||part.startsWith(t+' – ')).sort((a,b)=>b.length-a.length)[0]);
 const each=(ratings.has(pick)?[pick]:pick.split(/(?<=\)) × /)).map(of);
 return each.every(Number.isFinite)?each.reduce((a,b)=>a+b,0)/each.length:null;
}
const LOWEST_WINS=new Set(['worst','disappointment']);
async function awardTies(env,season,won){
 const level=[...won].filter(([,titles])=>titles.length>1),ties={};
 if(!level.length)return ties;
 const ratings=await awardRatings(env,season);
 for(const [id,titles] of level){
  const rated=titles.map(t=>awardRating(t,ratings)),top=Math[LOWEST_WINS.has(id)?'min':'max'](...rated);
  ties[id]={winners:rated.includes(null)?titles:titles.filter((_,i)=>rated[i]===top),ratings:Object.fromEntries(titles.map((t,i)=>[t,rated[i]]))};
 }
 return ties;
}
// Taler from outside trading (games, votes, reviews, the Club, the Awards bonus): counted in "earned", so the
// ranking can show what trading made. Accounts from before the counter add up their (last 60) payouts once.
const TRADE_PAYOUTS=new Set(['dividend','award_dividend','bet','bet_refund']);
const earnedOf=a=>a.earned??cents((a.payouts||[]).filter(p=>!TRADE_PAYOUTS.has(p.kind)).reduce((n,p)=>n+(Number(p.amount)||0),0));
function creditWallet(account, payout) {
 const payouts=[...(account.payouts||[])];
 const today=payout.kind==='vote' && payouts.findLast(entry=>entry.kind==='vote' && entry.day===payout.day);
 if(today) payouts[payouts.lastIndexOf(today)]={...today,amount:cents(today.amount+payout.amount),count:(today.count||1)+payout.count};
 else if(payout.amount) payouts.push(payout);
 return {...account,cash:cents((account.cash??STOCK_CASH)+payout.amount),earned:cents(earnedOf(account)+(Number(payout.amount)||0)),payouts:payouts.slice(-60)};
}
async function awardsReveal(body,env){
 const season=awardSeason(body.season),now=Number(env.TEST_NOW)||Date.now();
 const {meta,ballots:cast,customCategories}=await awardsState(env,season);
 if(meta.revealed)return {ok:true,season,revealed:true};
 if(!cast.length)fail(409,'Noch hat niemand abgestimmt.');
 const songs=neededSongs(cast,body.songs),ballots=withSongs(cast,songs);
 const won=awardWinners(ballots,customCategories.map(c=>c.id)),ties=await awardTies(env,season,won);
 for(const [id,tie] of Object.entries(ties))won.set(id,tie.winners);
 await awardsStore(env).put('meta:'+season,JSON.stringify({revealed:true,revealedAt:new Date(now).toISOString(),...(Object.keys(songs).length&&{songs}),...(Object.keys(ties).length&&{ties})}));
 const day=berlinDay(now),bonus={};
 // into the new season: trading for it opens 14 days before it starts (Ryo's choice, 1 Jan 2027)
 const walletSeason=earnSeason(now+STOCK_DAYS);
 if(walletSeason)for(const b of ballots){
  const hits=[...won].filter(([id,titles])=>titles.includes(pickList(b.picks?.[id])[0])).length;
  if(!hits)continue;
  const key='market:'+walletSeason+':'+b.person,store=awardsStore(env);
  const a=await openAccount(env,key,await store.get(key),b.person),amount=Math.min(AWARD_BONUS_CAP,hits*AWARD_BONUS);
  await store.put(key,JSON.stringify(creditWallet(a,{day,kind:'awards',hits,amount})));
  bonus[b.person]=amount;
 }
 const extra=walletSeason?await awardExtras(env,season,walletSeason,won,day):{};
 return {ok:true,season,revealed:true,bonus,...extra};
}
// Also at Auflösen, for a Börse season: (1) Award-Dividende: Taler per share for everyone holding a main prize
// winner at the season's close (the shares bought back, kept as collectibles or moved on), long positions only;
// (2) the Season Club's Prediction Jar is decided: Liebling = Anime der Season, Überraschung = Größte Überraschung,
// Enttäuschung = Größte Enttäuschung, Geheimtipp = Bester Geheimtipp. Nobody voted in one of the last two: your lowest
// group rating, or your best-rated show of the less popular half on AniList (boerse-prices.json, at least 2 ratings); each hit pays JAR_HIT. Prices unreachable: the Jar waits.
const AWARD_DIVIDEND={best:2,new:1,sequel:1,surprise:1,finale:1},AWARD_DIVIDEND_CAP=200,JAR_HIT=15;
function heldAtClose(a){
 if(!a.closed)return {...(a.holdings||{})};
 const held={...(a.closed.moved||{})};
 for(const b of a.closed.buyback||[])held[b.title]=(held[b.title]||0)-b.qty;
 for(const c of a.closed.collectibles||[])held[c.title]=(held[c.title]||0)+c.count;
 return held;
}
function jarAnswers(priced,won){
 const shows=Object.entries(priced.shows||{}),
  // a shared win: a list, each of them is right
  idOf=titles=>{const ids=(titles||[]).map(t=>Number(priced.shows?.[t]?.id)).filter(Boolean);return ids.length>1?ids:ids[0]??null;};
 const rated=shows.filter(([,x])=>x.ratings>=2&&Number.isFinite(x.group));
 const members=shows.map(([,x])=>x.members).filter(n=>n>0).sort((a,b)=>a-b),median=members[Math.floor(members.length/2)]??Infinity;
 const lowest=[...rated].sort((a,b)=>a[1].group-b[1].group||a[0].localeCompare(b[0],'de'))[0];
 const hidden=rated.filter(([,x])=>x.members>0&&x.members<median).sort((a,b)=>b[1].group-a[1].group||a[0].localeCompare(b[0],'de'))[0];
 return {favorite:idOf(won.get('best')),surprise:idOf(won.get('surprise')),
  disappointment:won.has('disappointment')?idOf(won.get('disappointment')):Number(lowest?.[1].id)||null,
  underdog:won.has('underdog')?idOf(won.get('underdog')):Number(hidden?.[1].id)||null};
}
async function awardExtras(env,season,walletSeason,won,day){
 const store=awardsStore(env),pay={};
 const credit=async(person,payout)=>{
  const key='market:'+walletSeason+':'+person;
  const a=await openAccount(env,key,await store.get(key),person);
  await store.put(key,JSON.stringify(creditWallet(a,payout)));
  pay[person]=cents((pay[person]||0)+payout.amount);
 };
 const dividends={};
 if(STOCK_SEASON.test(season)){
  let cursor;const keys=[];
  do{const page=await store.list({prefix:'market:'+season+':',cursor});keys.push(...page.keys.map(k=>k.name));cursor=page.list_complete?undefined:page.cursor;}while(cursor);
  for(const key of keys){
   let a;try{a=JSON.parse(await store.get(key)||'null');}catch{}
   if(!a?.person)continue;
   const held=heldAtClose(a),titles=[];let amount=0;
   for(const [id,rate] of Object.entries(AWARD_DIVIDEND))for(const t of won.get(id)||[]){const n=held[t];if(n>0){amount+=n*rate;titles.push(t);}}
   amount=Math.min(AWARD_DIVIDEND_CAP,cents(amount));
   if(amount){await credit(a.person,{day,kind:'award_dividend',titles:[...new Set(titles)],amount});dividends[a.person]=amount;}
  }
 }
 const jarHits={};
 const jar=CLUB_SEASON.test(season)?await clubState(env,'jar',season):null;
 if(jar&&Object.keys(jar.entries||{}).length&&!jar.result){
  const priced=await stockPrices(env,season).catch(()=>null);
  if(priced&&Object.keys(priced.shows||{}).length){
   const answers=jarAnswers(priced,won),hits={};
   for(const [person,picks] of Object.entries(jar.entries)){
    const n=CLUB_CATEGORIES.filter(c=>answers[c]&&[answers[c]].flat().includes(picks[c])).length;
    hits[person]=n;
    if(n){await credit(person,{day,kind:'club_jar_hits',season,hits:n,amount:n*JAR_HIT});jarHits[person]=n;}
   }
   jar.result={...answers,hits,paid:JAR_HIT};
   await store.put(clubKey('jar',season),JSON.stringify(jar));
  }
 }
 return {...(Object.keys(dividends).length&&{dividends}),...(Object.keys(jarHits).length&&{jarHits})};
}
// Daily game rewards, Troddl reviews, Season Club and Season Preview votes go into the active Börse season.
// Each vote pays 3 Taler the first time a cell is filled (each show once per person, up to 100 shows = 300 Taler).
const EARN_VOTE=3,EARN_VOTE_CAP=100,EARN_TRODDL=25,EARN_CLUB=30,EARN_ADVENT=10;
// Participation rewards belong to the actual Berlin calendar season, not the next season's early trading window.
function earnSeason(now){
 const [year,month]=berlinDay(now).split('-').map(Number);
 const season=STOCK_ORDER[Math.floor((month-1)/3)]+' '+year;
 return stockWindow(season,now).open?season:null;
}
// Gutschriften: Ryo (BOARD_OWNER) gives Taler with a message ("Frohe Weihnachten"), to one person or everyone
// trading the season, now or on a date (yearly too, e.g. a birthday). The daily timer (21:30 UTC) pays the dated
// ones the evening before, so they are there in the morning. Planned ones: one storage record, "gifts".
const GIFT_MAX=1000,GIFT_TEXT=80,GIFT_PLANNED=40,GIFT_TIMER=21.5*3600000; // 21:30 UTC, as in wrangler.toml
const giftsPlanned=async env=>JSON.parse(await awardsStore(env).get('gifts')||'[]');
// the last paid ones, for the owner's Gutschrift box: {day,to,amount,text,people}
const GIFT_HISTORY=20;
const giftsPaid=async env=>JSON.parse(await awardsStore(env).get('gifts-paid')||'[]');
async function payGift(env,now,{to,amount,text},day=berlinDay(now)){
 // the season of the gift's day: one for 1 January is paid on 31 December, but belongs to the new season
 const season=earnSeason(Math.max(now,Date.parse(day+'T12:00:00Z'))),store=awardsStore(env);
 if(!season)fail(409,'Gerade wird an der Börse keine Season gehandelt.');
 // everyone: who trades this season or traded the one before (a new season's accounts open one by one)
 const before=seasonBefore(season);
 const people=to==='*'?[...new Set([...await stockAccounts(env,season),...(before?await stockAccounts(env,before):[])].map(a=>a.person))]:[to];
 // all accounts first, then pay: one that can't be opened pays nobody, so the next try pays nobody twice
 const paid=[];
 for(const person of people){
  const walletKey='market:'+season+':'+person;
  const account=await openAccount(env,walletKey,await store.get(walletKey),person);
  paid.push([walletKey,JSON.stringify(creditWallet(account,{day,kind:'gift',from:BOARD_OWNER,text,amount}))]);
 }
 for(const [key,value] of paid)await store.put(key,value);
 await store.put('gifts-paid',JSON.stringify([{day,to,amount,text,people:people.length},...await giftsPaid(env)].slice(0,GIFT_HISTORY)));
 return people;
}
async function stocksGift(body,env,now,request){
 if(await verifiedPerson(request,env,body.person)!==BOARD_OWNER)fail(403,'Gutschriften gibt nur '+BOARD_OWNER+'.');
 const store=awardsStore(env),today=berlinDay(now);let list=await giftsPlanned(env);
 if(body.action==='delete'){list=list.filter(g=>g.id!==str(body.id));await store.put('gifts',JSON.stringify(list));return {ok:true,gifts:list,giftsPaid:await giftsPaid(env)};}
 const to=str(body.to),amount=body.amount,text=str(body.text).slice(0,GIFT_TEXT),on=str(body.on);
 if(to!=='*'&&!AWARD_NAME.test(to))fail(400,'Ungültiger Name.');
 if(!Number.isInteger(amount)||amount<1||amount>GIFT_MAX)fail(400,'Betrag: 1 bis '+GIFT_MAX+' Taler.');
 if(!text)fail(400,'Bitte eine Nachricht.');
 if(on&&(!/^\d{4}-\d{2}-\d{2}$/.test(on)||on<today||on>berlinDay(now+400*86400000)))fail(400,'Ungültiges Datum.');
 // editing a planned one: it keeps its id and stays planned (a date is needed)
 const id=body.id==null?'':str(body.id);
 if(id&&!list.some(g=>g.id===id))fail(404,'Diese Gutschrift ist nicht mehr geplant.');
 if(id&&!on)fail(400,'Eine geplante Gutschrift braucht ein Datum.');
 const nextYear=d=>(Number(d.slice(0,4))+1)+d.slice(4);
 // its evening before is over (today's date, or tomorrow's after the daily timer ran): paid now, not a day late
 const nextTimer=Math.ceil((now-GIFT_TIMER)/86400000)*86400000+GIFT_TIMER;
 if(!on||on<=berlinDay(nextTimer)){
  const paid=await payGift(env,now,{to,amount,text},on||today);
  if(id)list=list.filter(g=>g.id!==id);
  // yearly: planned again for next year
  if(on&&body.yearly&&list.length<GIFT_PLANNED)list=[...list,{id:id||crypto.randomUUID().slice(0,10),to,amount,text,on:nextYear(on),yearly:true}].sort((a,b)=>a.on.localeCompare(b.on));
  if(on)await store.put('gifts',JSON.stringify(list));
  return {ok:true,paid,gifts:list,giftsPaid:await giftsPaid(env)};
 }
 if(!id&&list.length>=GIFT_PLANNED)fail(429,'Höchstens '+GIFT_PLANNED+' geplante Gutschriften.');
 list=[...list.filter(g=>g.id!==id),{id:id||crypto.randomUUID().slice(0,10),to,amount,text,on,...(body.yearly&&{yearly:true})}].sort((a,b)=>a.on.localeCompare(b.on));
 await store.put('gifts',JSON.stringify(list));
 return {ok:true,paid:[],gifts:list,giftsPaid:await giftsPaid(env)};
}
// the daily timer: dated gifts due by tomorrow (Berlin) are paid; a yearly one moves on a year
async function payPlannedGifts(env,now){
 const list=await giftsPlanned(env),due=berlinDay(now+12*3600000),keep=[];let paid=0;
 for(const g of list){
  if(g.on>due){keep.push(g);continue;}
  try{paid+=(await payGift(env,now,g,g.on)).length;}catch(error){console.error('Gift not paid:',g.on,error?.message);keep.push(g);continue;} // try again tomorrow
  if(g.yearly)keep.push({...g,on:(Number(g.on.slice(0,4))+1)+g.on.slice(4)});
 }
 if(keep.length!==list.length||paid)await awardsStore(env).put('gifts',JSON.stringify(keep.sort((a,b)=>a.on.localeCompare(b.on))));
 return paid;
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
  const walletKey='market:'+season+':'+person;
  const account=await openAccount(env,walletKey,await store.get(walletKey),person);
  await store.put(walletKey,JSON.stringify(creditWallet(account,payout)));
 }
 return payout.amount*people.length;
}
async function earnGame(kind,body,env,now,request){
 if(body.day!==berlinDay(now))fail(409,'Taler gibt es nur für das Rätsel von heute.');
 if(gameTaler(kind,body)===null)fail(400,'Ungültiges Ergebnis.');
 return creditGame(kind,body,await verifiedPerson(request,env,body.person),env,now);
}
async function creditGame(kind,body,person,env,now){
 const day=berlinDay(now),earned=gameTaler(kind,body);
 const season=earnSeason(now);
 if(!season)fail(409,'Gerade wird an der Börse keine Season gehandelt.');
 const store=awardsStore(env),walletKey='market:'+season+':'+person;
 const quiz=kind==='quiz', game=kind==='wordle'?'wordle-'+body.level:kind;
 const claimKey=quiz?'quiz-last:'+person:'game-last:'+game+':'+person;
 const [stored,legacyClaim,lastClaim]=await Promise.all([
  store.get(walletKey),quiz?store.get('earnquiz:'+person+':'+day):null,store.get(claimKey)
 ]);
 const account=await openAccount(env,walletKey,stored,person);
 const walletDay=quiz?account.lastQuizDay:account.lastGameDays?.[game];
 if(legacyClaim!==null||lastClaim===day||walletDay===day)fail(409,'Das heutige Ergebnis ist schon gutgeschrieben.');
 const next=creditWallet(account,{day,kind,amount:earned,...(kind==='wordle'?{level:body.level}:kind==='synopsis'?{tries:body.tries}:{score:body.score})});
 await store.put(walletKey,JSON.stringify(quiz?{...next,lastQuizDay:day}
  :{...next,lastGameDays:{...account.lastGameDays,[game]:day}}));
 await store.put(claimKey,day);
 return {ok:true,person,earned,season};
}
// The owner's daily games at their best result, credited by the Worker's daily timer (scheduled below; the
// owner's choice). A game already claimed today, or no season trading, is skipped (409).
const OWNER_GAMES=[['quiz',{score:5}],['cover',{score:5}],['synopsis',{solved:true,tries:1}],['duel',{score:10}],
 ...['normal','hard','extreme'].map(level=>['wordle',{mode:'daily',won:true,level}])];
async function creditOwnerGames(env,now){
 let earned=0;
 for(const [kind,result] of OWNER_GAMES){
  try{earned+=(await creditGame(kind,{...result,day:berlinDay(now)},BOARD_OWNER,env,now)).earned;}
  catch(e){if(e.status!==409)throw e;}
 }
 return {ok:true,person:BOARD_OWNER,earned};
}
// Anime-Börse (boerse.html): play money for the season's real anime, traded the whole season at the day's close
// (boerse-prices.json on the site, written daily by tools/boerse-prices.mjs; rules as in boerse-core.mjs).
// Open from 8 to 24 German time. Everyone starts with 1000 Taler; a trade costs a 1-Taler fee; a sale's money arrives the next day (T+1);
// selling more than you hold is a short sale, up to 1000 Taler in shorts; a show whose price fell 7 % or more
// today is halted for the day (circuit breaker). "market:<season>:<person>" = { person, cash, pending: [{ amount,
// on }], holdings: { title: shares }, trades: [...] }. Holdings stay private until the season is over; the
// ranking by value is open to all.
const STOCK_CASH=1000,STOCK_FEE=1,STOCK_SHORT=1000,STOCK_DAYS=14*86400000;
const SEASON_MONTH={Winter:0,'Frühling':3,Sommer:6,Herbst:9};
// midnight German time on the 1st of a month (summer time from April to October), as in boerse-core.mjs
const berlinMonthStart=(year,month)=>{const y=year+Math.floor(month/12),m=month%12;return Date.UTC(y,m,1)-(m>=3&&m<=9?7200000:3600000);};
function stockWindow(season,now=Date.now()){
 const [name,year]=season.split(' ');
 const start=berlinMonthStart(Number(year),SEASON_MONTH[name]);
 // a week after the next season starts, as in boerse-core.mjs (the Awards close then too)
 const from=start-STOCK_DAYS,to=berlinMonthStart(Number(year),SEASON_MONTH[name]+3)+7*86400000;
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
const accountValue=(a,prices)=>cents((a.cash??STOCK_CASH)+(a.pending||[]).reduce((n,p)=>n+p.amount,0)+betsLockedSum(a)+Object.entries(a.holdings||{}).reduce((n,[t,c])=>n+c*(prices.get(t)??100),0));
// Multi-season Börse: one Depot for all seasons. A new season brings +1000 Taler; from the season before at most
// STOCK_CARRY Taler in cash go along (no snowballing), the rest stays there as the Tresor, which
// can be spent in the Taler-Shop (shopEarned).
// When a season is over, each share still held:
//  - of a show that goes on (a 2-cour listed in the next season too): moves along and keeps trading there;
//  - marked as Sammlerstück: stays as a frozen collectible (last close), shown on the profile, part of the Tresor;
//  - otherwise: bought back at the last close minus STOCK_BUYBACK (short positions closed at plus STOCK_BUYBACK).
// The switch happens the first time the new season is opened after the old one ended; bets of the old season that
// settle later still pay into the old account (so into the Tresor).
const STOCK_CARRY=CARRY,STOCK_BUYBACK=0.1,STOCK_ORDER=['Winter','Frühling','Sommer','Herbst'];
function seasonBefore(season){const [n,y]=String(season).split(' '),i=STOCK_ORDER.indexOf(n);return i<0?null:i?STOCK_ORDER[i-1]+' '+y:'Herbst '+(Number(y)-1);}
function seasonAfter(season){const [n,y]=String(season).split(' '),i=STOCK_ORDER.indexOf(n);return i<0?null:i<3?STOCK_ORDER[i+1]+' '+y:'Winter '+(Number(y)+1);}
// the shows of a season that are listed in the next one as well (they keep trading)
async function goingOn(env,season){
 const next=seasonAfter(season);
 return new Set(next?Object.keys((await stockPrices(env,next).catch(()=>({shows:{}}))).shows||{}):[]);
}
function closeSeason(account,prices,today,going=new Set()){
 const a=settled(account,'9999-12-31'),keep=new Set(a.collect||[]);let cash=a.cash??STOCK_CASH;
 const buyback=[],collectibles=[],moved={};let movedValue=0;
 for(const [title,count] of Object.entries(a.holdings||{})){
  if(!count)continue;
  const close=prices.get(title)??100;
  if(going.has(title)){moved[title]=count;movedValue=cents(movedValue+count*close);continue;}
  if(count>0&&keep.has(title)){collectibles.push({title,count,price:close});continue;}
  const price=cents(close*(count>0?1-STOCK_BUYBACK:1+STOCK_BUYBACK));
  cash=cents(cash+count*price);buyback.push({title,qty:-count,price,close});
 }
 return {...a,cash,holdings:{},orders:[],closed:{day:today,buyback,collectibles,moved,movedValue}};
}
const collectValue=a=>cents((a.closed?.collectibles||[]).reduce((n,c)=>n+c.count*c.price,0));
async function carryIn(env,season,account,namespace='market'){
 if(!account||account.carriedFrom!==undefined)return account;
 const now=Number(env.TEST_NOW)||Date.now(),prev=seasonBefore(season);
 if(!prev||!stockWindow(prev,now).over)return account;
 const store=awardsStore(env),key=namespace+':'+prev+':'+account.person;
 let old=JSON.parse(await store.get(key)||'null');
 if(!old)return {...account,carriedFrom:null};
 if(!old.closed){
  const priced=await stockPrices(env,prev).catch(()=>({days:[],shows:{}}));
  old=closeSeason(catchUp(old,priced,stockWindow(prev,now),berlinDay(now),betWindow(prev,now)).account,latest(priced),berlinDay(now),await goingOn(env,prev));
 }
 const cash=old.closed.carried??cents(Math.min(STOCK_CARRY,Math.max(0,old.cash)));
 if(old.closed.carried===undefined){old={...old,closed:{...old.closed,carried:cash}};await store.put(key,JSON.stringify(old));}
 const holdings={...(account.holdings||{})};
 for(const [title,count] of Object.entries(old.closed.moved||{}))holdings[title]=(holdings[title]||0)+count;
 // the season starts from 1000 + the carried cash + the shares that moved along (at their last close)
 return {...account,cash:cents((account.cash??STOCK_CASH)+cash),holdings,carried:cents(cash+(old.closed.movedValue||0)),carriedCash:cash,
  ...(old.closed.movedValue&&{carriedShares:old.closed.moved}),carriedFrom:prev};
}
async function openAccount(env,key,raw,person){
 const season=key.split(':')[1];
 return carryIn(env,season,JSON.parse(raw||'null')||newAccount(person),key.split(':')[0]);
}
// the value of an account; once its season is over, as if switched already (the same for everyone, whether or not
// they opened the next season yet): bought back, collectibles and shares that go on at their last close
const seasonValue=(a,prices,over,going)=>{
 if(a.closed)return cents((a.cash??0)+betsLockedSum(a)+collectValue(a)+(a.closed.movedValue||0));
 if(!over)return accountValue(a,prices);
 const c=closeSeason(a,prices,'',going);return cents(c.cash+betsLockedSum(a)+collectValue(c)+c.closed.movedValue);
};
// a season's trading profit: value minus what the season started with (1000 + the carry) and minus earned Taler
const seasonProfit=(a,value)=>cents(value-STOCK_CASH-(a.carried||0)-earnedOf(a));
// all seasons together: the sum of season profits, the Tresor (what closed seasons kept beyond the carry, with
// their collectibles) and the collectibles themselves (public: holdings are shown once a season is over)
// the Gesamtwertung reads every account of every season: only for who asks (Börse page, profile), kept 2 minutes
let allTimeCache=null;
async function allTimeCached(env,now){
 if(allTimeCache&&allTimeCache.testNow===env.TEST_NOW&&Date.now()-allTimeCache.at<120000)return allTimeCache.board;
 const board=await allTimeBoard(env,now);allTimeCache={at:Date.now(),testNow:env.TEST_NOW,board};return board;
}
async function allTimeBoard(env,now){
 const store=awardsStore(env),rows=new Map(),going=new Map();let cursor;
 do{const page=await store.list({prefix:'market:',cursor});
  for(const {name} of page.keys){
   const [,season,person]=name.split(':');if(!STOCK_SEASON.test(season||'')||!person)continue;
   const a=JSON.parse(await store.get(name)||'null');if(!a)continue;
   const over=stockWindow(season,now).over;
   if(over&&!a.closed&&!going.has(season))going.set(season,await goingOn(env,season));
   const value=seasonValue(a,latest(await stockPrices(env,season).catch(()=>({days:[],shows:{}}))),over,going.get(season));
   const r=rows.get(person)||{person,profit:0,seasons:0,tresor:0,collectibles:[]};
   r.profit=cents(r.profit+seasonProfit(a,value));r.seasons++;
   if(a.closed){
    r.tresor=cents(r.tresor+Math.max(0,value-(a.closed.carried||0)-(a.closed.movedValue||0)));
    for(const c of a.closed.collectibles||[])r.collectibles.push({...c,season});
   }
   rows.set(person,r);
  }
  cursor=page.list_complete?undefined:page.cursor;}while(cursor);
 return [...rows.values()].map(r=>r.collectibles.length?r:(({collectibles,...x})=>x)(r)).sort((x,y)=>y.profit-x.profit||x.person.localeCompare(y.person,'de'));
}
async function stockAccounts(env,season){
 const store=awardsStore(env),list=[];let cursor;
 do{const page=await store.list({prefix:'market:'+season+':',cursor});
  for(const key of page.keys){try{const p=JSON.parse(await store.get(key.name)||'null');if(p?.person)list.push(p);}catch{}}
  cursor=page.list_complete?undefined:page.cursor;}while(cursor);
 return list;
}
async function stocksGet(url,env,now,request){
 const season=stockSeason(url.searchParams.get('season')),window=stockWindow(season,now),today=berlinDay(now);
 const bw=betWindow(season,now);
 const [stored,priced]=await Promise.all([stockAccounts(env,season),stockPrices(env,season).catch(()=>({days:[],shows:{}}))]);
 // after the season before ended, everyone who played it moves along (with their carry), not only who comes back first
 const prev=seasonBefore(season);
 if(prev&&stockWindow(prev,now).over)for(const old of await stockAccounts(env,prev))
  if(!stored.some(a=>a.person===old.person)){const a=await carryIn(env,season,newAccount(old.person));await awardsStore(env).put('market:'+season+':'+a.person,JSON.stringify(a));stored.push(a);}
 // limit orders reached by a new close, Sunday dividends, and due bets are settled now for everyone
 const accounts=await Promise.all(stored.map(async a=>{const carried=await carryIn(env,season,a),r=catchUp(carried,priced,window,today,bw);
  if(r.changed||carried!==a)await awardsStore(env).put('market:'+season+':'+a.person,JSON.stringify(r.account));return r.account;}));
 const prices=latest(priced),person=str(url.searchParams.get('person'));
 // ranked by trading profit: the account's value minus the start money and the Taler earned outside trading
 // with the split everyone sees: shares at today's close (shorts count negative) and the rest (cash, money due
 // from sales, stakes in open bets); which shows someone holds stays hidden until the season is over
 const going=window.over?await goingOn(env,season):new Set();
 const ranking=accounts.map(a=>{const value=seasonValue(a,prices,window.over,going),earned=earnedOf(a);
   const stocks=window.over&&!a.closed?0:cents(Object.entries(a.holdings||{}).reduce((n,[t,c])=>n+c*(prices.get(t)??100),0));
   const bets=(a.bets||[]).filter(b=>b.status==='open'&&b.type==='score').length;
   return {person:a.person,value,stocks,cash:cents(value-stocks),earned,profit:seasonProfit(a,value),...(a.carried&&{carried:a.carried}),...(bets&&{bets})};})
  .sort((x,y)=>y.profit-x.profit||x.person.localeCompare(y.person,'de'));
 const betCount=accounts.reduce((n,a)=>n+(a.bets||[]).filter(b=>b.status==='open').length,0);
 // your own account only with your AniList login or PIN
 // a login that can't be confirmed only leaves out your account (the reason comes back as meError)
 let meError='';const me=person?await verifiedPerson(request,env,person).catch(e=>{meError=e.message||'Anmeldung nicht bestätigt.';return null;}):null;
 const mine=me?accounts.find(a=>a.person===me)||await carryIn(env,season,newAccount(me)):null;
 return {season,...window,today,market:marketOpen(now),cash:STOCK_CASH,fee:STOCK_FEE,shortLimit:STOCK_SHORT,
  betting:{open:bw.open,close:new Date(bw.close).toISOString(),earlyOpen:bw.earlyOpen,earlyClose:new Date(bw.earlyClose).toISOString(),freezeDay:bw.freezeDay,frozen:bw.frozen},
  betCount,ranking,...(url.searchParams.get('all')==='1'&&{allTime:await allTimeCached(env,now)}),...(meError&&{meError}),
  account:mine?settled(mine,today):null,owner:BOARD_OWNER,...(me===BOARD_OWNER&&{gifts:await giftsPlanned(env),giftsPaid:await giftsPaid(env)}),
  ...(window.over&&{portfolios:accounts.map(a=>({person:a.person,holdings:a.holdings||{},trades:a.trades||[],...(a.bets?.length&&{bets:a.bets})}))})};
}
// one trade on an account (settled for that day): buy from cash plus the fee, a sale's money the next day,
// shorts up to 1000 Taler; extra goes into the trade record (a filled limit order: { limit })
// Sammlerstück: shares you mark are kept at the end of the season instead of being bought back (your favourites)
async function stocksCollect(body,env,now,request){
 const season=stockSeason(body.season),title=awardTitle(body.title),person=await verifiedPerson(request,env,body.person);
 if(!stockWindow(season,now).open)fail(409,'Für diese Season wird gerade nicht gehandelt.');
 const store=awardsStore(env),key='market:'+season+':'+person;
 const a=await openAccount(env,key,await store.get(key),person);
 if(body.on&&!((a.holdings||{})[title]>0))fail(400,'Sammlerstücke gehen nur mit Aktien, die du hältst.');
 const collect=new Set(a.collect||[]);if(body.on)collect.add(title);else collect.delete(title);
 const next={...a,person,collect:[...collect].slice(0,50)};
 await store.put(key,JSON.stringify(next));
 return {ok:true,account:settled(next,berlinDay(now))};
}
// "Alles verkaufen": every share you hold, except Sammlerstücke, at today's close (halted shows too, without pushing the next close)
async function stocksSellAll(body,env,now,request){
 const season=stockSeason(body.season),person=await verifiedPerson(request,env,body.person);
 const window=stockWindow(season,now);
 if(!window.open)fail(409,'Für diese Season wird gerade nicht gehandelt.');
 if(!marketOpen(now))fail(409,'Die Börse ist geschlossen: gehandelt wird von 8 bis 24 Uhr.');
 const priced=await stockPrices(env,season),today=berlinDay(now),prices=latest(priced);
 const store=awardsStore(env),key='market:'+season+':'+person;
 let {account:a}=catchUp(await openAccount(env,key,await store.get(key),person),priced,window,today,betWindow(season,now));
 const keep=new Set(a.collect||[]),sold=[],skipped=[];
 for(const [title,count] of Object.entries(a.holdings||{})){
  if(count<=0||keep.has(title))continue;
  const show=priced.shows?.[title];
  if(!show?.closes?.length){skipped.push(title);continue;}
  const price=show.closes[show.closes.length-1];
  a=applyTrade(a,{title,qty:-count,price,day:today,prices});sold.push({title,qty:count,price,halted:show.halted===today});
 }
 if(!sold.length)fail(400,skipped.length?'Heute ist nichts verkaufbar (keine Kurse).':'Nichts zu verkaufen: du hältst nur Sammlerstücke oder gar keine Aktien.');
 const next={...a,person};
 await store.put(key,JSON.stringify(next));
 for(const t of sold)if(!t.halted)await noteFlow(store,season,today,t.title,-t.qty).catch(()=>{});
 return {ok:true,sold,skipped,account:settled(next,today)};
}
function applyTrade(account,{title,qty,price,day,prices,extra={}}){
 const a=settled(account,day);
 const holdings={...(a.holdings||{})},after=(holdings[title]||0)+qty;
 if(qty>0){
  const cost=cents(qty*price+STOCK_FEE);
  if(cost>a.cash+1e-9)fail(400,'Nicht genug verfügbare Taler (Verkäufe werden erst am nächsten Tag gutgeschrieben).');
  a.cash=cents(a.cash-cost);
 }else a.pending=[...a.pending,{amount:cents(-qty*price-STOCK_FEE),on:dayAfter(day)}];
 if(after)holdings[title]=after;else delete holdings[title];
 // only a trade that opens or grows a short: rising prices alone can lift the shorts over the limit, and that must not block buying
 const shorts=qty>0||after>=0?0:Object.entries(holdings).reduce((n,[t,c])=>n+(c<0?-c*((t===title?price:prices.get(t))??100):0),0);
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
// Settle due daily close bets (as soon as the next day's close is published) and season score bets (after season end)
const normShow=s=>String(s||'').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu,'');
function findPricedShow(priced,leg){
 const shows=priced?.shows||{};
 if(shows[leg.title])return shows[leg.title];
 const entries=Object.entries(shows);
 if(leg.mediaId){const byId=entries.find(([,s])=>s?.id===leg.mediaId);if(byId)return byId[1];}
 const key=normShow(leg.title);
 return entries.find(([t])=>normShow(t)===key)?.[1]||null;
}
function settleBets(account,priced,window,today,bw){
 if(!account.bets?.length)return {account,changed:false};
 let changed=false,cash=account.cash??STOCK_CASH;
 const payouts=[...(account.payouts||[])],days=priced?.days||[],hasShows=Object.keys(priced?.shows||{}).length>0;
 const earlyReady=!!(bw?.frozen&&hasShows&&days.some(d=>d>=bw.freezeDay));
 const nextBets=account.bets.map(bet=>{
  if(bet.status!=='open')return bet;
  if(bet.type==='daily'){
   const i=days.findIndex(d=>d>bet.afterDay);
   if(i<0)return bet;
   const nextClose=priced.shows?.[bet.title]?.closes?.[i];
   if(!(nextClose>0))return bet;
   changed=true;
   const sDay=days[i];
   if(nextClose===bet.refClose){
    cash=cents(cash+bet.stake);
    payouts.push({day:sDay,kind:'bet_refund',betType:'daily',amount:bet.stake,title:bet.title});
    return {...bet,status:'void',payout:bet.stake,settledDay:sDay,resultClose:nextClose};
   }
   const won=bet.pick==='up'?nextClose>bet.refClose:nextClose<bet.refClose;
   if(won){
    const payout=cents(bet.stake*bet.odds);
    cash=cents(cash+payout);
    payouts.push({day:sDay,kind:'bet',betType:'daily',amount:payout,stake:bet.stake,title:bet.title});
    return {...bet,status:'won',payout,settledDay:sDay,resultClose:nextClose};
   }
   return {...bet,status:'lost',payout:0,settledDay:sDay,resultClose:nextClose};
  }
  if(bet.type==='score'&&bet.phase==='early'&&earlyReady){
   changed=true;
   const settledLegs=(bet.legs||[]).map(leg=>{
    const show=findPricedShow(priced,leg);
    const earlyScore=show?.earlyScore??show?.startScore??show?.score??null;
    const outcome=evaluateBetLeg(leg,{startScore:null,endScore:earlyScore});
    return {...leg,earlyScore,outcome};
   });
   const label=settledLegs.map(l=>l.title).join(' + ').slice(0,140);
   if(settledLegs.some(l=>l.outcome==='lost'))return {...bet,legs:settledLegs,status:'lost',payout:0,settledDay:today};
   const wonLegs=settledLegs.filter(l=>l.outcome==='won');
   if(!wonLegs.length){
    cash=cents(cash+bet.stake);
    payouts.push({day:today,kind:'bet_refund',betType:'early',amount:bet.stake,title:label});
    return {...bet,legs:settledLegs,status:'void',payout:bet.stake,settledDay:today};
   }
   const effectiveOdds=betComboOdds(wonLegs)||bet.odds;
   const payout=cents(bet.stake*effectiveOdds);
   cash=cents(cash+payout);
   payouts.push({day:today,kind:'bet',betType:'early',legs:wonLegs.length,amount:payout,stake:bet.stake,title:label});
   return {...bet,legs:settledLegs,status:'won',payout,effectiveOdds,settledDay:today};
  }
  if(bet.type==='score'&&bet.phase!=='early'&&window?.over&&hasShows){
   changed=true;
   const settledLegs=(bet.legs||[]).map(leg=>{
    const show=findPricedShow(priced,leg);
    const startScore=show?.earlyScore??show?.startScore??null,endScore=show?.score??null;
    const outcome=evaluateBetLeg(leg,{startScore,endScore});
    return {...leg,startScore,endScore,outcome};
   });
   const label=settledLegs.map(l=>l.title).join(' + ').slice(0,140);
   if(settledLegs.some(l=>l.outcome==='lost'))return {...bet,legs:settledLegs,status:'lost',payout:0,settledDay:today};
   const wonLegs=settledLegs.filter(l=>l.outcome==='won');
   if(!wonLegs.length){
    cash=cents(cash+bet.stake);
    payouts.push({day:today,kind:'bet_refund',betType:'score',amount:bet.stake,title:label});
    return {...bet,legs:settledLegs,status:'void',payout:bet.stake,settledDay:today};
   }
   const effectiveOdds=betComboOdds(wonLegs)||bet.odds;
   const payout=cents(bet.stake*effectiveOdds);
   cash=cents(cash+payout);
   payouts.push({day:today,kind:'bet',betType:'score',legs:wonLegs.length,amount:payout,stake:bet.stake,title:label});
   return {...bet,legs:settledLegs,status:'won',payout,effectiveOdds,settledDay:today};
  }
  return bet;
 });
 if(!changed)return {account,changed:false};
 return {account:{...account,cash,bets:nextBets,payouts:payouts.slice(-60)},changed:true};
}
// everything due since the last visit: limit orders reached by a close, Sunday dividends, and due bets
function catchUp(account,priced,window,today,bw){
 const a=fillOrders(account,priced),b=payDividends(a.account,priced),c=settleBets(b.account,priced,window,today,bw);
 return {account:c.account,changed:a.changed||b.changed||c.changed};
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
 const season=stockSeason(body.season),title=awardTitle(body.title),qty=body.qty;
 const person=await verifiedPerson(request,env,body.person);
 const window=stockWindow(season,now);
 if(!window.open)fail(409,'Für diese Season wird gerade nicht gehandelt.');
 if(!marketOpen(now))fail(409,'Die Börse ist geschlossen: gehandelt wird von 8 bis 24 Uhr.');
 if(!Number.isInteger(qty)||qty===0||Math.abs(qty)>50)fail(400,'Ungültige Anzahl.');
 const priced=await stockPrices(env,season),show=priced.shows?.[title];
 if(!show?.closes?.length)fail(400,'Diese Serie wird nicht gehandelt.');
 const today=berlinDay(now),price=show.closes[show.closes.length-1];
 const store=awardsStore(env),key='market:'+season+':'+person,bw=betWindow(season,now);
 const {account:a}=catchUp(await openAccount(env,key,await store.get(key),person),priced,window,today,bw);
 // halted (circuit breaker): only selling shares you own, and it doesn't push the next close
 const halt=show.halted===today;
 if(halt&&(qty>0||(a.holdings?.[title]||0)+qty<0))fail(409,'Handel ausgesetzt: Kurs um 7 % oder mehr gefallen (Circuit Breaker). Eigene Aktien verkaufen geht.');
 const next={...applyTrade(a,{title,qty,price,day:today,prices:latest(priced)}),person};
 await store.put(key,JSON.stringify(next));
 // The trade is already committed. A price-statistics failure must not invite a second trade.
 if(!halt)await noteFlow(store,season,today,title,qty).catch(() => console.warn('Börse: trade saved, flow update failed'));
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
 const season=stockSeason(url.searchParams.get('season')),day=str(url.searchParams.get('day'));
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))fail(400,'Ungültiger Tag.');
 return {season,day,flow:JSON.parse(await awardsStore(env).get('flow:'+season+':'+day)||'{}')};
}
// a limit order: placed any time while the season is traded (also outside opening hours), at most 10 open
async function stocksOrder(body,env,now,request,cancel){
 const season=stockSeason(body.season),person=await verifiedPerson(request,env,body.person);
 const store=awardsStore(env),key='market:'+season+':'+person,today=berlinDay(now),window=stockWindow(season,now),bw=betWindow(season,now);
 const priced=await stockPrices(env,season);
 let {account:a}=catchUp(await openAccount(env,key,await store.get(key),person),priced,window,today,bw);
 if(cancel){
  const id=str(body.id);
  if(!(a.orders||[]).some(o=>o.id===id))fail(404,'Diese Order gibt es nicht (mehr). Vielleicht wurde sie schon ausgeführt.');
  a={...a,orders:a.orders.filter(o=>o.id!==id)};
 }else{
  if(!window.open)fail(409,'Für diese Season wird gerade nicht gehandelt.');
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
// Season bets (Season Club): at the start of the season, one tip per bet: phase 'end' (the big one: the AniList
// score at the end of the season) or 'early' (the small one: the score after 3 weeks), each at most once per show.
// The stake comes from the season's Börse account. Daily close bets are no longer taken (open ones still settle).
async function stocksBet(body,env,now,request){
 const season=stockSeason(body.season),person=await verifiedPerson(request,env,body.person),type=str(body.type);
 const stake=Number(body.stake);
 if(type==='daily')fail(410,'Tages-Wetten gibt es nicht mehr.');
 if(type!=='score')fail(400,'Unbekannte Wettart.');
 if(!Number.isInteger(stake)||stake<BET_MIN)fail(400,'Mindesteinsatz sind '+BET_MIN+' Taler.');
 const today=berlinDay(now),window=stockWindow(season,now),bw=betWindow(season,now),store=awardsStore(env),key='market:'+season+':'+person;
 const priced=await stockPrices(env,season).catch(()=>({days:[],shows:{}}));
 let {account:a}=catchUp(await openAccount(env,key,await store.get(key),person),priced,window,today,bw);
 a=settled(a,today);
 const phase=str(body.phase)||'end';
 if(!['early','end'].includes(phase))fail(400,'Unbekannte Wett-Phase.');
 if(!bw?.open)fail(409,'Die Season-Wetten für '+season+' sind geschlossen: gewettet wird in der ersten Woche der Season.');
 const max=phase==='early'?BET_EARLY_MAX:BET_MAX;
 if(stake>max)fail(400,'Höchsteinsatz für die '+(phase==='early'?'3-Wochen-Wette':'Season-Ende-Wette')+' sind '+max+' Taler.');
 if(stake>a.cash+1e-9)fail(400,'Nicht genug verfügbare Taler (Verkäufe werden erst am nächsten Tag gutgeschrieben).');
 if((a.bets||[]).filter(b=>b.status==='open'&&b.type==='score').length>=BET_LIMIT)fail(429,'Höchstens '+BET_LIMIT+' offene Season-Wetten.');
 const raw=Array.isArray(body.legs)&&body.legs.length===1?body.legs[0]:body.leg;
 if(!raw||typeof raw!=='object'||(Array.isArray(body.legs)&&body.legs.length!==1))fail(400,'Eine Season-Wette hat genau einen Tipp.');
 const title=awardTitle(raw.title);
 if(!title)fail(400,'Serie fehlt.');
 const kind=str(raw.kind);
 if(kind!=='over'&&kind!=='under')fail(400,'Bitte einen Ziel-Score wählen.');
 const mediaId=Number.isSafeInteger(Number(raw.mediaId))&&Number(raw.mediaId)>0?Number(raw.mediaId):undefined;
 const leg={title,kind,target:Number(raw.target),...(mediaId&&{mediaId})},odds=betLegOdds(leg);
 if(!odds)fail(400,'Ungültige Wett-Auswahl.');
 const singles=(a.bets||[]).filter(b=>b.type==='score'&&(b.legs||[]).length===1);
 const sameShow=b=>(mediaId&&b.legs[0].mediaId===mediaId)||normShow(b.legs[0].title)===normShow(title);
 const same=b=>sameShow(b)&&(b.phase==='early')===(phase==='early');
 // a small gamble: bets on at most BET_SHOWS different shows per season
 if(!singles.some(sameShow)&&new Set(singles.map(b=>normShow(b.legs[0].title))).size>=BET_SHOWS)
  fail(409,'Du wettest schon auf '+BET_SHOWS+' Anime dieser Season: mehr gibt es nicht.');
 if(singles.some(same))fail(409,'Auf '+title+' hast du schon eine '+(phase==='early'?'3-Wochen-Wette':'Season-Ende-Wette')+'.');
 const bet={id:'b_'+crypto.randomUUID().replace(/-/g,'').slice(0,8),type:'score',phase,placed:today,stake,odds,potential:cents(stake*odds),legs:[{...leg,odds}],status:'open'};
 const next={...a,person,cash:cents(a.cash-stake),bets:[...(a.bets||[]),bet].slice(-60)};
 await store.put(key,JSON.stringify(next));
 return {ok:true,bet,account:settled(next,today)};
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
  title:shortText(body.title,TITLE_MAX,'Titel'),service:shortText(body.service,40,'Dienst'),url:httpsUrl(body.url)};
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
// 10 Taler per answered door (1 to 24, not the sample), once per person and door: the answer record keeps
// "paid" (the day it was paid), so an edit pays nothing
async function creditAdvent(env,now,person,door){
 const season=earnSeason(now),store=awardsStore(env);
 if(!season||!door)return 0;
 const walletKey='market:'+season+':'+person;
 const account=await openAccount(env,walletKey,await store.get(walletKey),person);
 await store.put(walletKey,JSON.stringify(creditWallet(account,{day:berlinDay(now),kind:'advent',door,amount:EARN_ADVENT})));
 return EARN_ADVENT;
}
// answers saved before doors paid Taler: the daily timer pays them once (one list of the advent keys a day)
async function creditAdventAll(env,now){
 const store=awardsStore(env);let cursor,earned=0;
 do {const page=await store.list({prefix:'advent:2026:',...(cursor&&{cursor})});
  for(const {name} of page.keys){
   const [,,door,person]=name.split(':');if(!(Number(door)>=1)||!AWARD_NAME.test(person||''))continue;
   let a;try{a=JSON.parse(await store.get(name)||'null');}catch{}
   if(!a||a.paid)continue;
   const paid=await creditAdvent(env,now,person,Number(door));
   if(paid){earned+=paid;await store.put(name,JSON.stringify({...a,paid:berlinDay(now)}));}
  }
  cursor=page.list_complete?undefined:page.cursor;
 }while(cursor);
 return earned;
}
async function adventSave(body,env,now,request){
 const {year,door,prefix}=adventDoor(body.year,body.door,now);
 if(typeof body.text!=='string'||!body.text.trim()||body.text.length>1000)fail(400,'Bitte schreib eine Antwort mit höchstens 1000 Zeichen.');
 const person=await verifiedPerson(request,env,body.person);
 const answer={person,text:body.text.trim(),updatedAt:new Date(now).toISOString()};
 let before;try{before=JSON.parse(await awardsStore(env).get(prefix+person)||'null');}catch{}
 const earned=before?.paid?0:await creditAdvent(env,now,person,door),paid=before?.paid||(earned?berlinDay(now):'');
 await awardsStore(env).put(prefix+person,JSON.stringify({...answer,...(paid&&{paid})}));
 return {ok:true,year,door,answer,...(earned&&{earned})};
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
// For the Börse: only reviews whose author watched the show on AniList (3+ episodes, finished or dropped), as
// series and score without pen names. Who watched what: the site's troddl-watched.json, written by the Börse prices
// job on GitHub (AniList turns Cloudflare away). Reviews from MyAnimeList or PIN-only people stay out.
let watchedCache=null;
async function troddlWatched(env){
 const url=(env.SITE_URL||'https://ryotsushigawa.github.io/anime-schedule/')+'troddl-watched.json';
 if(!watchedCache||watchedCache.url!==url||Date.now()-watchedCache.at>300000){
  const res=await fetch(url+'?'+Date.now());
  if(!res.ok)fail(503,'Die Liste, wer was gesehen hat, ist gerade nicht erreichbar.');
  const users=(await res.json())?.users||{},map=new Map();
  for(const [name,ids] of Object.entries(users))if(Array.isArray(ids))map.set(name.toLowerCase(),new Set(ids.map(Number)));
  watchedCache={url,at:Date.now(),map};
 }
 return watchedCache.map;
}
async function troddlMarket(env){
 const [all,people,watched]=await Promise.all([troddlAll(env),accountPeople(env),troddlWatched(env)]);
 const accounts=new Map();
 for(const [key,person] of people)if(person&&key.startsWith('anilist:'))accounts.set(person,[...(accounts.get(person)||[]),key.slice(8)]);
 const reviews=[];
 for(const r of all)for(const v of r.reviews||[])
  if((accounts.get(r.person)||[]).some(a=>watched.get(a)?.has(v.mediaId)))reviews.push({mediaId:v.mediaId,score:v.score});
 return {reviews};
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
 const score=Number(body.score),text=typeof body.text==='string'?body.text.trim():'',title=str(body.title).slice(0,TITLE_MAX),season=str(body.season).slice(0,30);
 if(!Number.isInteger(score)||score<0||score>100)fail(400,'Die Wertung ist eine ganze Zahl von 0 bis 100.');
 if(text.length<REVIEW_MIN)fail(400,'Eine richtige Review hat mindestens '+REVIEW_MIN+' Zeichen.');
 if(text.length>REVIEW_MAX)fail(400,'Höchstens '+REVIEW_MAX+' Zeichen.');
 if(!title)fail(400,'Titel fehlt.');
 const cover=/^https:\/\/s4\.anilist\.co\/[\w./-]+$/.test(str(body.cover))?str(body.cover):'';
 const old=(record.reviews||[]).find(r=>r.mediaId===mediaId),at=new Date(now).toISOString();
 const review={id:old?.id||newReviewId(),mediaId,title,cover,season,score,text,at:old?.at||at,...(old&&{editedAt:at}),...(old?.reactions&&{reactions:old.reactions})};
 await awardsStore(env).put('troddl:'+person,JSON.stringify({...record,reviews:[...reviews,review]}));
 let earned=0;
 const activeSeason=earnSeason(now),receiptKey='earntroddl:'+person+':'+mediaId;
 if(activeSeason&&!(await awardsStore(env).get(receiptKey))){
  const walletKey='market:'+activeSeason+':'+person;
  const account=await openAccount(env,walletKey,await awardsStore(env).get(walletKey),person);
  await awardsStore(env).put(walletKey,JSON.stringify(creditWallet(account,{day:berlinDay(now),kind:'troddl',title:title.slice(0,80),amount:EARN_TRODDL})));
  await awardsStore(env).put(receiptKey,berlinDay(now));
  earned=EARN_TRODDL;
 }
 const {reactions,...shown}=review;
 return {ok:true,review:{...shown,...reactionsOut(review,person),pen:record.pen,mine:true},...(earned&&{earned})};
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
   submitted,entries:now>=info.end?state.entries:{},...(now>=info.end&&state.result&&{result:state.result}),updated:state.updated||null};
 }
 return draftPublic(season,now,state);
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
// ---- Anime Draft: a weekly snake draft (from Dec 2026) ----
// Rounds lock on Tuesdays at midnight (German time): the last four Tuesdays before the season's first show starts;
// picking opens a week before the first. Each round everyone may pick once; picks not made are banked and can be
// made in a later round. Picks stay secret until the round locks. Then the round is settled in snake order (a random
// order drawn at the first lock, reversed every other round): first everyone's regular pick, then banked extra picks,
// one per person per pass, from what is still free. A pick that is no longer free falls back to the next anime on
// the person's ranked list. Each anime can be on at most two teams; a team has four anime.
const DRAFT_TEAM=4,DRAFT_MAX_OWNERS=2,WEEK=7*86400000;
// picks the group agreed to add by hand, past the two-team limit: Marvin's first list was not saved and a banked
// extra pick took his anime (The Guy She Was Interested In Wasn't a Guy At All) in round 1 of the Winter 2027 draft
const DRAFT_GRANTS={'Winter 2027':[{person:'Marvin',id:186822,round:1}]};
const berlinMidnight=(y,m,d)=>{
 const guess=Date.UTC(y,m,d);
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hour:'2-digit',hourCycle:'h23'}).format(new Date(guess)));
 return guess-hour*3600000;
};
// the season's draft calendar from its first start (seconds); null when no start is known
function draftCalendar(firstStart){
 if(!(firstStart>0))return null;
 const start=new Date(firstStart*1000-1);
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'numeric',day:'numeric',weekday:'short'}).formatToParts(start).map(x=>[x.type,x.value]));
 const back=({Tue:0,Wed:1,Thu:2,Fri:3,Sat:4,Sun:5,Mon:6})[parts.weekday];
 const lastTuesday=berlinMidnight(Number(parts.year),Number(parts.month)-1,Number(parts.day)-back);
 const locks=[3,2,1,0].map(i=>lastTuesday-i*WEEK);
 return {opens:locks[0]-WEEK,locks,firstStart:firstStart*1000};
}
async function draftFirstStart(env,season){
 const catalog=await clubCatalog(env,season);
 // only exact dates: "December 2026" (precision 2) is stored as 1 December, a year or season (1) even rougher
 let first=Infinity;for(const item of catalog.values()){const p=Number(item.premiere),q=Number(item.precision);if(p>0&&q!==1&&q!==2&&p<first)first=p;}
 return Number.isFinite(first)?first:null;
}
const draftHash=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
// state.v2: {v:2, cal, salt, entries:{person:{list:[ids], take:n|null, at}}, teams:{person:[ids]}, rounds:[{round, order, picks:[{person,id,extra}]}]}
function draftUpgrade(state){
 if(state.v===2)return state;
 // saved teams from the first-come draft become the start of the person's ranked list
 const entries={};
 for(const [person,ids] of Object.entries(state.entries||{}))if(Array.isArray(ids)&&ids.length)entries[person]={list:ids.slice(0,40),take:null,at:state.updated||null};
 return {v:2,entries,teams:{},rounds:[],updated:state.updated||null};
}
const draftOwners=(teams,id)=>Object.values(teams).filter(t=>t.includes(id)).length;
const draftAllowed=(teams,person,round)=>Math.max(0,Math.min(round,DRAFT_TEAM)-(teams[person]?.length||0));
async function draftSettle(state,season,now){
 const cal=state.cal;if(!cal)return false;
 let changed=false;
 while(state.rounds.length<cal.locks.length&&now>=cal.locks[state.rounds.length]){
  const round=state.rounds.length+1;
  state.salt||=crypto.randomUUID();
  const people=Object.keys(state.entries).filter(p=>state.entries[p].list?.length);
  const keyed=await Promise.all(people.map(async p=>[await draftHash(state.salt+':'+season+':'+p),p]));
  let order=keyed.sort((a,b)=>a[0]<b[0]?-1:1).map(x=>x[1]);
  if(round%2===0)order=order.reverse();
  const want=Object.fromEntries(order.map(p=>{const e=state.entries[p],allowed=draftAllowed(state.teams,p,round);
   return [p,Math.min(allowed,e.take==null?allowed:Math.max(0,e.take))];}));
  const picks=[];
  for(let pass=0;order.some(p=>want[p]>0);pass++)for(const p of order){
   if(!(want[p]>0))continue;
   const team=state.teams[p]||=[];
   const id=state.entries[p].list.find(x=>!team.includes(x)&&draftOwners(state.teams,x)<DRAFT_MAX_OWNERS);
   if(id==null){want[p]=0;continue;}
   team.push(id);want[p]--;picks.push({person:p,id,extra:pass>0});
  }
  for(const p of order)state.entries[p].take=null;
  state.rounds.push({round,lockedAt:cal.locks[round-1],order,picks});
  changed=true;
 }
 return changed;
}
async function draftLoad(env,season,now){
 const raw=await clubState(env,'draft',season);
 const state=draftUpgrade(raw);
 let changed=state!==raw;
 if(!state.cal){const first=await draftFirstStart(env,season).catch(()=>null);state.cal=draftCalendar(first);changed=changed||!!state.cal;}
 if(await draftSettle(state,season,now))changed=true;
 for(const g of (env.DRAFT_GRANTS??DRAFT_GRANTS)[season]||[]){
  const round=state.rounds.find(r=>r.round===g.round);
  if(!round||state.teams[g.person]?.includes(g.id))continue;
  (state.teams[g.person]||=[]).push(g.id);round.picks.push({person:g.person,id:g.id,extra:false,granted:true});changed=true;
 }
 if(changed)await awardsStore(env).put(clubKey('draft',season),JSON.stringify(state));
 return state;
}
function draftPublic(season,now,state,me=''){
 state=draftUpgrade(state);
 const cal=state.cal,settled=state.rounds.length;
 const round=cal?Math.min(settled+1,cal.locks.length):0;
 const closed=!cal||settled>=cal.locks.length||now>=cal.firstStart;
 const owners={};for(const t of Object.values(state.teams))for(const id of t)owners[id]=(owners[id]||0)+1;
 const joined=Object.keys(state.entries).filter(p=>state.entries[p].list?.length).sort((a,b)=>a.localeCompare(b,'de'));
 const mine=me&&state.entries[me]?{list:state.entries[me].list,take:state.entries[me].take,at:state.entries[me].at||null,allowed:cal?draftAllowed(state.teams,me,round):0}:null;
 return {kind:'draft',season,v:2,opens:cal?.opens??null,locks:cal?.locks||[],firstStart:cal?.firstStart??null,round,settled,
  open:!!cal&&now>=cal.opens&&!closed,locked:closed&&!!cal&&now>=cal.opens,teams:state.teams,owners,rounds:state.rounds,
  joined,teamSize:DRAFT_TEAM,maxOwners:DRAFT_MAX_OWNERS,owner:BOARD_OWNER,...(mine&&{mine}),updated:state.updated||null};
}
async function clubWrite(body,request,env,now){
 if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
 const kind=str(body.kind);
 if(!['jar','draft'].includes(kind))fail(400,'Unbekanntes Gruppenspiel.');
 const {season,start}=clubSeason(body.season);
 if(kind==='draft'&&(body.action==='grant'||body.action==='ungrant'))return draftGrant(body,request,env,now,season);
 if(now>=start)fail(409,'Diese Season hat bereits begonnen. Beiträge sind gesperrt.');
 const person=await verifiedPerson(request,env,body.person);
 const catalog=await clubCatalog(env,season);
 if(kind==='draft')return draftWrite(body,env,now,season,person,catalog);
 const state=await clubState(env,kind,season);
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
 }
 state.updated=new Date(now).toISOString();
 await awardsStore(env).put(clubKey(kind,season),JSON.stringify(state));
 let earned=0;
 const eligible=kind==='jar';
 const activeSeason=earnSeason(now),receiptKey='earnclub:'+kind+':'+season+':'+person;
 if(eligible&&activeSeason&&!(await awardsStore(env).get(receiptKey))){
  const walletKey='market:'+activeSeason+':'+person;
  const account=await openAccount(env,walletKey,await awardsStore(env).get(walletKey),person);
  await awardsStore(env).put(walletKey,JSON.stringify(creditWallet(account,{day:berlinDay(now),kind:'club_'+kind,season,amount:EARN_CLUB})));
  await awardsStore(env).put(receiptKey,berlinDay(now));
  earned=EARN_CLUB;
 }
 return {...clubPublic(kind,season,now,state),ok:true,...(earned&&{earned})};
}

// "Pick nachtragen": the owner adds a pick by hand to a settled round (a lost list, an agreed exception). It counts as
// one of the person's four and may go past the two-team limit; shown as "(nachgetragen)"
async function draftGrant(body,request,env,now,season){
 if(await verifiedPerson(request,env,body.person)!==BOARD_OWNER)fail(403,'Picks trägt nur '+BOARD_OWNER+' nach.');
 const to=str(body.to),id=Number(body.id),round=Number(body.round);
 if(!AWARD_NAME.test(to))fail(400,'Ungültiger Name.');
 if(body.action==='ungrant'){
  // only a pick added by hand comes off again (a drawn one stays)
  const state=await draftLoad(env,season,now),r=state.rounds.find(x=>x.picks.some(p=>p.person===to&&p.id===id&&p.granted));
  if(!r)fail(404,'Diesen nachgetragenen Pick gibt es nicht.');
  r.picks=r.picks.filter(p=>!(p.person===to&&p.id===id&&p.granted));
  state.teams[to]=(state.teams[to]||[]).filter(x=>x!==id);
  state.updated=new Date(now).toISOString();
  await awardsStore(env).put(clubKey('draft',season),JSON.stringify(state));
  return draftPublic(season,now,state,BOARD_OWNER);
 }
 if(!Number.isSafeInteger(id)||!(await clubCatalog(env,season)).has(id))fail(400,'Diesen Anime gibt es in dieser Season nicht.');
 const state=await draftLoad(env,season,now),r=state.rounds.find(x=>x.round===round);
 if(!r)fail(409,'Diese Runde ist noch nicht ausgelost.');
 const team=state.teams[to]||[];
 if(team.includes(id))fail(409,to+' hat diesen Anime schon.');
 if(team.length>=DRAFT_TEAM)fail(409,to+' hat schon '+DRAFT_TEAM+' Picks.');
 (state.teams[to]||=[]).push(id);r.picks.push({person:to,id,extra:false,granted:true});
 state.updated=new Date(now).toISOString();
 await awardsStore(env).put(clubKey('draft',season),JSON.stringify(state));
 return draftPublic(season,now,state,BOARD_OWNER);
}
async function draftWrite(body,env,now,season,person,catalog){
 const state=await draftLoad(env,season,now),cal=state.cal;
 if(!cal)fail(409,'Für diese Season ist noch kein Startdatum bekannt.');
 if(now<cal.opens)fail(409,'Der Draft öffnet am '+new Date(cal.opens).toLocaleDateString('de-DE',{timeZone:'Europe/Berlin',day:'numeric',month:'long'})+'.');
 if(state.rounds.length>=cal.locks.length||now>=cal.firstStart)fail(409,'Der Draft ist abgeschlossen.');
 const list=body.list;
 if(!Array.isArray(list)||list.length>40||new Set(list).size!==list.length||list.some(id=>!Number.isSafeInteger(id)||!catalog.has(id)))
  fail(400,'Die Liste enthält Anime, die es in dieser Season nicht gibt.');
 for(const id of list){const item=catalog.get(id);if(clubSequelTitle(item?.english)||clubSequelTitle(item?.romaji))fail(400,'Fortsetzungen sind vom Anime Draft ausgeschlossen.');}
 if((await clubCheckSequels(env,season,list)).size)fail(400,'Fortsetzungen (AniList-Vorgängerbeziehung) sind vom Anime Draft ausgeschlossen.');
 const round=state.rounds.length+1,allowed=draftAllowed(state.teams,person,round);
 const take=body.take==null?null:Number(body.take);
 if(take!=null&&!(Number.isInteger(take)&&take>=0&&take<=allowed))fail(400,'Diese Woche kannst du höchstens '+allowed+' Anime picken.');
 const first=!state.entries[person]?.list?.length&&list.length>0;
 state.entries[person]={list,take,at:new Date(now).toISOString()};
 state.updated=new Date(now).toISOString();
 await awardsStore(env).put(clubKey('draft',season),JSON.stringify(state));
 // the Taler for taking part: once per season, with the first saved list
 let earned=0;
 const activeSeason=earnSeason(now),receiptKey='earnclub:draft:'+season+':'+person;
 if(first&&activeSeason&&!(await awardsStore(env).get(receiptKey))){
  const walletKey='market:'+activeSeason+':'+person;
  const account=await openAccount(env,walletKey,await awardsStore(env).get(walletKey),person);
  await awardsStore(env).put(walletKey,JSON.stringify(creditWallet(account,{day:berlinDay(now),kind:'club_draft',season,amount:EARN_CLUB})));
  await awardsStore(env).put(receiptKey,berlinDay(now));
  earned=EARN_CLUB;
 }
 return {...draftPublic(season,now,state,person),ok:true,...(earned&&{earned})};
}

// Pinnwand (the Plan, board.js): short notes the whole group reads. Each note is its own storage record that expires on its own at
// its "Gilt bis" time, so two people posting at once never overwrite each other; the note travels in the record's
// metadata, so one list read shows the whole board. Anyone verified can post; the author and Ryo (the owner) delete.
const BOARD_UNTIL=['evening','tomorrow','week','month'],BOARD_MAX_TEXT=280,BOARD_MAX_OWN=5,BOARD_MAX=40,BOARD_OWNER='Ryo';
// the end of a day in German time (23:59), `days` days after the day of `now`
function berlinDayEnd(now,days){
 const [y,m,d]=berlinDay(now).split('-').map(Number);
 const guess=Date.UTC(y,m-1,d+days,22,59);
 // German time is UTC+1 or +2: step until 23:59 Berlin
 for(const at of [guess,guess-3600000])if(berlinHour(at)===23)return at;
 return guess;
}
function boardUntil(choice,now){
 return choice==='evening'?berlinDayEnd(now,0):choice==='tomorrow'?berlinDayEnd(now,1):choice==='week'?berlinDayEnd(now,7):berlinDayEnd(now,30);
}
// Ankündigungen (the bell in the Plan's header): a short list the owner (BOARD_OWNER) curates by
// hand: title, text, an optional start and end day (Berlin), an optional link on the site and who it is for
// ("all", or "editors": only shown in browsers with Guckplan editing rights; a display filter, nothing secret).
// One record in KV ("announcements"); an item is shown from its start day until its end day.
const ANN_MAX=30,ANN_DAY=/^\d{4}-\d{2}-\d{2}$/;
async function announcements(env){return JSON.parse(await awardsStore(env).get('announcements')||'[]');}
function annVisible(item,today){return (!item.from||item.from<=today)&&(!item.until||item.until>=today);}
function annClean(raw){
 if(!raw||typeof raw!=='object')fail(400,'Ungültige Ankündigung.');
 const title=str(raw.title),text=str(raw.text),from=str(raw.from),until=str(raw.until),link=str(raw.link),audience=str(raw.audience)||'all',kind=str(raw.kind)||'news';
 if(!title||title.length>80||/[<>]/.test(title))fail(400,'Titel fehlt oder ist zu lang (höchstens 80 Zeichen).');
 if(text.length>280||/[<>]/.test(text))fail(400,'Text höchstens 280 Zeichen.');
 for(const d of [from,until])if(d&&!ANN_DAY.test(d))fail(400,'Ungültiges Datum.');
 if(from&&until&&until<from)fail(400,'Das Ende liegt vor dem Anfang.');
 // links stay on the site: a page of it (season-club.html, boerse.html#…) or the site's own address
 if(link&&!(/^[a-z0-9-]+\.html(?:[?#][^\s<>"]*)?$/i.test(link)||/^\.\/(?:\?[^\s<>"]*)?$/.test(link)))fail(400,'Links nur auf Seiten des Plans (z. B. season-club.html).');
 if(!['all','editors'].includes(audience))fail(400,'Unbekannte Zielgruppe.');
 if(!['news','feature'].includes(kind))fail(400,'Unbekannte Art.');
 return {kind,title,...(text&&{text}),...(from&&{from}),...(until&&{until}),...(link&&{link}),audience};
}
async function announcementsPost(body,request,env,now){
 const person=await verifiedPerson(request,env,body.person);
 if(person!==BOARD_OWNER)fail(403,'Ankündigungen schreibt nur '+BOARD_OWNER+'.');
 let list=await announcements(env);
 if(body.action==='delete')list=list.filter(a=>a.id!==str(body.id));
 else{
  const item=annClean(body.item),id=str(body.id);
  if(id){const at=list.findIndex(a=>a.id===id);if(at<0)fail(404,'Diese Ankündigung gibt es nicht mehr.');list[at]={...list[at],...item,id,edited:new Date(now).toISOString()};}
  else{if(list.length>=ANN_MAX)fail(429,'Höchstens '+ANN_MAX+' Ankündigungen; lösch alte zuerst.');list.unshift({...item,id:crypto.randomUUID().slice(0,10),at:new Date(now).toISOString()});}
 }
 // what has ended more than 30 days ago goes
 const old=berlinDay(now-30*86400000);list=list.filter(a=>!a.until||a.until>=old);
 await awardsStore(env).put('announcements',JSON.stringify(list));
 return {ok:true,items:list};
}
async function boardNotes(env,now){
 const store=awardsStore(env),notes=[];
 let cursor;
 do{
  const page=await store.list({prefix:'board:',...(cursor&&{cursor})});
  for(const k of page.keys||[]){
   const n=k.metadata;
   if(n&&typeof n.text==='string'&&Date.parse(n.until)>now)notes.push({id:k.name.slice(6),...n});
  }
  cursor=page.list_complete?null:page.cursor;
 }while(cursor);
 return notes.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,BOARD_MAX);
}
async function boardPost(body,request,env,now){
 const person=await verifiedPerson(request,env,body.person);
 const text=typeof body.text==='string'?body.text.replace(/\r\n?/g,'\n').replace(/\n{3,}/g,'\n\n').trim():'';
 if(!text)fail(400,'Die Notiz ist leer.');
 if([...text].length>BOARD_MAX_TEXT)fail(400,'Höchstens '+BOARD_MAX_TEXT+' Zeichen.');
 if(!BOARD_UNTIL.includes(body.until))fail(400,'Ungültiges „Gilt bis“.');
 const notes=await boardNotes(env,now);
 if(notes.filter(n=>n.person===person).length>=BOARD_MAX_OWN)fail(409,'Du hast schon '+BOARD_MAX_OWN+' Notizen angeheftet: lösch erst eine.');
 if(notes.length>=BOARD_MAX)fail(409,'Die Pinnwand ist voll.');
 const until=boardUntil(body.until,now),note={person,text,at:new Date(now).toISOString(),until:new Date(until).toISOString()};
 if(new TextEncoder().encode(JSON.stringify(note)).length>1000)fail(400,'Die Notiz ist zu lang (viele Emojis zählen mehrfach). Bitte kürzen.');
 const id=crypto.randomUUID();
 // the record removes itself at "Gilt bis" (storage expiry is in seconds, at least a minute ahead)
 await awardsStore(env).put('board:'+id,'1',{metadata:note,expiration:Math.max(Math.ceil(until/1000),Math.ceil(now/1000)+120)});
 return {ok:true,note:{id,...note}};
}
async function boardDelete(body,request,env){
 const person=await verifiedPerson(request,env,body.person),id=str(body.id);
 if(!/^[0-9a-f-]{36}$/.test(id))fail(400,'Ungültige Notiz.');
 const store=awardsStore(env),found=await store.getWithMetadata('board:'+id);
 if(!found?.value)return {ok:true};
 if(found.metadata?.person!==person&&person!==BOARD_OWNER)fail(403,'Nur wer sie angeheftet hat (oder '+BOARD_OWNER+') kann diese Notiz löschen.');
 await store.delete('board:'+id);
 return {ok:true};
}

// Jeopardy "Fragen von euch" (jeopardy.html#fragen): up to two secret questions per person, one record each
// ("jeoq:Name"). Everyone reads only their own and who has sent some; all of them go only to the owner's running game.
// A question opened there is used up; one nobody opened stays for the next evening.
const JEOQ_MAX=2;
async function jeopardyQuestions(env){
 const store=awardsStore(env),{keys}=await store.list({prefix:'jeoq:'});
 return (await Promise.all(keys.map(async({name})=>JSON.parse(await store.get(name)||'[]').map(x=>({...x,by:name.slice(5)}))))).flat();
}
async function jeopardyMine(url,env,request){
 const person=await verifiedPerson(request,env,url.searchParams.get('person')),counts={},mine=[];
 for(const {by,q,a,guess,funny} of await jeopardyQuestions(env)){counts[by]=(counts[by]||0)+1;if(by===person)mine.push({q,a,...(guess&&{guess}),...(funny&&{funny})});}
 return {person,mine,counts,...(person===BOARD_OWNER&&{people:await knownPeople(env)})};
}
// everyone with an account of their own, by AniList, MyAnimeList or Discord
async function knownPeople(env){
 const discord=Object.entries((await discordPeople(env)).ids).map(([id,column])=>discordPersonOf(column,id));
 return [...new Set([...(await accountPeople(env)).values(),...discord])].filter(Boolean).sort();
}
// for: the owner hands in questions someone sent him. They are added to that person's own, which he never sees or replaces.
async function jeopardySave(body,request,env){
 let person=await verifiedPerson(request,env,body.person),has=[];
 const other=str(body.for);
 if(other&&other!==person){
  await ownerLogin(request,env);
  if(!(await knownPeople(env)).includes(other))fail(400,'Unbekannte Person.');
  person=other;
  has=(await jeopardyQuestions(env)).filter(x=>x.by===person).map(({by,...x})=>x);
 }
 if(!Array.isArray(body.questions)||body.questions.length>JEOQ_MAX)fail(400,'Höchstens '+JEOQ_MAX+' Fragen.');
 const list=body.questions.map(x=>({id:crypto.randomUUID(),q:str(x?.q),a:str(x?.a),...(x?.guess===true?{guess:true}:x?.funny===true&&{funny:true})}));
 if(list.some(x=>!x.q||!x.a&&!x.funny))fail(400,'Zu jeder Frage gehört eine Antwort.');
 if(list.some(x=>x.guess&&!/^-?[\d.,]*\d$/.test(x.a)))fail(400,'Die Antwort einer Schätzfrage ist nur eine Zahl.');
 if(list.some(x=>x.q.length>300||x.a.length>200))fail(400,'Zu lang: höchstens 300 Zeichen für die Frage, 200 für die Antwort.');
 if(has.length+list.length>JEOQ_MAX)fail(409,person+' hat schon '+(has.length===1?'eine Frage':has.length+' Fragen')+' eingereicht, höchstens '+JEOQ_MAX+' gehen.');
 if(other&&!list.length)fail(400,'Keine Frage eingetragen.');
 const store=awardsStore(env);
 if(list.length)await store.put('jeoq:'+person,JSON.stringify([...has,...list]));
 else await store.delete('jeoq:'+person);
 return {ok:true,saved:list.length};
}
// The Wanderpokal: every Jeopardy the owner gave it for, oldest first; the last one holds it. The same game again
// replaces its entry, without names it is taken back (one record, "jeopardy-cups").
const jeopardyCups=async env=>JSON.parse(await awardsStore(env).get('jeopardy-cups')||'[]');
async function jeopardyCup(body,env,now){
 const id=str(body.id),names=Array.isArray(body.names)?body.names.map(str):[],points=Math.round(Number(body.points))||0;
 if(!/^[\w-]{1,60}$/.test(id)||names.length>12||names.some(n=>!n||n.length>60))fail(400,'Ungültige Anfrage.');
 const list=await jeopardyCups(env),old=list.find(x=>x.id===id),rest=list.filter(x=>x.id!==id);
 const cups=names.length?[...rest,{id,at:old?.at||new Date(now).toISOString(),names,points,title:str(body.title).slice(0,120)}].sort((a,b)=>a.at.localeCompare(b.at)).slice(-100):rest;
 await awardsStore(env).put('jeopardy-cups',JSON.stringify(cups));
 return {ok:true,cups};
}
async function jeopardyDone(body,env){
 const store=awardsStore(env),id=str(body.id),found=(await jeopardyQuestions(env)).find(x=>x.id===id);
 if(!found)return {ok:true};
 const left=JSON.parse(await store.get('jeoq:'+found.by)).filter(x=>x.id!==id);
 if(left.length)await store.put('jeoq:'+found.by,JSON.stringify(left));
 else await store.delete('jeoq:'+found.by);
 return {ok:true};
}

// Strichliste (strichliste.html and the bot's /strich): the group counts any nonsense together. One record:
// [{name, off, strokes: [{id, by, day, u}]}]; by = person or Discord name, u = the Discord ID of someone without a
// linked person (never sent out). Everyone adds entries and strokes; off = taken off by BOARD_OWNER, only he brings it back.
// Refusals are 409: the bot reads a 403 as "wrong key".
// shortcut: all in one record (2 MB, about 20,000 strokes); split it by year when it gets near that
const TALLY_MAX=200;
const tallyName=raw=>{
 const name=str(raw).replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
 if(!name||name.length>80||/https?:|www\.|discord\.gg|\]\(|@(everyone|here)/i.test(name))fail(400,'Höchstens 80 Zeichen, ohne Links und ohne @everyone/@here.');
 return name;
};
const tallyLoad=async env=>JSON.parse(await awardsStore(env).get('strichliste')||'[]');
const tallyPublic=items=>({items:items.filter(x=>!x.off).map(x=>({name:x.name,strokes:x.strokes.map(({id,by,day})=>({id,by,day}))})),owner:BOARD_OWNER});
// who: {person, user, name, admin}; person is confirmed by a login, or by the bot's signed Discord ID
async function tallyDo(op,body,who,env,now){
 const items=await tallyLoad(env),find=name=>items.find(x=>x.name.toLowerCase()===name.toLowerCase());
 const owner=who.person===BOARD_OWNER;
 let done;
 if(op==='add'){
  const name=tallyName(body.was),id=str(body.id)||crypto.randomUUID();
  if(!/^[\w-]{1,40}$/.test(id))fail(400,'Ungültiger Strich.');
  let item=find(name);
  if(item?.off&&!owner)fail(409,'Das hat '+BOARD_OWNER+' von der Strichliste genommen.');
  if(!item){
   if(items.filter(x=>!x.off).length>=TALLY_MAX)fail(409,'Mehr als '+TALLY_MAX+' verschiedene Sachen passen nicht auf die Liste.');
   items.push(item={name,strokes:[]});
  }
  delete item.off;
  if(!item.strokes.some(s=>s.id===id))item.strokes.push({id,by:who.person||who.name,day:berlinDay(now),...(!who.person&&{u:who.user})});
  done={name:item.name,id};
 }else if(op==='undo'){
  const id=str(body.id),item=items.find(x=>x.strokes.some(s=>s.id===id));
  if(!item)fail(409,'Dieser Strich ist schon weg.');
  const s=item.strokes.find(x=>x.id===id);
  if(!owner&&!who.admin&&!(s.u?s.u===who.user:who.person&&s.by===who.person))fail(409,'Zurücknehmen kann ihn nur, wer ihn gemacht hat, oder ein Admin.');
  item.strokes=item.strokes.filter(x=>x!==s);
  // an entry without strokes leaves the list, which is also how a typo goes away
  if(!item.strokes.length&&!item.off)items.splice(items.indexOf(item),1);
  done={name:item.name};
 }else if(op==='remove'){
  if(!owner)fail(409,'Einen ganzen Eintrag löschen kann nur '+BOARD_OWNER+'.');
  const item=find(str(body.was));
  if(!item||item.off)fail(409,'Das steht nicht auf der Liste.');
  item.off=true;
  done={name:item.name};
 }else fail(400,'Ungültige Anfrage.');
 await awardsStore(env).put('strichliste',JSON.stringify(items));
 return {ok:true,...done,...tallyPublic(items)};
}
// what the bot counted by itself before the list moved here (8.24 to 8.26); sent again, nothing counts twice
async function tallyImport(list,env){
 if(!Array.isArray(list)||list.length>1000)fail(400,'Ungültige Strichliste.');
 const items=await tallyLoad(env),{ids}=await discordPeople(env),known=new Set(items.flatMap(x=>x.strokes.map(s=>s.id)));
 for(const raw of list){
  const name=tallyName(raw?.name),strokes=Array.isArray(raw.strokes)?raw.strokes:[];
  let item=items.find(x=>x.name.toLowerCase()===name.toLowerCase());
  if(!item)items.push(item={name,...(raw.off===true&&{off:true}),strokes:[]});
  for(const s of strokes){
   const id=str(s?.id),user=str(s?.by),day=str(s?.day);
   if(!/^\d{5,25}$/.test(id)||!/^\d{5,25}$/.test(user)||!ANN_DAY.test(day))fail(400,'Ungültiger Strich.');
   if(known.has(id))continue;
   known.add(id);
   const person=tallyPerson(ids,user);
   item.strokes.push({id,by:person||'Discord',day,...(!person&&{u:user})});
  }
 }
 await awardsStore(env).put('strichliste',JSON.stringify(items));
 return {ok:true,...tallyPublic(items)};
}
const tallyPerson=(ids,user)=>user===DISCORD_RYO?'Ryo':discordPersonOf(ids[user],user);
// from schedule-delays, for the bot: {op, was, id, list, by: {user, name, admin}}
async function tallyBot(request,text,env,now){
 await linkSigned(request,text,env,'Nicht vom Bot.');
 let body;try{body=JSON.parse(text);}catch{fail(400,'Ungültige Eingabe.');}
 if(!body||typeof body!=='object')fail(400,'Ungültige Eingabe.');
 if(body.op==='list')return tallyPublic(await tallyLoad(env));
 if(body.op==='import')return tallyImport(body.list,env);
 const user=str(body.by?.user);
 if(!/^\d{5,25}$/.test(user))fail(400,'Ungültige Eingabe.');
 const person=tallyPerson((await discordPeople(env)).ids,user);
 return tallyDo(body.op,body,{person,user,name:str(body.by.name).replace(/[<>]/g,'').slice(0,40)||'Discord',admin:body.by.admin===true},env,now);
}

// Profile (profil.html): what a person picks for their own card: a title (one of the site's list, by id), one line
// about themselves, a favourite of the season (a show title) and a colour from the palette. One storage record per
// person ("profile:Name"), the choice in its metadata, so one list read gives all cards and two people saving at
// once never overwrite each other. Only the person saves their own; Ryo (BOARD_OWNER) can clear someone's line.
const PROFILE_COLOURS=['#e8853a','#5aa9e6','#7cc58a','#c98ad8','#e6c25a','#e07a7a','#5ac2b8','#a99be6','#d99a6c','#8fb3d9'];
async function profiles(env){
 const store=awardsStore(env),out={};let cursor;
 do{
  const page=await store.list({prefix:'profile:',...(cursor&&{cursor})});
  for(const k of page.keys||[])if(k.metadata&&typeof k.metadata==='object')out[k.name.slice(8)]=k.metadata;
  cursor=page.list_complete?null:page.cursor;
 }while(cursor);
 return out;
}
function profileClean(raw){
 const title=str(raw?.title),line=typeof raw?.line==='string'?raw.line.replace(/\s+/g,' ').trim():'',fav=str(raw?.fav),colour=str(raw?.colour).toLowerCase();
 if(title&&!/^[a-z0-9-]{1,24}$/.test(title))fail(400,'Unbekannter Titel.');
 if([...line].length>120)fail(400,'Höchstens 120 Zeichen.');
 if(fav.length>160)fail(400,'Ungültiger Favorit.');
 if(colour&&!PROFILE_COLOURS.includes(colour))fail(400,'Unbekannte Farbe.');
 const types=cleanTypes(raw?.types);
 return {...(title&&{title}),...(line&&{line}),...(fav&&{fav}),...(colour&&{colour}),...(types.length&&{types})};
}
async function profilePost(body,request,env,now){
 const person=await verifiedPerson(request,env,body.person),store=awardsStore(env);
 if(body.action==='clear-line'){
  const target=str(body.target);
  if(person!==BOARD_OWNER&&target!==person)fail(403,'Nur '+BOARD_OWNER+' kann den Satz von anderen entfernen.');
  if(!AWARD_NAME.test(target))fail(400,'Ungültiger Name.');
  const found=await store.getWithMetadata('profile:'+target);
  if(!found?.metadata)return {ok:true};
  const {line,...rest}=found.metadata;
  await store.put('profile:'+target,'1',{metadata:{...rest,at:new Date(now).toISOString()}});
  return {ok:true,profile:rest};
 }
 const profile={...profileClean(body.profile),at:new Date(now).toISOString()};
 if(new TextEncoder().encode(JSON.stringify(profile)).length>1000)fail(400,'Zu lang (viele Emojis zählen mehrfach). Bitte kürzen.');
 await store.put('profile:'+person,'1',{metadata:profile});
 return {ok:true,profile};
}

// Tarotkarten (profil.html, tarot.html): Ryo (BOARD_OWNER) can give anyone a card of his choice with its own picture.
// One storage record per person ("tarot:Name"): the picture is the value, card, credit and link travel in its metadata.
// The list needs the group code; the pictures are public (an <img> sends no header), cached by their version.
const TAROT_CARDS=['fool','magician','priestess','empress','emperor','hierophant','lovers','chariot','strength','hermit','wheel','justice','hanged','death','temperance','devil','tower','star','moon','sun','judgement','world'];
const TAROT_TYPES={'image/jpeg':1,'image/png':1,'image/webp':1},TAROT_MAX_BYTES=1500000;
async function tarotImage(name,env){
 const target=str(name);
 if(!AWARD_NAME.test(target))return new Response('Ungültiger Name.',{status:400});
 const found=await awardsStore(env).getWithMetadata('tarot:'+target,{type:'arrayBuffer'});
 if(!found?.value)return new Response('Keine Karte.',{status:404});
 return new Response(found.value,{status:200,headers:{'Content-Type':found.metadata?.type||'image/jpeg','Cache-Control':'public, max-age=604800','X-Content-Type-Options':'nosniff'}});
}
async function tarotList(env){
 const store=awardsStore(env),out={};let cursor;
 do{
  const page=await store.list({prefix:'tarot:',...(cursor&&{cursor})});
  for(const k of page.keys||[])if(k.metadata&&typeof k.metadata==='object')out[k.name.slice(6)]=k.metadata;
  cursor=page.list_complete?null:page.cursor;
 }while(cursor);
 return out;
}
async function tarotPost(body,request,env,now){
 const person=await verifiedPerson(request,env,body.person);
 if(person!==BOARD_OWNER)fail(403,'Tarotkarten vergibt nur '+BOARD_OWNER+'.');
 const target=str(body.target);
 if(!AWARD_NAME.test(target))fail(400,'Ungültiger Name.');
 const store=awardsStore(env);
 if(body.action==='remove'){await store.delete('tarot:'+target);return {ok:true};}
 const card=str(body.card),credit=str(body.credit),link=str(body.link);
 if(!TAROT_CARDS.includes(card))fail(400,'Unbekannte Karte.');
 if(credit.length>120||/[<>]/.test(credit))fail(400,'Quellenangabe höchstens 120 Zeichen.');
 if(link&&(!/^https:\/\/[^\s<>"]+$/.test(link)||link.length>300))fail(400,'Der Link muss mit https:// beginnen.');
 const m=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.image||''));
 const found=await store.getWithMetadata('tarot:'+target,{type:'arrayBuffer'});
 let bytes,type;
 if(m){
  type=m[1];if(!TAROT_TYPES[type])fail(400,'Nur JPEG, PNG oder WebP.');
  const bin=atob(m[2]);if(bin.length>TAROT_MAX_BYTES)fail(413,'Das Bild ist zu groß (höchstens 1,5 MB).');
  bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));
 }else{
  if(!found?.value)fail(400,'Bitte ein Bild wählen.');
  bytes=found.value;type=found.metadata?.type||'image/jpeg';
 }
 const meta={card,type,at:new Date(now).toISOString(),...(credit&&{credit}),...(link&&{link})};
 await store.put('tarot:'+target,bytes,{metadata:meta});
 return {ok:true,card:meta};
}

// Taler-Shop (shop.html): its own balance, apart from the Börse: everything earned by taking part, over all seasons
// (each season wallet's "earned"), plus the Tresor of closed seasons, minus what was bought. "shop:Name" = { owned: [ids], spent, vaultSpent, wish: { frame, name, bg,
// sticker, title }, gifts: [{ item, from, text, at }], sound }; what is worn travels in its metadata, so one list read gives
// every card. Ryo (BOARD_OWNER) can remove a custom title that does not fit, and a rented day or an epitaph (the Taler go
// back). "buzzsound:Name" = the WAV of an own buzzer sound, "bocchi" = [{ day, person, text }], "epitaphs" = { "Season|Title":
// { person, text } }. "letters" = the last LETTERS_KEPT letters [{ id, kind, to, by, why, at, status, judge }], status: sent, accepted, appeal, lifted, upheld.
// { earned, vault }: vault is the Tresor money of closed seasons (without Sammlerstücke, they are kept as shares). The
// earned Taler went through the same wallet and already count as earned, so they come off the vault. Spending changes
// nothing in the Börse accounts, so the Gesamtwertung stays.
async function shopEarned(env,person){
 const store=awardsStore(env),keys=[];let cursor;
 do{
  const page=await store.list({prefix:'market:',...(cursor&&{cursor})});
  for(const k of page.keys||[])if(k.name.endsWith(':'+person))keys.push(k.name);
  cursor=page.list_complete?null:page.cursor;
 }while(cursor);
 let earned=0,vault=0;
 for(const key of keys){
  const a=JSON.parse(await store.get(key)||'null');if(!a)continue;
  const own=Number(earnedOf(a))||0;earned+=own;
  if(a.closed)vault+=Math.max(0,(a.cash??0)-(a.closed.carried||0)-own);
 }
 return {earned:cents(earned),vault:cents(vault)};
}
async function shopState(env,person){
 const saved=JSON.parse(await awardsStore(env).get('shop:'+person)||'null')||{};
 const owned=Array.isArray(saved.owned)?saved.owned.filter(id=>itemOf(id)):[];
 return {owned,spent:Number(saved.spent)||0,vaultSpent:Number(saved.vaultSpent)||0,wish:saved.wish||{},gifts:saved.gifts||[],sound:saved.sound||''};
}
// what can still be spent: vaultSpent went to Tresor items; other purchases use the earned Taler first, then the Tresor
const shopLeft=({earned,vault},{spent,vaultSpent})=>({balance:cents(earned+vault-spent-vaultSpent),
 vaultLeft:cents(Math.max(0,vault-vaultSpent-Math.max(0,spent-earned)))});
async function shopView(env,person){
 const [income,state,rented]=await Promise.all([shopEarned(env,person),shopState(env,person),shopRented(env)]);
 return {person,...income,spent:cents(state.spent+state.vaultSpent),...shopLeft(income,state),owned:state.owned,wearing:wearing(state.owned,state.wish),
  sound:state.sound,rented};
}
// everyone who can sign in, so who a gift can go to
async function shopPeople(env){
 return [...new Set([...(await accountPeople(env)).values(),...await pinPeople(env)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'de'));
}
// the rented days of the bot's status from today on
async function shopRented(env){
 const today=berlinDay(Number(env.TEST_NOW)||Date.now());
 return JSON.parse(await awardsStore(env).get('bocchi')||'[]').filter(r=>r.day>=today);
}
const shopEpitaphs=async env=>JSON.parse(await awardsStore(env).get('epitaphs')||'{}');
const LETTERS_KEPT=60;
const shopLetters=async env=>JSON.parse(await awardsStore(env).get('letters')||'[]');
// an objection makes a letter public; before that only its two people read it (person '' = nobody signed in as themselves)
const lettersFor=(letters,person)=>letters.filter(l=>l.judge||l.status==='appeal'||(person&&(l.to===person||l.by===person)));
// the state after paying, or 409; fromVault: an item only the Tresor pays for
async function shopPaid(env,person,state,price,fromVault=false){
 const {balance,vaultLeft}=shopLeft(await shopEarned(env,person),state),left=fromVault?vaultLeft:balance;
 if(left<price)fail(409,(fromVault?'Nicht genug Geld im Tresor: ':'Nicht genug Taler: ')+Math.floor(left)+' von '+price+'.');
 return fromVault?{...state,vaultSpent:cents(state.vaultSpent+price)}:{...state,spent:cents(state.spent+price)};
}
async function shopRefund(env,person,price){
 const state=await shopState(env,person);
 await shopSave(env,person,{...state,spent:Math.max(0,cents(state.spent-price))});
}
// the own buzzer sound: the page sends a mono WAV of at most 3 seconds (shop-sound.mjs), wav null goes back to the usual one
const SOUND_MAX_BYTES=140000;
async function shopSoundPost(body,request,env){
 const person=await verifiedPerson(request,env,body.person),state=await shopState(env,person),store=awardsStore(env);
 if(!state.owned.includes('buzzer'))fail(403,'Erst den eigenen Buzzer-Ton kaufen.');
 if(body.wav===null)await store.delete('buzzsound:'+person);
 else{
  let bytes;try{bytes=Uint8Array.from(atob(str(body.wav)),c=>c.charCodeAt(0));}catch{fail(400,'Ungültiger Ton.');}
  const mark=at=>String.fromCharCode(...bytes.subarray(at,at+4));
  if(bytes.length<100||bytes.length>SOUND_MAX_BYTES||mark(0)!=='RIFF'||mark(8)!=='WAVE')fail(400,'Ungültiger Ton.');
  await store.put('buzzsound:'+person,bytes);
 }
 await shopSave(env,person,{...state,sound:body.wav===null?'':new Date(Number(env.TEST_NOW)||Date.now()).toISOString()});
 return {ok:true,...await shopView(env,person)};
}
async function shopSave(env,person,state){
 await awardsStore(env).put('shop:'+person,JSON.stringify(state),{metadata:wearing(state.owned,state.wish)});
}
async function shopPost(body,request,env){
 const person=await verifiedPerson(request,env,body.person);
 if(body.action==='clear-title'){
  const target=str(body.target);
  if(person!==BOARD_OWNER&&target!==person)fail(403,'Nur '+BOARD_OWNER+' kann den Titel von anderen entfernen.');
  if(!AWARD_NAME.test(target))fail(400,'Ungültiger Name.');
  const state=await shopState(env,target);
  await shopSave(env,target,{...state,wish:{...state.wish,title:null}});
  return {ok:true};
 }
 const state=await shopState(env,person);
 if(body.action==='buy'){
  const item=itemOf(str(body.item));
  if(!item)fail(400,'Das gibt es im Shop nicht.');
  if(state.owned.includes(item.id))fail(409,'Schon gekauft.');
  const next={...await shopPaid(env,person,state,item.price,item.vault),owned:[...state.owned,item.id],
   wish:{...state.wish,...(SLOTS.includes(item.kind)&&{[item.kind]:item.id})}};
  await shopSave(env,person,next);
  return {ok:true,...await shopView(env,person)};
 }
 if(body.action==='wear'){
  const wish={...state.wish};
  for(const kind of SLOTS)if(kind in body){
   const id=body[kind]===null?null:str(body[kind]);
   if(id!==null&&(itemOf(id)?.kind!==kind||!state.owned.includes(id)))fail(403,'Das hast du nicht gekauft.');
   wish[kind]=id;
  }
  if('title' in body){
   if(!state.owned.includes('title'))fail(403,'Erst den eigenen Titel kaufen.');
   if(body.title===null||body.title==='')wish.title=null;
   else{const t=cleanTitle(body.title);if(!t)fail(400,'Titel: höchstens 24 Zeichen, eine Zeile.');wish.title=t;}
  }
  await shopSave(env,person,{...state,wish});
  return {ok:true,...await shopView(env,person)};
 }
 const now=Number(env.TEST_NOW)||Date.now(),store=awardsStore(env);
 // a gift: the giver pays, the other person owns it and puts it on themselves
 if(body.action==='gift'){
  const item=itemOf(str(body.item)),to=str(body.to),text=str(body.text)?cleanLine(body.text,GIFT_MESSAGE_MAX):'';
  if(!item)fail(400,'Das gibt es im Shop nicht.');
  if(text===null)fail(400,'Nachricht: höchstens '+GIFT_MESSAGE_MAX+' Zeichen, ohne < und >.');
  if(to===person)fail(400,'Für dich selbst geht das über „Kaufen“.');
  if(!(await shopPeople(env)).includes(to))fail(400,'Diese Person gibt es hier nicht.');
  const other=await shopState(env,to);
  if(other.owned.includes(item.id))fail(409,to+' hat das schon.');
  await shopSave(env,person,await shopPaid(env,person,state,item.price,item.vault));
  await shopSave(env,to,{...other,owned:[...other.owned,item.id],
   gifts:[{item:item.id,from:person,text,at:new Date(now).toISOString()},...other.gifts].slice(0,20)});
  return {ok:true,...await shopView(env,person)};
 }
 // one day of the bot's status
 if(body.action==='rent'){
  const day=str(body.day),text=cleanSaying(body.text),rented=await shopRented(env);
  if(!rentDays(berlinDay(now)).includes(day))fail(400,'Bitte einen Tag von morgen bis in '+RENT.days+' Tagen wählen.');
  if(!text)fail(400,'Spruch: höchstens '+RENT.max+' Zeichen, ohne Links und @everyone.');
  if(rented.some(r=>r.day===day))fail(409,'Der Tag ist schon vergeben.');
  await shopSave(env,person,await shopPaid(env,person,state,RENT.price));
  await store.put('bocchi',JSON.stringify([...rented,{day,person,text}].sort((a,b)=>a.day.localeCompare(b.day))));
  return {ok:true,...await shopView(env,person)};
 }
 // the words on a grave: the first ones stay
 // shortcut: any season and title is taken, the helper doesn't know the graves; check the Chronicle if someone misuses it
 if(body.action==='epitaph'){
  const grave=cleanLine(body.grave,300),text=cleanLine(body.text,EPITAPH.max),all=await shopEpitaphs(env);
  if(!grave?.includes('|'))fail(400,'Welches Grab?');
  if(!text)fail(400,'Grabrede: höchstens '+EPITAPH.max+' Zeichen, ohne < und >.');
  if(Object.hasOwn(all,grave))fail(409,all[grave].person+' hat hier schon gesprochen.');
  await shopSave(env,person,await shopPaid(env,person,state,EPITAPH.price));
  const epitaphs={...all,[grave]:{person,text}};
  await store.put('epitaphs',JSON.stringify(epitaphs));
  return {ok:true,epitaphs};
 }
 if(body.action==='letter'){
  const to=str(body.to),kind=str(body.kind),why=cleanLine(body.why,LETTER.max),letters=await shopLetters(env);
  if(!LETTERS.some(k=>k.id===kind))fail(400,'Diesen Vordruck gibt es nicht.');
  if(!why)fail(400,'Festgestellt wurde: höchstens '+LETTER.max+' Zeichen, ohne < und >.');
  if(to===person)fail(400,'Sich selbst schreibt das Amt nicht.');
  if(!(await shopPeople(env)).includes(to))fail(400,'Diese Person gibt es hier nicht.');
  if(letters.some(l=>l.by===person&&l.to===to&&l.status==='sent'))fail(409,to+' hat dein letztes Schreiben noch nicht geöffnet.');
  await shopSave(env,person,await shopPaid(env,person,state,LETTER.price));
  const next=[{id:crypto.randomUUID(),kind,to,by:person,why,at:new Date(now).toISOString(),status:'sent'},...letters].slice(0,LETTERS_KEPT);
  await store.put('letters',JSON.stringify(next));
  return {ok:true,...await shopView(env,person),letters:lettersFor(next,person)};
 }
 if(['letter-accept','letter-appeal','letter-judge','letter-clear'].includes(body.action)){
  let letters=await shopLetters(env);const l=letters.find(x=>x.id===str(body.id));
  if(!l)fail(404,'Dieses Schreiben gibt es nicht mehr.');
  if(body.action==='letter-clear'){
   if(person!==BOARD_OWNER)fail(403,'Das kann nur '+BOARD_OWNER+' entfernen.');
   letters=letters.filter(x=>x!==l);
  }else if(body.action==='letter-judge'){
   if(l.to===person||l.by===person)fail(403,'Wer beteiligt ist, darf nicht richten.');
   if(l.status!=='appeal')fail(409,l.judge?l.judge+' hat schon geurteilt.':'Hier gibt es keinen Einspruch.');
   Object.assign(l,{status:body.lift===true?'lifted':'upheld',judge:person,at:new Date(now).toISOString()});
  }else{
   if(l.to!==person)fail(403,'Das Schreiben ist nicht an dich.');
   if(l.status!=='sent')fail(409,'Darauf hast du schon geantwortet.');
   Object.assign(l,{status:body.action==='letter-appeal'?'appeal':'accepted',at:new Date(now).toISOString()});
  }
  await store.put('letters',JSON.stringify(letters));
  if(body.action==='letter-clear')await shopRefund(env,l.by,LETTER.price);
  return {ok:true,...await shopView(env,person),letters:lettersFor(letters,person)};
 }
 if(body.action==='rent-clear'||body.action==='epitaph-clear'){
  if(person!==BOARD_OWNER)fail(403,'Das kann nur '+BOARD_OWNER+' entfernen.');
  if(body.action==='rent-clear'){
   const rented=await shopRented(env),gone=rented.find(r=>r.day===str(body.day));
   if(!gone)fail(404,'Der Tag ist nicht vergeben.');
   await store.put('bocchi',JSON.stringify(rented.filter(r=>r!==gone)));
   await shopRefund(env,gone.person,RENT.price);
   return {ok:true,...await shopView(env,person)};
  }
  const epitaphs=await shopEpitaphs(env),grave=str(body.grave);
  if(!Object.hasOwn(epitaphs,grave))fail(404,'Hier hat noch niemand gesprochen.');
  const {person:speaker}=epitaphs[grave];delete epitaphs[grave];
  await store.put('epitaphs',JSON.stringify(epitaphs));
  await shopRefund(env,speaker,EPITAPH.price);
  return {ok:true,epitaphs};
 }
 fail(400,'Unbekannte Aktion.');
}
async function shopWorn(env){
 const store=awardsStore(env),out={};let cursor;
 do{
  const page=await store.list({prefix:'shop:',...(cursor&&{cursor})});
  for(const k of page.keys||[])if(k.metadata&&typeof k.metadata==='object')out[k.name.slice(5)]=k.metadata;
  cursor=page.list_complete?null:page.cursor;
 }while(cursor);
 return out;
}

const SOURCE_HEALTH_TTL_MS=120*60000;
let aniWorldCache=null;
const SOURCE_HEALTH_CACHE_URL='https://cache.internal/source-health/aniworld';
async function checkAniWorld(env){
 const now=Number(env.TEST_NOW)||Date.now();
 if(aniWorldCache&&typeof aniWorldCache.aniworld==='string'){
  const age=now-Date.parse(aniWorldCache.checked);
  if(age>=0&&age<SOURCE_HEALTH_TTL_MS)return aniWorldCache;
 }
 const edgeCache=typeof caches!=='undefined'&&caches?.default?caches.default:null;
 if(edgeCache){
  try{
   const hit=await edgeCache.match(SOURCE_HEALTH_CACHE_URL);
   if(hit){
    const cached=await hit.json();
    const age=now-Date.parse(cached?.checked);
    if(cached&&typeof cached.aniworld==='string'&&age>=0&&age<SOURCE_HEALTH_TTL_MS){
     aniWorldCache=cached;
     return cached;
    }
   }
  }catch{}
 }
 const probe=async()=>{
  try{
   const r=await fetch('https://aniworld.to/animes',{signal:AbortSignal.timeout(10000),headers:{'User-Agent':'Mozilla/5.0'}});
   if(r.status>=500)return 'down';
   if(!r.ok)return 'unknown';
   const text=await r.text();
   return text.includes('/anime/stream/')?'up':'unknown';
  }catch{return 'down';}
 };
 const first=await probe();
 const aniworld=first==='down'?await probe():first;
 const result={checked:new Date(now).toISOString(),aniworld};
 aniWorldCache=result;
 if(edgeCache){
  try{
   await edgeCache.put(SOURCE_HEALTH_CACHE_URL,new Response(JSON.stringify(result),{
    headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=7200'}
   }));
  }catch{}
 }
 return result;
}
const NULIGA_BASE='https://hvberlin-handball.liga.nu/cgi-bin/WebObjects/';
async function scoutPerson(request,env){
 const who=await loginPerson(request,env);
 if(!who)fail(401,'Verbundenes AniList- oder MyAnimeList-Konto erforderlich.');
 if(who!=='Rei'&&who!=='Ryo')fail(403,'Gegner-Scout ist nur für Rei und Ryo freigeschaltet.');
 return who;
}
async function scoutNuLiga(request,env,cors){
 await scoutPerson(request,env);
 const q=new URL(request.url).searchParams,kind=str(q.get('kind'));
 let target='',expectPdf=false;
 if(kind==='schedule'){
  const part=str(q.get('part')),group=str(q.get('group')),champ=str(q.get('championship'));
  if(!['vorrunde','rueckrunde'].includes(part)||!/^\d{1,10}$/.test(group)||!/^[A-Za-z0-9 ./_-]{1,80}$/.test(champ))
   fail(400,'Ungültige nuLiga-Abfrage.');
  target=`${NULIGA_BASE}nuLigaHBDE.woa/wa/groupPage?displayTyp=${part}&displayDetail=meetings&championship=${encodeURIComponent(champ).replace(/%20/g,'+')}&group=${group}`;
 }else if(kind==='report'){
  const meeting=str(q.get('meeting'));
  if(!/^\d{1,12}$/.test(meeting))fail(400,'Ungültige Spielbericht-ID.');
  target=`${NULIGA_BASE}nuLigaDokumentHBDE.woa/wa/nuDokument?dokument=meetingReportHB&meeting=${meeting}`;
  expectPdf=true;
 }else fail(400,'Unbekannte nuLiga-Abfrage.');
 let res;
 try{res=await fetch(target,{redirect:'follow',signal:AbortSignal.timeout(15000),headers:{'User-Agent':'Mozilla/5.0 (compatible; schedule-scout)'}});}
 catch{fail(503,'nuLiga antwortet gerade nicht.');}
 if(!res.ok)fail(502,'nuLiga antwortet mit Fehler '+res.status+'.');
 const body=expectPdf?await res.arrayBuffer():await res.text();
 return new Response(body,{status:200,headers:{...cors,'Cache-Control':'no-store',
  'Content-Type':expectPdf?'application/pdf':'text/html; charset=utf-8'}});
}
// A picture behind a link for a Jeopardy board (the page itself may not read other sites). Nothing is kept here.
// The sign-in was checked in the ledger; the fetch stays outside, where a slow site holds nobody up.
const IMAGE_MAX_BYTES=20e6;
async function jeopardyImage(request,cors){
 try{
  let url;try{url=new URL(new URL(request.url).searchParams.get('url'));}catch{}
  if(!/^https?:$/.test(url?.protocol)||url.username||url.password)fail(400,'Das ist kein Link zu einem Bild.');
  let res;
  try{res=await fetch(url,{signal:AbortSignal.timeout(20000),headers:{'User-Agent':'Mozilla/5.0 (compatible; board-pictures)',Accept:'image/*'}});}
  catch{fail(502,'Der Link antwortet nicht.');}
  if(!res.ok)fail(502,'Die Seite gibt das Bild nicht her (Fehler '+res.status+'). Kopier das Bild selbst und füge es ein.');
  const type=(res.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase();
  if(!/^image\/[\w.+-]+$/.test(type))fail(415,'Hinter dem Link steckt kein Bild. Rechtsklick auf das Bild, dann „Bildadresse kopieren“.');
  if(Number(res.headers.get('Content-Length'))>IMAGE_MAX_BYTES)fail(413,'Das Bild ist zu groß (höchstens 20 MB).');
  return new Response(res.body,{headers:{...cors,'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
 }catch(error){return json({error:error?.status?error.message:'Das Bild konnte nicht geladen werden.'},error?.status||500,cors);}
}
const handler = {
 async fetch(request,env){
  // a tarot picture: loaded by an <img>, which sends no Origin; public, cached by its version (?v=)
  const at=new URL(request.url);
  if(request.method==='GET'&&at.pathname.replace(/\/$/,'')==='/tarot/image')return tarotImage(at.searchParams.get('p'),env);
  // the bot's Discord list, passed on by schedule-delays (server to server, no Origin; its signature is the check)
  if(request.method==='POST'&&at.pathname.replace(/\/$/,'')==='/plan/add'){
   try{const text=await request.text();if(text.length>4000)fail(413,'Anfrage zu groß.');return json(await planAddSave(request,text,env));}
   catch(e){return json({error:e.status?e.message:'Fehler.'},e.status||500);}
  }
  if(request.method==='POST'&&at.pathname.replace(/\/$/,'')==='/discord/people'){
   try{const text=await request.text();if(text.length>20000)fail(413,'Anfrage zu groß.');return json(await discordPeopleSave(request,text,env));}
   catch(e){return json({error:e.status?e.message:'Fehler.'},e.status||500);}
  }
  if(request.method==='POST'&&at.pathname.replace(/\/$/,'')==='/strichliste/bot'){
   try{const text=await request.text();if(text.length>1e6)fail(413,'Anfrage zu groß.');return json(await tallyBot(request,text,env,Number(env.TEST_NOW)||Date.now()));}
   catch(e){return json({error:e.status?e.message:'Fehler.'},e.status||500);}
  }
  const origin=request.headers.get('Origin')||'';
  const cors=originHeaders(origin,env);
  if(!cors)return json({error:'Origin nicht zugelassen.'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  const path=new URL(request.url).pathname.replace(/\/$/,'');
  try{
   if((path==='/wordle-solver/access'&&request.method==='GET')||(path==='/wordle-solver/solve'&&request.method==='POST')){
    await ownerLogin(request,env);
    if(request.method==='GET')return json({ok:true},200,cors);
    const raw=await request.text();if(raw.length>8192)fail(413,'Anfrage zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Eingabe.');}
    return json(await solveWordle(body,env),200,cors);
   }
   if(request.method==='GET'&&path==='/health')return json({ok:true,pcRun:await pcRunLast(env),ledgerCheck:await ledgerCheckLast(env)},200,cors);
   if(request.method==='GET'&&path==='/source-health')return json(await checkAniWorld(env),200,cors);
   if(request.method==='GET'&&path==='/scout/nuliga')return await scoutNuLiga(request,env,cors);
   if(request.method==='GET'&&path==='/club'){
    await authorized(request,env);
    const url=new URL(request.url),kind=str(url.searchParams.get('kind'));
    if(!['jar','draft'].includes(kind))fail(400,'Unbekanntes Gruppenspiel.');
    const season=clubSeason(url.searchParams.get('season')).season;
    const now=Number(env.TEST_NOW)||Date.now();
    if(kind==='draft'){
     // the draft settles its locked rounds here (the first request after a Tuesday midnight); with a confirmed
     // person, their own (still secret) list comes back too
     const state=await draftLoad(env,season,now);
     let me='',meError='';const claimed=str(url.searchParams.get('person'));
     if(claimed)me=await verifiedPerson(request,env,claimed).catch(e=>{meError=e.message||'Anmeldung nicht bestätigt.';return '';});
     return json({...draftPublic(season,now,state,me),...(meError&&{meError})},200,cors);
    }
    return json(clubPublic(kind,season,now,await clubState(env,kind,season)),200,cors);
   }
   if(request.method==='POST'&&path==='/club'){
    if(Number(request.headers.get('Content-Length')||0)>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    return json(await clubWrite(body,request,env,Number(env.TEST_NOW)||Date.now()),200,cors);
   }

   if(request.method==='GET'&&path==='/notify-prefs'){
    await authorized(request,env);
    const person=await verifiedPerson(request,env,new URL(request.url).searchParams.get('person'));
    let prefs=null;try{prefs=JSON.parse(await awardsStore(env).get('notify:'+person)||'null');}catch{}
    // the bell asks this first on every visit: gifts and letters from the Taler-Shop come along
    return json({person,prefs,gifts:(await shopState(env,person)).gifts.slice(0,5),letters:lettersFor(await shopLetters(env),person).slice(0,10)},200,cors);
   }
   if(request.method==='POST'&&path==='/notify-prefs'){
    const raw=await request.text();if(raw.length>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    const person=await verifiedPerson(request,env,body.person),prefs=cleanNotifyPrefs(body.prefs);
    await awardsStore(env).put('notify:'+person,JSON.stringify(prefs));
    return json({ok:true,person,prefs},200,cors);
   }

   if(request.method==='GET'&&path==='/announcements'){
    await authorized(request,env);
    const now=Number(env.TEST_NOW)||Date.now(),today=berlinDay(now),list=await announcements(env);
    // the owner sees everything (also what starts later or has ended), everyone else what is on today
    const url=new URL(request.url),claimed=str(url.searchParams.get('person'));
    const owner=claimed===BOARD_OWNER&&await verifiedPerson(request,env,claimed).then(()=>true,()=>false);
    return json({items:owner?list:list.filter(a=>annVisible(a,today)),owner:BOARD_OWNER,today},200,cors);
   }
   if(request.method==='POST'&&path==='/announcements'){
    const raw=await request.text();if(raw.length>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await announcementsPost(body,request,env,Number(env.TEST_NOW)||Date.now()),200,cors);
   }
   if(request.method==='GET'&&path==='/board'){
    await authorized(request,env);
    const now=Number(env.TEST_NOW)||Date.now();
    return json({notes:await boardNotes(env,now),owner:BOARD_OWNER,now:new Date(now).toISOString()},200,cors);
   }
   if(request.method==='POST'&&(path==='/board'||path==='/board/delete')){
    const raw=await request.text();if(raw.length>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(path==='/board'?await boardPost(body,request,env,Number(env.TEST_NOW)||Date.now()):await boardDelete(body,request,env),200,cors);
   }

   if(request.method==='GET'&&path==='/strichliste'){
    await authorized(request,env);
    return json(tallyPublic(await tallyLoad(env)),200,cors);
   }
   if(request.method==='POST'&&path==='/strichliste'){
    const raw=await request.text();if(raw.length>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    const person=await verifiedPerson(request,env,body.person);
    return json(await tallyDo(str(body.op),{was:body.was,...(body.op==='undo'&&{id:body.id})},{person},env,Number(env.TEST_NOW)||Date.now()),200,cors);
   }

   if((path==='/jeopardy/image'||path==='/jeopardy/picture')&&request.method==='GET'){await authorized(request,env);return json({ok:true},200,cors);}
   if(path==='/jeopardy/questions/board'&&request.method==='GET'){
    await ownerLogin(request,env);
    return json({questions:await jeopardyQuestions(env)},200,cors);
   }
   if(path==='/jeopardy/questions'&&request.method==='GET'){
    await authorized(request,env);
    return json(await jeopardyMine(new URL(request.url),env,request),200,cors);
   }
   if(request.method==='POST'&&(path==='/jeopardy/questions'||path==='/jeopardy/questions/done'||path==='/jeopardy/cup')){
    const raw=await request.text();if(raw.length>8192)fail(413,'Anfrage zu groß.');
    if(path!=='/jeopardy/questions')await ownerLogin(request,env);else await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    if(path==='/jeopardy/cup')return json(await jeopardyCup(body,env,Number(env.TEST_NOW)||Date.now()),200,cors);
    return json(path==='/jeopardy/questions'?await jeopardySave(body,request,env):await jeopardyDone(body,env),200,cors);
   }

   if(request.method==='GET'&&path==='/profiles'){
    await authorized(request,env);
    const [list,shop,cups]=await Promise.all([profiles(env),shopWorn(env),jeopardyCups(env)]);
    return json({profiles:list,shop,cups,owner:BOARD_OWNER},200,cors);
   }
   if(request.method==='POST'&&path==='/profile'){
    const raw=await request.text();if(raw.length>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await profilePost(body,request,env,Number(env.TEST_NOW)||Date.now()),200,cors);
   }

   if(request.method==='GET'&&path==='/tarot'){
    await authorized(request,env);
    return json({cards:await tarotList(env),owner:BOARD_OWNER},200,cors);
   }
   if(request.method==='POST'&&path==='/tarot'){
    const raw=await request.text();if(raw.length>2100000)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await tarotPost(body,request,env,Number(env.TEST_NOW)||Date.now()),200,cors);
   }

   if(request.method==='GET'&&path==='/shop'){
    await authorized(request,env);
    const asked=new URL(request.url).searchParams,person=str(asked.get('person'));
    if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
    // the messages on gifts are for that person only; own=1 says that their own sign-in is in this request
    const own=asked.get('own')==='1'&&await verifiedPerson(request,env,person).then(()=>true,()=>false);
    return json({...await shopView(env,person),owner:BOARD_OWNER,people:await shopPeople(env).catch(()=>[]),
     letters:lettersFor(await shopLetters(env),own?person:''),
     ...(own&&{gifts:(await shopState(env,person)).gifts})},200,cors);
   }
   // the bot reads the rented days (no sign-in: they are its public status)
   if(request.method==='GET'&&path==='/shop/bocchi')return json({days:(await shopRented(env)).map(({day,text})=>({day,text}))},200,cors);
   if(request.method==='GET'&&path==='/shop/epitaphs'){
    await authorized(request,env);
    return json({epitaphs:await shopEpitaphs(env)},200,cors);
   }
   if(request.method==='GET'&&path==='/shop/sound'){
    await authorized(request,env);
    const person=str(new URL(request.url).searchParams.get('person'));
    if(!AWARD_NAME.test(person))fail(400,'Ungültiger Name.');
    const wav=await awardsStore(env).get('buzzsound:'+person,{type:'arrayBuffer'});
    if(!wav)fail(404,'Kein eigener Ton.');
    return new Response(wav,{headers:{...cors,'Content-Type':'audio/wav','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   }
   if(request.method==='POST'&&path==='/shop/sound'){
    const raw=await request.text();if(raw.length>200000)fail(413,'Der Ton ist zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await shopSoundPost(body,request,env),200,cors);
   }
   if(request.method==='POST'&&path==='/shop'){
    const raw=await request.text();if(raw.length>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await shopPost(body,request,env),200,cors);
   }

   if(request.method==='POST'&&path==='/stocks/reset'){
    const secret=env.BOERSE_RESET_KEY, supplied=request.headers.get('X-Borse-Reset-Key');
    if(!secret||supplied!==secret)fail(403,'Kein Zugriff auf den Börsen-Reset.');
    if(!env.resetWallets)fail(503,'Der Börsenspeicher ist nicht eingerichtet.');
    const season=awardSeason((await request.json())?.season);
    await env.resetWallets(season);
    return json({ok:true,season},200,cors);
   }
   if(request.method==='POST'&&path==='/discord/login'){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    return json(await discordLogin(await request.json().catch(()=>null),env),200,cors);
   }
   if(request.method==='GET'&&path==='/access'){
    await authorized(request,env);
    return json({ok:true},200,cors);
   }
   if(request.method==='GET'&&path==='/plan/drop/status'){
    return json({enabled:env.ENABLE_PLAN_DROP==='1'&&!!env.SHEET_ID&&!!(env.GOOGLE_CLIENT_SECRET||env.GOOGLE_PRIVATE_KEY)},200,cors);
   }
   if(request.method==='POST'&&(path==='/plan/drop'||path==='/plan/drop/undo')){
    await authorized(request,env);
    const raw=await request.text();if(raw.length>2048)fail(413,'Anfrage zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    return json(await savePlanDrop(body,env,request,path.endsWith('/undo')),200,cors);
   }
   if(request.method==='POST'&&path==='/planner/create-tab'){
    await authorized(request,env);
    const raw=await request.text();if(raw.length>200000)fail(413,'Anfrage zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await plannerCreateTab(body,request,env),200,cors);
   }
   if(request.method==='POST'&&path==='/vote'){
    if(Number(request.headers.get('Content-Length')||0)>2048)fail(413,'Anfrage zu groß.');
    const who=await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    ownColumn(who,str(body.person));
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
   if(request.method==='POST'&&(path==='/awards/custom'||path==='/awards/custom/remove')){
    if(Number(request.headers.get('Content-Length')||0)>2048)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await customAwardChange(body,env,request,path==='/awards/custom/remove'),200,cors);
   }
   if(request.method==='POST'&&(path==='/awards/ballot'||path==='/awards/reveal')){
    // a full ballot: standard + custom categories × 3 places; Auflösen brings a whole year's songs
    if(Number(request.headers.get('Content-Length')||0)>(path==='/awards/reveal'?262144:49152))fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(path==='/awards/ballot'?await awardsBallot(body,env,request):await awardsReveal(body,env),200,cors);
   }
   if(request.method==='POST'&&path==='/daily-progress'){
    if(Number(request.headers.get('Content-Length'))>49152)fail(413,'Spielstand zu groß.');
    const raw=await request.text();
    if(new TextEncoder().encode(raw).length>49152)fail(413,'Spielstand zu groß.');
    let body;try{body=JSON.parse(raw);}catch{fail(400,'Ungültige Anfrage.');}
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    const store=awardsStore(env);
    // Reading progress must never register a new PIN, even with a valid group code.
    if(request.headers.has('X-Person-Pin')&&!await store.get('pin:'+str(body.person)))fail(401,'Bitte zuerst anmelden.');
    const person=await verifiedPerson(request,env,body.person);
    const result=await dailyProgress(store,person,berlinDay(Number(env.TEST_NOW)||Date.now()),body);
    return json(result,result.status||200,cors);
   }
   if(request.method==='GET'&&path==='/identity'){
    await authorized(request,env);
    return json(await identityInfo(new URL(request.url),env),200,cors);
   }
   if(request.method==='POST'&&path==='/pc-run'){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    const body=await request.json().catch(()=>null);
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    return json(await pcRunReport(request,body,env),200,cors);
   }
   if(request.method==='POST'&&(path==='/identity/check'||path==='/identity/pin-reset')){
    if(Number(request.headers.get('Content-Length')||0)>1024)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    if(path==='/identity/pin-reset')return json(await pinReset(request,body,env),200,cors);
    // login:true (the delays helper's Plan-Bearbeitung): who this account is, without a claim and never by PIN
    if(body.login===true){const who=await loginPerson(request,env);if(!who)fail(401,'Bitte mit Discord, AniList oder MyAnimeList anmelden.');return json({ok:true,person:who},200,cors);}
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
   if(request.method==='GET'&&path==='/troddl/market'){
    await authorized(request,env);
    return json(await troddlMarket(env),200,cors);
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
    const who=await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    ownColumn(who,str(body.person));
    return json(await voteEarn(body,env),200,cors);
   }
   // only the daily timer reaches this: the public entry refuses /internal/ (export default below)
   if(request.method==='POST'&&path==='/internal/owner-games'){const now=Number(env.TEST_NOW)||Date.now();return json({...await creditOwnerGames(env,now),advent:await creditAdventAll(env,now),gifts:await payPlannedGifts(env,now)},200,cors);}
   const earnKind=path.match(/^\/stocks\/earn\/(quiz|cover|wordle|synopsis|duel)$/)?.[1];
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
   if(request.method==='POST'&&(path==='/stocks/trade'||path==='/stocks/order'||path==='/stocks/order/cancel'||path==='/stocks/bet'||path==='/stocks/collect'||path==='/stocks/sell-all'||path==='/stocks/gift')){
    if(Number(request.headers.get('Content-Length')||0)>4096)fail(413,'Anfrage zu groß.');
    await authorized(request,env);
    const body=await request.json();
    if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Ungültige Anfrage.');
    const now=Number(env.TEST_NOW)||Date.now();
    return json(path==='/stocks/trade'?await stocksTrade(body,env,now,request):path==='/stocks/bet'?await stocksBet(body,env,now,request):path==='/stocks/collect'?await stocksCollect(body,env,now,request):path==='/stocks/sell-all'?await stocksSellAll(body,env,now,request):path==='/stocks/gift'?await stocksGift(body,env,now,request):await stocksOrder(body,env,now,request,path==='/stocks/order/cancel'),200,cors);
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
  }catch(error){return json({error:error?.status?error.message:'Die Abstimmung konnte nicht verarbeitet werden.',...(error?.extra&&typeof error.extra==='object'?error.extra:{})},error?.status||500,cors);}
 }
};

// Keep all persistent group state in one ordered, strongly consistent SQLite Durable Object.
const ledgerPaths = new Set(['/shop','/shop/bocchi','/shop/epitaphs','/shop/sound','/profiles','/profile','/tarot','/tarot/image','/scout/nuliga',
 '/club','/vote','/vote/earn','/planner/create-tab','/awards','/awards/ballot','/awards/reveal','/awards/ceddl','/awards/ceddl/remove',
 '/awards/custom','/awards/custom/remove',
 '/troddl','/troddl/market','/troddl/pen','/troddl/review','/troddl/review/delete','/troddl/react','/reports','/reports/resolve',
 '/announcements','/notify-prefs','/board','/board/delete','/strichliste','/strichliste/bot','/advent/answers',
 '/daily-progress','/identity','/identity/check','/identity/pin-reset',
 '/jeopardy/questions','/jeopardy/questions/board','/jeopardy/questions/done','/jeopardy/cup','/jeopardy/image','/jeopardy/picture',
 '/stocks','/stocks/flow','/stocks/trade','/stocks/order','/stocks/order/cancel','/stocks/bet','/stocks/collect','/stocks/sell-all',
 '/stocks/earn/quiz','/stocks/earn/cover','/stocks/earn/wordle','/stocks/earn/synopsis','/stocks/earn/duel','/stocks/reset','/stocks/gift',
 // they read login records (pin:, login:), which live only in the ledger
 '/plan/drop','/plan/drop/undo',
 // owner-only copy of everything the ledger holds (GitHub key)
 '/ledger/export','/ledger/restore']);
// The ledger's whole storage as JSON. Binary values (tarot images) go as {b64}; if that would not fit one KV value
// (25 MB), the images are left out (they can be uploaded again)
async function ledgerSnapshot(storage,now){
 const b64=v=>{const bytes=new Uint8Array(v.buffer||v,v.byteOffset||0,v.byteLength);let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return {b64:btoa(s)};};
 const replacer=(k,v)=>v instanceof ArrayBuffer||ArrayBuffer.isView(v)?b64(v):v;
 const records=Object.fromEntries(await storage.list());
 let text=JSON.stringify({at:new Date(now).toISOString(),records},replacer);
 if(text.length>24e6){
  for(const key of Object.keys(records))if(/^(tarot|buzzsound):/.test(key))delete records[key];
  text=JSON.stringify({at:new Date(now).toISOString(),images:'weggelassen',records},replacer);
 }
 return text;
}
// The owner puts a weekly copy back (POST /ledger/restore {day}): everything the ledger holds is replaced by it.
// The state just before goes to "ledger-backup:before-restore" first, so a wrong day can be undone with that name.
async function ledgerRestore(storage,kv,day,now){
 const records=await ledgerBackupRecords(kv,day);
 await kv.put('ledger-backup:before-restore',await ledgerSnapshot(storage,now));
 await ledgerReplace(storage,records);
 return {ok:true,day,records:Object.keys(records).length};
}
async function ledgerBackupRecords(kv,day){
 if(!/^(\d{4}-\d{2}-\d{2}|before-restore)$/.test(day))fail(400,'Welcher Tag? Zum Beispiel 2026-12-20.');
 const text=await kv.get('ledger-backup:'+day);
 if(!text)fail(404,'Keine Sicherung vom '+day+'.');
 const bytes=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer;
 const {records}=JSON.parse(text,(k,v)=>v&&typeof v==='object'&&Object.keys(v).length===1&&typeof v.b64==='string'?bytes(v.b64):v);
 if(!records||typeof records!=='object')fail(400,'Die Sicherung ist unlesbar.');
 return records;
}
async function ledgerReplace(storage,records){
 await storage.transaction(async txn=>{
  const keys=[...(await txn.list()).keys()];
  for(let i=0;i<keys.length;i+=128)await txn.delete(keys.slice(i,i+128));
  for(const [key,value] of Object.entries(records))await txn.put(key,value);
 });
}
// V64, a restore rehearsal: the first Monday of a month, the newest weekly copy goes into a second, empty ledger
// ("restore-test"), is read back and compared, and the test ledger is emptied again. The result (one KV write a
// month) shows in /health and Wartung. Runs inside the test ledger, so the real one is never touched
async function ledgerRestoreCheck(storage,kv,now){
 const day=(await kv.list({prefix:'ledger-backup:'})).keys.map(k=>k.name.slice(14)).filter(d=>/^\d{4}-/.test(d)).sort().pop();
 const result={at:new Date(now).toISOString(),day:day||null,ok:false,records:0,differ:[]};
 try{
  if(!day)throw new Error('keine Sicherung');
  const records=await ledgerBackupRecords(kv,day);
  await ledgerReplace(storage,records);
  const back=JSON.parse(await ledgerSnapshot(storage,now)).records;
  const want=JSON.parse(await kv.get('ledger-backup:'+day)).records;
  for(const key of new Set([...Object.keys(want),...Object.keys(back)]))if(JSON.stringify(want[key])!==JSON.stringify(back[key]))result.differ.push(key);
  result.records=Object.keys(want).length;
  result.differ=result.differ.slice(0,5);
  result.ok=!result.differ.length;
 }catch(error){result.error=String(error?.message||error).slice(0,200);}
 await ledgerReplace(storage,{}).catch(()=>{});
 return result;
}
// Sundays (with the daily timer): a copy into KV "ledger-backup:<day>", the newest LEDGER_BACKUPS kept.
// One write, one list and at most one delete a week
const LEDGER_BACKUPS=4;
async function ledgerBackup(storage,kv,now){
 const day=berlinDay(now);
 if(new Date(day+'T12:00:00Z').getUTCDay()!==0)return null;
 await kv.put('ledger-backup:'+day,await ledgerSnapshot(storage,now));
 const {keys}=await kv.list({prefix:'ledger-backup:'});
 const old=keys.map(k=>k.name).sort().slice(0,-LEDGER_BACKUPS);
 for(const name of old)await kv.delete(name);
 return day;
}
const ledgerRecord = key => key.startsWith('daily-progress:')||key==='announcements'||key==='jeopardy-cups'||key==='gifts'||key==='gifts-paid'||key==='bocchi'||key==='epitaphs'||key==='strichliste'||/^(stock|market|market-legacy|market-migration|flow|earnvote|earnquiz|earntroddl|earnclub|quiz-last|game-last|meta|ballot|ceddl|custom|club|troddl|report|advent|board|notify|pin|login|profile|shop|buzzsound|tarot|jeoq):/.test(key);

// Move the existing stock portfolio to its own ledger namespace exactly once. Keep an unmodified backup
// of each old mixed record, so the migration can be checked without discarding history.
async function migrateMarketWallets(storage){
 const marker='market-migration:v1';
 if(await storage.get(marker))return;
 await storage.transaction(async txn=>{
  if(await txn.get(marker))return;
  for(const [key,raw] of await txn.list({prefix:'stock:'})){
   const suffix=key.slice('stock:'.length),marketKey='market:'+suffix;
   const value=typeof raw==='object'&&raw?.__kv===1?raw.value:raw;
   const old=JSON.parse(value);
   if(!old?.person)throw new Error('Ungültiges früheres Börsenkonto: '+suffix);
   if(await txn.get(marketKey)!==undefined)throw new Error('Börsenkonto bereits vorhanden: '+suffix);
   const {bets,...market}=old;
   market.payouts=(market.payouts||[]).filter(p=>p.kind!=='bet'&&p.kind!=='bet_refund');
   // The available cash, stock holdings, pending sale proceeds, orders and reward history move together.
   // Nothing can be spent twice: the former shared record no longer holds the transferred assets.
   await txn.put('market-legacy:'+suffix,raw);
   await txn.put(marketKey,JSON.stringify(market));
   await txn.put(key,JSON.stringify({person:old.person,cash:0,pending:[],holdings:{},trades:[],carriedFrom:null,
    ...(bets&&{bets})}));
  }
  await txn.put(marker,'1');
 });
}

// v1 left season bets in the old "stock:" records: their stakes were already paid from the moved cash, but nothing
// settled or showed them any more, and new bets opened a second 1000-Taler wallet. Put them back into the market
// account once. A record without a v1 backup was opened after v1 from the 1000 start money, so only its
// difference counts; a bet the market cash can't cover is refunded (void) instead.
async function mergeBetsIntoMarket(storage){
 const marker='market-migration:bets-v2';
 if(await storage.get(marker))return;
 await storage.transaction(async txn=>{
  if(await txn.get(marker))return;
  const read=raw=>JSON.parse((typeof raw==='object'&&raw?.__kv===1?raw.value:raw)||'null');
  for(const [key,raw] of await txn.list({prefix:'stock:'})){
   const suffix=key.slice('stock:'.length),old=read(raw);
   if(!old?.person)continue;
   const phantom=await txn.get('market-legacy:'+suffix)===undefined;
   const market=read(await txn.get('market:'+suffix))||newAccount(old.person);
   let cash=cents((market.cash??STOCK_CASH)+(old.cash??STOCK_CASH)-(phantom?STOCK_CASH:0));
   const bets=[...(old.bets||[])];
   for(let i=bets.length-1;i>=0&&cash<0;i--)if(bets[i].status==='open'){
    cash=cents(cash+bets[i].stake);bets[i]={...bets[i],status:'void',payout:bets[i].stake,settledDay:'2026-12-21'};
   }
   const payouts=[...(market.payouts||[]),...(old.payouts||[]).filter(p=>TRADE_PAYOUTS.has(p.kind))].sort((x,y)=>String(x.day).localeCompare(String(y.day))).slice(-60);
   await txn.put('market-legacy:'+suffix+':bets',raw);
   await txn.put('market:'+suffix,JSON.stringify({...market,cash,payouts,bets:[...(market.bets||[]),...bets].slice(-60)}));
   await txn.delete([key]);
  }
  await txn.put(marker,'1');
 });
}

// v1 also dropped won and refunded bets from each account's history (cash was unaffected). Put them back once
// from the untouched v1 backups.
async function restoreBetHistory(storage){
 const marker='market-migration:bet-history-v3';
 if(await storage.get(marker))return;
 await storage.transaction(async txn=>{
  if(await txn.get(marker))return;
  const read=raw=>JSON.parse((typeof raw==='object'&&raw?.__kv===1?raw.value:raw)||'null');
  const same=(x,y)=>x.kind===y.kind&&x.day===y.day&&x.amount===y.amount&&x.title===y.title;
  for(const [key,raw] of await txn.list({prefix:'market-legacy:'})){
   const suffix=key.slice('market-legacy:'.length);
   if(suffix.split(':').length!==2)continue;
   const lost=(read(raw)?.payouts||[]).filter(p=>p.kind==='bet'||p.kind==='bet_refund');
   const market=lost.length&&read(await txn.get('market:'+suffix));
   if(!market)continue;
   const add=lost.filter(p=>!(market.payouts||[]).some(q=>same(p,q)));
   if(!add.length)continue;
   const payouts=[...(market.payouts||[]),...add].sort((x,y)=>String(x.day).localeCompare(String(y.day))).slice(-60);
   await txn.put('market:'+suffix,JSON.stringify({...market,payouts}));
  }
  await txn.put(marker,'1');
 });
}

// One-time make-good for the daily-game outage on 18 and 19 December 2026.
// Snapshot of the group's fall-2026 Guckplan roster (including its two hidden columns).
const DAILY_REPAIR_DAYS=['2026-12-18','2026-12-19'];
const DAILY_REPAIR_PEOPLE=['Ryo','Marvin','Marius','Belly','Maria','Rei','Terra','Blue','Quecks','Ceddl','Matthias','Sophie'];
const DAILY_REPAIR_CAP=160;
const DAILY_GAME_KINDS=new Set(['quiz','cover','wordle','synopsis','duel']);
async function makeGoodDailyGames(storage,now){
 const marker='market-migration:daily-repair-2026-12-18-19';
 if(berlinDay(now)<DAILY_REPAIR_DAYS[1]||await storage.get(marker))return;
 const season=earnSeason(now);
 if(!season)throw new Error('Keine aktive Börsen-Season für die Gutschrift.');
 await storage.transaction(async txn=>{
  if(await txn.get(marker))return;
  const paid=new Map();
  for(const [,raw] of await txn.list({prefix:'market:'})){
   const value=typeof raw==='object'&&raw?.__kv===1?raw.value:raw;
   const account=JSON.parse(value);
   for(const p of account?.payouts||[])if(DAILY_REPAIR_DAYS.includes(p.day)&&DAILY_GAME_KINDS.has(p.kind)){
    const key=account.person+':'+p.day;
    paid.set(key,(paid.get(key)||0)+Math.max(0,Number(p.amount)||0));
   }
  }
  for(const person of DAILY_REPAIR_PEOPLE){
   const key='market:'+season+':'+person,raw=await txn.get(key);
   const value=typeof raw==='object'&&raw?.__kv===1?raw.value:raw;
   let account=JSON.parse(value||'null')||newAccount(person);
   for(const day of DAILY_REPAIR_DAYS){
    const amount=cents(Math.max(0,DAILY_REPAIR_CAP-(paid.get(person+':'+day)||0)));
    if(amount)account=creditWallet(account,{day,kind:'game_compensation',amount});
   }
   await txn.put(key,JSON.stringify(account));
   // Today's make-good replaces ordinary game claims for this date. Never replace a newer claim.
   const last=DAILY_REPAIR_DAYS[1];
   for(const claim of ['quiz-last:'+person,...['cover','duel','synopsis','wordle-normal','wordle-hard','wordle-extreme'].map(game=>'game-last:'+game+':'+person)]){
    const prev=await txn.get(claim);
    if(!prev||prev<last)await txn.put(claim,last);
   }
  }
  await txn.put(marker,'1');
 });
}

// Move cash and its corresponding reward history together, never debit more than the source can cover.
// Preserve all holdings, pending sale proceeds, and any reward cash already spent in the other season.
async function movePayouts(txn,from,to,wrongSeason){
 for(const [key,raw] of await txn.list({prefix:'market:'+from+':'})){
  const value=typeof raw==='object'&&raw?.__kv===1?raw.value:raw;
  const source=JSON.parse(value);
  if(!source?.person||!Array.isArray(source.payouts))continue;
  let available=Math.max(0,source.cash??STOCK_CASH),moved=0;
  const remaining=[],transferred=[];
  for(const p of source.payouts){
   if(!wrongSeason(p)||!(p.amount>0)||available<=0){remaining.push(p);continue;}
   const amount=cents(Math.min(available,p.amount));
   available=cents(available-amount);moved=cents(moved+amount);
   transferred.push({...p,amount});
   if(amount<p.amount)remaining.push({...p,amount:cents(p.amount-amount)});
  }
  if(!moved)continue;
  const targetKey='market:'+to+':'+source.person,targetRaw=await txn.get(targetKey);
  const targetValue=typeof targetRaw==='object'&&targetRaw?.__kv===1?targetRaw.value:targetRaw;
  let target=JSON.parse(targetValue||'null')||newAccount(source.person);
  for(const payout of transferred)target=creditWallet(target,payout);
  await txn.put(targetKey,JSON.stringify(target));
  await txn.put(key,JSON.stringify({...source,cash:cents((source.cash??STOCK_CASH)-moved),earned:cents(Math.max(0,earnedOf(source)-moved)),payouts:remaining}));
 }
}

// The Awards of Herbst and of the year 2026 were revealed on 31 December and paid into Herbst: their Taler move to
// Winter, as awardsReveal pays them now.
async function repairAwardsSeason(storage,now){
 const marker='market-migration:awards-winter-2027';
 if(berlinDay(now)<'2027-01-01'||await storage.get(marker))return;
 await storage.transaction(async txn=>{
  if(await txn.get(marker))return;
  await movePayouts(txn,'Herbst 2026','Winter 2027',p=>p.day>='2026-12-18'&&['awards','award_dividend','club_jar_hits'].includes(p.kind));
  await txn.put(marker,'1');
 });
}

// Existing December daily-game and Advent credits from the early Winter trading window belong in Herbst.
async function repairDecemberRewardSeason(storage,now){
 const marker='market-migration:calendar-rewards-dec2026';
 if(berlinDay(now)<'2026-12-18'||await storage.get(marker))return;
 await storage.transaction(async txn=>{
  if(await txn.get(marker))return;
  await movePayouts(txn,'Winter 2027','Herbst 2026',p=>p.day>='2026-12-18'&&p.day<'2027-01-01'&&
   (DAILY_GAME_KINDS.has(p.kind)||p.kind==='game_compensation'||p.kind==='advent'));
  // Pay saved Advent answers that never received a receipt. Existing door credits count even if
  // an old answer record is missing its paid marker, so the repair cannot award the same door twice.
  const adventPaid=new Set();
  for(const [,raw] of await txn.list({prefix:'market:'})){
   const value=typeof raw==='object'&&raw?.__kv===1?raw.value:raw;
   const account=JSON.parse(value);
   for(const p of account?.payouts||[])if(p.kind==='advent'&&p.day?.startsWith('2026-12-'))
    adventPaid.add(account.person+':'+p.door);
  }
  for(const [key,raw] of await txn.list({prefix:'advent:2026:'})){
   const [,,doorText,person]=key.split(':'),door=Number(doorText);
   if(!Number.isInteger(door)||door<1||door>24||!AWARD_NAME.test(person||''))continue;
   const value=typeof raw==='object'&&raw?.__kv===1?raw.value:raw;
   let answer;try{answer=JSON.parse(value);}catch{continue;}
   if(!answer||answer.paid||!str(answer.text))continue;
   if(!adventPaid.has(person+':'+door)){
    const targetKey='market:Herbst 2026:'+person,targetRaw=await txn.get(targetKey);
    const targetValue=typeof targetRaw==='object'&&targetRaw?.__kv===1?targetRaw.value:targetRaw;
    const target=JSON.parse(targetValue||'null')||newAccount(person);
    await txn.put(targetKey,JSON.stringify(creditWallet(target,{day:berlinDay(now),kind:'advent',door,amount:EARN_ADVENT})));
    adventPaid.add(person+':'+door);
   }
   await txn.put(key,JSON.stringify({...answer,paid:berlinDay(now)}));
  }
  await txn.put(marker,'1');
 });
}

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
  const storage = this.storage, kv = this.env.AWARDS, staged = new Map(), deleted = new Set();
  const path=new URL(request.url).pathname.replace(/\/$/,'');
  // Never block recovery/export tools if a record cannot be migrated.
  try{if(!path.startsWith('/ledger/')&&path!=='/internal/restore-check'){
   await migrateMarketWallets(storage);
   await mergeBetsIntoMarket(storage);
   await restoreBetHistory(storage);
   await repairAwardsSeason(storage,Number(this.env.TEST_NOW)||Date.now());
   if(this.env.DAILY_GAME_REPAIR==='2026-12-18/19'){
    const now=Number(this.env.TEST_NOW)||Date.now();
    await makeGoodDailyGames(storage,now);
    await repairDecemberRewardSeason(storage,now);
   }
  }}catch(error){
   console.error('Stock account migration failed:',error?.message);
   return json({error:'Börsenkonto konnte nicht geladen werden. Bitte erneut versuchen.'},503,originHeaders(request.headers.get('Origin')||'',this.env)||{});
  }
  let mutated = false;
  const nowSec = Math.floor((Number(this.env.TEST_NOW)||Date.now())/1000);
  const unpack = raw => {
   if(raw===undefined||raw===null)return null;
   if(typeof raw==='object'&&raw.__kv===1){
    if(raw.expiration&&raw.expiration<=nowSec)return null;
    return {value:raw.value,metadata:raw.metadata??null};
   }
   return {value:raw,metadata:null};
  };
  // ledger records live only in this Durable Object's storage (the old KV copy was moved over by December 2026)
  const readRecord = async key => {
   if(deleted.has(key))return null;
   if(staged.has(key))return unpack(staged.get(key));
   const local = await storage.get(key);
   // planned gifts were saved to KV while /stocks/gift went past the ledger (until 16 Dec 2026): read that copy once
   if(local===undefined&&key==='gifts'){const old=await kv.get(key);return old==null?null:{value:old,metadata:null};}
   if(local===undefined)return null;
   const u = unpack(local);
   if(!u)deleted.add(key);
   return u;
  };
  const store = {
   async get(key,opts) {
    if(!ledgerRecord(key))return opts?kv.get(key,opts):kv.get(key);
    const u = await readRecord(key);
    return u ? u.value : null;
   },
   async getWithMetadata(key,opts) {
    if(!ledgerRecord(key))return kv.getWithMetadata ? (opts?kv.getWithMetadata(key,opts):kv.getWithMetadata(key)) : {value:await (opts?kv.get(key,opts):kv.get(key)),metadata:null};
    const u = await readRecord(key);
    return u ? {value:u.value,metadata:u.metadata} : {value:null,metadata:null};
   },
   async put(key,value,options) {
    if(!ledgerRecord(key)){await kv.put(key,value,options);return;}
    mutated = true;
    deleted.delete(key);
    const exp = options?.expiration!=null ? Number(options.expiration) : (options?.expirationTtl!=null ? nowSec+Number(options.expirationTtl) : null);
    if(key.startsWith('tarot:')){
     const metaKey = 'tarot-meta:'+key.slice(6);
     deleted.delete(metaKey);
     staged.set(key,{__kv:1,value,metadata:options?.metadata??null,expiration:exp});
     staged.set(metaKey,{__kv:1,value:'1',metadata:options?.metadata??null,expiration:exp});
     return;
    }
    if(options?.metadata!==undefined||exp!==null){
     staged.set(key,{__kv:1,value,metadata:options?.metadata??null,expiration:exp});
    }else{
     staged.set(key,value);
    }
   },
   async delete(key) {
    if(!ledgerRecord(key)){if(kv?.delete)await kv.delete(key);return;}
    mutated = true;
    staged.delete(key);
    deleted.add(key);
    if(key.startsWith('tarot:')){
     const metaKey = 'tarot-meta:'+key.slice(6);
     staged.delete(metaKey);
     deleted.add(metaKey);
    }
   },
   async list(options) {
    const {prefix}=options;
    if(!ledgerRecord(prefix))return kv.list(options);
    const scanPrefix = prefix==='tarot:' ? 'tarot-meta:' : prefix;
    const combined = new Map();
    for(const [key,raw] of await storage.list({prefix:scanPrefix})){
     if(!deleted.has(key))combined.set(key,raw);
    }
    for(const [key,raw] of staged){
     if(key.startsWith(scanPrefix)&&!deleted.has(key))combined.set(key,raw);
    }
    const keys = [];
    for(const [rawName,raw] of combined){
     const name = prefix==='tarot:' ? 'tarot:'+rawName.slice(11) : rawName;
     if(deleted.has(name))continue;
     const u = unpack(raw);
     if(!u){deleted.add(rawName);continue;}
     keys.push(u.metadata!==null?{name,metadata:u.metadata}:{name});
    }
    return {keys,list_complete:true};
   }
  };
  const resetWallets = async season => {
   const prefix='market:'+season+':',today=berlinDay(Number(this.env.TEST_NOW)||Date.now());
   const {keys}=await store.list({prefix});
   const wallets=await Promise.all(keys.map(({name})=>store.get(name).then(value=>JSON.parse(value||'null'))));
   for(const key of [...staged.keys()])if(key.startsWith(prefix))staged.delete(key);
   await storage.transaction(async txn=>{
    for(const wallet of wallets)if(wallet?.lastQuizDay===today)await txn.put('quiz-last:'+wallet.person,today);
    const localKeys=[...(await txn.list({prefix})).keys()];
    for(let i=0;i<localKeys.length;i+=128)await txn.delete(localKeys.slice(i,i+128));
   });
  };
  const walletBatch=async action=>{
   const beforeStaged=new Map(staged),beforeDeleted=new Set(deleted),beforeMutated=mutated;
   try{return await action();}
   catch(error){
    staged.clear();for(const [key,value] of beforeStaged)staged.set(key,value);
    deleted.clear();for(const key of beforeDeleted)deleted.add(key);
    mutated=beforeMutated;
    throw error;
   }
  };
  const now=Number(this.env.TEST_NOW)||Date.now();
  if(path==='/ledger/restore'){
   if(request.method!=='POST')return json({error:'Nicht gefunden.'},404);
   try{
    await ownerKey(request);
    const body=await request.json().catch(()=>null);
    return json(await ledgerRestore(storage,kv,str(body?.day),now));
   }catch(error){return json({error:error?.status?error.message:'Zurückholen hat nicht geklappt.'},error?.status||500);}
  }
  if(path==='/internal/restore-check')return json(await ledgerRestoreCheck(storage,kv,now));
  if(path==='/ledger/export'){
   if(request.method!=='GET')return json({error:'Nicht gefunden.'},404);
   try{await ownerKey(request);}catch(error){return json({error:error.message},error.status||500);}
   return new Response(await ledgerSnapshot(storage,now),{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
  }
  const response=await handler.fetch(request,{...this.env,AWARDS:store,resetWallets,walletBatch});
  if(response.ok&&(staged.size||deleted.size)){
   try{await storage.transaction(async txn=>{
    if(deleted.size){
     const toDelete=[...deleted];
     for(let i=0;i<toDelete.length;i+=128)await txn.delete(toDelete.slice(i,i+128));
    }
    for(const [key,value] of staged)await txn.put(key,value);
   });}catch{
    if(!mutated)return response;
    const headers=originHeaders(request.headers.get('Origin')||'',this.env);
    if(new URL(request.url).pathname.replace(/\/$/,'')==='/vote'){
     // The sheet vote already saved. Leave its reward eligible for retry.
     const {earned,...vote}=await response.json();
     return json(vote,200,headers);
    }
    return json({error:'Die Börsenänderung konnte nicht gespeichert werden. Bitte erneut versuchen.'},503,headers);
   }
  }
  // after the timer's changes are saved, so the copy has them
  if(path==='/internal/owner-games'&&response.ok&&kv)await ledgerBackup(storage,kv,now).catch(error=>console.log('ledger backup:',error?.message));
  if(path==='/internal/owner-games'&&response.ok&&kv&&this.env.WALLET_LEDGER){
   const day=berlinDay(now),date=new Date(day+'T12:00:00Z');
   if(date.getUTCDay()===1&&date.getUTCDate()<=7){
    const test=this.env.WALLET_LEDGER.get(this.env.WALLET_LEDGER.idFromName('restore-test'));
    const check=await test.fetch(new Request('https://votes.internal/internal/restore-check',{method:'POST'})).then(r=>r.json()).catch(error=>({at:new Date(now).toISOString(),ok:false,error:String(error?.message||error)}));
    await kv.put('ledger-restore-check',JSON.stringify(check)).catch(error=>console.log('restore check:',error?.message));
   }
  }
  return response;
 }
}

const ledger=env=>env.WALLET_LEDGER.get(env.WALLET_LEDGER.idFromName('anime-boerse'));
export default {
 async fetch(request,env) {
  const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
  if(path.startsWith('/internal/'))return new Response(null,{status:404});
  // the Jeopardy buzzer (buzzer.js) and Wrapped's bets (bets.js): a WebSocket into a Durable Object of their own
  if(path==='/buzzer'||path==='/bets'){
   if(!originHeaders(request.headers.get('Origin')||'',env))return json({error:'Origin nicht zugelassen.'},403);
   if(request.headers.get('Upgrade')!=='websocket')return json({error:'Nur als WebSocket.'},426);
   const [room,name]=path==='/bets'?[env.BETS,'wrapped']:[env.BUZZER,'jeopardy'];
   return room.get(room.idFromName(name)).fetch(request);
  }
  // the pictures of a running Jeopardy game on the players' devices (buzzer.js): members hand them in, the random id is
  // the key to look at one (an <img> sends no sign-in)
  if(path==='/jeopardy/picture'&&(request.method==='GET'||request.method==='POST')){
   const cors=originHeaders(request.headers.get('Origin')||'',env)||{};
   if(request.method==='POST'){
    if(!(Number(request.headers.get('Content-Length'))<=6e6))return json({error:'Das Bild ist zu groß.'},413,cors);
    const member=await ledger(env).fetch(new Request(request.url,{headers:request.headers}));
    if(!member.ok)return member;
   }
   const res=await env.BUZZER.get(env.BUZZER.idFromName('jeopardy')).fetch(request);
   return new Response(res.body,{status:res.status,headers:{...Object.fromEntries(res.headers),...cors}});
  }
  // Jeopardy boards online (boards.js): only with an account sign-in (never a PIN or the group code), each person their own
  if(/^\/jeopardy\/boards(\/picture)?$/.test(path)&&(request.method==='GET'||request.method==='POST')){
   const cors=originHeaders(request.headers.get('Origin')||'',env);
   if(!cors)return json({error:'Origin nicht zugelassen.'},403);
   if(request.method==='POST'&&!(Number(request.headers.get('Content-Length'))<=11e6))return json({error:'Zu groß für die Online-Sicherung.'},413,cors);
   const headers=new Headers(request.headers);
   headers.set('Content-Type','application/json');
   headers.delete('Content-Length');
   const login=await ledger(env).fetch(new Request('https://votes.internal/identity/check',{method:'POST',headers,body:'{"login":true}'}));
   if(!login.ok)return login;
   const {person}=await login.json();
   const res=await env.BOARDS.get(env.BOARDS.idFromName(person)).fetch(request);
   return new Response(res.body,{status:res.status,headers:{...Object.fromEntries(res.headers),'Cache-Control':'no-store',...cors}});
  }
  // Versioned tarot images (?v=) can be served straight from Cloudflare's edge cache without waking the DO.
  const edgeCache=request.method==='GET'&&path==='/tarot/image'&&url.searchParams.has('v')&&typeof caches!=='undefined'&&caches?.default?caches.default:null;
  if(edgeCache){
   const hit=await edgeCache.match(request).catch(()=>null);
   if(hit)return hit;
  }
  const response=env.WALLET_LEDGER && request.method!=='OPTIONS' && ledgerPaths.has(path)
   ? await ledger(env).fetch(request)
   : await handler.fetch(request,{...env,AWARDS:memoKV(env.AWARDS)});
  if(path==='/jeopardy/image'&&request.method==='GET'&&response.ok)return jeopardyImage(request,originHeaders(request.headers.get('Origin')||'',env));
  if(edgeCache&&response.ok){
   await edgeCache.put(request,response.clone()).catch(()=>{});
  }
  return response;
 },
 // daily timer (wrangler.toml [triggers]): the owner's games, and advent answers not paid yet
 async scheduled(event,env) {
  const request=new Request('https://votes.internal/internal/owner-games',{method:'POST',headers:{Origin:String(env.SITE_ORIGIN||DEFAULT_ORIGIN).split(',')[0].trim()}});
  const res=env.WALLET_LEDGER?await ledger(env).fetch(request):await handler.fetch(request,{...env,AWARDS:memoKV(env.AWARDS)});
  if(!res.ok)throw new Error('Owner games: '+res.status+' '+await res.text());
 }
};



