import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../hub.js',import.meta.url),'utf8');
const a=source.indexOf('function onThisDayDate('),b=source.indexOf('async function loadOnThisDay(){',a);
assert(a>=0&&b>a,'historical reconstruction helpers must exist');
const {onThisDayTabInfo,onThisDayExtract,onThisDayStart}=new Function(source.slice(a,b)+
  'return {onThisDayTabInfo,onThisDayExtract,onThisDayStart};')();

test('older hidden sheet tab names without Guckplan prefix are recognized',()=>{
 assert.deepEqual(onThisDayTabInfo({title:'Herbst 2020'}),{year:2020,quarter:3,preferred:false});
 assert.deepEqual(onThisDayTabInfo({title:'Guckplan Herbst 2020'}),{year:2020,quarter:3,preferred:true});
 assert.equal(onThisDayTabInfo({title:'Seasonpläne'}),null);
});

test('legacy start dates reconstruct correct weekday and episode, excluding future premieres',()=>{
 const rows=[
  ['', 'Anime Titel','Startdatum','Tag','Uhrzeit','Belly','Rei'],
  ['', 'First show','02.11.2020','Mo.','19:30','Ja','Nein'],
  ['', 'Other weekday','03.11.2020','Di.','20:00','Ja','Ja'],
  ['', 'Not premiered','10.12.2020','Mo.','21:00','Ja','Ja']
 ];
 const out=onThisDayExtract(rows,2020,new Date(Date.UTC(2020,10,23,12)));
 assert.equal(out.reason,null);
 assert.equal(out.shows.length,1);
 assert.deepEqual({title:out.shows[0].title,episode:out.shows[0].episode,people:out.shows[0].people},
  {title:'First show',episode:4,people:['Belly']});
});

test('layout without Tag column derives recurrence from Startdatum',()=>{
 const rows=[['Anime','Start Datum','Uhrzeit'],['Older show','06.10.2020','20:15']];
 // Tuesday 27 Oct 2020 is the fourth Tuesday from 6 Oct (JavaScript months start at 0: 9 = October)
 const out=onThisDayExtract(rows,2020,new Date(Date.UTC(2020,9,27,12)));
 assert.equal(out.shows.length,1);
 assert.equal(out.shows[0].episode,4);
});

test('Hot Seat accepts real AniList account names and re-renders cached results',()=>{
 assert.match(source,/MemberMappings\.load\(\)/);
 const mappings=readFileSync(new URL('../member-mappings.js',import.meta.url),'utf8');
 const normalize=new Function(mappings+'\nreturn MemberMappings.normalize;')();
 assert.deepEqual(normalize({Member:[{provider:'anilist',name:'Real_Name-123'},{provider:'anilist',name:'invalid name'}]}),
  {Member:[{provider:'anilist',name:'Real_Name-123'}]});
 // a cached result is reused only when it has rows (an empty one must not block a fresh load)
 assert.match(source,/if\(cached\?\.rows\?\.length\)\{hotSeatData=cached;refreshDataWidgets\(\);return;\}/);
});

test('old season rosters preserve Ryo and Marvin as two separate historical people',()=>{
 const rows=[
  ['Anime Titel','Startdatum','Tag','Uhrzeit','Ryo','Marvin','MaRyo'],
  ['Together','02.11.2020','Mo.','19:00','Ja','Ja','Nein'],
  ['Shared-column only','02.11.2020','Mo.','19:30','Nein','Nein','Ja']
 ];
 const day=new Date(Date.UTC(2020,10,23,12));
 const result=onThisDayExtract(rows,2020,day);
 assert.deepEqual(result.shows[0].people,['Ryo','Marvin']);
 assert.deepEqual(result.shows[1].people,['MaRyo']);
});

test('Museum reads old seasons without rewriting historic member names',()=>{
 const museum=readFileSync(new URL('../museum.js',import.meta.url),'utf8');
 const start=museum.indexOf('const ANSWERS='),end=museum.indexOf('const label=show',start);
 assert(start>=0&&end>start);
 const fromChronicle=new Function(museum.slice(start,end)+'return fromChronicle;')();
 const [plan]=fromChronicle({seasons:[{name:'Herbst 2022',start:'2022-10-01',plan:{gid:1,source:'plan',people:['Ryo','Marvin','MaRyo'],
  shows:[{title:'Together',e:['Ja','Ja','Nein']},{title:'Shared only',e:['Nein','Nein','Ja']}]}}]},Date.UTC(2026,0,1));
 assert.deepEqual(plan.shows.map(s=>s.people),[['Ryo','Marvin'],['MaRyo']]);
});
