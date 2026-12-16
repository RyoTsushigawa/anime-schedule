import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
// Tool pages (tool-theme.js): Ctrl/⌘ + Enter in a field presses the nearest main action;
// back online, a visible "Nochmal versuchen" is pressed
const script = readFileSync(new URL('../tool-theme.js', import.meta.url), 'utf8');
function page(html) {
  const { window } = new JSDOM(`<body>${html}</body>`, { runScripts: 'outside-only' });
  // jsdom has no layout: every element counts as shown
  Object.defineProperty(window.HTMLElement.prototype, 'offsetParent', { get() { return this.parentNode; } });
  window.eval(script);
  const clicks = [];
  for (const b of window.document.querySelectorAll('button')) b.addEventListener('click', () => clicks.push(b.id));
  return { window, clicks };
}
test('Ctrl+Enter presses the main action of the part around the field', () => {
  const { window, clicks } = page('<section><input id="a"><button id="near" class="pill primary">Speichern</button></section><section><button id="far" class="pill primary">Los</button></section><button id="plain">x</button>');
  const key = (target, init) => target.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }));
  key(window.document.getElementById('a'), { ctrlKey: true });
  key(window.document.getElementById('a'), {});
  key(window.document.body, { metaKey: true });
  assert.deepEqual(clicks, ['near']);
});
test('back online presses a visible retry button only', () => {
  const { window, clicks } = page('<button id="retry">Nochmal versuchen</button><button id="off" disabled>Nochmal versuchen</button><button id="other">Speichern</button>');
  window.dispatchEvent(new window.Event('online'));
  assert.deepEqual(clicks, ['retry']);
});
