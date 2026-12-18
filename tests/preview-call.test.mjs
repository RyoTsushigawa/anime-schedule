import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

const call = p => p.$('list').querySelector('.weekline .preview-call');
const inMenu = p => p.$('miscMenu').querySelector('a[href="season-preview.html"]');

test('Season Preview stays in Mehr and is not shown as an inline pill', async () => {
  for (const now of [Date.UTC(2026, 11, 18, 11), Date.UTC(2026, 11, 23, 11), Date.UTC(2026, 11, 31, 11)]) {
    const p = await openPage({ now });
    try {
      assert.equal(call(p), null);
      assert.ok(inMenu(p));
      assert.equal(inMenu(p).hidden, false);
    } finally { p.close(); }
  }
});
