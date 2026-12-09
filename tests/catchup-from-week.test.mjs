import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Coming from the Zeitplan, the week's rows must not stay under the Catch-up tab while your list loads:
// a MyAnimeList list older than 10 minutes is fetched again, and while that was slow the schedule showed as Catch-up
test('switching from the week to Catch-up shows the loading line while the list is on its way, not the week', async () => {
  const opts = { storage: { malAccounts: JSON.stringify([{ provider: 'mal', name: 'Tester', token: 'x' }]), listProvider: 'mal', malActive: 'Tester' },
    malList: { 1: { status: 'watching', progress: 2 } } };
  const p = await openPage(opts);
  try {
    assert.ok(p.$('list').querySelector('[data-date] .row'), 'the week is shown first');
    p.advance(11 * 60000);
    opts.holdLists = true;
    await p.click(p.$('viewCatchup'), 800);
    assert.match(p.$('tabName').textContent, /^Catch-up/);
    assert.equal(p.$('list').querySelector('.row'), null);
    assert.match(p.$('list').textContent, /Lädt/);
  } finally { p.close(); }
});
