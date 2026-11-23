// Build a compact, read-only Hub archive from the complete saved Google Sheet.
// Source names and participant columns remain unchanged. Never infer attendance
// from an unmarked cell, or exact broadcast dates from an undated weekly grid.
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../backup/sheet/',import.meta.url);
const index=JSON.parse(await readFile(new URL('index.json',root),'utf8'));
const audit=JSON.parse(await readFile(new URL('archive-audit.json',root),'utf8'));
const byGid=new Map(audit.tabs.filter(t=>!t.excluded).map(t=>[String(t.gid),t]));
const normal=s=>String(s||'').trim().normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const titleKeys=['animetitel','titel','anime','romaji','japanischertitel','werwaseps'];
const enKeys=['enganimetitel','englishtitel','english','englischertitel','animetiteljp'];
const dateKeys=['startdatum','startdate','starttermin','start','premiere','beginn','erstsendung','tagfurstart','airdate'];
const dayKeys=['tag','wochentag','weekday','day'];
const timeKeys=['uhrzeit','zeit','time','beginnzeit','uhrzeitfurep'];
const ignored=new Set([...titleKeys,...enKeys,...dateKeys,...dayKeys,...timeKeys,
 'sort','slot','wo','status','folge','episode','crunchwaka','crunchpirat','platform','dropped',
 'coverimage','myanimelistid','beschreibung','genres','studios','id','anilisturl','f',
 'animetiteljp','airdate','tagfurstart','crunchpirat','werwaseps']);
const excludedName=/^waifu|husbando|^datasource_|^seasonplane|^seasonpläne|^scuff|^kopie von/i;
const seasons=/^(?:(?:Guckplan|Aniplan|Wochenplan|Liste)\s+)?(Winter|Frühling|Fruehling|Frühjahr|Spring|Sommer|Summer|Herbst|Fall)\s+(20\d{2})/i;
const quarter={winter:0,frühling:1,fruehling:1,frühjahr:1,spring:1,sommer:2,summer:2,herbst:3,fall:3};
const dayNames={so:0,su:0,sonntag:0,mo:1,mon:1,montag:1,di:2,tu:2,dienstag:2,mi:3,we:3,mittwoch:3,do:4,th:4,donnerstag:4,fr:5,freitag:5,sa:6,samstag:6,so:0,sonntag:0};
const weekDay=x=>{const n=normal(x);return Object.hasOwn(dayNames,n)?dayNames[n]:null;};
function rows(csv){
 const out=[];let r=[],cell='',quoted=false;
 for(let i=0;i<csv.length;i++){
  const c=csv[i],next=csv[i+1];
  if(c==='"'){if(quoted&&next==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(c===','&&!quoted){r.push(cell);cell='';}
  else if((c==='\r'||c==='\n')&&!quoted){if(c==='\r'&&next==='\n')i++;r.push(cell);if(r.some(v=>v.trim()))out.push(r);r=[];cell='';}
  else cell+=c;
 }
 if(cell||r.length){r.push(cell);if(r.some(v=>v.trim()))out.push(r);}return out;
}
function dateOf(value,year){
 const s=String(value||'').trim();if(!s)return null;
 let y=year,m,d;
 let match=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
 if(match){[,y,m,d]=match.map(Number);}
 else{
  match=s.match(/^(\d{1,2})[.\/-](\d{1,2})(?:[.\/-](\d{2,4}))?/);
  if(match){d=Number(match[1]);m=Number(match[2]);if(match[3])y=Number(match[3]);if(y<100)y+=2000;}
  else if(/^\d{5}(?:\.0+)?$/.test(s)){
   const dt=new Date(Date.UTC(1899,11,30)+Number(s)*86400000);return dt.toISOString().slice(0,10);
  }
 }
 if(!y||!m||!d)return null;
 const dt=new Date(Date.UTC(y,m-1,d,12));
 return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?dt.toISOString().slice(0,10):null;
}
const yes=value=>/^(ja|yes|yeah|yep|true|vielleicht|maybe|try|wenn belly)/i.test(String(value||'').trim());
function gridFrom(r){
 const grid=r.slice(0,22).map((row,i)=>({row,i,days:row.map(weekDay)}))
  .find(x=>x.days.filter(d=>d!==null).length>=5);
 if(!grid)return null;
 const result={};
 for(let day=0;day<7;day++){
  const col=grid.days.indexOf(day);if(col<0)continue;
  const items=[],seen=new Set();
  for(const row of r.slice(grid.i+1)){
   const title=String(row[col]||'').trim(),n=normal(title);
   if(!title||/^(?:frei|pause|free|-)$/i.test(title))continue;
   if(/^(?:filme\b|anime of the season\b|aots\s*:|priorit(?:ä|a)t|hoch$|mittel$|niedrig$|watchlist\b|sonstiges\b)/i.test(title))break;
   if(seen.has(n))continue;seen.add(n);items.push(title);
  }
  if(items.length)result[day]=items.slice(0,35);
 }
 return Object.keys(result).length?result:null;
}
const result=[];
for(const tab of index.tabs){
 const found=byGid.get(String(tab.gid));
 if(!found||excludedName.test(tab.name))continue;
 const match=tab.name.match(seasons);if(!match)continue;
 const year=Number(match[2]),q=quarter[match[1].toLowerCase()];
 if(!Number.isInteger(q))continue;
 const raw=rows(await readFile(new URL(encodeURIComponent(tab.file),root),'utf8'));
 const header=raw.slice(0,26).map((r,i)=>({i,values:r.map(x=>String(x||'').trim()),norm:r.map(normal)}))
  .find(h=>h.norm.some(n=>titleKeys.includes(n)));
 const grid=gridFrom(raw);
 if(!header&&!grid)continue;
 const shows=[];
 if(header){
  const col=names=>header.norm.findIndex(n=>names.includes(n));
  const titleCol=col(titleKeys),enCol=col(enKeys),startCol=col(dateKeys),dayCol=col(dayKeys),timeCol=col(timeKeys);
  const peopleCols=header.values.map((name,i)=>({name,i})).filter(p=>p.name&&!ignored.has(normal(p.name))&&!/[:：]$/.test(p.name));
  const seen=new Set();
  for(const r of raw.slice(header.i+1)){
   const title=String(r[titleCol]||'').trim(),n=normal(title);
   if(!title||seen.has(n)||/^(?:trailer\s*:|anime\s+of\s+the\s+season\b|aots\s*:|sort$|slot$)/i.test(title))continue;seen.add(n);
   const people=peopleCols.filter(p=>yes(r[p.i])).map(p=>p.name);
   shows.push({title,english:enCol<0?'':String(r[enCol]||'').trim(),
     start:startCol<0?null:dateOf(r[startCol],year),
     weekday:dayCol<0?null:weekDay(r[dayCol]),
     time:timeCol<0?'':String(r[timeCol]||'').trim(),
     people});
  }
 }
 if(!shows.length&&!grid)continue;
 result.push({name:tab.name,year,quarter:q,gid:tab.gid,shows,grid});
}
const body={source:'backup/sheet',generatedAt:new Date().toISOString(),seasons:result};
await writeFile(new URL('../hub-archive.json',import.meta.url),JSON.stringify(body));
console.log('Generated '+result.length+' seasons, '+result.reduce((n,s)=>n+s.shows.length,0)+' anime entries');
