import test from 'node:test';
import assert from 'node:assert/strict';
import { isOn, isStale, isTime, STALE_DAYS } from '../features/german-run.js';
// The backup German run (features/german-run.js): unless switched off, at night, and only when the PC's data is old

test("german backup run: on by default, at 03:17 Berlin time, only for data older than the PC's week", () => {
	assert.equal(isOn({}), true);
	assert.equal(isOn({ GERMAN_BACKUP: '' }), true);
	assert.equal(isOn({ GERMAN_BACKUP: 'on' }), true);
	assert.equal(isOn({ GERMAN_BACKUP: 'off' }), false);
	assert.equal(isOn({ GERMAN_BACKUP: ' OFF ' }), false);
	assert.equal(isOn({ GERMAN_BACKUP: '0' }), false);
	assert.equal(isOn({}, '8.32.0', '8.32.0'), false, 'a run failed in this version: off');
	assert.equal(isOn({}, '8.32.0', '8.32.1'), true, 'a newer version tries again');
	assert.equal(isOn({ GERMAN_BACKUP: 'off' }, null, '8.32.1'), false);
	assert.equal(isTime(new Date('2027-01-10T02:17:30Z')), true, '03:17 in winter (UTC+1)');
	assert.equal(isTime(new Date('2027-07-10T01:17:30Z')), true, '03:17 in summer (UTC+2)');
	assert.equal(isTime(new Date('2027-01-10T02:18:00Z')), false);
	const now = Date.parse('2027-01-10T02:17:00Z'),
		day = 86400000;
	assert.equal(isStale(new Date(now - (STALE_DAYS - 1) * day).toISOString(), now), false);
	assert.equal(isStale(new Date(now - (STALE_DAYS + 1) * day).toISOString(), now), true);
	assert.equal(isStale(undefined, now), true, 'unreadable date: run');
});
