import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// E4: votes in the season list that changed since its Guckplan was made
const src = readFileSync(new URL('../planner.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('const VOTE_WORDS'), src.indexOf('let useListVotes'));
const { voteChanges } = runInNewContext(code + '\n({voteChanges})', { norm: s => String(s || '').toLowerCase() });

test('only changed standard answers are listed, pointers to parallel shows are ignored', () => {
  const guck = { people: ['A', 'B', 'C'], shows: [
    { romaji: 'Alpha', votes: { A: 'Ja', B: 'Vielleicht', C: 'Beta Show' } },
    { romaji: 'Gamma', english: 'Gamma EN', votes: { A: 'Nein', B: '' } },
    { romaji: 'Only Here', votes: { A: 'Ja' } }
  ] };
  const list = { people: ['A', 'B', 'C', 'D'], shows: [
    { romaji: 'alpha', votes: { A: 'Ja', B: 'Nein', C: 'Nein', D: 'Ja' } },
    { romaji: 'Other', english: 'Gamma EN', votes: { A: 'Ja', B: 'Default' } }
  ] };
  const out = voteChanges(guck, list).map(c => `${c.title}|${c.person}|${c.from}|${c.to}`);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), ['Alpha|B|Vielleicht|Nein', 'Gamma EN|A|Nein|Ja']);
});
