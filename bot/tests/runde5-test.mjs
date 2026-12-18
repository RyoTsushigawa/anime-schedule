import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { nextDays } from '../features/absent.js';
import { syncNotice } from '../features/watchdog.js';
import { backupData } from '../data.js';
import { parseDay } from '../features/status.js';

test('/abwesend: the next seven days as suggestions, each one readable as a day', () => {
	const days = nextDays('2026-12-30');
	assert.equal(days.length, 7);
	assert.match(days[0].name, /\(heute\)$/);
	assert.match(days[1].name, /\(morgen\)$/);
	assert.deepEqual(
		days.map(d => parseDay(d.value, '2026-12-30')),
		['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05']
	);
	assert.deepEqual(
		nextDays('2026-12-30', 'morgen').map(d => d.value),
		['31.12.2026']
	);
	assert.deepEqual(nextDays('2026-12-30', '24.10.'), []);
});

test('sync notice: only after an hour, once per failing streak', () => {
	const since = '2026-12-18T10:00:00.000Z';
	const trouble = { since, error: 'GitHub HTTP 500' };
	assert.equal(syncNotice(null, null), null);
	assert.equal(syncNotice(trouble, null, Date.parse(since) + 59 * 60000), null);
	assert.match(syncNotice(trouble, null, Date.parse(since) + 61 * 60000), /seit über einer Stunde.*GitHub HTTP 500/);
	assert.equal(syncNotice(trouble, since, Date.parse(since) + 5 * 3600000), null);
});

test('data copy: once a day, data files only, the newest seven days stay', () => {
	const dir = mkdtempSync(join(tmpdir(), 'bot-'));
	for (const f of ['commands.json', 'wheels.json', 'package.json', 'bot.js']) writeFileSync(join(dir, f), '{}');
	for (let d = 1; d <= 7; d++) mkdirSync(join(dir, 'backups', `2026-12-0${d}`), { recursive: true });
	const url = pathToFileURL(dir + '/');
	assert.equal(backupData('2026-12-18', url), true);
	assert.equal(backupData('2026-12-18', url), false);
	assert.deepEqual(readdirSync(join(dir, 'backups', '2026-12-18')).sort(), ['commands.json', 'wheels.json']);
	assert.equal(readdirSync(join(dir, 'backups')).length, 7);
	assert.equal(existsSync(join(dir, 'backups', '2026-12-01')), false);
});
