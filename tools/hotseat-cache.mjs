// Refresh Hot Seat from the nine public AniList profiles without making every
// visitor fetch nine complete lists. No generated scores or fabricated opinions.
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const profiles=JSON.parse(await readFile(new URL('wrapped-profiles.json',root),'utf8'));
const accounts=[];
const seen=new Set();
for(const [person,linked] of Object.entries(profiles))for(const a of linked){
 if(a.provider!=='anilist'||!a.name||seen.has(a.name.toLowerCase()))continue;
 seen.add(a.name.toLowerCase());
 accounts.push({name:a.name,person:a.name.toLowerCase()==='ryotsushigawa'?'Ryo':a.name.toLowerCase()==='milkyway95'?'Marvin':person});
}
const query='query($name:String){MediaListCollection(userName:$name,type:ANIME,chunk:1,perChunk:500){lists{entries{status score(format:POINT_100) media{id idMal title{english romaji} coverImage{medium} siteUrl}}}}}';
const ratings=new Map(),failures=[];
let available=0;
for(const account of accounts){
 try{
  const res=await fetch('https://graphql.anilist.co',{method:'POST',
   headers:{'Content-Type':'application/json','Accept':'application/json'},
   body:JSON.stringify({query,variables:{name:account.name}}),signal:AbortSignal.timeout(18000)});
  const body=await res.json().catch(()=>({}));
  if(!res.ok||body.errors?.length)throw Error('HTTP '+res.status+': '+(body.errors?.[0]?.message||'unavailable'));
  const lists=body?.data?.MediaListCollection?.lists;
  if(!Array.isArray(lists))throw Error('No public list found');
  available++;
  for(const e of lists.flatMap(x=>x.entries||[])){
   if(!e?.media?.id||!(e.score>0)||e.status==='PLANNING')continue;
   const id=e.media.idMal?'mal:'+e.media.idMal:'ani:'+e.media.id;
   const item=ratings.get(id)||{title:e.media.title?.english||e.media.title?.romaji||'Anime',
    cover:e.media.coverImage?.medium||'',url:e.media.siteUrl||'',people:[]};
   if(!item.people.some(x=>x.person===account.person))item.people.push({person:account.person,score:e.score});
   ratings.set(id,item);
  }
 }catch(error){failures.push({account:account.name,error:String(error.message||error)});}
 await new Promise(r=>setTimeout(r,650));
}
const rows=[...ratings.values()].filter(x=>x.people.length>=2).map(x=>{
 const scores=x.people.map(y=>y.score);
 return {...x,gap:Math.max(...scores)-Math.min(...scores)};
}).filter(x=>x.gap>0).sort((a,b)=>b.gap-a.gap||b.people.length-a.people.length||a.title.localeCompare(b.title,'de')).slice(0,100);
const out={generatedAt:new Date().toISOString(),available,accountCount:accounts.length,rows};
if(available>=2&&rows.length){
 await writeFile(new URL('hub-hotseat.json',root),JSON.stringify(out));
 console.log('Hot Seat ready: '+rows.length+' disagreements from '+available+' of '+accounts.length+' public profiles');
}else{
 console.warn('Hot Seat data unavailable: '+JSON.stringify(failures));
 // Do not overwrite previously successful data with blank results.
}
