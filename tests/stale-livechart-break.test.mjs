import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec, NOW } from './harness.mjs';

// The week of Wed 28 Oct 2026. LiveChart (last refresh) still has Gamma's episode 5 on Thursday, but AniList's
// schedule for the week has no Gamma episode: it moved to next week (a break announced after the LiveChart refresh).
const streams = {
  generated: new Date(NOW).toISOString(), byAnilist: {}, release: {},
  status: {
    1: { titles: ['Show Alpha', 'Alpha EN'], next: { episode: 5, at: sec(2026, 10, 4, 14) } },
    2: { titles: ['Show Beta', 'Beta EN'], next: { episode: 3, at: sec(2026, 10, 6, 16) } },
    3: { titles: ['Show Gamma', 'Gamma EN'], next: { episode: 5, at: sec(2026, 9, 29, 20) },
      airingStatus: { status: 'RELEASING', episodes: 12 } },
  },
};

test('LiveChart still lists an episode this week that AniList moved to next week: a pause, not "nicht gefunden"', async t => {
  const p = await openPage({ streams, planNext: { episode: 5, airingAt: sec(2026, 10, 5, 20) } });
  t.after(() => p.close());
  await p.settle(900);
  const row = [...p.$('list').querySelectorAll('.row')].find(r => /Gamma EN/.test(r.textContent));
  assert.ok(row, p.$('list').textContent);
  assert.ok(row.classList.contains('pause'), row.outerHTML);
  assert.doesNotMatch(p.$('list').textContent + (p.$('airingWarnings')?.textContent || ''), /Serie nicht gefunden/);
});
