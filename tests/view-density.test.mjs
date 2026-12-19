import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('each Plan view remembers its own card density without overwriting the old default', async () => {
  const p = await openPage({ storage: { density: 'compact' } });
  try {
    const view = name => p.run("setView(" + JSON.stringify(name) + ")");
    const density = value => p.run("setChoice('density', " + JSON.stringify(value) + ")");
    const body = p.document.body;
    assert.ok(body.classList.contains('dense'));
    assert.equal(p.$('densityScope').textContent, 'Kartendichte · Zeitplan');
    density('comfortable');
    view('catchup');
    assert.ok(body.classList.contains('dense'), 'existing preference is the initial fallback');
    density('text');
    view('pace');
    assert.ok(body.classList.contains('dense'));
    assert.ok(!body.classList.contains('text-only'));
    density('comfortable');
    view('catchup');
    assert.ok(body.classList.contains('text-only'));
    assert.equal(p.$('densityScope').textContent, 'Kartendichte · Catch-up');
    view('week');
    assert.ok(!body.classList.contains('dense'));
    assert.ok(!body.classList.contains('text-only'));
    assert.equal(p.window.localStorage.getItem('density'), 'compact');
    assert.equal(p.window.localStorage.getItem('densityWeek'), 'comfortable');
    assert.equal(p.window.localStorage.getItem('densityCatchup'), 'text');
    assert.equal(p.window.localStorage.getItem('densityPace'), 'comfortable');
  } finally { await p.settle(400); p.close(); }
});

test('density preference restores in the selected view and switching views updates the controls', async () => {
  const p = await openPage({ storage: { view: 'pace', density: 'compact', densityPace: 'text', densityWeek: 'comfortable' } });
  try {
    assert.ok(p.document.body.classList.contains('text-only'));
    assert.equal(p.$('densityScope').textContent, 'Kartendichte · Other');
    p.run("setView('week')");
    assert.equal(p.document.querySelector('[data-set="density"][data-value="comfortable"]').getAttribute('aria-pressed'), 'true');
    assert.ok(!p.document.body.classList.contains('dense'));
  } finally { await p.settle(400); p.close(); }
});
