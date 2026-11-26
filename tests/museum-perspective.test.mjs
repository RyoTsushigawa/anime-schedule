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
