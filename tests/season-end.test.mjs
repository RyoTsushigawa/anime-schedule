import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// The last two weeks of a season: one line with Awards, Wrapped and Troddl; not before
test('season end line: only in the last two weeks, with the links', async () => {
  const p = await openPage();
  try {
    assert.equal(p.run("seasonEndLine(new Date(2026, 10, 28))"), '');
    const line = p.run("seasonEndLine(new Date(2026, 11, 20))");
    assert.match(line, /Season-Ende Herbst 2026/);
    for (const page of ['awards.html', 'wrapped.html', 'troddl.html']) assert.match(line, new RegExp(`href="${page}"`));
    assert.match(p.run("seasonEndLine(new Date(2027, 2, 25))"), /Season-Ende Winter 2027/);
    // the Awards stay open until 7 January, so the line does too
    assert.match(p.run("seasonEndLine(new Date(2027, 0, 7, 20))"), /Season-Ende Herbst 2026/);
    assert.equal(p.run("seasonEndLine(new Date(2027, 0, 8, 1))"), '');
    // the Awards link stands once: not here while the banner leads there, back after voting or while the banner leads to the Jar
    const inLine = date => /awards\.html/.test(p.run(`seasonEndLine(new Date(${date}))`));
    assert.equal(inLine('2027, 0, 3'), false);
    assert.equal(inLine('2026, 11, 30'), true);
    p.run("stash.set('awardsDone', '2026-4')");
    assert.equal(inLine('2027, 0, 3'), true);
  } finally { p.close(); }
});

test('the week after a season still belongs to it: Awards, Tier-Liste and Wrapped open on it', async () => {
  const p = await openPage();
  try {
    const at = iso => p.run(`(() => { const tabs = [{ gid: 'w', start: Date.parse('2026-12-31T23:00:00Z') }, { gid: 'h', start: Date.parse('2026-09-30T22:00:00Z') }], now = Date.parse('${iso}'); return closingTab(tabs, now).gid + ' ' + closingQuarter(new Date(now)); })()`);
    assert.equal(at('2026-12-20T12:00:00Z'), 'h 2026-4');
    assert.equal(at('2027-01-07T22:59:00Z'), 'h 2026-4');
    assert.equal(at('2027-01-07T23:00:00Z'), 'w 2027-1');
  } finally { p.close(); }
});
