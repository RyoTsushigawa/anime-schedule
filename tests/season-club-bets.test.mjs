import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {BET_TARGET_OPTIONS,BET_MAX,BET_EARLY_MAX,BET_MIN,BET_SHOWS} from '../boerse-core.mjs';
// The Season Club places the season bets with the Börse's targets, odds and stake limits.
const club=vm.runInNewContext(readFileSync(new URL('../season-club-core.js',import.meta.url),'utf8')+'\n;({BET_TARGETS,BET_LIMITS,BET_MIN,BET_SHOWS})');
test('the Season Club offers exactly the Börse bet targets and odds',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(club.BET_TARGETS)),BET_TARGET_OPTIONS.map(o=>[o.kind,o.target,o.odds]));
});
test('the Season Club stake limits match the helper',()=>{
 assert.deepEqual({...club.BET_LIMITS,min:club.BET_MIN,shows:club.BET_SHOWS},{end:BET_MAX,early:BET_EARLY_MAX,min:BET_MIN,shows:BET_SHOWS});
});
