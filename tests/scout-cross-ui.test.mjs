import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui=readFileSync(new URL('../scout.mjs',import.meta.url),'utf8');
const css=readFileSync(new URL('../scout.css',import.meta.url),'utf8');
const start=ui.indexOf('function appearancesCard(');
const end=ui.indexOf('// goal difference over the game',start);
assert(start>=0 && end>start,'cross-team section exists');
const section=ui.slice(start,end);

test('cross-team player label comes from the original analyzed player object',()=>{
  assert.match(section,/player:p/);
  assert.match(section,/td\(shortName\(p\.player\.name\)/);
  assert.doesNotMatch(section,/td\(shortName\(p\.name\)/);
});

test('cross-team hint list does not insert a literal false entry',()=>{
  assert.match(section,/\.\.\.\(clubs\.length \? \[\] : \[/);
  assert.doesNotMatch(section,/!clubs\.length &&/);
});

test('mobile cross-team player labels stay visible while scrolling',()=>{
  assert.match(section,/scout-cross-team-table/);
  assert.match(css,/\.scout-cross-team-table th:first-child/);
  assert.match(css,/position:\s*sticky/);
  assert.match(css,/\.scout-cross-player-name/);
});
