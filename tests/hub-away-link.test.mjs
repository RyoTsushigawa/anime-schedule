import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// "Wer ist heute dabei" in the Hub links here: the Plan opens its own Abwesend dialog for today with the kind
// picked. Saving stays in the Plan: nothing is sent until it's confirmed, and nobody is picked in advance.
test('the Hub link opens Abwesend for today with the kind and time picked, without saving', async t => {
  const p = await openPage({ hash: '?view=week&abwesend=heute&art=from&uhr=21:30' });
  t.after(() => p.close());
  for (let i = 0; i < 30 && !p.$('awayDlg').open; i++) await p.settle(200);
  assert.equal(p.$('awayDlg').open, true, 'dialog open');
  assert.equal(p.run('awayCal.mode'), 'from');
  assert.equal(p.$('awayClock').value, '21:30');
  assert.equal(p.run('awayCal.start'), p.run('isoDay(watchEvening())'), 'today is picked');
  assert.equal(p.run('awayCal.me'), null, 'who is away is still picked by hand');
  assert.equal(p.run('location.search'), '?view=week', 'the link is cleared, a reload does not reopen it');
});
test('an unknown kind falls back to the whole day; other links leave the dialog closed', async t => {
  const p = await openPage({ hash: '?abwesend=heute&art=nonsense' });
  t.after(() => p.close());
  for (let i = 0; i < 30 && !p.$('awayDlg').open; i++) await p.settle(200);
  assert.equal(p.run('awayCal.mode'), 'day');
  const q = await openPage({ hash: '?view=week' });
  t.after(() => q.close());
  await q.settle(600);
  assert.equal(q.$('awayDlg').open, false);
});
