import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import { bindLedger } from './wallet-ledger-stub.mjs';
import { openPage } from './harness.mjs';

// Who a page signs in as: a PIN goes with its name, and with several logins in one browser the right one is sent
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const origin = 'https://ryotsushigawa.github.io', later = 4e12;
const ani = (name, token) => ({ provider: 'anilist', name, token, expires: later });

async function signedIn(storage) {
  const dom = new JSDOM('', { url: origin + '/anime-schedule/', runScripts: 'outside-only' }), ctx = dom.getInternalVMContext();
  for (const [k, v] of Object.entries(storage)) dom.window.localStorage.setItem(k, v);
  dom.window.fetch = async () => new Response(read('wrapped-profiles.json'));
  for (const file of ['common.js', 'identity.js']) vm.runInContext(read(file), ctx, { filename: file });
  await vm.runInContext('Identity.ready', ctx);
  return code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, ctx));
}

test('a PIN person can write on the pages that send Identity.headers (Pinnwand), against the real votes helper', async () => {
  const data = new Map();
  const env = { SITE_ORIGIN: origin, GROUP_ACCESS_CODE: 'group-code-1234567890', AWARDS: {
    get: async k => data.get(k) ?? null, put: async (k, v) => data.set(k, v), delete: async k => data.delete(k),
    getWithMetadata: async k => ({ value: data.get(k) ?? null }), list: async () => ({ keys: [], list_complete: true }) } };
  bindLedger(env);
  const run = await signedIn({ 'personPin:Matthias': '1234' });
  const headers = run(`memberHeaders({ 'Content-Type': 'application/json', ...Identity.headers('Matthias') })`);
  const res = await worker.fetch(new Request('https://votes.test/board', { method: 'POST', headers: { Origin: origin, ...headers },
    body: JSON.stringify({ person: 'Matthias', text: 'Hallo', until: 'week' }) }), env);
  assert.equal(res.status, 200, await res.clone().text());
});

test('two logins in one browser: the owner\'s calls carry the owner\'s, the first one stays for reading', async () => {
  const run = await signedIn({ anilistAccounts: JSON.stringify([ani('Milkyway95', 'marvin'), ani('RyoTsushigawa', 'ryo')]) });
  assert.deepEqual(run('memberHeaders()'), { 'X-AniList-Token': 'marvin' });
  assert.deepEqual(run('headersAs(PLAN_OWNER)'), { 'X-AniList-Token': 'ryo' });
});

test('an account missing in "Wer ist wer" does not block the Discord or PIN sign-in', async () => {
  const stranger = JSON.stringify([ani('Stranger', 'nobody')]);
  let run = await signedIn({ anilistAccounts: stranger, 'personPin:Matthias': '1234' });
  assert.deepEqual(run('memberHeaders()'), { 'X-Person': 'Matthias', 'X-Person-Pin': '1234' });
  run = await signedIn({ anilistAccounts: stranger });
  assert.deepEqual(run('memberHeaders()'), { 'X-AniList-Token': 'nobody' }, 'without another sign-in it still goes along');
});

const helper = { delaysUrl: 'https://delays.test' };
test('Plan: saving a move sends the login of the person with the right, not the first one', async () => {
  const p = await openPage({ config: helper, movesFile: { moves: [], editors: [] },
    storage: { anilistAccounts: JSON.stringify([ani('Milkyway95', 'marvin'), ani('RyoTsushigawa', 'ryo')]) } });
  try {
    const sent = [], real = p.window.fetch;
    p.window.fetch = (url, init = {}) => {
      if (String(url).startsWith(helper.delaysUrl)) sent.push(init.headers['X-AniList-Token']);
      return real(url, init);
    };
    await p.run(`saveMoves([{ show: 'alpha', title: 'Alpha EN', tag: 'Do.', time: '21:00', week: '' }])`);
    assert.deepEqual(sent, ['ryo']);
  } finally { p.close(); }
});

test('Plan: GitHub\'s public limit used up: the newest list comes through the helper, nobody\'s change is lost', async () => {
  const theirs = { show: 'beta', title: 'Beta EN', tag: 'Fr.', time: '22:00', week: '' };
  const mine = `[...moves, { show: 'alpha', title: 'Alpha EN', tag: 'Do.', time: '21:00', week: '' }]`;
  const p = await openPage({ storage: { movesKey: 'k' }, movesFile: { moves: [] }, githubFile: { moves: [theirs] } });
  try {
    const real = p.window.fetch;
    p.window.fetch = (url, init) => String(url).startsWith('https://api.github.com') ? Promise.resolve(new Response('{}', { status: 403 })) : real(url, init);
    await p.run(`saveMoves(${mine})`);
    assert.deepEqual(p.state.movesSaved.moves.map(m => m.show).sort(), ['alpha', 'beta']);
  } finally { p.close(); }
  const q = await openPage({ storage: { movesKey: 'k' }, movesFile: { moves: [] }, githubFile: { moves: [theirs] }, ghReply: () => ({ __status: 502, error: 'x' }) });
  try {
    const real = q.window.fetch;
    q.window.fetch = (url, init) => String(url).startsWith('https://api.github.com') ? Promise.resolve(new Response('{}', { status: 403 })) : real(url, init);
    assert.match(await q.run(`saveMoves(${mine}).then(() => '', e => e.message)`), /neueste Stand ist gerade nicht lesbar/);
    assert.equal(q.state.movesSaved, undefined, 'nothing written over the others');
  } finally { q.close(); }
});

test('rights: switching on two people one after the other keeps both, also while the site still has the old list', async () => {
  const p = await openPage({ config: helper, movesFile: { updated: '2026-10-01T00:00:00Z', moves: [], editors: [] }, storage: { movesKey: 'k' } });
  try {
    await p.click(p.$('movesSetup'));
    const flip = async name => {
      const box = p.$('editorList').querySelector(`[data-editor="${name}"]`);
      box.checked = true;
      box.dispatchEvent(new p.window.Event('change', { bubbles: true }));
      assert.ok([...p.$('editorList').querySelectorAll('[data-editor]')].every(b => b.disabled), 'one save at a time');
      await p.settle(300);
    };
    await flip('Belly');
    await p.run('loadMoves()');
    await flip('Rei');
    assert.deepEqual(p.state.delayPosts.at(-1), { editors: ['Belly', 'Rei'] });
    assert.equal(p.$('editorList').querySelector('[data-editor="Ryo"]').disabled, true);
    assert.equal(p.$('editorList').querySelector('[data-editor="Belly"]').disabled, false);
  } finally { p.close(); }
});
