import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// AniList down: the week comes from LiveChart with a note; AniList is asked again in the background and,
// once it answers, the note goes away (no reload needed)
test('LiveChart stand-in switches back to AniList by itself', async () => {
  const fail = new Set(['anilist']);
  const p = await openPage({ fail });
  try {
    // AniList gets one more try first ("AniList ist beschäftigt, neuer Versuch…"), then LiveChart stands in
    for (let i = 0; i < 40 && !/Sendezeiten gerade von LiveChart/.test(p.$('list').textContent); i++) await p.settle(300);
    assert.match(p.$('list').textContent, /Sendezeiten gerade von LiveChart/);
    assert.equal(p.run('fallbackWeeks.has(weekStart(0).getTime())'), true);
    fail.delete('anilist');
    p.run('for (const t of fallbackWeeks) retryWeek(new Date(t), planIds(new Date(t)), 0)');
    await p.settle(600);
    assert.doesNotMatch(p.$('list').textContent, /Sendezeiten gerade von LiveChart/);
    assert.equal(p.run('fallbackWeeks.size'), 0);
  } finally { p.close(); }
});

test('LiveChart stand-in keeps the covers this browser already knows', async () => {
  const p = await openPage({ fail: new Set(['anilist']) });
  try {
    p.run("covers.set('1', 'https://s4.anilist.co/alpha.jpg')");
    const items = await p.run('liveChartWeek(new Date(2026, 10, 2))');
    const alpha = items.find(i => i.media.id === 1), beta = items.find(i => i.media.id === 2);
    assert.equal(alpha.media.coverImage.medium, 'https://s4.anilist.co/alpha.jpg');
    assert.equal(beta.media.coverImage.medium, '', 'no cover known: still none, nothing made up');
  } finally { p.close(); }
});
