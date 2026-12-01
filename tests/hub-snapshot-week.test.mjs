import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// The Plan leaves a small read-only copy of today for the optional Hub in the same browser.
test('the Hub snapshot (whole Plan) carries the rows, the group and today\'s delays', async t => {
  const p = await openPage();
  t.after(() => p.close());
  await p.settle(400);
  const snap = JSON.parse(p.storage()['hub.today.v1'] || 'null');
  assert.ok(snap, 'snapshot written');
  assert.ok(Array.isArray(snap.rows) && snap.rows.length, 'today\'s rows');
  assert.ok(snap.rows.every(r => typeof r.cover === 'string'), 'each row says which cover it had (or none)');
  assert.ok(Array.isArray(snap.people), 'the group');
  assert.ok(snap.people.every(x => typeof x.name === 'string'), 'people by name');
  assert.ok(Array.isArray(snap.delays), 'today\'s delays');
  assert.ok(Array.isArray(snap.days) && snap.days.some(d => d.date === snap.date), 'the shown days, today among them');
  assert.ok(snap.days.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Array.isArray(d.rows)), 'each day with its rows');
});
