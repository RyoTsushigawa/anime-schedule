import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../museum.js',import.meta.url),'utf8');
const start=source.indexOf('function perspectiveShows('),end=source.indexOf('function museumStats()',start);
const {perspectiveShows,perspectiveLabels,getShows,setPartner}=new Function('const norm=s=>s.toLowerCase(); let perspective="",partner="";'+source.slice(start,end)+'return {perspectiveShows,perspectiveLabels,getShows,setPartner:p=>{partner=p;}};')();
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

const chronicleStart=source.indexOf('const WEEKDAY='),chronicleEnd=source.indexOf('const label=show',chronicleStart);
const {fromChronicle,currentPeople}=new Function(source.slice(chronicleStart,chronicleEnd)+'return {fromChronicle,currentPeople};')();
const {planMeanings}=await import('../tools/chronicle.mjs');
test('finished plans only: no season list, no running season; list seasons keep the shows someone wanted',()=>{
 const show=(title,e,extra)=>({title,e,...extra});
 const seasons=fromChronicle({seasons:[
  {key:'fall-2023',name:'Herbst 2023',start:'2023-10-01',notes:['kein eigener Guckplan'],plan:{gid:'5',source:'list',timed:true,people:['A','B'],shows:[show('Voted',['Nein','Vielleicht']),show('Nobody',['Nein',''])]}},
  {key:'fall-2025',name:'Herbst 2025',start:'2025-10-01',plan:{gid:'7',source:'plan',timed:true,people:['A','B'],shows:[show('Kept',['Ja','Allein'],{weekday:'mi',time:'19:00',alt:'Kept EN'}),show('Gone',['try','Default'],{dropped:true})]}},
  {key:'winter-2027',name:'Winter 2027',start:'2027-01-01',plan:null},
  {key:'fall-2026',name:'Herbst 2026',start:'2026-10-01',plan:{gid:'9',source:'plan',people:[],shows:[show('Now',[])]}},
 ].map(s=>s.plan?{...s,plan:planMeanings(s.plan)}:s)},Date.UTC(2026,9,1));
 assert.deepEqual(seasons.map(s=>s.title),['Herbst 2023','Herbst 2025']);
 assert.deepEqual(seasons[0].shows.map(s=>[s.title,s.people]),[['Voted',['B']]]);
 assert.equal(seasons[0].legacy,true);assert.deepEqual(seasons[0].notes,['kein eigener Guckplan']);
 assert.deepEqual(seasons[1].shows[0],{title:'Kept',english:'Kept EN',day:'Mi.',weekday:'mi',start:'',time:'19:00',dropped:false,people:['A','B']});
 assert.equal(seasons[1].shows[1].dropped,true);assert.deepEqual(seasons[1].shows[1].people,['A']);
 assert.equal(seasons[1].gid,'7');
});
test('the real Chronicle: every finished season from 2020 on, no MAG or draft tab',async()=>{
 const {readFileSync}=await import('node:fs');
 const seasons=fromChronicle(JSON.parse(readFileSync(new URL('../chronicle.json',import.meta.url),'utf8')),Date.UTC(2026,9,1));
 assert.equal(seasons[0].title,'Frühling 2020');assert.equal(seasons.at(-1).title,'Sommer 2026');
 assert.ok(seasons.some(s=>s.title==='Herbst 2021'));
});
test('perspective: the active members of the newest plan, MaRyo with Marvin and Ryo; no past or helper columns',async()=>{
 const {readFileSync}=await import('node:fs');
 const people=currentPeople(JSON.parse(readFileSync(new URL('../chronicle.json',import.meta.url),'utf8')));
 assert.ok(people.includes('MaRyo')&&people.includes('Marvin')&&people.includes('Ryo'));
 for(const gone of ['Beschreibung','Maria','Sophie','Surfer Boi','Alex'])assert.ok(!people.includes(gone),gone);
 assert.deepEqual(currentPeople({seasons:[{plan:{people:['A (feat X)','B','MaRyo'],who:['A','B','MaRyo'],hiddenPeople:['B']}},{plan:null}]}),['A','MaRyo','Marvin','Ryo']);
});
test('plan history: one line per change, long lists folded, slot changes readable',()=>{
 const start=source.indexOf('const WEEKDAY='),end=source.indexOf('async function drawHistory',start);
 const {changeLines}=new Function(source.slice(start,end).replace(/function renderDetails[\s\S]*$/,'')+'return {changeLines};')();
 const lines=changeLines({dropped:['A','B'],returned:['C'],moved:[{title:'D',from:{weekday:'mi',time:'19:00'},to:{weekday:'do',time:'20:00'}},{title:'E',from:{slot:'1'},to:{slot:'2'}}],
  entries:[{title:'F',person:'MaRyo',from:'Ja',to:'Vielleicht'}],people:{hidden:['Maria']}},t=>t==='A'?'A EN':t);
 assert.deepEqual(lines,[{text:'2 Anime gedroppt',more:['A EN','B']},{text:'C wieder im Plan',more:null},{text:'D: Mi. 19:00 → Do. 20:00'},{text:'MaRyo · F: Ja → Vielleicht'},{text:'Maria inaktiv'}]);
 const many=changeLines({entries:[1,2,3,4].map(i=>({title:'T',person:'P'+i,from:'',to:'Ja'}))},t=>t);
 assert.equal(many[0].text,'4 Einträge geändert');assert.equal(many[0].more[0],'P1 · T: leer → Ja');
});

