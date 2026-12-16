import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// Pinnwand in the Plan (board.js): the pin in the header counts the notes and opens them; posting as yourself.
const soon = new Date(Date.UTC(2026, 10, 30)).toISOString(), earlier = new Date(Date.UTC(2026, 9, 27)).toISOString();
const NOTES = { owner: 'Ryo', notes: [
  { id: '11111111-1111-4111-8111-111111111111', person: 'Marius', text: 'Erst ab 21:00 da.', at: earlier, until: soon },
  { id: '22222222-2222-4222-8222-222222222222', person: 'Ryo', text: 'Draft schließt am 1. Januar.', at: earlier, until: soon }] };
const settled = () => new Promise(r => setTimeout(r, 30));
async function open(storage) {
  const posts = [];
  const p = await openPage({
    storage: { previewGroupCode: 'code-code-code-code', ...storage },
    config: { previewVotesUrl: 'https://votes.test' },
    profiles: { MaRyo: [{ provider: 'anilist', name: 'RyoTsushigawa' }], Marius: [{ provider: 'anilist', name: 'Farawyn98' }] },
    votes: (url, init = {}, json) => {
      if ((init.method || 'GET') === 'GET') return json(NOTES);
      posts.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return json(url.endsWith('/delete') ? { ok: true } : { ok: true, note: { id: '33333333-3333-4333-8333-333333333333', ...JSON.parse(init.body), at: earlier, until: soon } });
    }
  });
  for (let i = 0; i < 20 && !p.$('boardButton').querySelector('.header-board-badge'); i++) await settled();
  return { p, posts };
}

test('the pin counts the active notes; opening shows them, Ryo (the owner) may delete both', async () => {
  const { p } = await open({ anilistAccounts: JSON.stringify([{ provider: 'anilist', name: 'RyoTsushigawa', token: 'tok' }]) });
  try {
    // Marius's note is new to this browser, Ryo's own is not
    const badge = () => p.$('boardButton').querySelector('.header-board-badge');
    assert.equal(badge().textContent, '1 neu');
    assert.ok(!badge().classList.contains('read'));
    await p.click(p.$('boardButton'));
    for (let i = 0; i < 20 && !p.document.querySelector('.board-note'); i++) await settled();
    assert.ok(p.$('boardDlg').open);
    // seen in the open dialog: the plain count, no longer coloured
    assert.equal(badge().textContent, '2');
    assert.ok(badge().classList.contains('read'));
    assert.deepEqual([...p.document.querySelectorAll('.board-note b')].map(b => b.textContent), ['Marius', 'Ryo']);
    assert.equal(p.document.querySelectorAll('.board-del').length, 2);
  } finally { p.close(); }
});

test('posting sends the note as the logged-in person with their login and shows it at once', async () => {
  const { p, posts } = await open({ anilistAccounts: JSON.stringify([{ provider: 'anilist', name: 'RyoTsushigawa', token: 'tok' }]) });
  try {
    await p.click(p.$('boardButton'));
    for (let i = 0; i < 20 && !p.document.querySelector('.board-note'); i++) await settled();
    const area = p.document.querySelector('.board-input');
    area.value = 'Heute ohne mich.'; area.dispatchEvent(new p.window.Event('input'));
    const select = p.document.querySelector('.board-compose select');
    select.value = 'week'; select.dispatchEvent(new p.window.Event('change'));
    p.document.querySelector('.board-compose').dispatchEvent(new p.window.Event('submit', { cancelable: true }));
    for (let i = 0; i < 20 && p.document.querySelectorAll('.board-note').length < 3; i++) await settled();
    assert.deepEqual(posts[0].body, { text: 'Heute ohne mich.', until: 'week', person: 'Ryo' });
    assert.equal(posts[0].headers['X-AniList-Token'], 'tok');
    assert.equal(p.document.querySelector('.board-note .board-text').textContent, 'Heute ohne mich.');
    assert.equal(p.$('boardButton').querySelector('.header-board-badge').textContent, '3');
  } finally { p.close(); }
});

test('signed out, the dialog says how to sign in, and nothing is fetched', async () => {
  const p = await openPage({ config: { previewVotesUrl: 'https://votes.test' }, votes: () => { throw new Error('no fetch without a code'); } });
  try {
    await p.click(p.$('boardButton'));
    // one short line first; its button unfolds the sign-in form
    assert.ok(!p.$('boardBody').querySelector('.sign-in'));
    await p.click(p.$('boardBody').querySelector('.sign-in-short button'));
    assert.ok(p.$('boardBody').querySelector('.sign-in a[href="./"]'));
    assert.equal(p.$('boardButton').querySelector('.header-board-badge'), null);
  } finally { p.close(); }
});
