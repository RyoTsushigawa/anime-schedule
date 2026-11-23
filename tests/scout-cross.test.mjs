import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lookup, compactMatch, relevantSchedule } from '../tools/scout-cross-fetch.mjs';
import { otherTeamAppearances, clubName } from '../scout-context.mjs';

const player = name => ({name,nr:'7',goals:1});
const side = (name,players=[]) => ({name,players});
const main={matches:[{
  id:'100',date:'2026-11-01',group:'Bezirksoberliga Männer B',
  home:side('SG Musterstadt II',[player('Beispiel, Toni')]),
  away:side('SG Gast',[player('Gast, Peter')]),
}]};

test('cross-staffel collector selects matches for known clubs only',()=>{
  const clubs=lookup(main);
  assert(clubs.has('sg musterstadt'));
  assert(relevantSchedule({home:'SG Musterstadt',away:'SV Anderweitig'},clubs));
  assert(relevantSchedule({home:'SV Anderweitig',away:'SG Musterstadt III'},clubs));
  assert(!relevantSchedule({home:'SV Anderweitig',away:'HC Sonstwo'},clubs));
});

test('cross-staffel stored evidence only contains already scouted player names',()=>{
  const clubs=lookup(main);
  const cross={
    id:'200',meeting:'8389999',result:'26:24',date:'2026-11-20',group:'Oberliga männliche Jugend A',
    home:side('SG Musterstadt',[player('Beispiel, Toni'),player('Anderer, Jugendspieler')]),
    away:side('SV Sonstwo',[player('Sonstwo, Spieler')])
  };
  const compact=compactMatch(cross,clubs);
  assert.deepEqual(compact.home.players,[{name:'Beispiel, Toni'}]);
  assert.deepEqual(compact.away.players,[]);
  assert.equal(compact.result,'26:24');
  assert.equal(compact.meeting,'8389999');
  assert(!JSON.stringify(compact).includes('Anderer, Jugendspieler'));
});

test('nonmatching cross-staffel report is excluded instead of publishing whole roster',()=>{
  const clubs=lookup(main);
  const cross={id:'200',meeting:'839',date:'2026-11-20',
    home:side('SG Musterstadt',[player('Anderer, Jugendspieler')]),
    away:side('Other',[player('Andere, Name')])};
  assert.equal(compactMatch(cross,clubs),null);
});

test('same abbreviated club name is distinct for youth and Ü40 by competition',()=>{
  const extra=[
    {id:'201',date:'2026-11-20',group:'Oberliga männliche Jugend A',
      home:side('SG Musterstadt',[player('Beispiel, Toni')]),away:side('Other')},
    {id:'202',date:'2026-11-21',group:'Oberliga Alte Herren Ü40',
      home:side('SG Musterstadt',[player('Beispiel, Toni')]),away:side('Other')},
    {id:'203',date:'2026-11-22',group:'Bezirksliga Männer B',
      home:side('SG Musterstadt III',[player('Beispiel, Toni')]),away:side('Other')}
  ];
  const result=otherTeamAppearances([...main.matches,...extra],'SG Musterstadt II','Beispiel, Toni');
  assert(result.other.some(t=>t.team.includes('(A-Jugend)')));
  assert(result.other.some(t=>t.team.includes('(Ü40)')));
  assert(result.other.some(t=>t.team==='SG Musterstadt III'));
  assert.equal(result.other.length,3);
  assert.equal(clubName('SG Musterstadt männliche Jugend A'),clubName('SG Musterstadt II'));
});

test('cross-group config identifies real nuLiga pages without duplicating the base league',()=>{
  const cross=JSON.parse(readFileSync(new URL('../scout-cross-groups.json',import.meta.url),'utf8'));
  // All ten leagues highlighted for Rei on the HVBerlin 2026/27 league page.
  const marked = {
    '495134': 'Oberliga Männer',
    '495145': 'Verbandsliga Männer',
    '495186': 'Landesliga Männer A',
    '495165': 'Landesliga Männer B',
    '495194': 'Bezirksoberliga Männer A',
    '495168': 'Bezirksliga Männer A',
    '495093': 'Bezirksliga Männer B',
    '495170': 'Oberliga männliche Jugend A',
    '495149': 'Oberliga Alte Herren Ü32',
    '495167': 'Oberliga Alte Herren Ü40'
  };
  assert.equal(cross.length,10);
  assert.deepEqual(Object.fromEntries(cross.map(g=>[g.group,g.name])),marked);
  assert(!cross.some(g=>g.group==='495171'));
  assert.equal(new Set(cross.map(g=>g.group)).size,cross.length);
  assert(cross.some(g=>/Jugend A/.test(g.name)));
  assert(cross.some(g=>/Ü32/.test(g.name)));
  assert(cross.some(g=>/Ü40/.test(g.name)));
});
