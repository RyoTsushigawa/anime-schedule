import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
// Sunday 27 December 2026 as planned on the site: shows until 02:00, and Saturday's last show as a double episode
globalThis.fetch = async () => {
	throw Error('offline');
};
mock.method(console, 'error', () => {});
mock.timers.enable({ apis: ['Date'] });
const { default: features, statusText, showsIn, _data } = await import('../features/status.js');
const { setDailyPost } = await import('../features/site-daily.js');
const { setFile } = await import('../features/site-delays.js');
const { timeChoices } = await import('../features/absent-message.js');

const shown = [];
let commands = [];
_data.enabled = true;
_data.overrides = {};
const feature = features[0];
feature.init({ client: { on() {}, user: { setPresence: p => shown.push(p.activities[0]?.state) } }, customCommands: () => commands });
const statusAt = iso => {
	mock.timers.setTime(Date.parse(iso));
	feature.everyMinute();
	return shown.at(-1);
};
const slot = (time, name, slots) => ({ time, planned: time, name, ...(slots && { slots }) });

test('the status names the shows after midnight, before and after the date changes', () => {
	setFile({ moves: [], delays: [] });
	setDailyPost({
		date: '2026-12-27',
		text: '',
		shows: [slot('19:00', 'Blue Box'), slot('23:30', 'Mercenary'), slot('00:00', 'Horror'), slot('01:30', 'Yozakura')]
	});
	commands = [{ name: 'montag', text: '19:00 Montagsserie' }];
	assert.equal(statusAt('2026-12-27T18:30:00+01:00'), '19:00 Blue Box');
	assert.equal(statusAt('2026-12-27T23:35:00+01:00'), '00:00 Horror');
	assert.equal(statusAt('2026-12-28T00:05:00+01:00'), '01:30 Yozakura');
	assert.equal(statusAt('2026-12-28T01:45:00+01:00'), '01:30 Yozakura');
	assert.equal(statusAt('2026-12-28T02:01:00+01:00'), '19:00 Montagsserie');
});

test('a delay moves the shows after midnight too', () => {
	setFile({ moves: [], delays: [{ id: 'a', day: '2026-12-27', at: '23:30', minutes: 20 }] });
	assert.equal(statusAt('2026-12-28T00:05:00+01:00'), '00:20 Horror');
	setFile({ moves: [], delays: [] });
});

test('a changed plan for the evening stays until the night is over', () => {
	_data.overrides = { '2026-12-27': '23:30 A\n00:30 B' };
	assert.equal(statusAt('2026-12-28T00:10:00+01:00'), '00:30 B');
	statusAt('2026-12-28T06:00:00+01:00');
	assert.deepEqual(_data.overrides, {});
});

test('the last show stays for all its slots', () => {
	setDailyPost({ date: '2026-12-26', text: '', shows: [slot('21:30', 'Student Council'), slot('22:00', 'Iceblade Sorcerer', 2)] });
	commands = [];
	assert.equal(statusAt('2026-12-26T22:45:00+01:00'), '22:00 Iceblade Sorcerer');
	assert.equal(statusAt('2026-12-26T23:01:00+01:00'), 'Arbeitszeitbetrug');
	assert.equal(statusText([], 6, 22 * 60 + 45, '22:00 Iceblade Sorcerer (x2) (Finale)'), '22:00 Iceblade Sorcerer');
	assert.equal(statusText([], 6, 22 * 60 + 45, '22:00 Iceblade Sorcerer (Finale)'), '');
});

test('"Heute raus" offers the times in the evening\'s order', () => {
	const times = timeChoices(showsIn('00:30 C\n19:00 A\n23:30 B'), 'early').map(c => c.label);
	assert.deepEqual(times, ['ab 23:30 weg', 'ab 00:30 weg']);
});
