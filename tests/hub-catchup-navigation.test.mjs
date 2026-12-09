import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
import { readFileSync } from 'node:fs';

test('Hub Catch-up shortcut selects Catch-up even if the stored view is week', async () => {
  const page=await openPage({hash:'?view=catchup',storage:{view:'week'}});
  try {
    assert.equal(page.window.location.search,'?view=catchup');
    assert.equal(page.$('viewCatchup').getAttribute('aria-pressed'),'true');
    assert.equal(page.$('viewWeek').getAttribute('aria-pressed'),'false');
    assert(page.document.body.classList.contains('catchup'));
  } finally {page.close();}
});

test('explicit week link overrides a stored Catch-up preference', async () => {
  const page=await openPage({hash:'?view=week',storage:{view:'catchup'}});
  try {
    assert.equal(page.$('viewWeek').getAttribute('aria-pressed'),'true');
    assert(!page.document.body.classList.contains('catchup'));
  } finally {page.close();}
});

test('unknown query view does not override stored preference', async () => {
  const page=await openPage({hash:'?view=unknown',storage:{view:'catchup'}});
  try {
    assert.equal(page.$('viewCatchup').getAttribute('aria-pressed'),'true');
  } finally {page.close();}
});

test('Hub Catch-up destination requests supported view',()=>{
  const hub=readFileSync(new URL('../hub.js',import.meta.url),'utf8');
  assert.match(hub,/header\('Catch-up','Nachholen →','\.\/\?view=catchup','catchup'\)/);
});

test('all Hub navigation back to the Plan explicitly opens the weekly view', () => {
  const html=readFileSync(new URL('../hub.html',import.meta.url),'utf8');
  const hub=readFileSync(new URL('../hub.js',import.meta.url),'utf8');
  assert.match(html,/class="tool-back pill hub-plan-link" href="\.\/\?view=week"/);
  assert.match(hub,/header\('Heute im Programm','Im Plan abhaken →','\.\/\?view=week','today'\)/);
  assert.match(hub,/hero\.href='\.\/\?view=week'/);
});
