import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Fewer AniList requests, so its limit of 30 a minute isn't reached as fast: a tick saves without asking first
// when the list was just loaded, and dropped and completed entries come in one request.
const auth = { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'fixture-only' }]), anilistActive: 'Tester', anilistUser: 'Tester' };
const list = { 1: { status: 'CURRENT', progress: 2 }, 3: { status: 'COMPLETED', progress: 12 }, 4: { status: 'DROPPED', progress: 3 } };
const count = (p, part) => p.calls.filter(c => c.query.includes(part)).length;

test('a tick right after the list loaded costs one AniList request, not two', async () => {
  const p = await openPage({ storage: auth, list });
  try {
    await p.click(p.$('viewCatchup'));
    const before = p.calls.length;
    await p.click(p.$('list').querySelector('.watch[data-media="1"]'), 300);
    const sent = p.calls.slice(before).map(c => c.query);
    assert.equal(sent.filter(q => q.includes('SaveMediaListEntry')).length, 1);
    assert.equal(sent.filter(q => q.includes('mediaListEntry { progress status score }')).length, 0, 'no read before the save');
    assert.equal(p.list[1].progress, 3);
  } finally { p.close(); }
});

test('dropped and completed entries arrive in one request', async () => {
  const p = await openPage({ storage: auth, list });
  try {
    await p.settle?.();
    assert.equal(count(p, 'status_in: [DROPPED, COMPLETED]'), 1);
    assert.equal(count(p, 'status: DROPPED'), 0);
    assert.equal(count(p, 'status: COMPLETED'), 0);
    assert.equal(p.run('knownEntries.get(4)?.status'), 'DROPPED');
  } finally { p.close(); }
});
