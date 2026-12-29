import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Routes outside the ledger read plain KV, where ledger records (wallets, PINs, gifts, ...) are only old copies
// (the Gutschrift bug, Dec 2026). A new route goes into ledgerPaths unless it touches none of them: then add it here.
const OUTSIDE = ['/wordle-solver/access', '/wordle-solver/solve', '/health', '/source-health', '/discord/login', '/access',
  '/plan/drop/status', '/pc-run', '/internal/owner-games', '/internal/restore-check', '/buzzer', '/bets'];
test('every helper route is in the ledger or known to need none of its records', () => {
  const src = readFileSync(new URL('../workers/season-votes/index.js', import.meta.url), 'utf8');
  const routes = [...new Set([...src.matchAll(/path==='(\/[^']+)'/g)].map(m => m[1]))];
  const ledger = new Set([...src.match(/const ledgerPaths = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]));
  assert.deepEqual(routes.filter(r => !ledger.has(r)).sort(), [...OUTSIDE].sort());
});
