import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Test week: Mon 26 Oct 2026. Alpha Wed 20:00 (out Wed 15:00), Beta Sat (out Fri 17:00).
const day = (p, iso) => p.$('list').querySelector(`.day[data-date="${iso}"]`);

test('day headings stay plain: no time span or episode count', async t => {
  const p = await openPage();
  t.after(() => p.close());
  await p.settle(400);
  assert.equal(p.$('list').querySelector('.day-span'), null);
});

test('an episode that is not out yet at our watch time says from when', async t => {
  // moved to Wednesday 12:00, but the episode comes out at 15:00
  const p = await openPage({ movesFile: { moves: [{ show: 'showalpha', title: 'Alpha EN', tag: 'Mi.', time: '12:00', week: '2026-10-26' }] } });
  t.after(() => p.close());
  await p.settle(400);
  const row = [...p.$('list').querySelectorAll('.row')].find(r => /Alpha EN/.test(r.textContent));
  assert.match(row.querySelector('.not-out').textContent, /erst ab Mi\.? 15:00/);
  const beta = [...p.$('list').querySelectorAll('.row')].find(r => /Beta EN/.test(r.textContent));
  assert.equal(beta.querySelector('.not-out'), null);
});
