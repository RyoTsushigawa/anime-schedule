import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../hub.js',import.meta.url),'utf8');
test('Hot Seat accepts real AniList account names and re-renders cached results',()=>{
 assert.match(source,/MemberMappings\.load\(\)/);
 const mappings=readFileSync(new URL('../member-mappings.js',import.meta.url),'utf8');
 const normalize=new Function(mappings+'\nreturn MemberMappings.normalize;')();
 assert.deepEqual(normalize({Member:[{provider:'anilist',name:'Real_Name-123'},{provider:'anilist',name:'invalid name'}]}),
  {Member:[{provider:'anilist',name:'Real_Name-123'}]});
 // a cached result is reused only when it has rows (an empty one must not block a fresh load)
 assert.match(source,/if\(cached\?\.rows\?\.length\)\{hotSeatData=cached;refreshDataWidgets\(\);return;\}/);
});

test('Museum reads old seasons without rewriting historic member names',()=>{
 const museum=readFileSync(new URL('../museum.js',import.meta.url),'utf8');
 const start=museum.indexOf('const WEEKDAY='),end=museum.indexOf('const label=show',start);
 assert(start>=0&&end>start);
 const fromChronicle=new Function(museum.slice(start,end)+'return fromChronicle;')();
 const [plan]=fromChronicle({seasons:[{name:'Herbst 2022',start:'2022-10-01',plan:{gid:1,source:'plan',people:['Ryo','Marvin','MaRyo'],
  shows:[{title:'Together',m:['yes','yes','no']},{title:'Shared only',m:['no','no','yes']}]}}]},Date.UTC(2026,0,1));
 assert.deepEqual(plan.shows.map(s=>s.people),[['Ryo','Marvin'],['MaRyo']]);
});
