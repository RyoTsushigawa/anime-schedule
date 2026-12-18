import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
// H14 (common.js): with a mouse, a title shows as the page's own hint and is given back afterwards
test('title hint: shown in the page style, title restored on leave, icon-only button keeps a name', async () => {
  const dom = new JSDOM('<!doctype html><body><button id="b" title="Neu laden"><svg></svg></button><p id="p">x</p></body>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.matchMedia = () => ({ matches: true });
  w.eval(readFileSync(new URL('../common.js', import.meta.url), 'utf8'));
  const b = w.document.getElementById('b');
  b.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true }));
  assert.equal(b.hasAttribute('title'), false);
  assert.equal(b.getAttribute('aria-label'), 'Neu laden');
  await new Promise(r => setTimeout(r, 400));
  assert.equal(w.document.querySelector('.tip')?.textContent, 'Neu laden');
  b.dispatchEvent(new w.MouseEvent('mouseout', { bubbles: true, relatedTarget: w.document.getElementById('p') }));
  assert.equal(b.title, 'Neu laden');
  assert.equal(w.document.querySelector('.tip'), null);
});
