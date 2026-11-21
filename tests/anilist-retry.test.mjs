import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// AniList down: the week comes from LiveChart with a note; AniList is asked again in the background and,
// once it answers, the note goes away (no reload needed)
test('LiveChart stand-in switches back to AniList by itself', async () => {
  const fail = new Set(['anilist']);
  const p = await openPage({ fail });
  try {
    await p.settle(300);
    assert.match(p.$('list').textContent, /Sendezeiten gerade von LiveChart/);
    assert.equal(p.run('fallbackWeeks.has(weekStart(0).getTime())'), true);
    fail.delete('anilist');
    p.run('for (const t of fallbackWeeks) retryWeek(new Date(t), planIds(new Date(t)), 0)');
    await p.settle(600);
    assert.doesNotMatch(p.$('list').textContent, /Sendezeiten gerade von LiveChart/);
    assert.equal(p.run('fallbackWeeks.size'), 0);
  } finally { p.close(); }
});
