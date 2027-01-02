import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';

const planner = readFileSync(new URL('../planner.js', import.meta.url), 'utf8');
const core = readFileSync(new URL('../planner-core.js', import.meta.url), 'utf8');
const section = (a,b) => planner.slice(planner.indexOf(a),planner.indexOf(b));
const mainFirst = section('function mainFirst(', '// Test mode:');
const people = ['A','B','C','D','E','F'];
const makeRow = (title, names, extra = {}) => ({romaji:title, english:title, tag:'Fr.', time:'20:00', slot:'3', votes:Object.fromEntries(people.map(p=>[p,names.includes(p)?'Ja':'Nein'])), ...extra});
const small = makeRow('Small', ['A','B']);
const large = makeRow('Large', ['C','D','E']);
const solo = makeRow('Solo', ['F']);
const hidden = makeRow('Other', [], {hidden:true, hiddenInSheet:true});
const special = makeRow('Special', ['A','B','C']);
const rows = [small,large,solo,hidden,special];
const sheet = {people, shows:rows};
const json = x => JSON.parse(JSON.stringify(x));

test('plannerData excludes single-person shows before scheduling, without deleting their votes', async () => {
 const lookup = runInNewContext(section('async function plannerData(', '// When a show starts')+'\nplannerData', {
  sheetCache:new Map(), mediaCache:new Map(), planTest:false, useListVotes:false, loadPlan:async()=>sheet, rememberColors:()=>{},
  showKey:s=>s.romaji, plannerAssets:Promise.resolve({}),
  plannerMedia:async shows=>{
   assert.deepEqual(json(shows.map(s=>s.romaji)),['Small','Special','Large']);
   return [{episodes:12},{episodes:1},{episodes:null}];
  },
  picks:(s,p)=>new Map(s.shows.filter(r=>r.votes[p]==='Ja').map(r=>[r,{tag:r.tag,time:r.time,slot:r.slot}])),
  dayIndex:()=>4, minutesOf:()=>1200, showStart:()=>null,
 });
 const data = await lookup({gid:'test',name:'Winter 2027'});
 assert.deepEqual(json(data.shows.map(s=>s.sheetTitle)),['Small','Large']);
 assert.deepEqual(json(data.shows.map(s=>s.people.length)),[2,3]);
 assert.ok(data.soloRows.has(solo));
 assert.equal(data.specials.length,1);
 assert.equal(data.specials[0].row,special);
 assert.equal(data.shows[1].episodes,null);
 assert.equal(data.sheet.shows[2].votes.F,'Ja');
 assert.equal(data.sheet.shows[2].time,'20:00');
});

test('export gives the larger group the main row, marks solo and one-off rows in Slot and hides only rows hidden by hand', () => {
 const build = runInNewContext(mainFirst+section('function guckplanRows(', 'async function downloadXlsx(')+'\nguckplanRows',{
  SHEET_DAYS:['Mo.','Di.','Mi.','Do.','Fr.','Sa.','So.'],
  planContext:()=>({dayOnly:Array.from({length:7},()=>[])}), planSlotTime:()=>1200, clock:()=> '20:00', resolveName:()=>null, WATCHES_ROW:/^(ja|vielleicht)$/i, shortPair:()=>false, OFF_PLAN:/^(solo|special)$/i,
 });
 const shows = [small,large].map(row=>({row,people:people.filter(p=>row.votes[p]==='Ja')}));
 const built = build({sheet,shows,tab:{name:'Winter 2027',list:true},soloRows:new Set([solo]),specials:[{row:special}]},[[],[],[],[],[[0,1]],[],[]],[]);
 assert.equal(built.rows[0].s.row,large);
 assert.equal(built.rows[0].hidden,false);
 assert.equal(built.rows[0].votes.A,'Small');
 assert.equal(built.rows[1].s.row,small);
 assert.equal(built.rows[1].hidden,false);
 const individual = built.rows.find(r=>r.s.row===solo);
 assert.equal(individual.hidden,false);
 assert.equal(individual.tag,'');
 assert.equal(individual.time,'');
 assert.equal(individual.slot,'Solo');
 assert.equal(individual.votes.F,'Ja');
 const oneOff = built.rows.find(r=>r.s.row===special);
 assert.equal(oneOff.hidden,false);
 assert.equal(oneOff.slot,'Special');
 assert.deepEqual(json(built.rows.filter(r=>r.hidden).map(r=>r.s.row.romaji)),['Other']);
 assert.equal(oneOff.time,'');
 assert.equal(oneOff.votes.A,'Ja');
});

