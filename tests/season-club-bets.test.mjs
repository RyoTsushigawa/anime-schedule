import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BET_TARGET_OPTIONS,BET_MAX,BET_EARLY_MAX,BET_MIN,BET_SHOWS} from '../boerse-core.mjs';
// The Season Club places the season bets with the Börse's targets, odds and stake limits.
const club=readFileSync(new URL('../season-club.js',import.meta.url),'utf8');
test('the Season Club offers exactly the Börse bet targets and odds',()=>{
 const list=JSON.parse(club.match(/const BET_TARGETS=(\[.*?\]\]);/)[1].replace(/'/g,'"'));
 assert.deepEqual(list,BET_TARGET_OPTIONS.map(o=>[o.kind,o.target,o.odds]));
});
test('the Season Club stake limits match the helper',()=>{
 assert.match(club,new RegExp(`BET_LIMITS=\\{end:${BET_MAX},early:${BET_EARLY_MAX}\\},BET_MIN=${BET_MIN},BET_SHOWS=${BET_SHOWS}`));
});
