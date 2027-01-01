import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('the AniList countdown shows after an earlier message, and comes back after a newer one', async () => {
  const page = await openPage();
  try {
    page.run(`notice('Andere Serie: Folge 12 gesehen', true); $('notice').hidden = true; pendingChanges.add(1);
      onAniListPause(Date.now() + 30000)`);
    assert.equal(page.run(`$('notice').hidden`), false);
    assert.match(page.run(`$('noticeText').textContent`), /^AniList-Pause: ✓ wird in (30|29) s gespeichert$/);
    page.run(`notice('Serie: nicht gespeichert.')`);
    await new Promise(r => setTimeout(r, 400));
    assert.equal(page.run(`$('noticeText').textContent`), 'Serie: nicht gespeichert.');
    page.run(`$('notice').hidden = true`);
    await new Promise(r => setTimeout(r, 400));
    assert.match(page.run(`$('noticeText').textContent`), /^AniList-Pause: ✓/);
  } finally {
    page.run('clearAniListPause()');
    page.close();
  }
});

test('the rating dialog counts down too, and closing it keeps the countdown in the message bar', async () => {
  const page = await openPage({
    storage: { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'x' }]), anilistActive: 'Tester' }
  });
  try {
    page.run(`openScore(1, 'Show 1'); scoreSaving = { mediaId: 1, title: 'Show 1' }; pendingChanges.add(1);
      onAniListPause(Date.now() + 30000); scoreStatus('AniList-Anfragelimit erreicht. Bewertung wartet …', 'pending')`);
    await new Promise(r => setTimeout(r, 400));
    const text = /^AniList-Pause: Bewertung geht weiter in (30|29) s$/;
    assert.match(page.$('scoreMsg').textContent, text);
    page.$('scoreLater').click();
    assert.match(page.$('noticeText').textContent, text);
    assert.equal(page.$('notice').hidden, false);
  } finally {
    page.run('clearAniListPause()');
    page.close();
  }
});
