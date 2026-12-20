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
const hidden = makeRow('Other', [], {hidden:true});
const rows = [small,large,solo,hidden];
const sheet = {people, shows:rows};
const json = x => JSON.parse(JSON.stringify(x));

test('plannerData excludes single-person shows before scheduling, without deleting their votes', async () => {
 const lookup = runInNewContext(section('async function plannerData(', '// When a show starts')+'\nplannerData', {
  sheetCache:new Map(), mediaCache:new Map(), planTest:false, loadPlan:async()=>sheet, rememberColors:()=>{},
  showKey:s=>s.romaji, plannerAssets:Promise.resolve({}),
  plannerMedia:async shows=>{
   assert.deepEqual(json(shows.map(s=>s.romaji)),['Small','Large']);
   return [];
  },
  picks:(s,p)=>new Map(s.shows.filter(r=>r.votes[p]==='Ja').map(r=>[r,{tag:r.tag,time:r.time,slot:r.slot}])),
  dayIndex:()=>4, minutesOf:()=>1200, showStart:()=>null,
 });
 const data = await lookup({gid:'test',name:'Winter 2027'});
 assert.deepEqual(json(data.shows.map(s=>s.sheetTitle)),['Small','Large']);
 assert.deepEqual(json(data.shows.map(s=>s.people.length)),[2,3]);
 assert.ok(data.soloRows.has(solo));
 assert.equal(data.sheet.shows[2].votes.F,'Ja');
 assert.equal(data.sheet.shows[2].time,'20:00');
});

test('export gives the larger group the visible main row and keeps solo votes in an unscheduled hidden row', () => {
 const build = runInNewContext(mainFirst+section('function guckplanRows(', 'async function downloadXlsx(')+'\nguckplanRows',{
  SHEET_DAYS:['Mo.','Di.','Mi.','Do.','Fr.','Sa.','So.'],
  planContext:()=>({dayOnly:Array.from({length:7},()=>[])}), planSlotTime:()=>1200, clock:()=> '20:00', resolveName:()=>null,
 });
 const shows = [small,large].map(row=>({row,people:people.filter(p=>row.votes[p]==='Ja')}));
 const built = build({sheet,shows,tab:{name:'Winter 2027',list:true},soloRows:new Set([solo])},[[],[],[],[],[[0,1]],[],[]],[]);
 assert.equal(built.rows[0].s.row,large);
 assert.equal(built.rows[0].hidden,false);
 assert.equal(built.rows[0].votes.A,'Small');
 assert.equal(built.rows[1].s.row,small);
 assert.equal(built.rows[1].hidden,true);
 const individual = built.rows.find(r=>r.s.row===solo);
 assert.equal(individual.hidden,true);
 assert.equal(individual.tag,'');
 assert.equal(individual.time,'');
 assert.equal(individual.slot,'');
 assert.equal(individual.votes.F,'Ja');
});

test('collapsed table consistently shows the most-selected anime first, regardless of inserted or dragged order', () => {
 const html = readFileSync(new URL('../planner.html',import.meta.url),'utf8');
 const { window } = new JSDOM(html,{url:'https://example.test/planner.html',runScripts:'outside-only'});
 try {
  window.eval(`const $=id=>document.getElementById(id);
   const esc=String,personStyle=()=>'',NIGHT_UNTIL=6,norm=s=>String(s||'').toLowerCase();
   const parseTime=value=>/^[0-9]{2}:[0-9]{2}$/.test(value)?value.split(':').map(Number):null;
   const fetch=async()=>({json:async()=>({})});
   const guckplanTabs=async()=>[],sheetIndex=async()=>'';
   const tabSeason=t=>String(t?.name||'').replace('Guckplan ','');
   ${(core+planner).replace(/\nloadPlanner\(\);\s*$/,'')}
   const sheet=${JSON.stringify(sheet)};
   const fixture={tab:{gid:'test', name:'Guckplan Winter 2027'},people:sheet.people,sheet,soloRows:new Set([sheet.shows[2]]),shows:sheet.shows.slice(0,2).map(row=>({row,title:row.romaji,sheetTitle:row.romaji,people:sheet.people.filter(p=>row.votes[p]==='Ja'),mask:sheet.people.reduce((m,p,i)=>row.votes[p]==='Ja'?m|(1<<i):m,0)}))};
   tabs=[fixture.tab];planBusy=[];planView='table';
   $('planSetup').innerHTML=plannerSetup(fixture);
   globalThis.draw=slot=>showPlan(fixture,[[],[],[],[],[slot],[],[]]);
   draw([0,1]);`);
  const table = () => window.document.getElementById('planTable');
  const mainRow = () => table().querySelector('tbody tr.pt-pair:not(.pt-pair-more)');
  assert.match(mainRow().textContent,/Large/);
  assert.equal(table().querySelector('tr.pt-pair-more').hidden,true);
  assert.doesNotMatch(table().querySelector('tbody').textContent,/Solo/);
  window.draw([1,0]);
  assert.match(mainRow().textContent,/Large/);
  table().querySelector('[data-pt-open]').click();
  assert.equal(table().querySelector('tr.pt-pair-more').hidden,false);
  assert.match(table().querySelector('tr.pt-pair-more').textContent,/Small/);
 } finally {window.close();}
});
