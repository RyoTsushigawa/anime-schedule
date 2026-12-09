import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

const account = { storage: { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'x' }]), anilistActive: 'Tester', anilistUser: 'Tester' } };
const media = (id, name) => ({ id, title: { english: name } });

// "Bewerten" next to Catch-up: always there; a window with the finished shows still unrated and what you're watching
test('Bewerten lists unrated finished shows and running ones, and walks the unrated in a row', async () => {
  const p = await openPage(account);
  try {
    p.run('toScore = []; watchingShows = []; setScoreNav()');
    assert.equal(p.$('viewScore').hidden, false, 'always there');
    assert.equal(p.$('scoreCount').hidden, true);
    p.$('viewScore').click();
    assert.equal(p.$('viewScore').getAttribute('aria-pressed'), 'true', 'a view like Catch-up, not a window');
    assert(p.document.body.classList.contains('score'));
    assert.match(p.$('list').textContent, /Nichts zu bewerten/);

    p.run(`toScore = [1, 2].map(id => ({ media: { id, title: { english: 'Show ' + id } }, completed: new Date() }));
      watchingShows = [{ id: 9, title: { english: 'Running' } }]; knownEntries.set(9, { status: 'CURRENT', score: 7 }); setScoreNav()`);
    assert.equal(p.$('scoreCount').textContent, '2', 'the count is the finished ones without a score');
    await p.run('load()');
    const text = p.$('list').textContent;
    assert.match(text, /Beendet, noch ohne Bewertung/);
    assert.match(text, /Am Schauen.*Running/s);
    assert.equal(p.$('list').querySelector('[data-score-media="9"]').textContent, '7', 'a running show shows its score');

    // one running show opened from the list: no queue
    p.$('list').querySelector('[data-score-media="9"]').click();
    assert.equal(p.$('scoreName').textContent, 'Running');
    assert.equal(p.$('scoreSkip').hidden, true);
    p.$('scoreDlg').close();

    p.$('list').querySelector('[data-rate-all]').click();
    assert.equal(p.$('scoreName').textContent, 'Show 1');
    assert.match(p.$('scoreService').textContent, /1 von 2/);
    p.run("change = async id => ({ before: {}, after: { score: 7 }, mediaId: id }); remember = () => {}; load = () => {}");
    await p.run('saveScore(7)');
    assert.equal(p.$('scoreName').textContent, 'Show 2', 'saving moves on to the next show');
    assert.equal(p.$('scoreCount').textContent, '1');
    assert.doesNotMatch(p.$('list').textContent, /Show 1/, 'the list behind updates');
    p.$('scoreSkip').click();
    assert.equal(p.$('scoreDlg').open, false, 'past the last one the window closes');
    p.run("setView('week')");
    await new Promise(r => setTimeout(r, 0)); // the view switch's load settles before the page closes
    assert.equal(p.$('viewScore').getAttribute('aria-pressed'), 'false');
    assert(!p.document.body.classList.contains('score'));
  } finally { p.close(); }
});
