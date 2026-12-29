// Opens the real page (index.html + common.js + app.js) in jsdom with a fixed clock and fake
// answers from AniList, Google Sheets and the site, so whole workflows can be clicked through
// without a browser or the network. Each test gets a fresh page; `fail` makes a source fail.
process.env.TZ = 'Europe/Berlin';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { after } from 'node:test';

// Pages still open when a test fails halfway would keep their timers (and the run) going
const open = new Set();
after(() => { for (const window of open) window.close(); });

import { read, sec, NOW, MEDIA, fakeSite } from './fake-site.mjs';
export { sec, NOW, MEDIA, fakeSite };

// The page's scripts in index.html's order (frame-guard.js and early.js left out; early.js with opts.early)
export const PAGE_SCRIPTS = [...read('index.html').matchAll(/<script\b[^>]*\bsrc="([^"?]+)/g)].map(m => m[1])
  .filter(f => !['frame-guard.js', 'early.js'].includes(f) && !f.endsWith('.mjs'));

export async function openPage(opts = {}) {
  const html = read(opts.wrapped ? 'wrapped.html' : 'index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  const dom = new JSDOM(html, { url: 'https://ryotsushigawa.github.io/anime-schedule/' + (opts.hash || ''), runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  open.add(window);
  // Web Crypto (SHA-256 for editor codes, N61) and TextEncoder from Node; jsdom has neither
  if (!window.crypto?.subtle) Object.defineProperty(window, 'crypto', { value: globalThis.crypto, configurable: true });
  if (!window.TextEncoder) window.TextEncoder = TextEncoder;
  // the first-visit welcome only where a test asks for it (opts.welcome)
  if (!opts.welcome) window.localStorage.setItem('welcomeSeen', '1');
  // the Plan's owner (before v30 a GitHub key "movesKey" in storage): signed in with Discord as Ryo, saving through
  // the delays helper (fake-site keeps a saved Plan in state.movesSaved, as GitHub did)
  if (opts.storage?.movesKey && !opts.notOwner) {
    opts = { ...opts, ownerHelper: true, config: { delaysUrl: 'https://delays.test/', ...opts.config } };
    window.localStorage.setItem('discordLogin', JSON.stringify({ token: 'discord-ryo', person: opts.owner || 'Ryo', expires: 4e12 }));
  }
  for (const [k, v] of Object.entries(opts.storage || {})) window.localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(opts.session || {})) window.sessionStorage.setItem(k, v);
  const site = fakeSite(opts);
  window.fetch = site.fetch;

  // Fixed clock (tests can move it on with page.advance), and what jsdom doesn't have
  const ctx = dom.getInternalVMContext();
  vm.runInContext(`(() => {
    const Real = Date; let now = ${opts.now ?? NOW};
    globalThis.__advance = ms => { now += ms; };
    globalThis.Date = class extends Real {
      constructor(...a) { super(...(a.length ? a : [now])); }
      static now() { return now; }
    };
  })();`, ctx);
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.scrollTo = window.scrollBy = () => {};
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
  const { list, calls, malList, malCalls, fail, state } = site;
  Object.defineProperty(window.navigator, 'onLine', { get: () => !state.offline, configurable: true });
  window.console.warn = () => {};

  for (const file of (opts.wrapped ? ['common.js', 'mal.js', 'wrapped-data.js', 'wrapped.js'] : [...(opts.early ? ['early.js'] : []), ...PAGE_SCRIPTS])) vm.runInContext(read(file), ctx, { filename: file });

  const page = {
    window, document: window.document, calls, list, malList, malCalls, fail, state,
    storage: () => Object.fromEntries(Object.keys(window.localStorage).map(k => [k, window.localStorage.getItem(k)])),
    notes: () => [...window.document.querySelectorAll('.datanote div')].map(d => d.textContent),
    $: id => window.document.getElementById(id),
    run: code => vm.runInContext(code, ctx),
    advance: ms => vm.runInContext(`__advance(${ms})`, ctx),
    // Waits until the page has nothing left to do (its own requests and redraws)
    settle: async (ms = 150) => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, ms / 6)); },
    click: async (el, ms) => { el.click(); await page.settle(ms); },
    days: () => [...window.document.querySelectorAll('#list .day h2')].map(h => h.getAttribute('title') || h.textContent),
    rows: () => [...window.document.querySelectorAll('#list .row')].map(r => r.querySelector('.title')?.textContent.trim()),
    close: () => window.close(),
  };
  await page.settle(300);
  return page;
}
