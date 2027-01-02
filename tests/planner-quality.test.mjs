import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('../planner-core.js', import.meta.url), 'utf8') + readFileSync(new URL('../planner.js', import.meta.url), 'utf8');
const section = (from, to) => source.slice(source.indexOf('function ' + from + '('), source.indexOf('function ' + to + '(')).replace(/async $/, '');

function publishedMetadata(anilist, setTimer = setTimeout) {
 const airing = {romaji:'Airing Title',english:'Airing Title',livechartId:'42',mal:'https://myanimelist.net/anime/500',short:false};
 const finished = {romaji:'Finished Title',english:'Finished Title',livechartId:'43',mal:'https://myanimelist.net/anime/501',short:false};
 const next = 2000000000;
 const context = {
  anilist, setTimeout:setTimer, clearTimeout, Date:{now:()=>next*1000},
  titleScore:(a,b)=>a.some(name=>b.includes(name)) ? 2 : 0,
  streamsDe:{
   release:{10:{offset:3600}},
   status:{
    10:{url:'https://www.livechart.me/anime/42',next:{at:next},airingStatus:{episodes:12}},
    11:{url:'https://www.livechart.me/anime/43',next:{at:next},airingStatus:{status:'FINISHED',episodes:12}},
   },
  },
 };
 const lookup = runInNewContext(section('plannerPublishedMedia', 'seasonplanRows') + '\nplannerMedia', context);
 return {lookup, airing, finished, next};
}

test('planner uses published release times without waiting for AniList or adding the streaming offset twice', async () => {
 const {lookup, airing, finished, next} = publishedMetadata(() => assert.fail('Unexpected live request'));
 const metadata = await lookup([airing, finished], [airing, finished]);
 assert.equal(metadata[0].releaseAt, next);
 assert.equal(metadata[0].idMal, 500);
 assert.equal(metadata[0].episodes, 12);
 assert.equal(metadata[1].releaseAt, 0);
 assert.equal(metadata[1].finished, true);
});

test('unresponsive AniList lookups leave enough published data to open the planner', async () => {
 const {lookup, airing, next} = publishedMetadata((query, variables, token, options) => {
  assert.equal(options.retries, 0);
  return new Promise(() => {});
 }, resolve => setTimeout(resolve, 1));
 const result = await lookup([airing, {romaji:'Unknown'}], [airing]);
 assert.equal(result[0].releaseAt, next);
 assert.equal(result[1], null);
});

test('planner reads the exact upcoming anime by MAL ID to detect a single episode', async () => {
 const show = {romaji:'Special',english:'Special'};
 const upcoming = {...show,mal:'https://myanimelist.net/anime/61968',premiere:2000000000,precision:4,short:false};
 const result = runInNewContext(section('plannerPublishedMedia','seasonplanRows')+'\nplannerMedia', {
  setTimeout,clearTimeout,Date:{now:()=>1999990000000},streamsDe:{},
  titleScore:(a,b)=>a.some(t=>t&&b.includes(t))?2:0,
  anilist:async (query,variables)=>{
   assert.match(query,/idMal_in/);
   assert.match(query,/episodes/);
   assert.deepEqual(JSON.parse(JSON.stringify(variables.ids)),[61968]);
   return {Page:{media:[{id:195448,idMal:61968,episodes:1,title:{romaji:'Special'}}]}};
  },
 });
 const [media] = await result([show],[upcoming]);
 assert.equal(media.episodes,1);
 assert.equal(media.releaseAt,upcoming.premiere);
});

test('a fuzzy search result with one episode cannot remove a different title from the weekly plan', async () => {
 const lookup = runInNewContext(section('plannerPublishedMedia','seasonplanRows')+'\nplannerMedia', {
  setTimeout,clearTimeout,streamsDe:{},titleScore:()=>1,
  anilist:async()=>({s0:{media:[{id:99,episodes:1,title:{romaji:'Different Special'}}]}}),
 });
 const [media] = await lookup([{romaji:'Weekly Show'}],[]);
 assert.equal(media.episodes,null);
});