test('collapsed table consistently shows the most-selected anime first, regardless of inserted or dragged order', () => {
 const html = readFileSync(new URL('../planner.html',import.meta.url),'utf8');
 const { window } = new JSDOM(html,{url:'https://example.test/planner.html',runScripts:'outside-only'});
 try {
  window.eval(`const $=id=>document.getElementById(id);
   const setSheetNicks=()=>{},withOwnReleases=s=>s,goodReleases=()=>[],esc=String,personStyle=()=>'',NIGHT_UNTIL=6,norm=s=>String(s||'').toLowerCase(),germanDate=d=>d.toLocaleDateString('de-DE');
   const parseTime=value=>/^[0-9]{2}:[0-9]{2}$/.test(value)?value.split(':').map(Number):null;
   const fetch=async()=>({json:async()=>({})});
   const guckplanTabs=async()=>[],sheetIndex=async()=>'';
   const tabSeason=t=>String(t?.name||'').replace('Guckplan ','');
   ${(core+planner).replace(/\nloadPlanner\(\);\s*$/,'')}
   const sheet=${JSON.stringify(sheet)};
   const fixture={tab:{gid:'test', name:'Guckplan Winter 2027'},people:sheet.people,sheet,soloRows:new Set([sheet.shows[2]]),specials:[{row:sheet.shows[4],title:'Special',people:['A','B','C'],episodes:1,releaseAt:1798718400}],shows:sheet.shows.slice(0,2).map(row=>({row,title:row.romaji,sheetTitle:row.romaji,people:sheet.people.filter(p=>row.votes[p]==='Ja'),mask:sheet.people.reduce((m,p,i)=>row.votes[p]==='Ja'?m|(1<<i):m,0)}))};
   tabs=[fixture.tab];planBusy=[];planView='table';
   $('planSetup').innerHTML=plannerSetup(fixture);
   globalThis.draw=slot=>showPlan(fixture,[[],[],[],[],[slot],[],[]]);
   draw([0,1]);`);
  const table = () => window.document.getElementById('planTable');
  const mainRow = () => table().querySelector('tbody tr.pt-pair:not(.pt-pair-more)');
  assert.match(mainRow().textContent,/Large/);
  assert.equal(table().querySelector('tr.pt-pair-more').hidden,true);
  assert.doesNotMatch(table().querySelector('tbody').textContent,/Solo|Special/);
  assert.match(window.document.getElementById('planOut').textContent,/Specials · nur in der Release-Woche.*Special.*1 Folge/s);
  window.draw([1,0]);
  assert.match(mainRow().textContent,/Large/);
  table().querySelector('[data-pt-open]').click();
  assert.equal(table().querySelector('tr.pt-pair-more').hidden,false);
  assert.match(table().querySelector('tr.pt-pair-more').textContent,/Small/);
 } finally {window.close();}
});

test('a confirmed single episode is scheduled only in its actual release week', () => {
 const weekTools=runInNewContext(section('let planWeek =','function plannerPublishedMedia(')+'\n({startWeeks, forWeek:(data,w)=>{planWeek=w;return forWeek(data);}})');
 const one={title:'One-off',episodes:1,releaseAt:Date.parse('2026-12-31T12:00:00Z')/1000};
 const weekly={title:'Weekly',episodes:12,start:Date.parse('2026-12-24T12:00:00Z')};
 const data={shows:[weekly],specials:[one]};
 assert.ok(weekTools.startWeeks(data).some(w=>w.week==='2026-12-28'));
 assert.deepEqual(json(weekTools.forWeek(data,'').shows.map(s=>s.title)),['Weekly']);
 assert.deepEqual(json(weekTools.forWeek(data,'2026-12-28').shows.map(s=>s.title)),['Weekly','One-off']);
 assert.deepEqual(json(weekTools.forWeek(data,'2027-01-04').shows.map(s=>s.title)),['Weekly']);
 assert.deepEqual(json(weekTools.forWeek(data,'2026-12-21').shows.map(s=>s.title)),['Weekly']);
});
