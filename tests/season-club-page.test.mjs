import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import { bindLedger } from './wallet-ledger-stub.mjs';

// The real page with its real scripts against the real votes helper: a made-up answer once hid that the page asked
// for a season name the helper refuses
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const origin = 'https://ryotsushigawa.github.io', site = origin + '/anime-schedule/', api = 'https://votes.test';
const NOW = Date.parse('2026-12-22T06:00:00Z');
const item = (id, english, premiere) => ({ english, premiere, precision: 4, cover: `https://s4.anilist.co/file/anilistcdn/media/anime/cover/small/bx${id}-a.jpg` });
const FILES = {
  'config.json': { previewVotesUrl: api },
  'seasons.json': { seasons: { 'winter-2027': [item(11, 'Alpha', Date.parse('2026-12-30T15:00:00Z') / 1000), item(22, 'Beta'), item(33, 'Gamma')] } },
  'season-sequels.json': { seasons: { 'winter-2027': [33] } },
  'backup/sheet/index.json': { tabs: [{ name: 'Guckplan Herbst 2026', colors: { Matthias: '#fff' } }] },
};
const json = data => new Response(JSON.stringify(data));
const stubbed = globalThis.fetch;
const siteFetch = async (url, init) => {
  const file = Object.keys(FILES).find(f => new URL(url, site).pathname.endsWith('/' + f));
  return file ? json(FILES[file]) : stubbed(url, init);
};
globalThis.fetch = siteFetch;

const newEnv = () => {
  const data = new Map();
  const env = { SITE_ORIGIN: origin, SITE_URL: site, TEST_NOW: NOW, DRAFT_GRANTS: {}, GROUP_ACCESS_CODE: 'group-code-1234567890',
    AWARDS: { get: async k => data.get(k) || null, put: async (k, v) => data.set(k, v), delete: async k => data.delete(k),
      list: async () => ({ keys: [], list_complete: true }) } };
  bindLedger(env);
  return env;
};
async function open(env, hash, storage) {
  const dom = new JSDOM(read('season-club.html').replace(/<script\b[^>]*><\/script>/g, ''), { url: site + 'season-club.html' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom, ctx = dom.getInternalVMContext();
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.AbortSignal.timeout ||= () => undefined;
  window.fetch = (url, init = {}) => {
    const { signal, ...rest } = init;
    return String(url).startsWith(api) ? worker.fetch(new Request(url, { ...rest, headers: { Origin: origin, ...rest.headers } }), env) : siteFetch(url, rest);
  };
  vm.runInContext(`{ const Real = Date; globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [${NOW}])); } static now() { return ${NOW}; } }; }`, ctx);
  for (const file of ['common.js', 'identity.js', 'season-club-core.js', 'season-club.js']) vm.runInContext(read(file), ctx, { filename: file });
  return { window, $: id => window.document.getElementById(id) };
}
async function until(check, what) {
  for (const end = Date.now() + 4000; !check(); await new Promise(r => setTimeout(r, 10))) if (Date.now() > end) assert.fail(what());
}
const later = 4e12;
for (const [how, who, storage] of [
  ['AniList', 'Ryo', { anilistAccounts: JSON.stringify([{ provider: 'anilist', name: 'RyoTsushigawa', token: 'tok-RyoTsushigawa', expires: later }]) }],
  ['PIN', 'Matthias', { 'personPin:Matthias': '1234' }],
]) for (const hash of ['#draft', '']) test(`draft: signed in with ${how}, opened ${hash ? 'by link' : 'by tab'}: pick, save, still there after a reload`, async () => {
  const env = newEnv();
  let page = await open(env, hash, storage);
  const status = () => page.$('clubStatus').textContent, ready = () => /Gruppenstand geladen/.test(status());
  // a PIN person picks their name first; a list login is already chosen
  const choose = async () => { if (page.$('clubPerson').value === who) return; page.$('clubPerson').value = who; page.$('clubPerson').onchange(); await until(() => !ready(), status); await until(ready, status); };
  try {
    await until(ready, status);
    await choose();
    if (!hash) page.$('tabDraft').click();
    assert.equal(page.$('draftPanel').hidden, false);
    assert.equal(page.$('jarPanel').hidden, true);
    const choice = page.window.document.querySelector('#draftChoices [data-id="22"]');
    assert.ok(choice && !choice.disabled, page.$('draftSaveHint').textContent);
    assert.equal(page.window.document.querySelector('#draftChoices [data-id="33"]'), null, 'no sequels');
    choice.click();
    page.$('draftSave').click();
    await until(() => /gespeichert und bleibt geheim/.test(status()), status);
    page.window.close();
    page = await open(env, '#draft', storage);
    await until(ready, status);
    await choose();
    assert.match(page.$('draftList').textContent, /Beta/);
  } finally { page.window.close(); }
});