test('planner seed preserves release-day availability and the exact slot for pinned shows', () => {
 const solver = runInNewContext(section('planCost', 'changePlan') + '\n({startPlan, planCost, planSlotTime})', {
  SLOT_LENGTH: 30, MAX_SLOTS: 5, MAX_SIDE_BY_SIDE: 3, LATE_FROM: 1380,
  PLAN_COST: {slot: 4, late: 10, hard: 10000000, delay: 12, keep: 2, gap: 60, gapSquared: 10, weekGap: 8},
  PLAN_DAYS_SHORT: ['Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.', 'So.'], clock: String
 });
 const ctx = {
  active: [0, 1], people: ['Belly'], breakWeight: [1], fixed: [null, {day: 0, slot: 4}],
  shows: [{title: 'Release', mask: 1, release: {day: 0, min: 1200}}, {title: 'Pinned', mask: 1}],
  times: Array.from({length: 7}, () => [1140, 1170, 1200, 1230, 1260]),
  busy: Array.from({length: 7}, () => [1, 0, 1, 0, 0]),
  keepReleaseDay: true, moveCost: 10000000
 };
 const plan = solver.startPlan(ctx, false);
 assert.deepEqual(JSON.parse(JSON.stringify(plan[0])), [[], [], [], [0], [1]]);
 assert.equal(solver.planCost(plan, ctx, true).problems.length, 0);
 const invalid = [[], [[0, 1]], [], [], [], [], []];
 const warnings = solver.planCost(invalid, ctx, true).problems.join('\n');
 assert.match(warnings, /Nie verschieben/);
 assert.match(warnings, /Belly schaut in diesem Slot schon eine Serie/);
 plan[0].push([0]);
 assert.match(solver.planCost(plan, ctx, true).problems.join('\n'), /mehr Slots als im verfügbaren Planungszeitraum/);
 assert.equal(solver.planSlotTime(ctx.times[0], 5), 1290);
});

test('one-off specials cannot wrap to an earlier day of their release week', () => {
 const planCost=runInNewContext(section('planCost','startPlan')+'\nplanCost',{
  SLOT_LENGTH:30,MAX_SLOTS:5,MAX_SIDE_BY_SIDE:3,LATE_FROM:1380,
  PLAN_COST:{slot:4,late:10,hard:10000000,delay:12,keep:2,gap:60,gapSquared:10,weekGap:8},
  PLAN_DAYS_SHORT:['Mo.','Di.','Mi.','Do.','Fr.','Sa.','So.'],clock:String,
 });
 const ctx={shows:[{title:'Special',episodes:1,mask:1,release:{day:3,min:1140}}],people:['A'],fixed:[null],breakWeight:[1],moveCost:0,
 times:Array.from({length:7},()=>[1140]),busy:Array.from({length:7},()=>[0])};
 assert.match(planCost([[[0]],[],[],[],[],[],[]],ctx,true).problems.join(' '),/Special erst am Do/);
 assert.equal(planCost([[],[],[],[[0]],[],[],[]],ctx,true).problems.length,0);
});
test('planner counts real waiting time and spreads equivalent breaks across the group', () => {
 const planCost = runInNewContext(section('planCost', 'startPlan') + '\nplanCost', {
  SLOT_LENGTH:30, MAX_SLOTS:5, MAX_SIDE_BY_SIDE:3, LATE_FROM:1380,
  PLAN_COST:{slot:4,late:10,hard:10000000,delay:12,keep:2,gap:60,gapSquared:10,weekGap:8}
 });
 const masks = [1,4,1,2,2,1,4,1,2,2];
 const ctx = {
  shows:masks.map(mask=>({mask})), people:['One','Two','Three'], fixed:[], breakWeight:[1,1,1],
  times:Array.from({length:7},()=>[1140,1170,1200,1230,1260]),
  busy:Array.from({length:7},()=>[0,0,0,0,0]),
 };
 const crowded = [[[0],[1],[2],[3],[4]],[[5],[6],[7],[8],[9]],[],[],[],[],[]];
 const shared = [[[0],[1],[2],[3],[4]],[[5],[7],[8],[6],[9]],[],[],[],[],[]];
 const first = planCost(crowded,ctx,true), second = planCost(shared,ctx,true);
 assert.equal(first.breakMinutes,60);
 assert.equal(second.breakMinutes,60);
 assert.ok(second.cost < first.cost);
 ctx.times[0] = [1140,1175,1215,1245,1275];
 const gap = planCost([[[0],[],[2]],[],[],[],[],[],[]],ctx,true);
 assert.deepEqual(JSON.parse(JSON.stringify(gap.personBreaks)), [[{day:0,from:1170,to:1215,minutes:45}],[],[]]);
});

