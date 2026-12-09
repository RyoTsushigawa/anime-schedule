import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_SOURCE } from './app-source.mjs';
// source is matched with its whitespace collapsed, so formatting doesn't break the check
const flat = s => s.replace(/\s+/g, ' ');

const source = APP_SOURCE;
function functionSource(name) {
 const start = source.indexOf('function ' + name + '(');
 assert.ok(start >= 0, name + ' exists');
 const open = source.indexOf('{', start);
 let level = 0;
 for (let i = open; i < source.length; i++) {
  if (source[i] === '{') level++;
  else if (source[i] === '}' && --level === 0) return source.slice(start, i + 1);
 }
 throw Error('Unclosed function ' + name);
}

test('skipped episodes become due when aired, while ordinary episodes retain the watch slot', () => {
 const evaluate = new Function('released', 'skip', [
  "const NIGHT_UNTIL=5;",
  "const moveFor=()=>skip?{skip:true}:null;",
  "const watchDay=()=>new Date((released+86400)*1000);",
  "const parseTime=()=>null;",
  "const isoDay=()=>'';",
  functionSource('dueAt'),
  "return dueAt(released, {tag:'Mo.'}, {romaji:'Example'});"
 ].join('\n'));
 const release = 1794360000;
 assert.equal(evaluate(release, true), release);
 assert.ok(evaluate(release, false) > release);
});

test('a skipped schedule row retains streaming links and the watched checkmark', () => {
 const pause = source.slice(source.indexOf('const pause = ('), source.indexOf('const rewatch = ('));
 assert.match(flat(pause), /skipped && alId \? linkButtons\(links \|\| \[\], alId, who\)/);
 assert.match(flat(pause), /skipped && alId && episode > 0/);
 assert.match(flat(pause), /watchButton\(alId, episode\)/);
 assert.match(flat(source), /skipped: true, show, slot, when, episode, alId: m\.id, links/);
});

test('absence skips retain watch links and media ID too', () => {
 assert.match(flat(source), /missing, maybe, alId: r\.m\?\.id, links: r\.links, who: r\.who/);
});

test('before 06:00 in Berlin, the watch evening and week still belong to Sunday',()=>{
 const helpers=source.slice(source.indexOf('const berlinWatchClock'),source.indexOf('const WEEK_CACHE_MS'));
 const evening = new Function('NIGHT_UNTIL',helpers+'\nreturn watchEvening;')(6);
 const at0030 = evening(new Date('2026-11-22T23:30:00Z'));
 const at0600 = evening(new Date('2026-11-23T05:00:00Z'));
 assert.deepEqual([at0030.getFullYear(),at0030.getMonth()+1,at0030.getDate()],[2026,11,22]);
 assert.equal(at0600.getDate(),23);
});
