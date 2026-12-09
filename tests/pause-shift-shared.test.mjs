import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// "Pause überspringen" is saved for everyone in moves.json ({ show: '@pauses', day }), not per browser.
test('pause shift follows the shared @pauses entry for that day only', async () => {
  const p = await openPage();
  try {
    const shifted = list => JSON.parse(p.run(`(() => {
      moves = ${JSON.stringify(list)};
      const date = new Date(2026, 11, 9), at = (h, m) => new Date(2026, 11, 9, h, m).getTime();
      const row = (name, h, m, extra = {}) => ({ show: { romaji: name }, slot: { time: h + ':' + m }, watchAt: at(h, m), ...extra });
      const day = { date, rows: [row('Alpha', 19, 0, { pause: true }), row('Beta', 19, 30)] };
      applyDelays(day);
      return JSON.stringify(new Date(day.rows[1].watchAt).toTimeString().slice(0, 5));
    })()`));
    assert.equal(shifted([]), '19:00');
    assert.equal(shifted([{ show: '@pauses', week: '2026-12-07', day: '2026-12-09' }]), '19:30');
    assert.equal(shifted([{ show: '@pauses', week: '2026-12-07', day: '2026-12-10' }]), '19:00');
    assert.equal(p.run(`localStorage.getItem('pauseShift:2026-12-09')`), null);
  } finally { p.close(); }
});