test('Zeitmaschine: the same weekday 52 weeks back, from that season, shows with people only, by time',()=>{
 const zs=source.indexOf('const DAY_KEYS='),ze=source.indexOf('function renderTimeMachine',zs);
 const tab={start:Date.UTC(2025,9,1),shows:[
  {title:'Late',weekday:'mi',time:'21:00',people:['A']},{title:'Early',weekday:'mi',time:'19:00',people:['B']},
  {title:'Empty',weekday:'mi',time:'20:00',people:[]},{title:'Other day',weekday:'do',time:'19:00',people:['A']},
  {title:'Starts later',weekday:'mi',time:'20:30',start:'2026-01-07',people:['A']}]};
 const {timeMachineDay}=new Function('archive','const norm=s=>s.toLowerCase(); let perspective="";'+source.slice(source.indexOf('function perspectiveShows('),source.indexOf('function museumStats()'))+source.slice(zs,ze)+'return {timeMachineDay};')([tab]);
 const day=timeMachineDay(1,new Date(2026,11,16));
 assert.equal(day.date.toISOString().slice(0,10),'2025-12-17');
 assert.deepEqual(day.shows.map(s=>s.title),['Early','Late']);
 assert.equal(timeMachineDay(2,new Date(2026,11,16)),null);
});
test('F2: with a second person only the shows both had in the plan stay',()=>{
 const two={shows:[{title:'Both',people:['Belly','Rei']},{title:'Belly only',people:['Belly']},{title:'Rei only',people:['Rei']}]};
 setPartner('Rei');
 try{assert.deepEqual(perspectiveShows(two,'Belly'),[two.shows[0]]);}finally{setPartner('');}
 assert.equal(perspectiveShows(two,'Belly').length,2);
});
test('F1: any archived date; older plans write the start as "4.10" (in January: the next year)',()=>{
 const zs=source.indexOf('const DAY_KEYS='),ze=source.indexOf('function renderTimeMachine',zs);
 const tab={start:Date.UTC(2023,9,1),shows:[
  {title:'Old style',weekday:'mi',time:'20:00',start:'4.10',people:['A']},
  {title:'Not yet',weekday:'mi',time:'21:00',start:'20.11',people:['A']},
  {title:'January',weekday:'mi',time:'22:00',start:'10.1.',people:['A']}]};
 const {timeMachineAt,startIso}=new Function('archive','const norm=s=>s.toLowerCase(); let perspective="",partner="";'+source.slice(source.indexOf('function perspectiveShows('),source.indexOf('function museumStats()'))+source.slice(zs,ze)+'return {timeMachineAt,startIso};')([tab]);
 assert.equal(startIso('10.1.',tab),'2024-01-10');
 assert.deepEqual(timeMachineAt(new Date('2023-11-15T00:00:00Z')).shows.map(s=>s.title),['Old style']);
 assert.equal(timeMachineAt(new Date('2023-11-16T00:00:00Z')),null);
});

// N3: Reihen by title, English and Japanese titles linked
{
 const s=source.indexOf('// N3: one Reihe'),e=source.indexOf('const yearSpan=',s);
 const run=archive=>new Function('archive','const norm=t=>String(t||"").toLocaleLowerCase("de").normalize("NFKD").replace(/[^a-z0-9]+/g,"");const label=x=>x.english||x.title;const getShows=t=>t.shows;'+source.slice(s,e)+'return {seriesKey,franchises};')(archive);
 const tab=(y,m,shows)=>({title:'Guckplan '+y+'.'+m,start:Date.UTC(y,m,1),shows});
 test('Reihen: seasons of one series over the years, not one show across New Year',()=>{
  const {seriesKey,franchises}=run([
   tab(2023,9,[{title:"Sousou no Frieren",english:"Frieren: Beyond Journey's End"},{title:'Gnosia'}]),
   tab(2024,0,[{title:'Gnosia'}]),
   tab(2026,0,[{title:'Sousou no Frieren 2nd Season',english:'Frieren S2'}]),
  ]);
  assert.equal(seriesKey('My Hero Academia Season 7'),seriesKey('My Hero Academia FINAL SEASON'));
  assert.equal(seriesKey('Mission: Yozakura Family Season 2'),seriesKey('Mission: Yozakura Family'));
  const all=franchises();
  assert.equal(all.length,1);
  assert.equal(all[0].seasons.length,2);
  assert.deepEqual([...all[0].years],[2023,2026]);
 });
}

