import test from 'node:test';
import assert from 'node:assert/strict';
import { kvUsage } from '../tools/health-check.mjs';
// the free plan's daily KV limits, from Cloudflare's analytics (yesterday, account-wide)
const env = { CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a' };
const answer = (groups, ok = true) => async () => ({ ok, json: async () => ({ data: { viewer: { accounts: [{ kvOperationsAdaptiveGroups: groups }] } } }) });
const g = (actionType, requests) => ({ dimensions: { actionType }, sum: { requests } });
test('KV use: fine, warn at 80 %, error at the limit; no key or no access: not checked', async () => {
  const ok = await kvUsage(answer([g('write', 2), g('write', 1), g('list', 6), g('read', 22)]), env);
  assert.equal(ok.level, 'ok');
  assert.equal(ok.text, 'Schreiben 3/1.000 · Listen 6/1.000 · Löschen 0/1.000 · Lesen 22/100.000');
  const warn = await kvUsage(answer([g('list', 850)]), env);
  assert.equal(warn.level, 'warn');
  assert.ok(warn.fix);
  assert.equal((await kvUsage(answer([g('write', 1000)]), env)).level, 'error');
  assert.equal((await kvUsage(answer([]), {})).unchecked, true);
  assert.match((await kvUsage(async () => ({ ok: true, json: async () => ({ errors: [{ message: 'not authorized' }] }) }), env)).text, /darf die Nutzung nicht lesen/);
});
