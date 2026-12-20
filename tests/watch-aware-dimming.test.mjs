import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('watch-aware dimming is optional, persisted and independent of chronological state', async () => {
  const p = await openPage();
  try {
    const setting = p.$('watchAwareDimming');
    assert.equal(setting.checked, false);
    assert.equal(p.document.body.classList.contains('watch-aware-dimming'), false);
    const row = p.document.createElement('div');
    row.className = 'row aired';
    row.dataset.fadeAt = '0';
    p.$('list').append(row);
    setting.checked = true;
    setting.dispatchEvent(new p.window.Event('change'));
    assert.equal(p.window.localStorage.getItem('watchAwareDimming'), '1');
    assert.equal(p.document.body.classList.contains('watch-aware-dimming'), true);
    assert.equal(row.classList.contains('aired'), true);
    setting.checked = false;
    setting.dispatchEvent(new p.window.Event('change'));
    assert.equal(p.window.localStorage.getItem('watchAwareDimming'), '0');
    assert.equal(p.document.body.classList.contains('watch-aware-dimming'), false);
  } finally { p.close(); }
});

test('the watch-aware preference restores on reload', async () => {
  const p = await openPage({ storage: { watchAwareDimming: '1' } });
  try {
    assert.equal(p.$('watchAwareDimming').checked, true);
    assert.equal(p.document.body.classList.contains('watch-aware-dimming'), true);
  } finally { p.close(); }
});
