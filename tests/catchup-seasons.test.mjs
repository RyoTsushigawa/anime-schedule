import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_SOURCE } from './app-source.mjs';
// source is matched with its whitespace collapsed, so formatting doesn't break the check
const flat = s => s.replace(/\s+/g, ' ');

const source = APP_SOURCE;
function extract(name) {
 const start = source.indexOf('function ' + name + '(');
 assert.ok(start >= 0, name + ' exists');
 const begin = source.indexOf('{', start);
 let depth = 0;
 for (let i = begin; i < source.length; i++) {
  if (source[i] === '{') depth++;
  else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
 }
 throw Error('Unclosed function: ' + name);
}
const implementation = ['catchupSeasonKey','catchupEarlySeason','catchupSeasonLabel','episodeDates','catchupSeasonGroups'].map(extract).join('\n');
const group = new Function('rows','offset','lag','status',`
 const streamsDe = {release: {1: {offset, lag}}, status};
 const lagOf = () => lag;
 ${implementation}
 return catchupSeasonGroups(rows);
`);
const at = (year, month, day) => Date.UTC(year, month - 1, day, 16) / 1000;
const show = (id, first, out, next, started) => ({
 m: {id, startDate: started, nextAiringEpisode: next},
 first, out, since: 0, nextAt: 0, progress: first - 1, missing: false, links: []
});

test('splits unwatched episodes at the summer/autumn boundary, newest season first', () => {
 const next = {episode: 4, airingAt: at(2026, 10, 21)};
 const result = group([show(1, 1, 3, next, {year: 2026, month: 7, day: 1})], 0, 0);
 assert.deepEqual(result.map(s => [s.label,s.rows.map(r => [r.first,r.out])]), [
  ['Herbst 2026', [[2,3]]],
  ['Sommer 2026', [[1,1]]]
 ]);
 assert.equal(result.reduce((n,g) => n + g.rows.reduce((a,r) => a+r.out-r.first+1,0),0),3);
});

test('finished anime without airing timestamps falls back to its start season', () => {
 const result = group([
  show(2, 6, 8, null, {year: 2026, month: 7, day: 12}),
  show(3, 1, 2, null, {year: 2026, month: 10, day: 5})
 ],0,0);
 assert.deepEqual(result.map(x => x.label),['Herbst 2026','Sommer 2026']);
 assert.deepEqual(result[1].rows.map(x => [x.first,x.out]),[[6,8]]);
});

test('a Berlin midnight boundary uses local time and unknown seasons sort last', () => {
 const next = {episode: 2, airingAt: Date.UTC(2026,8,30,22,30) / 1000 + 7*86400};
 const result = group([
  show(1,1,1,next,{year:2026,month:9}),
  show(4,1,1,null,null)
 ],0,0);
 assert.deepEqual(result.map(g=>g.label),['Herbst 2026','Season unbekannt']);
});

test('keeps each anime independent and never modifies the original backlog rows', () => {
 const row = show(1,1,3,{episode:4,airingAt:at(2026,10,21)},{year:2026,month:7,day:1});
 const original = structuredClone(row);
 const result = group([row],0,0);
 assert.deepEqual(row,original);
 assert.equal(result[0].rows[0].m,row.m);
 assert.equal(result[0].rows[0].out,3);
 assert.equal(result[1].rows[0].out,1);
});

test('season bulk action stops at that season’s final episode, not a newer one', () => {
 const sourceFns = ['seasonWatchTargets'].map(extract).join('\n');
 const targets = new Function('rows',sourceFns+'\nreturn seasonWatchTargets(rows);');
 const autumn = show(1,4,7,null,{year:2026,month:10,day:1});
 autumn.progress=1;
 const summer = show(1,2,3,null,{year:2026,month:7,day:1});
 summer.progress=1;
 assert.deepEqual(targets([summer]),[{mediaId:1,progress:3,add:false}]);
 assert.deepEqual(targets([autumn]),[{mediaId:1,progress:7,add:false}]);
 assert.deepEqual(targets([summer,summer]),[{mediaId:1,progress:3,add:false}]);
});

test('season bulk action includes not-listed anime and ignores already-watched ones',()=>{
 const fn = new Function('rows',extract('seasonWatchTargets')+'\nreturn seasonWatchTargets(rows);');
 const a=show(2,1,4,null,{year:2026,month:7});
 a.missing=true;
 const b=show(3,2,3,null,{year:2026,month:7});
 b.progress=3;
 assert.deepEqual(fn([a,b]),[{mediaId:2,progress:4,add:true}]);
});

test('only the current season has no header; older or multiple seasons retain headers',()=>{
 const fn = new Function('groups','now',extract('catchupSeasonKey')+'\n'+extract('showCatchupSeasonHeaders')+
  '\nreturn showCatchupSeasonHeaders(groups,now);');
 const now=at(2026,11,11);
 assert.equal(fn([{key:'2026-3'}],now),false);
 assert.equal(fn([{key:'2026-2'}],now),true);
 assert.equal(fn([{key:'2026-3'},{key:'2026-2'}],now),true);
 assert.equal(fn([{key:'unknown'}],now),true);
 assert.equal(fn([],now),true);
});

