import test from 'node:test';
import assert from 'node:assert/strict';
import { message } from '../tools/health-check.mjs';
// The daily Wartung check's message for the logs channel: nothing when all is fine; problems with their links.
test('all fine: no message at all', () => {
  assert.equal(message([{ level: 'ok', name: 'A', text: 'x' }]), '');
});
test('problems: one line each (🔴 error, 🟡 warning) with the run\'s link, and where to fix it', () => {
  const text = message([
    { level: 'error', name: 'Guckplan-Sicherung', text: 'fehlgeschlagen vor 3 Std.', url: 'https://github.com/r/runs/1' },
    { level: 'warn', name: 'Börsenkurse', text: 'überfällig' },
    { level: 'ok', name: 'Trailer-Listen', text: 'zuletzt gelaufen vor 2 Std.' },
  ]);
  assert.equal(text, [
    'Wartung: 2 Sachen brauchen einen Blick.',
    '🔴 Guckplan-Sicherung: fehlgeschlagen vor 3 Std. (<https://github.com/r/runs/1>)',
    '🟡 Börsenkurse: überfällig',
    'Details und „Nochmal starten“: Mehr › Wartung auf der Seite.',
  ].join('\n'));
  assert.doesNotMatch(text, /Trailer/);
});
