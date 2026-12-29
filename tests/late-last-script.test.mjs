import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
test('data that arrives before app-views.js has loaded does not break the first draw', async () => {
  const p = await openPage();
  try {
    p.run('globalThis.lateListView = listView; listView = undefined');
    await assert.doesNotReject(async () => p.run('load(true)'));
    p.run('listView = lateListView');
    await p.run('load()');
    assert.ok(p.$('list').querySelector('.row'));
  } finally { p.close(); }
});
