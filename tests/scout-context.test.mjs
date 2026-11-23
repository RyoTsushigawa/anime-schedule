import test from 'node:test';
import assert from 'node:assert/strict';
import { standings, positionWeight, weightedScouting, otherTeamAppearances, clubName } from '../scout-context.mjs';
import { analyse } from '../scout-core.mjs';
import { readFileSync } from 'node:fs';

const groups=[{name:'Männer',schedule:[
  {home:'SC Blau II',away:'SC Rot',result:'25:20',status:'gespielt'},
  {home:'SC Rot',away:'SC Blau II',result:'30:25',status:'gespielt'},
  {home:'SC Rot',away:'SC Grün',result:'40:20',status:'gespielt'},
  {home:'SC Blau II',away:'SC Grün',result:'35:20',status:'gespielt'},
  {home:'SC Rot',away:'SC Grün',result:'WH',status:'gewertet'},
  {home:'SC Rot',away:'SC Grün',result:'',status:'geplant'}
]}];
const player=(name,goals=0)=>({nr:'5',name,goals,sevenGoals:0,sevenTries:0,penalties:[],yellow:'',dq:false});
const match=(id,home,away,date='2026-11-20',goals=0)=>({
  id,group:'Männer',date,home:{name:home,players:[player('Muster, Max',goals)],officials:[]},
  away:{name:away,players:[],officials:[]},final:[goals+3,2],half:[2,1],events:[]
});

test('table uses only real played scores, ordered by points and goal difference',()=>{
  const rank=standings(groups,'SC Blau II');
  assert.deepEqual(rank.map(t=>[t.name,t.rank,t.points,t.played]),[
    ['SC Rot',1,4,3],['SC Blau II',2,4,3],['SC Grün',3,0,2]
  ]);
});

test('weighting follows current place and is bounded',()=>{
  assert.equal(positionWeight(1,3),1.2);
  assert.equal(positionWeight(2,3),1);
  assert(Math.abs(positionWeight(3,3)-0.8)<1e-10);
  assert.equal(positionWeight(null,3),1);
});

test('weighted goals reflect opposition and preserve raw averages',()=>{
 const m1=match('a','SC Blau II','SC Rot','2026-11-20',2);
 const m2=match('b','SC Blau II','SC Grün','2026-11-21',8);
 const a=analyse([m1,m2],'SC Blau II');
 const w=weightedScouting(a,standings(groups,'SC Blau II'));
 const max=a.players.find(p=>p.name==='Muster, Max');
 assert.equal(max.avg,5);
 assert(w.players[0].weightedAvg<5,'more goals against weaker side count less');
 assert.equal(w.rankedGames,2);
 assert.equal(a.players[0].avg,5,'original values unchanged');
});

test('same-club secondary teams are detected as possible, with last date',()=>{
 const ms=[
   match('1','SC Blau II','Other','2026-10-01'),
   match('2','SC Blau II','Other','2026-10-09'),
   match('3','SC Blau männliche Jugend A','Other','2026-11-18'),
   match('4','SC Blau Ü32','Other','2026-11-20'),
   match('5','SC Blau III','Other','2026-10-17'),
   match('6','SC Rot II','Other','2026-11-22'),
 ];
 assert.equal(clubName('SC Blau männliche Jugend A'),clubName('SC Blau II'));
 assert.equal(clubName('SC Blau Ü32'),clubName('SC Blau III'));
 const info=otherTeamAppearances(ms,'SC Blau II','Muster, Max');
 assert.equal(info.other.length,3);
 assert.equal(info.appearances.length,4);
 assert.equal(info.main,'SC Blau II');
 assert.equal(info.other.find(x=>x.team==='SC Blau Ü32').lastDate,'2026-11-20');
 assert(!info.other.some(x=>x.team==='SC Rot II'));
});

test('main team remains undetermined with sparse or tied evidence',()=>{
 const ms=[match('1','SC Blau II','Other'),match('2','SC Blau III','Other')];
 assert.equal(otherTeamAppearances(ms,'SC Blau II','Muster, Max').main,null);
});

test('real Scout reports and fixture names support the standings calculator',()=>{
 const d=JSON.parse(readFileSync(new URL('../scout-data.json',import.meta.url),'utf8'));
 const rank=standings(d.groups,'SG NARVA Berlin III');
 assert(rank.length>=10,'the real scheduled league should include opponents');
 assert(rank.every(x=>Number.isInteger(x.rank)&&x.rank>0));
 assert(d.matches.length>10);
});
