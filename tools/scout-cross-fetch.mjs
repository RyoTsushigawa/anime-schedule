// Cross-reference only players already included in the main scouting league.
// Downloads a bounded set of public nuLiga group schedules; only matches involving
// teams from the scouted clubs are parsed. The committed JSON contains *only*
// roster evidence matching names already in the main Scout dataset, not complete
// rosters from the other leagues (especially not whole youth team rosters).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { update } from './scout-fetch.mjs';
import { clubName } from '../scout-context.mjs';

export const playerKey = text => String(text||'').normalize('NFKC')
  .toLocaleLowerCase('de').replace(/\s+/g,' ').trim();

export function lookup(main) {
  const players=new Map();
  for(const match of main.matches||[]) for(const side of [match.home,match.away]){
    const club=clubName(side?.name);
    if(!club)continue;
    if(!players.has(club))players.set(club,new Set());
    for(const p of side.players||[])if(p?.name)players.get(club).add(playerKey(p.name));
  }
  return players;
}
export function relevantSchedule(row,clubs) {
  return [row.home,row.away].some(name=>clubs.has(clubName(name)));
}
export function compactMatch(match,players) {
  const side=s=>{
    const allowed=players.get(clubName(s?.name));
    return {name:s?.name||'',players:(s?.players||[])
      .filter(p=>allowed?.has(playerKey(p.name)))
      .map(p=>({name:p.name}))};
  };
  const home=side(match.home),away=side(match.away);
  if(!home.players.length&&!away.players.length)return null;
  return {id:match.id,meeting:match.meeting||'',result:match.result||'',date:match.date||'',
    group:match.group||'',home,away};
}

export async function collect(main,config,previous,options={}) {
  const clubs=lookup(main);
  if(!clubs.size)return {data:{updated:new Date().toISOString(),matches:[],groups:[],
    source:'public nuLiga reports',coverage:'limited'},failed:[]};
  const relevant=(r)=>relevantSchedule(r,clubs);
  const {data,failed}=await update(config,previous,{
    ...options,includeMatch:relevant,
    log:options.log||(()=>{})
  });
  const compact=data.matches.map(m=>compactMatch(m,clubs)).filter(Boolean);
  const scoped={updated:data.updated,groups:data.groups.map(g=>({
    name:g.name,group:g.group,championship:g.championship,
    reportCandidates:g.schedule.filter(relevant).length
  })),matches:compact,source:'public nuLiga match reports',
  coverage:'Configured cross-groups only; names are unverified identity matches'};
  return {data:scoped,failed};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const main=JSON.parse(readFileSync('scout-data.json','utf8'));
  const config=JSON.parse(readFileSync('scout-cross-groups.json','utf8'));
  const old=existsSync('scout-cross-data.json')?JSON.parse(readFileSync('scout-cross-data.json','utf8')):{};
  try {
    const {data,failed}=await collect(main,config,old);
    const same=JSON.stringify({...old,updated:''})===JSON.stringify({...data,updated:''});
    if(!same)writeFileSync('scout-cross-data.json',JSON.stringify(data)+'\n');
    console.log('Cross-Scout: '+data.matches.length+' qualifying matches across '+data.groups.length+' leagues'+(same?' (unchanged)':''));
    for(const error of failed)console.warn('Cross-Scout skipped: '+error);
    // A partial update must never replace a successful primary Scout refresh.
    if(failed.length&&!data.matches.length)process.exitCode=1;
  } catch(error){
    console.warn('Cross-Scout could not update; previous data preserved: '+error.message);
    process.exitCode=1;
  }
}
