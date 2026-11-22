import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('../planner.js', import.meta.url), 'utf8');
const section = (from, to) => source.slice(source.indexOf('function ' + from + '('), source.indexOf('function ' + to + '(')).replace(/async $/, '');

test('planner seed preserves release-day availability and the exact slot for pinned shows', () => {
 const solver = runInNewContext(section('planCost', 'changePlan') + '\n({startPlan, planCost, planSlotTime})', {
  SLOT_LENGTH: 30, MAX_SLOTS: 5, MAX_SIDE_BY_SIDE: 3, LATE_FROM: 1380,
  PLAN_COST: {slot: 4, late: 10, hard: 10000000, delay: 12, keep: 2, gap: 30, gapSquared: 6},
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

function optimizer(changePlan) {
 return runInNewContext('async ' + section('findPlan', 'currentPlan') + '\nfindPlan', {
  startPlan: (_, shuffled) => shuffled ? 5 : 0,
  planCost: plan => plan, changePlan,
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
