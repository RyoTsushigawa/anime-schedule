import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// The search box finds shows by their Discord nickname, in the week and for shows not on this week (22 Dec 2026)
test('nicknames by AniList id and by title find the show in the plan', async t => {
  const p = await openPage();
  t.after(() => p.close());
  await p.settle(400);
  const hits = async (q, nicks) => {
    p.run(`nicknames = ${JSON.stringify(nicks)}`);
    p.$('search').value = q;
    p.$('search').dispatchEvent(new p.window.Event('input'));
    await p.settle(100);
    return [...p.document.querySelectorAll('#list .row[data-search]:not(.hidden-by-search)')].map(r => r.querySelector('.title').textContent.trim());
  };
  const [title] = await hits('Alpha', {});
  assert.match(title, /Alpha/);
  assert.deepEqual(await hits('Alfi', {}), []);
  assert.deepEqual(await hits('Alfi', { 1: 'Alfi' }), [title]);
  assert.deepEqual(await hits('Alfi', { 't:alpha en': 'Alfi' }), [title]);
  // a show without an episode this week
  p.run(`document.querySelectorAll('#list .row').forEach(r => r.remove())`);
  await hits('Alfi', { 1: 'Alfi' });
  assert.match(p.$('seasonMatches')?.textContent || '', /Alpha/);
});
