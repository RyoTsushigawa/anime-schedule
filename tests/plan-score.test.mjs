import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

const account = extra => ({ storage: { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'x' }]), anilistActive: 'Tester', anilistUser: 'Tester', ...extra } });

// "Bewertung im Plan": a small score box right of the stream button, off unless chosen; asked once
test('the score box: off by default, asked once, then next to the stream button of your shows', async () => {
  const p = await openPage(account());
  try {
    assert.equal(p.$('planScore').checked, false);
    assert.equal(p.document.querySelector('#list .plan-score'), null, 'off: no box');
    p.run('askPlanScore()');
    assert.equal(p.$('planScoreAsk').open, true, 'asked on the visit with a connected list');
    p.$('planScoreAsk').returnValue = 'yes';
    p.$('planScoreAsk').close();
    assert.equal(p.window.localStorage.getItem('planScore'), '1');
    assert.equal(p.$('planScore').checked, true);
    p.run('askPlanScore()');
    assert.equal(p.$('planScoreAsk').open, false, 'asked only once');
    p.run("knownEntries.set(1, { status: 'CURRENT', progress: 1, score: 8 })");
    assert.match(p.run("planScoreBox(1, ['Tester'])"), /class="plan-score scored"[^>]*>8</);
    p.run('knownEntries.delete(1)');
    assert.match(p.run("planScoreBox(1, [])"), /☆/);
    await new Promise(r => setTimeout(r, 0));
  } finally { p.close(); }
});

test('no is remembered too, and without a list nothing is asked', async () => {
  const p = await openPage(account());
  try {
    p.run('askPlanScore()');
    p.$('planScoreAsk').returnValue = 'no';
    p.$('planScoreAsk').close();
    assert.equal(p.window.localStorage.getItem('planScore'), '0');
    assert.equal(p.run("planScoreBox(1, [])"), '', 'off: no box');
    await new Promise(r => setTimeout(r, 0));
  } finally { p.close(); }
  const q = await openPage();
  try {
    q.run('askPlanScore()');
    assert.equal(q.$('planScoreAsk').open, false);
  } finally { q.close(); }
});
