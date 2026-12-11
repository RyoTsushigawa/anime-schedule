import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('../season-preview.js',import.meta.url),'utf8');
const tool=readFileSync(new URL('../tools/trailers.mjs',import.meta.url),'utf8');
const a=source.indexOf('function runsOn('),b=source.indexOf('async function prepareShows(',a);
const runsOn=new Function('PV_SEASONS','PV_MONTHS',source.slice(a,b)+'\nreturn runsOn;')(/^(Winter|Frühling|Sommer|Herbst)\s+(20\d{2})$/i,{winter:0,'frühling':3,sommer:6,herbst:9});
const tab={name:'Winter 2027'};

test('a show that started more than a month before the season runs on; late-December premieres stay new',()=>{
 assert.equal(runsOn(tab,new Date(2026,10,6)),true,'Devils\' Crest, 06.11.2026');
 assert.equal(runsOn(tab,new Date(2026,9,3)),true);
 assert.equal(runsOn(tab,new Date(2026,11,27)),false,'Spirit Circle, 27.12.2026');
 assert.equal(runsOn(tab,new Date(2027,0,8)),false);
 assert.equal(runsOn(tab,null),false,'no date: not hidden');
 assert.equal(runsOn({name:'Liste'},new Date(2020,0,1)),false);
});
test('the trailer tool gives such shows no trailer either',()=>{
 assert.match(tool,/started < tab\.start - 30 \* DAY\) Object\.assign\(s, \{ video: null, skip: 'carryover' \}\)/);
 assert.match(tool,/english: s\.english, start: s\.start/);
});
