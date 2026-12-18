import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
// sw.js: a tool page and everything it loads (shared files too, by the referrer) come fresh together; the plan
// keeps its saved copies. A fresh page script next to an older common.js broke the Season Preview.
const src = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const TOOL_FILE = new Function('return ' + src.match(/const TOOL_FILE = (\/.*\/);/)[1])();
const fresh = (url, referrer = '') => { let from = ''; try { from = new URL(referrer).pathname; } catch {} return TOOL_FILE.test(new URL(url).pathname) || TOOL_FILE.test(from); };
const B = 'https://x.github.io/anime-schedule/';
test('shared files come fresh for tool pages, saved-first for the plan', () => {
  assert.equal(fresh(B + 'common.js', B + 'season-preview.html?x=1'), true);
  assert.equal(fresh(B + 'style.css', B + 'tarot.html'), true);
  assert.equal(fresh(B + 'common.js', B + 'profil.html'), true);
  assert.equal(fresh(B + 'common.js', B), false);
  assert.equal(fresh(B + 'common.js', B + 'index.html'), false);
  assert.equal(fresh(B + 'app.js'), false);
  assert.equal(fresh(B + 'profil.mjs'), true);
});
test('every page but the plan is a tool page', () => {
  // a new page is a tool page unless it is added here on purpose
  const pages = readdirSync(new URL('..', import.meta.url)).filter(f => f.endsWith('.html') && f !== 'index.html').map(f => f.slice(0, -5));
  for (const p of pages) assert.equal(fresh(B + p + '.html'), true, p);
  assert.equal(fresh(B + 'index.html'), false);
});
test('an empty answer is never saved (a broken Pages deploy once served empty CSS)', async () => {
  const empty = new Function('return ' + src.match(/const empty = (async response => .*);/)[1])();
  assert.equal(await empty(new Response('')), true);
  assert.equal(await empty(new Response('body{}')), false);
  assert.equal(await empty(new Response('', { status: 404 })), false);
  assert.match(src, /if \(await empty\(response\)\) throw/);
});
test('a tool page opened offline with no saved copy gets the short note, not the browser error', async () => {
  const offlinePage = new Function('return ' + src.match(/const offlinePage = (\(\) => new Response\([\s\S]*?\} \}\));/)[1])();
  const html = await offlinePage().text();
  assert.match(html, /Gerade offline/);
  assert.match(html, /href="">Nochmal versuchen/);
  assert.match(html, /href="\.\/">Zum Plan/);
  assert.match(src, /request\.mode === 'navigate' \? offlinePage\(\) : Response\.error\(\)/);
});
