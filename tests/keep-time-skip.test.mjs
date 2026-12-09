import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// A skip with "Zeiten beibehalten" keeps the times as they are shown: its own slot stays empty, but a slot freed
// before it (e.g. nobody there for a show) still moves the later shows up (9 Dec 2026: 19:00 jumped back to 19:30).
test('a kept-time skip does not undo the move-up from an earlier freed slot', async () => {
  const p = await openPage();
  try {
    const times = JSON.parse(p.run(`(() => {
      const date = new Date(2026, 11, 9), at = (h, m) => new Date(2026, 11, 9, h, m).getTime();
      const row = (name, h, m, extra = {}) => ({ show: { romaji: name }, slot: { time: h + ':' + m }, watchAt: at(h, m), ...extra });
      const day = { date, rows: [
        row('Alpha', 18, 30, { pause: true, skipped: true }),
        row('Beta', 19, 0, { pause: true, skipped: true, slot: { time: '19:00', skip: true, keepTime: true } }),
        row('Gamma', 19, 30),
        row('Delta', 20, 0)
      ] };
      applyDelays(day);
      return JSON.stringify(day.rows.map(r => [r.show.romaji, new Date(r.watchAt).toTimeString().slice(0, 5)]));
    })()`));
    assert.deepEqual(times, [['Alpha', '18:30'], ['Beta', '18:30'], ['Gamma', '19:00'], ['Delta', '19:30']]);
  } finally { p.close(); }
});
