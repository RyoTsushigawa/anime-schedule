import test from 'node:test';
import assert from 'node:assert/strict';
import { changeLines, formatHistory } from '../features/plan-history.js';

test('G9: one save as lines: moves, delays, absences; unchanged entries left out', () => {
	const before = {
		moves: [{ show: 'a', title: 'Alpha', tag: 'Mi.', time: '20:00', week: '' }],
		absent: [{ day: '2026-12-23', people: ['Rei'] }]
	};
	const after = {
		moves: [
			{ show: 'a', title: 'Alpha', tag: 'Mi.', time: '20:00', week: '' },
			{ show: 'b', title: 'Beta', tag: 'Do.', time: '21:00', week: '2026-12-21' }
		],
		delays: [{ id: 'd1', day: '2026-12-23', at: '20:00', minutes: 15, reason: 'Essen' }],
		absentRules: [{ id: 'r1', person: 'Belly', weekdays: [0, 2], start: '2026-12-21', from: '21:00' }]
	};
	assert.deepEqual(changeLines(before, after), [
		'Beta auf Do. 21:00 (Woche ab Mo 21.12.)',
		'Verspätung Mi 23.12.: +15 Min. ab 20:00 (Essen)',
		'Wöchentlich abwesend: Belly, Mo, Mi (weg ab 21:00)',
		'Nicht mehr abwesend Mi 23.12.: Rei'
	]);
});
test('G9: newest first with time and person, saves without a change skipped', () => {
	const files = new Map([
		['p', { moves: [] }],
		['c1', { moves: [{ show: '@pauses', day: '2026-12-23', week: '2026-12-21' }] }],
		['c2', { moves: [{ show: '@pauses', day: '2026-12-23', week: '2026-12-21' }] }]
	]);
	const text = formatHistory(
		[
			{ sha: 'c2', parent: 'c1', at: '2026-12-21T18:00:00Z', message: 'Move shows (Marius)' },
			{ sha: 'c1', parent: 'p', at: '2026-12-21T17:05:00Z', message: 'Move shows (Rei)' }
		],
		files
	);
	assert.equal(text, '**Mo., 21.12., 18:05 · Rei**\nMi 23.12.: Zeiten beibehalten');
});
