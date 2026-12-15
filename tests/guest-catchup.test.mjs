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
