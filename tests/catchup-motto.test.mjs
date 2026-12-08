import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('catch-up motto starts at 100 open episodes and grows more worried', async () => {
  const p = await openPage();
  try {
    const at = n => p.run(`catchupMotto(${n})`);
    assert.equal(at(0), '');
    assert.equal(at(99), '');
    assert.match(at(100), /Jede Reise/);
    assert.match(at(149), /Jede Reise/);
    assert.match(at(450), /Sorgen/);
    assert.match(at(5000), /Tausend/);
  } finally { p.close(); }
});
