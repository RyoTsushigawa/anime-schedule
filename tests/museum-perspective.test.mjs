import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../museum.js',import.meta.url),'utf8');
const start=source.indexOf('function perspectiveShows('),end=source.indexOf('function museumStats()',start);
const {perspectiveShows,perspectiveLabels,getShows}=new Function('const norm=s=>s.toLowerCase(); let perspective="";'+source.slice(start,end)+'return {perspectiveShows,perspectiveLabels,getShows};')();
const tab={shows:[{title:'Together',people:['MaRyo']},{title:'Together',people:['Ryo']},{title:'Separate',people:['Marvin']},{title:'Unknown',people:[]},{title:'Other',people:['Ja: 9']}]};
test('personal perspective retains exact original shared and historical labels',()=>{
 assert.deepEqual(perspectiveShows(tab,'MaRyo'),[tab.shows[0]]);
 assert.deepEqual(perspectiveShows(tab,'Ryo'),[tab.shows[1]]);
 assert.deepEqual(perspectiveShows(tab,'Marvin'),[tab.shows[2]]);
 assert.deepEqual(perspectiveShows(tab,'Missing'),[]);
 assert.equal(perspectiveShows(tab,'').length,5);
});
test('filter before deduplication and omit obvious summary columns from picker',()=>{
 assert.deepEqual(getShows(tab,'Ryo'),[tab.shows[1]]);
 assert.equal(getShows(tab,'').length,4);
 assert.deepEqual(perspectiveLabels([tab]),['Marvin','MaRyo','Ryo']);
 assert.equal(tab.shows.length,5);
});

const selectorStart=source.indexOf('function seasonDate('),selectorEnd=source.indexOf('const label=show',selectorStart);
const {chooseArchiveTabs,isLegacyWatchPlan}=new Function(source.slice(selectorStart,selectorEnd)+'return {chooseArchiveTabs,isLegacyWatchPlan};')();
test('watch plans outrank catalogs, copies and Scuff variants, with one tab per season',()=>{
 const titles=['Fall 2022','Liste Fall 2022','Aniplan Winter  2025','Winter 2025','Summer 2026','Guckplan Summer 2026','Kopie von Guckplan Summer 2026','Scuff Aniplan Herbst 2025 MAG','Aniplan Herbst 2025 OGs','Spring 2023','Summer 2024 Plan','Wochenplan Summer 2024','Winter 2027'];
 const tabs=titles.map((title,gid)=>({title,gid}));
 const result=chooseArchiveTabs(tabs,Date.UTC(2026,9,1));
 assert.deepEqual(result.map(t=>t.title),['Liste Fall 2022','Spring 2023','Wochenplan Summer 2024','Aniplan Winter  2025','Aniplan Herbst 2025 OGs','Guckplan Summer 2026']);
 assert.deepEqual(result.map(t=>t.legacy),[false,true,false,false,false,false]);
 assert.equal(result[0].gid,1);
});
test('unprefixed historical tabs require actual scheduling evidence',()=>{
 const good={people:['Member'],day:'Mo.',time:'19:30'};
 assert.equal(isLegacyWatchPlan({shows:[good]}),true);
 assert.equal(isLegacyWatchPlan({shows:[{...good,day:''}]}),false);
 assert.equal(isLegacyWatchPlan({shows:[{...good,time:''}]}),false);
 assert.equal(isLegacyWatchPlan({shows:[{...good,people:[]}]}),false);
});

test('core OGs plan wins; MAG subgroup does not fill gaps in the main archive',()=>{
 const titles=['Herbst 2025','Guckplan Herbst 2025','Aniplan Herbst 2025 OGs','Scuff Aniplan Herbst 2025 MAG','Winter 2026 MAG','Scuff Winter 2026 MAG','Aniplan Winter 2026 MAG','Kopie von Aniplan Herbst 2025 OGs'];
 const result=chooseArchiveTabs(titles.map((title,gid)=>({title,gid})),Date.UTC(2026,9,1));
 assert.deepEqual(result.map(t=>t.title),['Aniplan Herbst 2025 OGs']);
 assert.equal(result[0].legacy,false);
});
