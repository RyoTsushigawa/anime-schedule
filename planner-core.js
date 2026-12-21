// Watch planner, part 1 of 2: the constants and the solver (context, cost, start, search). No page or storage access;
// planner.js (loaded after it) holds the settings, the data loading and the page. Both share one global scope.
const PLAN_DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const PLAN_DAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const SHEET_DAYS = ['Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.', 'So.'];
const SLOT_LENGTH = 30;
const MAX_SLOTS = 24;
const PLAN_COST = { hard: 10000000, gap: 250, gapSquared: 40, weekGap: 30, delay: 12, keep: 2, stay: 30, away: 100, slot: 4, late: 10 };
const MOVE_COST = { ok: 0, rarely: 100, never: PLAN_COST.hard };
const BREAK_WEIGHT = { protect: 3, normal: 1, fine: 0.2 };
const BREAK_LABEL = { protect: '★', normal: '', fine: '☕' };
const LATE_FROM = 23 * 60;
const MAX_SIDE_BY_SIDE = 3;
const EVERYONE = '*';
function planContext(data) {
const everyone = data.people.reduce((mask, p, b) => mask | (1 << b), 0);
const maskOf = person => person === EVERYONE ? everyone : data.people.includes(person) ? 1 << data.people.indexOf(person) : 0;
const standard = minutesOf(planStarts.standard) ?? 19 * 60;
const starts = PLAN_DAYS.map((day, d) => minutesOf(planStarts.days[d]) ?? standard);
const manual = (planBusy || []).filter(e => (!data.calendarBusy || e.note !== 'Abwesend (wiederkehrend)') && !(data.busyFrom && endedBusy(e.note, data.busyFrom)));
const busy = [...manual, ...(data.calendarBusy || [])].map(e => ({ mask: maskOf(e.person), all: e.person === EVERYONE, away: e.person !== EVERYONE && /^Abwesend/.test(e.note || '') && !/wiederkehrend/.test(e.note), day: Number(e.day), from: minutesOf(e.from), to: minutesOf(e.to) }))
// one-off absences only matter for a chosen week; the season's standing plan is not built on them
.filter(e => e.mask && !(e.away && typeof planWeek === 'string' && !planWeek));
const overlaps = (e, at) => e.from === null || e.to === null || (at < e.to && at + SLOT_LENGTH > e.from);
const times = starts.map((start, d) => {
const list = [];
for (let at = start; list.length < MAX_SLOTS; at += SLOT_LENGTH)
if (!busy.some(e => e.all && e.day === d && e.from !== null && e.to !== null && overlaps(e, at))) list.push(at);
return list;
});
const busyMask = times.map((list, d) => list.map(at => {
let mask = 0;
for (const [person, days] of Object.entries(planUnavailable)) if (days.includes(d)) mask |= maskOf(person);
for (const e of busy) if (!e.away && e.day === d && overlaps(e, at)) mask |= e.mask;
for (const [person, until] of Object.entries(planUntil))
if (minutesOf(until) !== null && at + SLOT_LENGTH > minutesOf(until)) mask |= maskOf(person);
return mask;
}));
// someone away just this week does not block the evening: the others watch, they catch up (a cost per show missed);
// recurring absences stay hard limits
const awayMask = times.map((list, d) => list.map(at => busy.reduce((mask, e) => e.away && e.day === d && overlaps(e, at) ? mask | e.mask : mask, 0)));
const fixed = data.shows.map(s => {
const f = planFixed.find(f => f.show === s.sheetTitle);
if (!f) return s.current && s.current.min === null && !s.current.slot ? { day: s.current.day, slot: null, dayOnly: true } : null;
const day = f.day === 'release' ? s.release?.day ?? s.current?.day ?? null : Number(f.day);
const slot = Number(f.slot) > 0 ? Number(f.slot) - 1 : null;
if (f.slot === 'none' && day !== null) return { day, slot: null, dayOnly: true };
return day === null && slot === null ? null : { day, slot };
});
const active = data.shows.map((s, i) => i).filter(i => !fixed[i]?.dayOnly);
const maxDelayDays = planMoves==='never' ? 0 : planMaxDelayDays;
const limits = {maxDelayDays,keepReleaseDay:planMoves==='never'};
const dayOnly = PLAN_DAYS.map((day,d)=>data.shows.map((s,i)=>i).filter(i=>{
 const f=fixed[i],s=data.shows[i];
 if(!f?.dayOnly)return false;
 return (releaseDayAllowed(s,f.day,limits) ? f.day : s.release.day)===d;
}));
const breakWeight = data.people.map(p => BREAK_WEIGHT[planBreaks[p]] ?? 1);
return { shows: data.shows, people: data.people, times, busy: busyMask, away: awayMask, fixed, active, dayOnly, breakWeight, moveCost: MOVE_COST[planMoves], keepReleaseDay:planMoves==='never', maxDelayDays };
}
// V1: "Seasonpläne" still lists last season's shows as appointments; one whose last known episode aired before
// the planned week no longer blocks anyone. Returns that last airing (ms) or 0. Words of 4+ letters, the first of
// the note and at least half of them in one title of streams-de.json.
const endedBusyCache = new Map();
function endedBusy(note, from) {
 const key = from + '|' + note;
 if (endedBusyCache.has(key)) return endedBusyCache.get(key);
 const words = t => String(t || '').toLowerCase().split(/[^a-z0-9äöüß]+/).filter(w => w.length >= 4);
 const own = words(note);
 let last = 0;
 if (own.length) for (const status of Object.values(typeof streamsDe === 'object' && streamsDe?.status || {})) {
  const at = [...(status.airings || []), ...(status.next ? [status.next] : [])].map(a => a.at * 1000).filter(Number.isFinite);
  if (!at.length || Math.max(...at) >= from) continue;
  if ((status.titles || []).some(t => { const w = words(t); return w.includes(own[0]) && own.filter(x => w.includes(x)).length * 2 >= own.length; })) { last = Math.max(...at); break; }
 }
 endedBusyCache.set(key, last);
 return last;
}
function planCost(plan, ctx, details = false) {
const { shows, times, people, busy, fixed, moveCost, breakWeight, keepReleaseDay } = ctx;
let cost = 0, breakMinutes = 0, moved = 0;
const weeklyWait = Array(people.length).fill(0);
const lastStart = Array(people.length);
const personBreaks = details ? people.map(() => []) : null;
const problems = details ? [] : null;
const conflicts = details ? [] : null;
const conflict = (day, slot, show, reason, text = reason) => {
 problems.push(text);
 conflicts.push({day,slot,show,reason});
};
for (let d = 0; d < 7; d++) {
const slots = plan[d];
lastStart.fill(-Infinity);
cost += PLAN_COST.slot * slots.length;
if (slots.length > times[d].length) {
 cost += PLAN_COST.hard;
 if (details) conflict(d, times[d].length, null, 'Mehr Slots als im verfügbaren Planungszeitraum',
  `${PLAN_DAYS_SHORT[d]}: mehr Slots als im verfügbaren Planungszeitraum`);
}
for (let k = 0; k < slots.length; k++) {
const start = planSlotTime(times[d], k);
if (start >= LATE_FROM) cost += PLAN_COST.late;
let inSlot=0;
// the optimizer keeps to MAX_SIDE_BY_SIDE; more side by side by hand is allowed, so it is no conflict to show
if(slots[k].length>MAX_SIDE_BY_SIDE)cost+=PLAN_COST.hard;
for (const i of slots[k]) {
const s = shows[i];
const overlap=inSlot&s.mask;
if(overlap&&!shortPair(slots[k],shows)){
 cost+=PLAN_COST.hard;
 if(details){
  const names=people.filter((p,b)=>overlap&(1<<b));
  const reason=`${names.join(', ')} ${names.length===1?'schaut':'schauen'} in diesem Slot schon eine Serie`;
  conflict(d,k,i,reason,`${s.title}: ${reason}`);
 }
}
inSlot|=s.mask;
const clash = s.mask & busy[d][Math.min(k, MAX_SLOTS - 1)];
for (let miss = s.mask & (ctx.away?.[d][Math.min(k, MAX_SLOTS - 1)] || 0) & ~clash; miss; miss &= miss - 1) cost += PLAN_COST.away;
if (clash) {
cost += PLAN_COST.hard;
if (details) {
 const names=people.filter((p,b)=>clash&(1<<b));
 const reason=`${names.join(', ')} ${names.length===1?'kann':'können'} ${clock(start)} nicht`;
 conflict(d,k,i,reason,`${s.title}: ${reason} (${PLAN_DAYS_SHORT[d]})`);
}
}
if (s.release) {
if (s.episodes === 1 && d < s.release.day) {
 cost += PLAN_COST.hard;
 if (details) conflict(d,k,i,`Special erst am ${PLAN_DAYS_SHORT[s.release.day]} verfügbar`,`${s.title}: Special erst am ${PLAN_DAYS_SHORT[s.release.day]} verfügbar`);
}
const delay = (d - s.release.day + 7) % 7;
if (delay === 0 && start < s.release.min) {
cost += PLAN_COST.hard;
if (details) conflict(d,k,i,`Release erst um ${clock(s.release.min)}`,`${s.title}: erst ab ${clock(s.release.min)} draußen`);
}
if (delay) {
 cost += PLAN_COST.delay * delay + moveCost; moved++;
 if (delay > maxReleaseDelay(ctx)) {
  cost += PLAN_COST.hard;
  if (details) {
   const reason = keepReleaseDay ? `Release am ${PLAN_DAYS_SHORT[s.release.day]} · „Nie verschieben“`
    : `${delay} Tage nach Release · maximal ${maxReleaseDelay(ctx)} erlaubt`;
   conflict(d,k,i,reason,`${s.title}: ${reason}`);
  }
 }
}
}
if (s.current && s.current.day !== d) cost += PLAN_COST.keep;
else if (s.current?.min != null && s.current.min !== start) cost += PLAN_COST.keep;
// V5: once there is a suggestion, a new run keeps each show on its day and slot unless that buys a real gain
const was = ctx.previous?.get(i);
if (was && (was.d !== d || was.k !== k)) cost += PLAN_COST.stay;
const f = fixed[i];
if (f && f.day !== null && f.day !== d) {
cost += PLAN_COST.hard;
if (details) {
 const reason = `Auf ${PLAN_DAYS_SHORT[f.day]} festgelegt` + (!releaseDayAllowed(s,f.day,ctx) ? ' · außerhalb der erlaubten Release-Tage' : '');
 conflict(d,k,i,reason,`${s.title}: ${reason}`);
}
}
if (f && f.slot !== null && f.slot !== k) {
cost += PLAN_COST.hard;
if (details) conflict(d,k,i,`Auf Slot ${f.slot + 1} festgelegt`,`${s.title}: auf Slot ${f.slot + 1} festgelegt`);
}
}
for (let viewers = inSlot; viewers; viewers &= viewers - 1) {
 const p = 31 - Math.clz32(viewers & -viewers);
 const from = lastStart[p] + SLOT_LENGTH;
 lastStart[p] = start;
 if (!Number.isFinite(from) || from >= start) continue;
 const minutes = start - from;
 const gaps = minutes / SLOT_LENGTH;
 cost += (PLAN_COST.gap * gaps + PLAN_COST.gapSquared * gaps * gaps) * breakWeight[p];
 weeklyWait[p] += gaps;
 breakMinutes += minutes;
 if (details) personBreaks[p].push({ day: d, from, to: start, minutes });
}
}
}
// An explicitly fixed, untimed show must also report an incompatible release day.
for (const [d, list] of (ctx.dayOnly || []).entries()) for (const i of list) {
 if (releaseDayAllowed(shows[i],d,ctx) && fixed[i]?.day===d) continue;
 cost += PLAN_COST.hard;
 if (details) conflict(d,null,i,'Festgelegter Tag außerhalb der erlaubten Release-Tage',`${shows[i].title}: Festgelegter Tag außerhalb der erlaubten Release-Tage`);
}
// Concentrating the same amount of waiting on one person costs more.
for (let p = 0; p < people.length; p++) cost += PLAN_COST.weekGap * weeklyWait[p] ** 2 * breakWeight[p];
return details ? { cost, breakMinutes, moved, personBreaks, problems, conflicts } : cost;
}
// V2: two short shows (up to 15 minutes) share one slot, one after the other, even with the same viewers
function shortPair(slot, shows) { return slot.length === 2 && !!shows[slot[0]].short && !!shows[slot[1]].short; }
function joins(slot, i, shows) { return slot.length < MAX_SIDE_BY_SIDE && (!slot.some(j => shows[j].mask & shows[i].mask) || shortPair([...slot, i], shows)); }
function planSlotTime(dayTimes, slot) {
 const last = dayTimes.length - 1;
 return dayTimes[Math.min(slot, last)] + SLOT_LENGTH * Math.max(0, slot - last);
}
function maxReleaseDelay(ctx) {
 return ctx.keepReleaseDay ? 0 : ctx.maxDelayDays ?? 3;
}
function releaseDayAllowed(show, day, ctx) {
 if (!show.release) return true;
 if (show.episodes === 1 && day < show.release.day) return false;
 return (day - show.release.day + 7) % 7 <= maxReleaseDelay(ctx);
}
function startPlan(ctx, shuffle) {
const plan = [[], [], [], [], [], [], []];
const order = ctx.active.slice();
if (shuffle) order.sort(() => Math.random() - 0.5);
for (const i of order) {
const s = ctx.shows[i];
let d = s.release ? s.release.day : s.current ? s.current.day : Math.floor(Math.random() * 7);
if (ctx.fixed[i]?.day != null && releaseDayAllowed(s,ctx.fixed[i].day,ctx)) d = ctx.fixed[i].day;
plan[d].push([i]);
}
for (const day of plan) day.sort((a, b) => (ctx.shows[a[0]].release?.min ?? 0) - (ctx.shows[b[0]].release?.min ?? 0));
for(let d=0;d<plan.length;d++){
 const open=[], fixed=[];
 for(const [i] of plan[d]){
  const k=ctx.fixed[i]?.slot;
  if(k==null){open.push([i]);continue;}
  while(fixed.length<=k)fixed.push([]);
  if(fixed[k].length<MAX_SIDE_BY_SIDE&&!fixed[k].some(j=>ctx.shows[j].mask&ctx.shows[i].mask))fixed[k].push(i);
  else open.push([i]);
 }
 for(const [i] of open){
  const show=ctx.shows[i];
  const k=ctx.times[d].findIndex((at,k)=>{
   const slot=fixed[k]||[];
   return (show.release?.day!==d||at>=show.release.min)&&!(ctx.busy[d][k]&show.mask)
    &&slot.length<MAX_SIDE_BY_SIDE&&!slot.some(other=>ctx.shows[other].mask&show.mask);
  });
  if(k<0){fixed.push([i]);continue;}
  while(fixed.length<=k)fixed.push([]);
  fixed[k].push(i);
 }
 plan[d]=fixed;
}
return plan;
}
function changePlan(plan, ctx) {
const { shows, active } = ctx;
if (!active.length) return null;
const next = plan.map(day => day.map(slot => slot.slice()));
const pickShow = () => active[Math.floor(Math.random() * active.length)];
const where = i => {
for (let d = 0; d < 7; d++)
for (let k = 0; k < next[d].length; k++)
if (next[d][k].includes(i)) return [d, k];
};
const slotMask = slot => slot.reduce((mask, i) => mask | shows[i].mask, 0);
const apart = slot => shortPair(slot, shows) || slot.reduce((sum, i) => sum + bits(shows[i].mask), 0) === bits(slotMask(slot));
const fits = (slot, i) => joins(slot, i, shows);
const r = Math.random();
if (r < 0.6) {
const i = pickShow();
const [d, k] = where(i);
next[d][k].splice(next[d][k].indexOf(i), 1);
if (!next[d][k].length) next[d].splice(k, 1);
const s = shows[i];
const pick = Math.random();
let to = ctx.fixed[i]?.day != null && releaseDayAllowed(s,ctx.fixed[i].day,ctx) ? ctx.fixed[i].day
: pick < 0.5 ? d : pick < 0.8 && s.release ? (s.release.day + Math.floor(Math.random() * 2)) % 7 : Math.floor(Math.random() * 7);
if (!releaseDayAllowed(s,to,ctx)) {
 const days = [0,1,2,3,4,5,6].filter(day=>releaseDayAllowed(s,day,ctx));
 to = days[Math.floor(Math.random()*days.length)];
}
const partners = next[to].flatMap((slot, j) => fits(slot, i) ? [j] : []);
if (partners.length && Math.random() < 0.45) next[to][partners[Math.floor(Math.random() * partners.length)]].push(i);
else next[to].splice(Math.floor(Math.random() * (next[to].length + 1)), 0, [i]);
} else if (r < 0.8) {
const d = Math.floor(Math.random() * 7);
if (next[d].length < 2) return null;
const a = Math.floor(Math.random() * next[d].length), b = Math.floor(Math.random() * next[d].length);
if (a === b) return null;
[next[d][a], next[d][b]] = [next[d][b], next[d][a]];
} else {
const a = pickShow(), b = pickShow();
const [da, ka] = where(a), [db, kb] = where(b);
if (da === db && ka === kb) return null;
if (!releaseDayAllowed(shows[a],db,ctx) || !releaseDayAllowed(shows[b],da,ctx)) return null;
const sa = next[da][ka], sb = next[db][kb];
sa[sa.indexOf(a)] = b;
sb[sb.indexOf(b)] = a;
if (!apart(sa) || !apart(sb)) return null;
}
return next;
}
// The last step: every show tried on every day, as its own slot or next to others, and every pair of slots of a
// day swapped; each change that lowers the cost is kept, until none does. The search alone often stops one
// move short of a better plan.
async function polishPlan(plan, ctx, isCurrent = () => true) {
const { shows, active } = ctx;
const copy = p => p.map(day => day.map(slot => slot.slice()));
const fits = (slot, i) => joins(slot, i, shows);
let best = copy(plan), bestCost = planCost(best, ctx), improved = true;
for (let round = 0; improved && round < 20; round++) {
 improved = false;
 for (const i of active) {
  await new Promise(resolve => setTimeout(resolve, 0));
  if (!isCurrent()) return null;
  const base = copy(best);
  const d0 = base.findIndex(day => day.some(slot => slot.includes(i)));
  if (d0 < 0) continue;
  const k0 = base[d0].findIndex(slot => slot.includes(i));
  base[d0][k0].splice(base[d0][k0].indexOf(i), 1);
  if (!base[d0][k0].length) base[d0].splice(k0, 1);
  const pin=ctx.fixed[i]?.day;
  const days = pin!=null && releaseDayAllowed(shows[i],pin,ctx) ? [pin] : [0,1,2,3,4,5,6].filter(day=>releaseDayAllowed(shows[i],day,ctx));
  for (const d of days) for (let k = 0; k <= base[d].length; k++) {
   const own = copy(base); own[d].splice(k, 0, [i]);
   const c = planCost(own, ctx);
   if (c < bestCost) { best = own; bestCost = c; improved = true; }
   if (k < base[d].length && fits(base[d][k], i)) {
    const beside = copy(base); beside[d][k].push(i);
    const c2 = planCost(beside, ctx);
    if (c2 < bestCost) { best = beside; bestCost = c2; improved = true; }
   }
  }
 }
 for (let d = 0; d < 7; d++) for (let a = 0; a < best[d].length; a++) for (let b = a + 1; b < best[d].length; b++) {
  const swapped = copy(best); [swapped[d][a], swapped[d][b]] = [swapped[d][b], swapped[d][a]];
  const c = planCost(swapped, ctx);
  if (c < bestCost) { best = swapped; bestCost = c; improved = true; }
 }
}
return best;
}
// Use the current Guckplan as a starting point only when every show is placed within the release-day limit.
function seedFromNow(ctx) {
const plan = currentPlan(ctx).plan.map(day => day.map(slot => slot.filter(i => ctx.active.includes(i))).filter(slot => slot.length));
const placed = new Set(plan.flat(2));
return ctx.active.every(i => placed.has(i)) && plan.every((day,d)=>day.every(slot=>slot.every(i=>releaseDayAllowed(ctx.shows[i],d,ctx)))) ? plan : null;
}
async function findPlan(ctx, onProgress, isCurrent = () => true) {
// six searches from different starts; each one's best plan is polished, the cheapest wins (then the current
// Guckplan, polished, if that is cheaper still). The search is 85 % of the progress bar, the polishing the rest.
const RUNS = 6, STEPS = 80000;
let best = null, bestCost = Infinity;
for (let run = 0; run < RUNS; run++) {
let plan = startPlan(ctx, run > 0);
let cost = planCost(plan, ctx);
let runBest = plan, runCost = cost;
let slice=performance.now();
for (let step = 0; step < STEPS; step++) {
if(step%256===0 && (step===0||performance.now()-slice>=14)){
 onProgress((run + .85 * step / STEPS) / RUNS);
 await new Promise(resolve=>setTimeout(resolve,0));
 if(!isCurrent())return null;
 slice=performance.now();
}
const temperature = 120 * Math.pow(0.2 / 120, step / STEPS);
const next = changePlan(plan, ctx);
if (!next) continue;
const c = planCost(next, ctx);
if (c <= cost || Math.random() < Math.exp((cost - c) / temperature)) {
plan = next; cost = c;
if (c < runCost) { runBest = next; runCost = c; }
}
}
const polished = await polishPlan(runBest, ctx, isCurrent);
if (polished === null) return null;
const c = planCost(polished, ctx);
if (c < bestCost) { best = polished; bestCost = c; }
}
best = best ?? startPlan(ctx, false);
for (const seed of [seedFromNow(ctx), ctx.previousPlan]) {
 if (!seed || !ctx.active.every(i => seed.some(day => day.some(slot => slot.includes(i))))) continue;
 const polished = await polishPlan(seed, ctx, isCurrent);
 if (polished === null) return null;
 const c = planCost(polished, ctx);
 if (c < bestCost) { best = polished; bestCost = c; }
}
onProgress(1);
return best;
}
function currentPlan(ctx) {
const timeOf = s => !s.current ? null
: s.current.min ?? (s.current.slot ? ctx.times[s.current.day][s.current.slot - 1] ?? null : null);
const days = PLAN_DAYS.map((day, d) => {
const today = ctx.shows.map((s, i) => ({ i, at: s.current?.day === d ? timeOf(s) : null })).filter(x => x.at !== null);
const times = [...new Set(today.map(x => x.at))].sort((a, b) => a - b);
return times.map(at => ({ at, shows: today.filter(x => x.at === at).map(x => x.i) }));
});
const dayOnly = PLAN_DAYS.map((day, d) => ctx.shows.map((s, i) => i).filter(i => ctx.shows[i].current?.day === d && timeOf(ctx.shows[i]) === null));
const plan = days.map(evening => {
const slots = [];
if (!evening.length) return slots;
for (const { at, shows } of evening) {
const k = Math.round((at - evening[0].at) / SLOT_LENGTH);
while (slots.length <= k) slots.push([]);
slots[k].push(...shows);
}
return slots;
});
const unplaced = ctx.shows.map((s, i) => i).filter(i => !ctx.shows[i].current);
return { days, plan, unplaced, dayOnly };
}
