import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('calendar distinguishes an exception from an actual recurring or one-off absence', async () => {
  const p = await openPage();
  try {
    p.run(`absentRules = [{id:'test-rule',person:'MaRyo',weekdays:[2],start:'2026-10-28',skip:['2026-10-28']}];
      absentDays = [{day:'2026-10-28',people:['Belly']}];
      openAway('2026-10-28')`);
    const day = p.document.querySelector('[data-away-day="2026-10-28"]');
    assert.ok(day.classList.contains('has-exception'));
    assert.equal(day.querySelectorAll('.away-dots .exception').length, 1);
    assert.match(day.getAttribute('aria-label'), /MaRyo.*Ausnahme/);
    assert.match(day.getAttribute('aria-label'), /Belly/);
    assert.match(p.$('awayDayDetails').querySelector('.away-exception-detail').textContent, /MaRyo.*Ausnahme/);
    assert.equal(p.run("absencesForDay('2026-10-28').flatMap(x=>x.people).includes('MaRyo')"), false);
    p.run("awayCal.month='2026-11'; drawAway()");
    const regular = p.document.querySelector('[data-away-day="2026-11-04"]');
    assert.equal(regular.querySelectorAll('.away-dots .rec').length, 1);
    assert.equal(regular.querySelectorAll('.away-dots .exception').length, 0);
  } finally { p.close(); }
});
