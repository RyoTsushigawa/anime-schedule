import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// style.css holds what every page shares; plan.css only the Plan's own look, so a Plan change can't reach a tool page
const pages = readdirSync(new URL('..', import.meta.url)).filter(f => f.endsWith('.html'));
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('only the Plan loads plan.css, after style.css', () => {
  const index = read('index.html');
  assert.ok(index.indexOf('href="style.css"') >= 0 && index.indexOf('href="style.css"') < index.indexOf('href="plan.css"'));
  for (const page of pages.filter(p => p !== 'index.html')) assert.doesNotMatch(read(page), /plan\.css/, page);
});
