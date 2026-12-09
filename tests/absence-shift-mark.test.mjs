import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// An absence the bot entered from someone's Schichtplan (reason "Schichtplan") is marked as such in the week
// table and the list; the same absence entered by hand is not
const tick = () => new Promise(r => setTimeout(r, 30));
const open = async absent => {
  const p = await openPage({ storage: { movesKey: 'fixture-only' }, movesFile: { moves: [], absent } });
  p.window.Element.prototype.scrollIntoView = () => {};
  await tick();
  await p.click(p.$('awayButton'));
  return p;
};
test('from the Schichtplan: "bis 22:00" with a "Schicht" mark, and "Schichtplan" in the list', async () => {
  const p = await open([{ day: '2026-10-29', people: ['Belly'], until: '22:00', reason: 'Schichtplan' }, { day: '2026-10-30', people: ['MaRyo'], until: '22:00' }]);
  try {
    const rows = [...p.$('awayList').querySelectorAll('li')].map(li => li.textContent);
    assert.ok(rows.some(t => /Belly.*29\. Okt\. · da ab 22:00 · Schichtplan/.test(t)), rows.join(' | '));
    assert.ok(rows.some(t => /MaRyo.*30\. Okt\. · da ab 22:00/.test(t) && !/Schichtplan/.test(t)), rows.join(' | '));
    await p.click(p.$('awayTabWeek'));
    const shift = p.$('awayWeek').querySelector('.aw-shift');
    assert.ok(shift, 'the Schichtplan day is marked');
    assert.match(shift.textContent, /da ab 22:00\s*Schicht/);
    assert.match(shift.title, /aus dem Schichtplan/);
    assert.equal(p.$('awayWeek').querySelectorAll('.aw-shift').length, 1);
  } finally { p.close(); }
});
