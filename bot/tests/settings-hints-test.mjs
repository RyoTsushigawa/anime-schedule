import test from 'node:test';
import assert from 'node:assert/strict';
import { repairHints } from '../features/settings-check.js';

const ok = { lastSuccess: 1000, lastError: null };
test('G13: nothing to say when all is well', () => {
	assert.deepEqual(
		repairHints(
			{
				schedule: ok,
				daily: ok,
				post: { date: '2026-12-21' },
				today: '2026-12-21',
				clock: '10:00',
				weekTrouble: null,
				plan: { results: [{ ok: true }] }
			},
			2000
		),
		[]
	);
});
test('G13: each problem with what to do', () => {
	const hints = repairHints(
		{
			schedule: { lastSuccess: 0, lastError: 'GitHub 403' },
			daily: ok,
			post: { date: '2026-12-20' },
			today: '2026-12-21',
			clock: '09:20',
			weekTrouble: { since: '2026-12-21T08:10:00Z', error: 'HTTP 500' },
			plan: { results: [{ ok: false, label: 'Status' }] }
		},
		2000
	);
	assert.equal(hints.length, 4);
	assert.match(hints[0], /GitHub-Limit/);
	assert.match(hints[1], /nur vom 2026-12-20.*Wartung/);
	assert.match(hints[2], /\/tagesbefehle jetzt/);
	assert.match(hints[3], /Status weicht.*\/abgleich/);
	// before 09:15 a missing Daily Post is not yet a problem
	assert.equal(repairHints({ schedule: ok, daily: ok, post: { date: '2026-12-20' }, today: '2026-12-21', clock: '08:00' }, 2000).length, 0);
});
