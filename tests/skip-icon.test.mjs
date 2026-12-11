import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// U: with Edit on, a skipped show gets ↺ to bring it back

test('↺ on a skipped show removes the skip for this week', async () => {
  const skip = { show: 'showalpha', title: 'Show Alpha', tag: 'Mi.', time: '20:00', week: '2026-10-26', skip: true };
  const p = await openPage({ storage: { movesKey: 'k' }, movesFile: { moves: [skip] } });
  try {
    const edit = p.$('moveButtons'); edit.checked = true; edit.dispatchEvent(new p.window.Event('change'));
    const back = p.$('list').querySelector('.bulk-unskip');
    assert.ok(back, 'the skipped show has ↺');
    await p.click(back, 500);
    assert.deepEqual(p.state.movesSaved.moves.filter(m => m.skip), []);
    assert.match(p.$('noticeText').textContent, /Skip aufgehoben/);
  } finally { p.close(); }
});

test('the day heading has no Skip or today-Abwesend icon', async () => {
  const p = await openPage({ storage: { movesKey: 'k' } });
  try {
    const today = p.$('list').querySelector('.day.is-today > h2');
    assert.equal(today.querySelector('[data-day-skip]'), null);
    assert.equal(today.querySelector('.day-absent-button:not(.day-watched)'), null);
    assert.equal(today.querySelector('[data-day-delay]').textContent, 'Verspätung');
  } finally { p.close(); }
});