function optimizer(changePlan) {
 return runInNewContext('async ' + section('findPlan', 'currentPlan') + '\nfindPlan', {
  startPlan: (_, shuffled) => shuffled ? 5 : 0,
  planCost: plan => plan, changePlan, polishPlan: async plan => plan, seedFromNow: () => null,
  Math: Object.assign(Object.create(Math), {random: () => 0}),
  performance: {now: () => 0}, setTimeout
 });
}

test('optimizer keeps a good starting proposal even when a worse candidate is accepted', async () => {
 assert.equal(await optimizer(plan => plan + 1)({}, () => {}), 0);
});

test('optimizer stops before making changes when its job is canceled', async () => {
 const findPlan = optimizer(() => assert.fail('Canceled job must not search'));
 assert.equal(await findPlan({}, () => {}, () => false), null);
});

test('canceling a rerun restores the previous proposal and unlocks the settings', async () => {
 const { window } = new JSDOM('<aside id="planSetup"></aside><div id="planOut"></div>', {runScripts:'outside-only'});
 try {
  window.eval(`const $ = id => document.getElementById(id);
   const planTest=false, previous=[[0]], planOutcome={tab:'test', plan:previous};
   let plannerRun=null, plannerLoadVersion=1, plannerSettingsVersion=1;
   const planContext=data=>data;
   const plannerCalendar=async()=>({});
   const setPlanActivity=()=>{};
   function showPlan(data, plan) { globalThis.restored=plan===previous; }
   const findPlan=async (ctx, progress, active)=>{await Promise.resolve(); return active()?[[1]]:null;};
   async ${section('generatePlan', 'showPlan')}
   globalThis.result=generatePlan({tab:{gid:'test'},shows:[0]});
   globalThis.setupLocked=$('planSetup').inert;
   $('planCancel').click();`);
  await window.result;
  assert.equal(window.setupLocked, true);
  assert.equal(window.restored, true);
  assert.equal(window.document.getElementById('planSetup').inert, false);
 } finally {
  window.close();
 }
});