test('per-season action and ungrouped view retain watched controls',()=>{
 assert.match(flat(source),/data-mark-season=/);
 assert.match(flat(source),/>Season gesehen ✓</);
 assert.match(flat(source),/markAllStart'\)\.hidden = !canBulk \|\| !rows\.length \|\| selecting/);
 assert.match(flat(source),/seasonWatchTargets\(g\.rows\)/);
 assert.match(flat(source),/if \(hideSeasonHeader\) return/);
 assert.match(flat(source),/const content = listedHtml \+/);
 assert.match(flat(source),/remaining\.map\(show\)\.join\(''\)/);
 assert.match(flat(source),/change\(mediaId, \{ ?progress, status: add \? 'CURRENT' : undefined ?\}\)/);
});

test('a show that starts just before the new season is in that season from its first episode', () => {
 const labels = (next, started, out = 3) => group([show(1, 1, out, next, started)], 0, 0).map(g => g.label);
 assert.deepEqual(labels({episode: 2, airingAt: at(2027, 1, 6)}, {year: 2026, month: 12, day: 30}, 1), ['Winter 2027']);
 assert.deepEqual(labels({episode: 4, airingAt: at(2026, 10, 18)}, {year: 2026, month: 9, day: 27}), ['Herbst 2026']);
 // finished, no dates: by its start
 assert.deepEqual(labels(null, {year: 2026, month: 9, day: 28}), ['Herbst 2026']);
 // two weeks and no more, and only at the end of a season
 assert.deepEqual(labels(null, {year: 2026, month: 9, day: 16}), ['Sommer 2026']);
 assert.deepEqual(labels(null, {year: 2026, month: 11, day: 30}), ['Herbst 2026']);
});

// a show's LiveChart dates: [episode, year, month, day]
const dated = (airings, facts) => ({1: {airings: airings.map(([episode, ...day]) => ({episode, at: at(...day)})), airingStatus: facts}});
const parts = (m, out, status, lag = 0) => {
 const row = show(1, 1, out, m.next, m.start);
 Object.assign(row.m, {status: m.status || 'FINISHED', endDate: m.end, episodes: m.episodes});
 return group([row], 0, lag, status).map(g => [g.label, g.rows[0].first, g.rows[0].out, g.rows.length]);
};
const autumn = {start: {year: 2026, month: 10, day: 3}, end: {year: 2026, month: 12, day: 19}, episodes: 12};

test('reruns and dubs after the finale do not move old episodes into the next season', () => {
 // episode 7 again on 2 January, and after the finale only reruns are left
 const reruns = dated([[11, 2026, 12, 12], [12, 2026, 12, 19], [5, 2026, 12, 20], [7, 2027, 1, 2]]);
 assert.deepEqual(parts(autumn, 12, reruns), [['Herbst 2026', 1, 12, 1]]);
 assert.deepEqual(parts(autumn, 12, dated([[8, 2027, 1, 9], [9, 2027, 1, 16]])), [['Herbst 2026', 1, 12, 1]]);
 // also before AniList says FINISHED
 assert.deepEqual(parts({...autumn, status: 'RELEASING', end: null}, 12, reruns), [['Herbst 2026', 1, 12, 1]]);
 // a show behind Japan really has its last episodes in January
 assert.deepEqual(parts(autumn, 12, dated([[11, 2026, 12, 26], [12, 2027, 1, 2], [13, 2027, 1, 9]]), 1),
  [['Winter 2027', 11, 12, 1], ['Herbst 2026', 1, 10, 1]]);
});

test('a finished show over two seasons is split by its dates', () => {
 const long = {start: {year: 2026, month: 7, day: 8}, end: {year: 2026, month: 12, day: 16}, episodes: 24};
 const split = [['Herbst 2026', 14, 24, 1], ['Sommer 2026', 1, 13, 1]];
 assert.deepEqual(parts(long, 24, dated([[23, 2026, 12, 9], [24, 2026, 12, 16]])), split);
 // LiveChart no longer has its dates: evenly from the first to the last day
 assert.deepEqual(parts(long, 24, {}), split);
 // all at once stays one season
 assert.deepEqual(parts({...long, end: long.start}, 24, {}), [['Sommer 2026', 1, 24, 1]]);
});

test('the next episode is shown at the newest season of a split show only', () => {
 const row = {...show(1, 1, 3, {episode: 4, airingAt: at(2026, 10, 21)}, {year: 2026, month: 7, day: 1}), nextAt: at(2026, 10, 21)};
 assert.deepEqual(group([row], 0, 0).map(g => g.rows[0].nextAt), [at(2026, 10, 21), 0]);
});
