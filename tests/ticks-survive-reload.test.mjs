import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// No tick may silently get lost: a ticked finale (its show is then "Abgeschlossen") stays ticked after a reload, and a
// tick still waiting for the AniList pause is sent after one.
const auth = { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'fixture-only' }]), anilistActive: 'Tester', anilistUser: 'Tester' };
const tickOf = (p, id) => p.$('list').querySelector(`.watch[data-media="${id}"]`);
const reload = (p, opts = {}) => { const storage = p.storage(), list = p.list; p.close(); return openPage({ storage, list, ...opts }); };

test('a finished show on the list is ticked in the Plan', async () => {
  const p = await openPage({ storage: auth, list: { 1: { status: 'COMPLETED', progress: 12, score: 8 } } });
  try {
    assert.ok(tickOf(p, 1).classList.contains('done'));
    await p.click(tickOf(p, 1), 300);
    assert.ok(p.list[1].progress >= 3, 'a click takes back this episode, never the whole progress');
  } finally { p.close(); }
});

test('a finale ticked here stays ticked after a reload, also when AniList does not answer', async () => {
  let p = await openPage({ storage: auth, list: { 1: { status: 'CURRENT', progress: 3 }, 2: { status: 'CURRENT', progress: 1 } } });
  try {
    p.run('knownEpisodes = () => 4');
    await p.click(tickOf(p, 1), 300);
    assert.equal(p.list[1].status, 'COMPLETED');
    p = await reload(p);
    assert.ok(tickOf(p, 1).classList.contains('done'));
    p = await reload(p, { fail: new Set(['anilist']) });
    assert.equal(p.run('myProgress.get(1)'), 4);
    assert.equal(p.run('myProgress.get(2)'), 1);
  } finally { p.close(); }
});

test('a tick waiting for the AniList pause survives a reload and is sent', async () => {
  let p = await openPage({ storage: auth, list: { 1: { status: 'CURRENT', progress: 3 } } });
  try {
    p.run('aniLimit.until = Date.now() + 60000');
    await p.click(tickOf(p, 1), 100);
    assert.equal(p.list[1].progress, 3, 'not sent yet');
    p = await reload(p);
    assert.ok(tickOf(p, 1).classList.contains('queued'), 'shown as waiting');
    await p.run('flushTickQueue()');
    await p.settle(300);
    assert.equal(p.list[1].progress, 4);
    assert.equal(p.storage().tickQueueV1, undefined);
    assert.ok(tickOf(p, 1).classList.contains('done'));
  } finally { p.close(); }
});

test('"Alle gesehen" interrupted by a reload goes on; stopped on purpose it does not', async () => {
  const list = { 1: { status: 'CURRENT', progress: 3 }, 2: { status: 'CURRENT', progress: 1 } };
  let p = await openPage({ storage: auth, list });
  try {
    p.run('beginBulkSave(2, [{ mediaId: 1, progress: 4 }, { mediaId: 2, progress: 2 }]); endBulkSave()');
    assert.equal(p.storage().tickQueueV1, undefined);
    p.run('beginBulkSave(2, [{ mediaId: 1, progress: 4 }, { mediaId: 2, progress: 2 }])');
    p = await reload(p);
    await p.run('flushTickQueue()');
    await p.settle(300);
    assert.deepEqual([p.list[1].progress, p.list[2].progress], [4, 2]);
  } finally { p.close(); }
});

test('a list read that started before a tick does not bring the old progress back', async () => {
  const p = await openPage({ storage: auth, list: { 1: { status: 'CURRENT', progress: 3 } } });
  try {
    p.run('globalThis.oldVersion = scoreVersion');
    await p.click(tickOf(p, 1), 300);
    p.advance(120000);
    p.run("setOwnEntry(1, { progress: 3, status: 'CURRENT' }, oldVersion)");
    assert.equal(p.run('myProgress.get(1)'), 4);
  } finally { p.close(); }
});

test('a tick AniList saved without its answer arriving stays ticked, in Catch-up and after a reload', async () => {
  let p = await openPage({ storage: auth, list: { 1: { status: 'CURRENT', progress: 3 } } });
  const progress = () => p.run("anilistList('Tester').then(list => list.find(e => e.media.id === 1)?.progress)");
  try {
    p.run('queueTick(1, 4, 3)');
    p.list[1] = { ...p.list[1], progress: 4 };
    await p.run('flushTickQueue()');
    await p.settle(300);
    assert.equal(await progress(), 4);
    p = await reload(p);
    assert.equal(p.run('myProgress.get(1)'), 4);
    assert.ok(tickOf(p, 1).classList.contains('done'));
  } finally { p.close(); }
});

test('a tick still waiting does not bring a show back that was dropped meanwhile', async () => {
  const p = await openPage({ storage: auth, list: { 1: { status: 'CURRENT', progress: 3 } } });
  try {
    p.run('queueTick(1, 4, 3)');
    await p.run("change(1, { status: 'DROPPED' })");
    await p.run('flushTickQueue()');
    await p.settle(300);
    assert.equal(p.list[1].status, 'DROPPED');
  } finally { p.close(); }
});
