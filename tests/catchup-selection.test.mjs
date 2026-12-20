import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('select individual open episodes across series, then save only selected progress', async () => {
  const p = await openPage({
    storage:{view:'catchup',soloPerson:'MaRyo',anilistAccounts:JSON.stringify([{name:'Tester',token:'test'}])},
    list:{1:{progress:0,status:'CURRENT'},2:{progress:0,status:'CURRENT'},3:{progress:0,status:'CURRENT'}}
  });
  try {
    await p.settle(500);
    assert.equal(p.$('markAllStart').hidden, false);
    await p.click(p.$('markAllStart'),500);
    assert.equal(p.$('markAll').disabled,true);
    const select=(id,ep)=>p.document.querySelector(`[data-select="${id}"][data-select-ep="${ep}"]`);
    assert.ok(select(1,2), 'selection opens individual episodes');
    await p.click(p.$('selectAllCatchup'));
    assert.equal(p.$('selectAllCatchup').textContent,'Keine auswählen');
    assert.equal(select(1,3).getAttribute('aria-pressed'),'true');
    await p.click(p.$('selectAllCatchup'));
    assert.equal(p.$('markAll').disabled,true);
    assert.equal(select(1,3).getAttribute('aria-pressed'),'false');
    await p.click(select(1,2));
    assert.equal(select(1,1).getAttribute('aria-pressed'),'true');
    assert.equal(select(1,2).getAttribute('aria-pressed'),'true');
    assert.equal(select(1,3).getAttribute('aria-pressed'),'false');
    await p.click(select(2,1));
    assert.match(p.$('markAll').textContent,/3 Folgen/);
    await p.click(select(1,2));
    assert.match(p.$('markAll').textContent,/2 Folgen/);
    assert.equal(select(1,2).getAttribute('aria-pressed'),'false');
    await p.click(p.$('markAll'),2300);
    assert.equal(p.list[1].progress,1);
    assert.equal(p.list[2].progress,1);
    assert.equal(p.list[3].progress,0);
  } finally { p.close(); }
});