test('planner starts with one schedule column and keeps rules, comparison, and secondary actions accessible', () => {
 const html = readFileSync(new URL('../planner.html', import.meta.url), 'utf8');
 const { window } = new JSDOM(html, { url:'https://example.test/planner.html', runScripts:'outside-only' });
 try {
  window.eval(`const $=id=>document.getElementById(id);
   const setSheetNicks=()=>{},withOwnReleases=s=>s, goodReleases=()=>[], esc=String, personStyle=()=>'', NIGHT_UNTIL=6;
   const parseTime=value=>/^[0-9]{2}:[0-9]{2}$/.test(value)?value.split(':').map(Number):null;
   const fetch=async()=>({json:async()=>({})});
   const guckplanTabs=async()=>[], sheetIndex=async()=>'';
   const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
   ${source.replace(/\nloadPlanner\(\);\s*$/, '')}
   const fixture={tab:{gid:'1',name:'Guckplan Winter 2027'},people:['Belly','Rei'],shows:[
    {title:'Release',sheetTitle:'Release',people:['Belly'],mask:1,release:{day:1,min:1200},current:{day:2,min:1140,slot:1}},
    {title:'Stable',sheetTitle:'Stable',people:['Rei'],mask:2,current:{day:0,min:1140,slot:1}},
    {title:'Companion',sheetTitle:'Companion',people:['Rei'],mask:2,current:{day:1,min:1140,slot:1}}
   ]};
   tabs=[fixture.tab];planBusy=[];
   $('planSetup').innerHTML=plannerSetup(fixture);bindPlannerSetup(fixture);
   showPlan(fixture,[[[1]],[[0,2]],[],[],[],[],[]]);`);
  const doc = window.document;
  const element = id => doc.getElementById(id);
  assert.equal(doc.querySelector('.plan-settings').open, false);
  assert.equal(element('planMaxDelayDays').value,'3');
  element('planMaxDelayDays').value='2';
  element('planMaxDelayDays').dispatchEvent(new window.Event('change'));
  assert.equal(window.localStorage.getItem('planMaxDelayDays'),'2');
  doc.querySelector('[data-moves="never"]').click();
  assert.equal(element('planMaxDelayDays').value,'0');
  assert.equal(element('planMaxDelayDays').disabled,true);
  doc.querySelector('[data-moves="rarely"]').click();
  assert.equal(element('planMaxDelayDays').value,'2');
  assert.equal(element('planMaxDelayDays').disabled,false);
  assert.equal(element('planChanges').open, false);
  assert.match(element('planPersonBreaks').textContent, /Belly.*Keine Pause/s);
  assert.equal(doc.querySelector('.plan-compare'), null);
  assert.match(element('planDay1').querySelector('.plan-slot-warnings').textContent,/Release erst um 20:00/);
  assert.ok(element('planDay1').querySelector('[data-plan-fix="0"]'));
  const scrolls = [];
  window.scrollTo = options => { scrolls.push(options.top); };
  doc.querySelector('header').getBoundingClientRect = () => ({bottom:64});
  element('planDay1').getBoundingClientRect = () => ({top:400});
  doc.querySelector('[data-plan-jump="1"]').click();
  assert.equal(doc.activeElement, element('planDay1'));
  assert.deepEqual(scrolls, [328]);
  const more = element('planVariants');
  more.click();
  assert.equal(element('planVariantMenu').hidden, false);
  element('planExport').click();
  assert.equal(element('planVariantMenu').hidden, true);
  assert.equal(element('planExportMenu').hidden, false);
  window.dispatchEvent(new window.KeyboardEvent('keydown', {key:'Escape'}));
  assert.equal(element('planExportMenu').hidden, true);
  doc.querySelector('[data-plan-view="compare"]').click();
  assert.ok(doc.querySelector('.plan-compare'));
  assert.ok(element('planDay0'));
  element('planOnlyChanges').click();
  assert.equal(element('planDay0'),null);
  assert.match(element('planDay1').querySelector('.pair').textContent,/Release.*Companion/s);
 } finally {
  window.close();
 }
});

test('the polish pass removes a break the search left: a show joins another slot', async () => {
 const solver = runInNewContext(section('planCost', 'changePlan') + '\nasync ' + section('polishPlan', 'seedFromNow') + '\n({planCost, polishPlan})', {
  SLOT_LENGTH: 30, MAX_SLOTS: 5, MAX_SIDE_BY_SIDE: 3, LATE_FROM: 1380, setTimeout,
  PLAN_COST: {slot: 4, late: 10, hard: 10000000, delay: 12, keep: 2, gap: 250, gapSquared: 40, weekGap: 30},
  PLAN_DAYS_SHORT: ['Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.', 'So.'], clock: String
 });
 // Ryo watches A and B, Mia watches C; A, C, B in a row gives Ryo a break in the middle
 const ctx = {
  active: [0, 1, 2], people: ['Ryo', 'Mia'], breakWeight: [1, 1], fixed: [null, null, null],
  shows: [{title: 'A', mask: 1}, {title: 'B', mask: 1}, {title: 'C', mask: 2}],
  times: Array.from({length: 7}, () => [1140, 1170, 1200, 1230, 1260]),
  busy: Array.from({length: 7}, () => [0, 0, 0, 0, 0]), keepReleaseDay: false, moveCost: 0
 };
 const start = [[[0], [2], [1]], [], [], [], [], [], []];
 assert.equal(solver.planCost(start, ctx, true).breakMinutes, 30);
 const polished = await solver.polishPlan(start, ctx);
 const after = solver.planCost(polished, ctx, true);
 assert.equal(after.breakMinutes, 0);
 assert.ok(after.cost < solver.planCost(start, ctx));
 // cancelled: null
 assert.equal(await solver.polishPlan(start, ctx, () => false), null);
});
