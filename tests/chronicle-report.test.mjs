import test from 'node:test';
import assert from 'node:assert/strict';
import { report } from '../tools/chronicle-report.mjs';
import { planMeanings } from '../tools/chronicle.mjs';
// The short report on the Season Chronicle (chronicle/README.md) that replaced the tab-by-tab archive audit.
const show = (title, e, extra) => ({ title, e, ...extra });
const chronicle0 = { generated: '2026-11-26T03:00:00Z', excluded: [{ tab: 'Winter 2026 MAG', reason: 'andere Gruppe (MAG)' }, { tab: 'Game Zeug', reason: 'kein Guckplan' }],
  seasons: [
    { key: 'fall-2021', name: 'Herbst 2021', notes: ['ohne Zeiten'], plan: { tab: 'Fall 2021', source: 'list', timed: false, people: ['A', 'B'], hiddenPeople: [], shows: [show('X', ['Ja', 'tell me if gud'])] } },
    { key: 'fall-2026', name: 'Herbst 2026', plan: { tab: 'Guckplan Herbst 2026', source: 'plan', timed: true, people: ['A', 'B', 'C'], hiddenPeople: ['C'], shows: [show('Y', ['Ja', 'Hmm', '']), show('Z', ['Nein', '', ''], { dropped: true })] } },
    { key: 'winter-2027', name: 'Winter 2027', plan: null, notes: ['noch kein Guckplan'] },
  ] };
const chronicle = { ...chronicle0, seasons: chronicle0.seasons.map(s => s.plan ? { ...s, plan: planMeanings(s.plan) } : s) };
test('one line per season, newest first, with where its plan comes from and the archive state', () => {
  const text = report(chronicle, [{ key: 'fall-2026', status: 'laufend', changes: [1, 2], history: { recordedSince: '2026-11-12T07:00:00Z' } }, { key: 'fall-2021', status: 'abgeschlossen', changes: [] }]);
  const rows = text.split('\n').filter(l => /^\| (Herbst|Winter)/.test(l));
  assert.deepEqual(rows.map(r => r.split(' | ')[0]), ['| Winter 2027', '| Herbst 2026', '| Herbst 2021']);
  assert.match(rows[1], /Guckplan: Guckplan Herbst 2026 \| 2 \| 1 \| 2 \(\+1 inaktiv\) \| laufend, 2 Änderungen/);
  assert.match(rows[2], /Season-Liste mit Stimmen: Fall 2021 .*nur letzter Stand.*ohne Zeiten/);
  assert.match(text, /\*\*3 Seasons\*\*.*\*\*2 mit Plan\*\*: 1 Guckpläne, 1 nur Season-Liste/);
});
test('left-out tabs grouped by reason; unread entries counted, the known ones never', () => {
  const text = report(chronicle);
  assert.match(text, /\*\*andere Gruppe \(MAG\)\*\* \(1\): Winter 2026 MAG/);
  assert.match(text, /„Hmm“ ×1 \(Herbst 2026\)/);assert.match(text, /„tell me if gud“ ×1 \(Herbst 2021\)/);
  assert.doesNotMatch(text, /„Ja“|„Nein“/);
});
