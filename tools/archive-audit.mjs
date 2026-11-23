// Audit EVERY archived anime-planning tab in the actual sheet backup.
// Report what the source contains; do not pretend differently named people are interchangeable.
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../backup/sheet/',import.meta.url);
const index=JSON.parse(await readFile(new URL('index.json',root),'utf8'));
const season=/^(?:(?:Kopie von|Scuff)\s+)?(?:(?:Guckplan|Aniplan|Wochenplan|Liste)\s+)?(Winter|Frühling|Fruehling|Frühjahr|Spring|Sommer|Summer|Herbst|Fall)\s+(20\d{2})\b/i;
const normalize=x=>String(x||'').trim().normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const alias={
 title:['animetitel','titel','anime','romaji','japanischertitel','werwaseps'],
 english:['enganimetitel','englishtitel','english','englischertitel','animetiteljp'],
 start:['startdatum','startdate','starttermin','start','premiere','beginn','erstsendung','tagfurstart','airdate'],
 weekday:['tag','wochentag','weekday','day'],
 time:['uhrzeit','zeit','time','beginnzeit','uhrzeitfurep']
};
const meta=new Set([...Object.values(alias).flat(),'sort','slot','wo','status','folge','episode','crunchwaka','crunchpirat','platform','dropped','coverimage','myanimelistid','beschreibung','genres','studios','id','anilisturl','f']);
function csvRows(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
  const ch=text[i],next=text[i+1];
  if(ch==='"'){if(quoted&&next==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(ch===','&&!quoted){row.push(cell);cell='';}
  else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&next==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell='';}
  else cell+=ch;
 }
 if(cell||row.length){row.push(cell);if(row.some(x=>x.trim()))rows.push(row);}
 return rows;
}
function check(tab,rows){
 const name=tab.name;
 const special=/^(?:Seasonpläne\d*|Der Wochenplan|Nachhol\+Maybe Liste|Rewatches ETC)$/i.test(name);
 const unrelated=/waifu|husbando|^datasource_|\bOST\b|pokemon|tcg|game zeug|anime top 100|insanity|mythical island|belly copium|ami liga|^mh rise$/i.test(name);
 const classified=season.test(name)||special||rows.slice(0,12).some(row=>row.some(v=>alias.title.includes(normalize(v))));
 const kind=unrelated?'unrelated':special?'supporting-plan':season.test(name)?(/^(?:(?:Kopie von|Scuff)\s+)?(?:Guckplan|Aniplan|Wochenplan|Liste)\s/i.test(name)?'watch-plan':'season-catalog'):classified?'other-anime-plan':'unrelated';
 if(kind==='unrelated')return {name,gid:tab.gid,hidden:tab.hidden,kind,excluded:true,reason:unrelated?'Unrelated ranking, character, music, game or data-source tab':'No recognizable anime-plan structure'};
 const heads=rows.slice(0,25).map((row,i)=>({i,values:row.map(v=>String(v).trim()),norm:row.map(normalize)}));
 const header=heads.find(h=>h.norm.some(v=>alias.title.includes(v)));
 const grid=rows.slice(0,25).map((row,i)=>({i,days:row.map(v=>String(v||'').trim().toLowerCase())}))
   .find(x=>x.days.filter(v=>/^(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|mon|di|mi|do|fr|sa|so)$/.test(v)).length>=5);
 if(!header)return {name:tab.name,gid:tab.gid,hidden:tab.hidden,kind,excluded:false,
   status:grid?'weekly-grid':'needs-parser',weeklyGridRow:grid?.i+1||null,
   reason:grid?'Undated historical weekday grid':'No recognizable anime title column'};
 const col=field=>header.norm.findIndex(n=>alias[field].includes(n));
 const titleIndex=col('title'),startIndex=col('start'),dayIndex=col('weekday'),timeIndex=col('time');
 const participants=header.values.map((name,i)=>({name,i})).filter(v=>v.name&&!meta.has(normalize(v.name))&&!/[:：]$/.test(v.name));
 let titles=0,validStart=0,weekday=0,positive=0;
 const year=Number(tab.name.match(/20\d{2}/)?.[0]||0);
 for(const row of rows.slice(header.i+1)){
  if(!String(row[titleIndex]||'').trim())continue;
  titles++;
  const date=String(row[startIndex]||'').trim();
  if(startIndex>=0&&(/^(?:20\d{2}-\d{1,2}-\d{1,2}|\d{1,2}[.\/-]\d{1,2}(?:[.\/-]\d{2,4})?|\d{5})/.test(date)))validStart++;
  if(dayIndex>=0&&String(row[dayIndex]||'').trim())weekday++;
  if(participants.some(p=>/^(ja|vielleicht|wenn belly)/i.test(String(row[p.i]||'').trim())))positive++;
 }
 const notes=[];
 if(!titles)notes.push('No populated anime title rows');
 if(startIndex<0)notes.push(grid?'Undated weekly grid; weekday slots known but exact date not confirmed':'No start-date column; calendar reconstruction is limited');
 else if(!validStart)notes.push('No parseable start dates');
 if(dayIndex<0&&!grid)notes.push('No explicit weekday; reconstruct from start dates');
 if(!participants.length)notes.push('No participant columns; do not infer attendees');
 const separations=['Ryo','Marvin'].filter(p=>participants.some(x=>normalize(x.name)===normalize(p)));
 const status=startIndex>=0&&validStart>0?'usable-with-dates':grid?'weekly-grid':!titles?'needs-parser':dayIndex>=0&&weekday>0?'weekday-only':'partial';
 return {name:tab.name,gid:tab.gid,hidden:tab.hidden,kind,excluded:false,status,year,
  headerRow:header.i+1,columns:{title:header.values[titleIndex],start:startIndex>=0?header.values[startIndex]:null,
  weekday:dayIndex>=0?header.values[dayIndex]:null,time:timeIndex>=0?header.values[timeIndex]:null},
  stats:{animeRows:titles,rowsWithStartDate:validStart,rowsWithWeekday:weekday,rowsWithPositiveVotes:positive},
  weeklyGridRow:grid?.i+1||null,participants:participants.map(x=>x.name),separateRyoMarvin:separations.length===2,
  sharedMaRyo:participants.some(x=>normalize(x.name)==='maryo'),notes};
}
const audit=[];
for(const tab of index.tabs||[]){
 try{
  const rows=csvRows(await readFile(new URL(encodeURIComponent(tab.file),root),'utf8'));
  audit.push(check(tab,rows));
 }catch(e){audit.push({name:tab.name,gid:tab.gid,excluded:false,status:'unreadable',error:String(e.message)});}
}
const eligible=audit.filter(x=>!x.excluded);
const report={generatedAt:new Date().toISOString(),source:index.sheet,inventoryCount:audit.length,
  inventoryComplete:(index.tabs||[]).every(x=>x.hidden!==null&&x.hidden!==undefined),
  summary:{planningTabs:eligible.length,usableWithDates:eligible.filter(x=>x.status==='usable-with-dates').length,
    weeklyGrid:eligible.filter(x=>x.status==='weekly-grid').length,
    weekdayOnly:eligible.filter(x=>x.status==='weekday-only').length,
    partialOrUnrecognized:eligible.filter(x=>!['usable-with-dates','weekly-grid','weekday-only'].includes(x.status)).length,
    hiddenPlanningTabs:eligible.filter(x=>x.hidden===true).length},
  tabs:audit};
await writeFile(new URL('archive-audit.json',root),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report.summary));
console.log('Pläne mit offenen Fragen: '+eligible.filter(t=>t.status!=='usable-with-dates').map(t=>t.name+': '+(t.notes||[t.reason]).join('; ')).join(' | '));
