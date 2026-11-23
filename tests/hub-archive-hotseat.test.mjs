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
 const out=onThisDayExtract(rows,2020,new Date(Date.UTC(2020,10,27,12)));
 assert.equal(out.shows.length,1);
 assert.equal(out.shows[0].episode,4);
});

test('Hot Seat accepts real AniList account names and re-renders cached results',()=>{
 assert.match(source,/\^\[A-Za-z0-9_-\]\{1,50\}\$/);
 assert.match(source,/if\(cached\)\{hotSeatData=cached;refreshDataWidgets\(\);return;\}/);
});
