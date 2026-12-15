import test from 'node:test';
import assert from 'node:assert/strict';
import { isOn, isStale, isTime, STALE_DAYS } from '../features/german-run.js';
// The backup German run (features/german-run.js): only when switched on, at night, and when the PC's data is old

test('german backup run: on by default (needs the helper), at 03:17 Berlin time, only for data older than the PC\'s week', () => {
	const helper = { DELAYS_URL: 'https://helper.test/', DELAYS_KEY: 'k'.repeat(32) };
	assert.equal(isOn(helper), true, 'on by default');
	assert.equal(isOn({ ...helper, GERMAN_BACKUP: 'off' }), false);
	assert.equal(isOn({}), false, 'without the helper there is nowhere to send it');
	assert.equal(isTime(new Date('2027-01-10T02:17:30Z')), true, '03:17 in winter (UTC+1)');
	assert.equal(isTime(new Date('2027-07-10T01:17:30Z')), true, '03:17 in summer (UTC+2)');
	assert.equal(isTime(new Date('2027-01-10T02:18:00Z')), false);
	const now = Date.parse('2027-01-10T02:17:00Z'), day = 86400000;
	assert.equal(isStale(new Date(now - (STALE_DAYS - 1) * day).toISOString(), now), false);
	assert.equal(isStale(new Date(now - (STALE_DAYS + 1) * day).toISOString(), now), true);
	assert.equal(isStale(undefined, now), true, 'unreadable date: run');
});
