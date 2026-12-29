import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Bearbeitungsrechte (v30): the owner (Ryo) switches who may edit the Plan; an editor saves with their account sign-in
// through the delays helper; nobody needs a GitHub key or an editor link

const helper = { delaysUrl: 'https://delays.test' };
const file = (editors = [{ person: 'Belly', at: '2026-10-20T10:00:00Z' }]) => ({ moves: [], editors });
// Belly signed in with AniList (BelmontGabriel in "Wer ist wer")
const belly = { anilistAccounts: JSON.stringify([{ name: 'BelmontGabriel', token: 'belly-token' }]) };
const reply = op => ({ updated: new Date().toISOString(), moves: op.moves, editors: file().editors });

test('an editor signed in with an account sees the move buttons and saves through the helper with the sign-in', async () => {
  const p = await openPage({ config: helper, movesFile: file(), storage: belly, movesReply: reply });
  try {
    const move = p.$('list').querySelector('button.move');
    assert.ok(move, 'move buttons for the editor');
    await p.click(move);
    p.$('moveTag').value = 'Fr.';
    await p.click(p.$('moveSave'), 300); await p.click(p.$('editPreviewSave'), 300);
    const post = p.state.delayPosts?.at(-1);
    assert.equal(post.editor, undefined, 'no code goes along');
    assert.equal(post.moves.length, 1);
    assert.equal(post.moves[0].tag, 'Fr.');
    assert.equal(p.$('repairButton').hidden, true, 'the owner\'s tools stay hidden');
    assert.equal(p.$('deliveryButton').hidden, true);
    assert.equal(p.$('movesSetup').hidden, true);
    assert.match(p.$('editorAccessButton').textContent, /Aktiv als Belly/);
    await p.click(p.$('editorAccessButton'));
    assert.equal(p.$('editorSelf').hidden, false);
    assert.equal(p.$('editorAdmin').hidden, true);
    assert.match(p.$('editorSelfText').textContent, /als Belly.*Ryo hat es am 20\. Okt\. freigeschaltet/);
  } finally { p.close(); }
});

test('without the right, with only a PIN, or with an old editor link: no move buttons, the link leaves the address', async () => {
  for (const opts of [
    { movesFile: file([]), storage: belly },
    { movesFile: file([{ person: 'MaRyo', at: '2026-10-20T10:00:00Z' }]), storage: { 'personPin:MaRyo': '1234' } },
    { movesFile: file([{ name: 'Mia', hash: 'abc' }]), storage: { editorCode: 'mia-code-0123456789abcdefghij' }, hash: '#editor=mia-code-0123456789abcdefghij' }
  ]) {
    const p = await openPage({ config: helper, ...opts });
    try {
      assert.equal(p.$('list').querySelector('button.move'), null);
      assert.equal(p.$('editorAccess').hidden, true);
      assert.equal(p.window.location.hash, '');
      assert.equal(p.window.localStorage.getItem('editorCode'), null);
    } finally { p.close(); }
  }
});

test('the owner switches a person on and off; the helper gets the list of names, the owner\'s moves keep it', async () => {
  const p = await openPage({ config: helper, movesFile: file([]), storage: { movesKey: 'k' } });
  try {
    assert.equal(p.window.localStorage.getItem('movesKey'), null, 'an old GitHub key is removed from the browser');
    assert.equal(p.$('movesSetup').hidden, false);
    await p.click(p.$('movesSetup'));
    assert.equal(p.$('editorAdmin').hidden, false);
    const box = name => p.$('editorList').querySelector(`[data-editor="${name}"]`);
    assert.equal(box('Ryo').checked, true);
    assert.equal(box('Ryo').disabled, true, 'the owner always may');
    assert.equal(box('Belly').checked, false);
    box('Belly').checked = true;
    box('Belly').dispatchEvent(new p.window.Event('change', { bubbles: true }));
    await p.settle(300);
    assert.deepEqual(p.state.delayPosts.at(-1), { editors: ['Belly'] });
    assert.deepEqual(p.state.movesSaved.editors.map(e => e.person), ['Belly']);
    assert.match(p.$('editorMsg').textContent, /Belly darf jetzt bearbeiten/);
    assert.match(box('Belly').closest('label').textContent, /darf seit/);
    // a move by the owner keeps the editors
    p.$('keyDlg').close();
    await p.click(p.$('list').querySelector('button.move'));
    await p.click(p.$('moveSkip'), 300);
    assert.deepEqual(p.state.movesSaved.editors.map(e => e.person), ['Belly']);
    assert.ok(p.state.movesSaved.moves.some(m => m.skip));
    await p.click(p.$('movesSetup'));
    box('Belly').checked = false;
    box('Belly').dispatchEvent(new p.window.Event('change', { bubbles: true }));
    await p.settle(300);
    assert.deepEqual(p.state.delayPosts.at(-1), { editors: [] });
    assert.equal(p.state.movesSaved.editors, undefined);
    assert.ok(p.state.movesSaved.moves.some(m => m.skip), 'removing an editor keeps the moves');
  } finally { p.close(); }
});

test('a refused change of rights is undone on the switch and said in plain words', async () => {
  const p = await openPage({ config: helper, movesFile: file([]), storage: { movesKey: 'k' }, movesReply: () => ({ __status: 403, error: 'Das darf nur Ryo' }) });
  try {
    await p.click(p.$('movesSetup'));
    const box = p.$('editorList').querySelector('[data-editor="Belly"]');
    box.checked = true;
    box.dispatchEvent(new p.window.Event('change', { bubbles: true }));
    await p.settle(300);
    assert.equal(p.$('editorList').querySelector('[data-editor="Belly"]').checked, false);
    assert.match(p.$('editorMsg').textContent, /Das darf nur Ryo/);
  } finally { p.close(); }
});
