import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('the season count behind an episode number is a real fraction and never invents unknown totals', async () => {
  const page = await openPage();
  try {
    assert.equal(page.run('episodeCountHint([6], 12)'), 'Staffelverlauf: Folge 6 von 12 (50 %)');
    assert.match(page.run('episodeCountHint([11, 12], 12)'), /100 %/);
    for (const args of ['[6], null', '[6], 0', '[6], undefined', '[6], 5', '[], 12', '[0], 12'])
      assert.equal(page.run(`episodeCountHint(${args})`), '', args);
    assert.ok(
      page.document.querySelector('#list .ep-num[title^="Staffelverlauf"]'),
      'weekly episodes carry it when the total is known'
    );
  } finally {
    page.close();
  }
});

test('the week ends with the fin, a single day does not', async () => {
  const page = await openPage();
  try {
    assert.ok(page.document.querySelector('#list .week-end'));
    await page.click(page.document.querySelector('.daystrip button'));
    assert.equal(page.document.querySelector('#list .week-end'), null);
  } finally {
    page.close();
  }
});
