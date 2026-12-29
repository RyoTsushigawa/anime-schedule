import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec, NOW } from './harness.mjs';

// A show in the plan whose first episode only comes next week (e.g. the next season's plan in the week it
// begins) has no break this week: no pause row, so it frees no slot that would pull later shows forward.
const streams = {
  generated: new Date(NOW).toISOString(), byAnilist: {}, release: {},
  status: {
    1: { titles: ['Show Alpha', 'Alpha EN'], next: { episode: 5, at: sec(2026, 10, 4, 14) } },
    2: { titles: ['Show Beta', 'Beta EN'], next: { episode: 3, at: sec(2026, 10, 6, 16) } },
    3: { titles: ['Show Gamma', 'Gamma EN'], next: { episode: 1, at: sec(2026, 10, 5, 20) },
      airingStatus: { status: 'NOT_YET_RELEASED', episodes: 12 } },
  },
};

test('a show that starts after this week is no pause', async t => {
  const p = await openPage({ streams, planNext: { episode: 1, airingAt: sec(2026, 10, 5, 20) } });
  t.after(() => p.close());
  await p.settle(900);
  assert.ok(![...p.$('list').querySelectorAll('.row.pause')].some(r => /Gamma EN/.test(r.textContent)), p.$('list').innerHTML);
});