// S8/V7 and V2/V3: what became of a season, and today's members through the seasons
const {outcomes,groupTimeline,graves,fill}=new Function("const document={};const stripSeason=s=>s;const norm=t=>String(t||'').toLowerCase();"+
 source.slice(source.indexOf("const FORMER="),source.indexOf('function currentPeople('))+
 'const label=show=>show.english||show.title;let archive=[],regulars=[],perspective="",partner="";'+
 source.slice(source.indexOf('function perspectiveShows('),source.indexOf('function perspectiveLabels('))+
 source.slice(source.indexOf('function getShows('),source.indexOf('// N3: one Reihe'))+
 source.slice(source.indexOf('function startIso('),source.indexOf('// F1: any day'))+
 source.slice(source.indexOf('const make='),source.indexOf('function renderOutcomes('))+
 source.slice(source.indexOf('const GRAVE_YES='),source.indexOf('let graveSeason='))+
 'return {outcomes,groupTimeline,graves,fill:(a,r)=>{archive=a;regulars=r;}};')();
test('season outcome: planned and dropped per season from Herbst 2024 on, few against many Zusagen',()=>{
 const s=(title,people,extra={})=>({title,people,start:'',...extra});
 fill([
  {title:'Sommer 2024',start:Date.UTC(2024,6,1),source:'plan',shows:[s('Old',['A'],{dropped:true})]},
  {title:'Herbst 2024',start:Date.UTC(2024,9,1),source:'plan',shows:[s('X',['A'],{dropped:true}),s('Y',['A','B','C']),s('Z',['A','B'])]},
 ],[]);
 const {seasons,few,many}=outcomes();
 assert.deepEqual(seasons.map(x=>[x.tab.title,x.planned,x.dropped]),[['Herbst 2024',3,1]]);
 assert.deepEqual([few,many],[{planned:2,dropped:1},{planned:1,dropped:0}]);
});
test('group timeline: MaRyo joins the old columns, the first show is the earliest premiere, no leftovers or past names',()=>{
 const s=(title,people,start)=>({title,people,start});
 fill([
  {title:'Herbst 2021',start:Date.UTC(2021,9,1),source:'plan',shows:[s('Late',['Ryo'],'9.10'),s('First',['Marvin'],'2.10'),s('Leftover',['Ryo'],'2021-07-01'),s('Theirs',['Past'],'1.10')]},
  {title:'Winter 2022',start:Date.UTC(2022,0,1),source:'plan',shows:[s('One',['MaRyo','B'],'2022-01-05'),s('Two',['B'],'2022-01-05')]},
 ],['MaRyo','Marvin','Ryo','B']);
 const {people}=groupTimeline();
 assert.deepEqual(people.map(p=>[p.person,p.since.title,p.first,p.cells.map(c=>c.count)]),[['MaRyo','Herbst 2021',['First'],[3,1]],['B','Winter 2022',['One','Two'],[0,2]]]);
});
test('graveyard: finished plans from Herbst 2024 on, two Zusagen or more, and a resurrection when a later plan has it again',()=>{
 const s=(title,people,extra={})=>({title,people,start:'',...extra}),gone={dropped:true};
 const plan=(title,y,m,shows,source='plan')=>({title,key:title,start:Date.UTC(y,m,1),source,shows});
 fill([
  plan('Sommer 2024',2024,6,[s('Unmarked',['A','B'],gone)]),
  plan('Herbst 2024',2024,9,[s('Back',['A','B'],gone),s('Solo',['A'],gone),s('Kept',['A','B'])]),
  plan('Winter 2025',2025,0,[s('Back',['A']),s('Twice',['A','B'],gone)]),
  plan('Frühling 2025',2025,3,[s('Twice',['A','B'],gone)]),
 ],[]);
 const all=graves();
 assert.deepEqual(all.map(g=>[g.tab.title,g.stones.map(x=>[x.show.title,x.back?.title])]),
  [['Frühling 2025',[['Twice',undefined]]],['Winter 2025',[['Twice',undefined]]],['Herbst 2024',[['Back','Winter 2025']]]]);
 assert.ok(all.every(g=>g.stones.every(x=>x.text)));
});
