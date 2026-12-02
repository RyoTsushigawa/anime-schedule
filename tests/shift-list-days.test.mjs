import test from 'node:test';
import assert from 'node:assert/strict';
import { readShifts } from '../bot/features/shift-text.js';
// Marius, 26 Nov 2026: "Donnerstag" was listed before "Freitag und Samstag 22:00 Uhr" and got lost.
test('a day listed without its own time takes the next time in the sentence', () => {
  const msg = 'Woche 2: 23.11-28.11\nMontag und Dienstag 15:00 Uhr, Donnerstag, Freitag und Samstag 22:00 Uhr, Mittwoch frei.\nMontag und Mittwoch 17:30-20:45 Abendschule.';
  const plan = readShifts(msg, '2026-11-26');
  assert.equal(plan.get('2026-11-26'), '22:00', 'Donnerstag');
  assert.equal(plan.get('2026-11-27'), '22:00');
  assert.equal(plan.get('2026-11-28'), '22:00');
  assert.equal(plan.get('2026-11-23'), null, 'Montag 15:00 is early: nothing to enter');
  assert.equal(plan.get('2026-11-25'), null, 'Mittwoch frei');
});
test('a listed day before "frei" or a time span is not entered, and a new sentence starts fresh', () => {
  const msg = 'Woche 3: 30.11-05.12\nMontag, Dienstag frei. Mittwoch\nDonnerstag 22 Uhr, Freitag, Samstag 17:30-20:45 Kurs.';
  const plan = readShifts(msg, '2026-11-30');
  assert.equal(plan.get('2026-11-30'), null, 'Montag goes with frei');
  assert.equal(plan.get('2026-12-02'), null, 'Mittwoch alone on its line: no time, nothing entered');
  assert.equal(plan.get('2026-12-03'), '22:00');
  assert.equal(plan.get('2026-12-04'), null, 'Freitag goes with the time span');
});
