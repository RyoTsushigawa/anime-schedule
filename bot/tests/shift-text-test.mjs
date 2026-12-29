import test from 'node:test';
import assert from 'node:assert/strict';
import { readShifts } from '../features/shift-text.js';
// Marius's message (19 Nov 2026), as he writes it
const message = `Ab dem 5.10.26-13.09.27 montags und mittwochs erst ab 21 Uhr da 

Arbeitszeiten November
Woche 1: 16.11-21.11
Montag und Freitag 16:00 Uhr, Dienstag 22:00 Uhr, Donnerstag und Samstag 15 Uhr, Mittwoch frei. Montag und Mittwoch 17:30-20:45 Abendschule.

Woche 2: 23.11-28.11
Montag, Dienstag und Freitag 15:00 Uhr, Donnerstag und Samstag 22:00 Uhr, Mittwoch frei. Montag und Mittwoch 17:30-20:45 Abendschule. 

Pläne ab jetzt alle 2 Wochen updatet.
 Wenn möglich, wenn es keine Umstände verursacht, bei Planung einbeziehen. `;
test('both weeks: only times from 19:00 on become "away until", everything else nothing', () => {
	const plan = readShifts(message, '2026-11-20');
	assert.deepEqual(Object.fromEntries(plan), {
		'2026-11-16': null,
		'2026-11-17': '22:00',
		'2026-11-18': null,
		'2026-11-19': null,
		'2026-11-20': null,
		'2026-11-21': null,
		'2026-11-23': null,
		'2026-11-24': null,
		'2026-11-25': null,
		'2026-11-26': '22:00',
		'2026-11-27': null,
		'2026-11-28': '22:00'
	});
});
test('a December plan running into January gets the right years; a later time only counts from 19:00', () => {
	const plan = readShifts('Woche 1: 28.12-02.01\nMontag 19:30 Uhr, Freitag 18 Uhr', '2026-12-20');
	assert.equal(plan.get('2026-12-28'), '19:30');
	assert.equal(plan.get('2027-01-01'), null);
	assert.equal(plan.size, 6);
});
test('no week header: nothing is read', () => {
	assert.equal(readShifts('Montag 22 Uhr', '2026-11-20').size, 0);
});
