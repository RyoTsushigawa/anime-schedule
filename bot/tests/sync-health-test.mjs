import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDelays, allMoves, scheduleSyncHealth } from '../features/site-delays.js';
import { loadStatusMetadata, metadata, metadataSyncHealth } from '../features/status-sync.js';

const realFetch = globalThis.fetch;
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('successful site sync stores data and timestamps; malformed response keeps last-good changes', async () => {
  try {
    globalThis.fetch = async () => response({ moves: [{ show: 'foo', skip: true }], delays: [], reasons: [] });
    await loadDelays(true);
    assert.equal(allMoves().length, 1);
    assert.ok(scheduleSyncHealth().lastSuccess > 0);
    globalThis.fetch = async () => response({ error: 'incomplete' });
    await loadDelays(true);
    assert.equal(allMoves().length, 1);
    assert.match(scheduleSyncHealth().lastError, /Invalid schedule response/);
  } finally { globalThis.fetch = realFetch; }
});

test('successful metadata sync records health; failed refresh retains earlier snapshot', async () => {
  try {
    globalThis.fetch = async url => url.endsWith('streams-de.json')
      ? response({ status: { '5': { titles: ['Example Anime'] } } })
      : response({ names: { '5': 'Example' } });
    await loadStatusMetadata(true);
    assert.equal(metadata().names['5'], 'Example');
    assert.ok(metadataSyncHealth().lastSuccess > 0);
    globalThis.fetch = async () => response({ unexpected: 1 });
    await loadStatusMetadata(true);
    assert.equal(metadata().names['5'], 'Example');
    assert.match(metadataSyncHealth().lastError, /Invalid metadata response/);
  } finally { globalThis.fetch = realFetch; }
});


test('simultaneous schedule sync requests share a single HTTP fetch', async () => {
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    globalThis.fetch = async () => {
      calls++;
      await gate;
      return response({ moves: [{ show: 'alpha', skip: true }], delays: [], absent: [] });
    };
    const a = loadDelays(true);
    const b = loadDelays(true);
    const c = loadDelays();
    assert.equal(calls, 1);
    release();
    await Promise.all([a, b, c]);
    assert.equal(calls, 1);
    assert.equal(allMoves()[0].show, 'alpha');
    await loadDelays();
    assert.equal(calls, 1, 'the cached response should not trigger a second request');
  } finally { globalThis.fetch = realFetch; }
});
