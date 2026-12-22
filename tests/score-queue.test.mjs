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
    assert(p.document.body.classList.contains('rating-view'));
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
    assert(!p.document.body.classList.contains('rating-view'));
  } finally { p.close(); }
});

test('rating waits for progress, shows pending feedback, retries and clears the completed plan button', async () => {
  const p = await openPage(account);
  try {
    p.run(`stash.set('planScore', '0'); knownEntries.set(1, { status: 'COMPLETED', progress: 12, score: 0 });
      pendingChanges.add(1); openScore(1, 'Show 1');
      window.scoreCalls = 0;
      change = (id, vars, phase) => {
        window.scoreCalls++;
        phase('limit');
        return new Promise((resolve, reject) => {
          window.rejectScore = reject;
          window.finishScore = () => {
            knownEntries.set(id, { status: 'COMPLETED', progress: 12, score: vars.score });
            resolve({ mediaId: id, before: { score: 0 }, after: { score: vars.score } });
          };
        });
      }; remember = () => {}; load = () => {};`);
    const first = p.run('saveScore(8)');
    assert.equal(p.$('scoreMsg').dataset.state, 'pending');
    assert.match(p.$('scoreMsg').textContent, /Folgenfortschritts/);
    assert.equal(p.$('scoreSave').disabled, true);
    assert.equal(p.run('window.scoreCalls'), 0);
    await p.run('saveScore(9)');
    p.run('pendingChanges.delete(1); syncSavingButtons()');
    await Promise.resolve();
    assert.equal(p.run('window.scoreCalls'), 1);
    assert.match(p.$('scoreMsg').textContent, /Anfragelimit/);
    p.run("window.rejectScore(new Error('Netzwerkfehler'))");
    await first;
    assert.equal(p.$('scoreDlg').open, true);
    assert.equal(p.$('scoreMsg').dataset.state, 'error');
    assert.equal(p.$('scoreRetry').hidden, false);
    assert.match(p.run('dropButton(1)'), /Bewerten/);
    p.$('scoreRetry').click();
    assert.equal(p.run('window.scoreCalls'), 2);
    assert.equal(p.$('scoreRetry').hidden, true);
    p.run('window.finishScore()');
    await new Promise(r => setTimeout(r, 0));
    assert.equal(p.$('scoreDlg').open, false);
    assert.equal(p.run('knownEntries.get(1).score'), 8);
    assert.match(p.run('dropButton(1)'), /drop-space/);
    p.$('planScore').checked = true;
    assert.equal(p.run("planScoreBox(1, ['Tester'])"), '');
  } finally { p.close(); }
});

test('confirmed ratings update the list cache and survive older completed-list responses', async () => {
  const p = await openPage(account);
  try {
    p.run(`knownEntries.set(1, { status: 'COMPLETED', progress: 12, score: 8 });
      window.oldVersion = scoreVersion;
      rememberScoreWrite(1, 8);
      localStorage.setItem('list:' + auth.name.toLowerCase(), JSON.stringify({ entries: [{ media: { id: 1 }, progress: 11, score: 0 }] }));
      listChanged(1, 12, false);`);
    assert.equal(p.run("JSON.parse(localStorage.getItem('list:' + auth.name.toLowerCase())).entries[0].score"), 8);
    await p.run(`loadToScore([{ media: { id: 1, title: { english: 'Show 1' } }, progress: 12, status: 'COMPLETED', score: 0,
      completedAt: { year: new Date().getFullYear(), month: new Date().getMonth() + 1, day: new Date().getDate() } }], window.oldVersion)`);
    assert.equal(p.run('knownEntries.get(1).score'), 8);
    assert.equal(p.run('unscoredShows().some(t => t.media.id === 1)'), false);
  } finally { p.close(); }
});

test('a sequel shows the own score of the season before it; other relations and unscored ones show nothing', async () => {
  const p = await openPage(account);
  try {
    p.run(`window.edges = [
        { relationType: 'SEQUEL', node: { id: 3, type: 'ANIME', title: { english: 'Part 3' }, mediaListEntry: { score: 5 } } },
        { relationType: 'PREQUEL', node: { id: 1, type: 'ANIME', title: { english: 'Part 1' }, mediaListEntry: { score: 8 } } }
      ]; anilistAsMe = async () => ({ Media: { relations: { edges: window.edges } } }); openScore(2, 'Part 2')`);
    await new Promise(r => setTimeout(r, 0));
    assert.equal(p.$('scoreService').textContent, 'Bewertung · Vorgänger: 8');
    assert.match(p.$('scoreService').querySelector('span').title, /Part 1/);
    p.$('scoreDlg').close();
    p.run("window.edges = [window.edges[0]]; openScore(4, 'Other')");
    await new Promise(r => setTimeout(r, 0));
    assert.equal(p.$('scoreService').textContent, 'Bewertung');
  } finally { p.close(); }
});
