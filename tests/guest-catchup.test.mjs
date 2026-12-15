import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// A guest (no name chosen) has no list of their own: Catch-up asks for a name instead of showing the first person's

test('a guest sees "pick a name" in Catch-up, a chosen person their list', async () => {
  const open = async storage => {
    const p = await openPage({ storage, list: { 1: { status: 'CURRENT', progress: 1 } } });
    await p.click(p.$('viewCatchup'));
    const text = p.$('list').textContent;
    p.close();
    return text;
  };
  const asGuest = await open({});
  assert.match(asGuest, /Wähle zuerst deinen Namen/);
  assert.doesNotMatch(await open({ soloPerson: 'MaRyo' }), /Wähle zuerst deinen Namen/);
});

test('a guest has no Abwesend or Verspätung to enter; signed out, Abwesend asks to sign in and saves nothing', async () => {
  const guest = await openPage({ config: { delaysUrl: 'https://helper.test/' } });
  assert.ok(guest.window.document.body.classList.contains('guest'));
  guest.close();
  let posts = 0;
  const p = await openPage({ storage: { soloPerson: 'MaRyo' }, config: { delaysUrl: 'https://helper.test/' }, movesFile: { moves: [] },
    delaysReply: () => (posts++, { moves: [] }) });
  try {
    assert.ok(!p.window.document.body.classList.contains('guest'));
    await p.click(p.$('awayButton'));
    assert.equal(p.$('awaySignIn').hidden, false);
    assert.match(p.$('awaySignIn').textContent, /Nicht angemeldet/);
    const day = p.run("addDay(isoDay(new Date()), 2)");
    await p.click(p.$('awayGrid').querySelector(`[data-away-day="${day}"]`));
    await p.click(p.$('awayPeople').querySelector('[data-away="Belly"]'));
    await p.click(p.$('awaySave'), 300);
    assert.equal(posts, 0);
    assert.match(p.$('awayMsg').textContent, /anmelden/);
  } finally {
    p.close();
  }
});
