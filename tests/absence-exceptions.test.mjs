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

test('confirming spontaneous attendance removes only my tentative absence and keeps recurring rules', async () => {
  const p = await openPage({
    storage:{movesKey:'k',ownPerson:'MaRyo',soloPerson:'MaRyo',mode:'group'},
    movesFile:{moves:[],absent:[
      {day:'2026-10-28',people:['MaRyo','Belly'],maybe:true},
      {day:'2026-10-28',people:['MaRyo'],from:'22:00'}
    ],absentRules:[{id:'tentative',person:'MaRyo',weekdays:[2],start:'2026-10-28',maybe:true}]}
  });
  try {
    const button = p.document.querySelector('[data-date="2026-10-28"] [data-confirm-attendance]');
    assert.ok(button, 'own tentative attendance is actionable in the Plan');
    await p.click(button, 600);
    assert.ok(p.state.movesSaved);
    const saved = p.state.movesSaved;
    assert.ok(saved.absent.some(x => x.maybe && x.people.includes('Belly')));
    assert.ok(!saved.absent.some(x => x.maybe && x.people.includes('MaRyo')));
    assert.ok(saved.absent.some(x => x.from === '22:00' && x.people.includes('MaRyo')));
    assert.ok(saved.absentRules.find(x => x.id === 'tentative').skip.includes('2026-10-28'));
    assert.equal(p.document.querySelector('[data-date="2026-10-28"] [data-confirm-attendance]'), null);
  } finally { p.close(); }
});

test('the Plan never offers attendance confirmation for another person', async () => {
  const p = await openPage({
    storage:{movesKey:'k',ownPerson:'MaRyo',soloPerson:'MaRyo',mode:'group'},
    movesFile:{moves:[],absent:[{day:'2026-10-28',people:['Belly'],maybe:true}]}
  });
  try {
    assert.equal(p.document.querySelector('[data-confirm-attendance]'), null);
  } finally { p.close(); }
});
