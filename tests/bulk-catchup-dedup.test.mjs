import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../app-catchup.js', import.meta.url), 'utf8');
const begin = source.indexOf('function seasonWatchTargets(rows) {');
const end = source.indexOf('\nfunction ', begin + 1);
assert(begin >= 0 && end > begin, 'seasonWatchTargets helper must exist');
const seasonWatchTargets = new Function(source.slice(begin, end) + '\nreturn seasonWatchTargets;')();

test('global Catch-up Alle ✓ uses the same deduplicated anime targets as season bulk', () => {
  assert.match(source, /catchupTargets = canBulk && shown === 'catchup' \? seasonWatchTargets\(rows\) : \[\];/);
});

test('anime spanning multiple seasons is saved once at its highest outstanding episode', () => {
  const rows = [
    {m:{id:100},out:5,progress:2,missing:false},
    {m:{id:100},out:12,progress:2,missing:false},
    {m:{id:101},out:7,progress:0,missing:true},
  ];
  assert.deepEqual(seasonWatchTargets(rows), [
    {mediaId:100,progress:12,add:false},
    {mediaId:101,progress:7,add:true},
  ]);
});

test('higher target wins even if lower season group comes after', () => {
  const rows = [
    {m:{id:42},out:18,progress:3,missing:false},
    {m:{id:42},out:9,progress:3,missing:false},
    {m:{id:42},out:14,progress:3,missing:false},
  ];
  assert.deepEqual(seasonWatchTargets(rows), [{mediaId:42,progress:18,add:false}]);
});

test('completed episodes and invalid ids are excluded', () => {
  assert.deepEqual(seasonWatchTargets([
    {m:{id:1},out:8,progress:8,missing:false},
    {m:{id:0},out:8,progress:0,missing:false},
    {m:{id:2},out:4,progress:2,missing:false},
  ]), [{mediaId:2,progress:4,add:false}]);
});
