import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// H3: a newer published version reloads the Plan by itself once the tab is in the background, but never while
// something is unsaved or open (a dialog, Edit on, a pending change); the place on the page comes back after it.
async function setup() {
  const p = await openPage();
  p.run('globalThis.__reloads = 0; reloadPage = () => { __reloads++; }; updateWaiting = true;');
  let state = 'visible';
  Object.defineProperty(p.document, 'visibilityState', { get: () => state, configurable: true });
  p.hide = () => { state = 'hidden'; p.document.dispatchEvent(new p.window.Event('visibilitychange')); };
  return p;
}
test('in the background with nothing open: it reloads and keeps the place', async () => {
  const p = await setup();
  try {
    p.hide();
    assert.equal(p.run('__reloads'), 1);
    assert.ok(JSON.parse(p.window.sessionStorage.getItem('resumePlace')));
  } finally { p.close(); }
});
test('an open dialog or Edit on: no reload, the "Reload" offer stays', async () => {
  const p = await setup();
  try {
    p.document.querySelector('dialog').open = true;
    p.hide();
    p.document.querySelector('dialog').open = false;
    p.$('moveButtons').checked = true;
    p.hide();
    assert.equal(p.run('__reloads'), 0);
  } finally { p.close(); }
});
