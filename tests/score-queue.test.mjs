import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

// "Bewerten" next to Catch-up: only while finished shows wait for a score; one window walks through them
test('Bewerten shows the count and walks through every unrated show', async () => {
  const p = await openPage({ storage: { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'x' }]), anilistActive: 'Tester', anilistUser: 'Tester' } });
  try {
    p.run('toScore = []; setScoreNav()');
    assert.equal(p.$('viewScore').hidden, false, 'always there');
    assert.equal(p.$('scoreCount').hidden, true);
    p.$('viewScore').click();
    assert.equal(p.$('scoreDlg').open, false, 'nothing to rate: a notice, no window');
    p.run(`toScore = [1, 2].map(id => ({ media: { id, title: { english: 'Show ' + id } }, completed: new Date() })); setScoreNav()`);
    assert.equal(p.$('viewScore').hidden, false);
    assert.equal(p.$('scoreCount').textContent, '2');
    p.$('viewScore').click();
    assert.equal(p.$('scoreName').textContent, 'Show 1');
    assert.match(p.$('scoreService').textContent, /1 von 2/);
    assert.equal(p.$('scoreSkip').hidden, false);
    p.$('scoreSkip').click();
    assert.equal(p.$('scoreName').textContent, 'Show 2');
    assert.match(p.$('scoreService').textContent, /2 von 2/);
    p.run("change = async id => ({ before: {}, after: { score: 7 }, mediaId: id }); remember = () => {}; load = () => {}");
    p.$('scoreSkip').click(); // past the last one: the window closes
    assert.equal(p.$('scoreDlg').open, false);
    p.$('viewScore').click();
    await p.run('saveScore(7)');
    assert.equal(p.$('scoreName').textContent, 'Show 2', 'saving moves on to the next show');
    assert.equal(p.$('scoreCount').textContent, '1');
    p.$('scoreLater').click();
    assert.equal(p.run('scoreQueue'), null);
    // a single show opened from a row has no queue and no Überspringen
    p.run("openScore(5, 'Solo')");
    assert.equal(p.$('scoreSkip').hidden, true);
    assert.equal(p.$('scoreService').textContent, 'Bewertung');
  } finally { p.close(); }
});
