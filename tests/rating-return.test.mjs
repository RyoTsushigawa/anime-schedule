import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('Bewerten returns to Zeitplan with or without a connected list', async () => {
  const p = await openPage();
  try {
    for (const account of [null, { name: 'Test', provider: 'mal' }]) {
      p.$('viewScore').click();
      p.run(`auth = ${JSON.stringify(account)}; drawRateList()`);
      assert.equal(p.run("document.body.classList.contains('score')"), false);
      const back = p.$('list').querySelector('[data-back-to-week]');
      assert.ok(back);
      await p.click(back, 400);
      assert.equal(p.$('viewWeek').getAttribute('aria-pressed'), 'true');
      assert.equal(p.run('view'), 'week');
    }
  } finally { p.close(); }
});
