import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
// C17: every file a page or the service worker names must exist (a missing one only shows up offline or as a
// 404 in someone's console). C8: every tool page is in the service worker's list of pages that load fresh.
const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const pages = readdirSync(root).filter(f => f.endsWith('.html'));
const sw = read('sw.js');

test('C17: files named by the pages exist', () => {
  const missing = [];
  for (const page of pages)
    for (const [, f] of read(page).matchAll(/(?:src|href)="([\w./-]+\.(?:m?js|css|png|svg|ico|json|webmanifest))(?:[?#][^"]*)?"/g))
      if (!/^https?:/.test(f) && !existsSync(new URL(f, root))) missing.push(`${page}: ${f}`);
  assert.deepEqual(missing, []);
});
test('C17: files the service worker saves exist', () => {
  const files = [...sw.match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.ok(files.length > 20);
  assert.deepEqual(files.filter(f => f !== './' && !existsSync(new URL(f, root))), []);
});
test('C8: every tool page is in the service worker list of pages that load fresh', () => {
  const TOOL_FILE = new Function(sw.match(/const TOOL_FILE = [^\n]*;/)[0] + 'return TOOL_FILE;')();
  const left = pages.filter(p => p !== 'index.html' && !TOOL_FILE.test('/anime-schedule/' + p));
  assert.deepEqual(left, []);
});
