import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Save errors in plain words: a passing problem says "try again in a minute"; when the service can't be reached
// at all, it also names the likely adblocker; a refusal without a message gives its code.
test('save errors: retry hint, adblocker hint, refusal code', async () => {
  const p = await openPage();
  try {
    assert.equal(p.run("notSaved(new Error('der Speicherdienst antwortet 503'))"), 'Nicht gespeichert. Versuchs in einer Minute nochmal.');
    assert.match(p.run("notSaved(new Error('der Speicherdienst (workers.dev) ist nicht erreichbar. Blockt ein Adblocker oder das Netzwerk ihn?'))"),
      /^Nicht gespeichert\. Versuchs in einer Minute nochmal\. Klappt es dann immer noch nicht, blockt vielleicht ein Adblocker den Speicherdienst\.$/);
    assert.equal(p.run("notSaved(new Error('der Speicherdienst hat es abgelehnt (Fehler 404)'))"), 'Nicht gespeichert: der Speicherdienst hat es abgelehnt (Fehler 404).');
  } finally { p.close(); }
});

test('the delays helper unreachable: the absence dialog names the adblocker', async () => {
  const p = await openPage({ storage: { mode: 'group', people: JSON.stringify(['MaRyo', 'Belly']) }, config: { delaysUrl: 'https://delays.test/' }, delaysDown: true });
  try {
    await p.click(p.$('list').querySelector('.day[data-date="2026-10-28"] [data-day-absent]'));
    for (const b of p.$('awayPeople').querySelectorAll('[data-away]')) if (b.dataset.away === 'Belly' && b.getAttribute('aria-pressed') !== 'true') await p.click(b);
    await p.click(p.$('awaySave'), 2500);
    assert.match(p.$('awayMsg').textContent, /Adblocker/);
  } finally { p.close(); }
});
