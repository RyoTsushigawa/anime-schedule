import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('the AniList countdown shows after an earlier message, and a newer message ends it', async () => {
  const page = await openPage();
  try {
    page.run(`notice('Andere Serie: Folge 12 gesehen', true); $('notice').hidden = true; pendingChanges.add(1);
      onAniListPause(Date.now() + 30000)`);
    assert.equal(page.run(`$('notice').hidden`), false);
    assert.match(page.run(`$('noticeText').textContent`), /^AniList-Pause: ✓ geht wieder in (30|29) s$/);
    page.run(`notice('Serie: nicht gespeichert.')`);
    await new Promise(r => setTimeout(r, 400));
    assert.equal(page.run(`$('noticeText').textContent`), 'Serie: nicht gespeichert.');
  } finally {
    page.run('clearAniListPause()');
    page.close();
  }
});
