import test from 'node:test';
import assert from 'node:assert/strict';
import { syncedShows, mondayOf } from '../features/status-sync.js';

const monday = '2026-11-09';
const tuesday = '2026-11-10';
const shows = [
	{ minutes: 1200, time: '20:00', name: 'Chojo' },
	{ minutes: 1230, time: '20:30', name: 'Goblin' },
	{ minutes: 1260, time: '21:00', name: 'Chitose' },
	{ minutes: 1290, time: '21:30', name: 'Nia Liston' }
];
const meta = {
	status: {
		209219: {
			titles: ['Tensei Goblin dakedo Shitsumon Aru?', "So What's Wrong with Getting Reborn as a Goblin?"],
			recaps: [{ episode: 7, at: 1794229200 }]
		}
	},
	names: { 209219: 'Goblin' }
};
test('week starts Monday, including Sunday', () => {
	assert.equal(mondayOf('2026-11-09'), monday);
	assert.equal(mondayOf('2026-11-10'), monday);
	assert.equal(mondayOf('2026-11-15'), monday);
});
test('recap removes show and closes exactly one 30-minute slot', () => {
	assert.deepEqual(
		syncedShows(shows, tuesday, [], [], meta).map(s => `${s.time} ${s.name}`),
		['20:00 Chojo', '20:30 Chitose', '21:00 Nia Liston']
	);
});
test('a recap from a different week has no effect', () => {
	assert.equal(syncedShows(shows, '2026-11-17', [], [], meta).length, 4);
});
test('manual skip closes one slot, while Keep Time preserves the gap', () => {
	const skip = { show: 'goblin', title: 'Goblin', skip: true, week: monday };
	assert.equal(syncedShows(shows, tuesday, [skip], [], { status: {}, names: {} })[1].time, '20:30');
	assert.equal(syncedShows(shows, tuesday, [{ ...skip, keepTime: true }], [], { status: {}, names: {} })[1].time, '21:00');
});
test('Keep Time does not undo a slot freed before it', () => {
	const recap = syncedShows(shows, tuesday, [], [], meta).map(s => s.time);
	const kept = { show: 'chitose', title: 'Chitose', skip: true, keepTime: true, week: monday };
	// the recap's slot still pulls the show after the kept gap up
	assert.equal(syncedShows(shows, tuesday, [kept], [], meta).at(-1).time, recap.at(-1));
});
test('"Pause überspringen" off on the site: a recap keeps its slot that day only', () => {
	const kept = { show: '@pauses', week: monday, day: tuesday };
	assert.deepEqual(
		syncedShows(shows, tuesday, [kept], [], meta).map(s => s.time),
		['20:00', '21:00', '21:30']
	);
	assert.equal(syncedShows(shows, tuesday, [{ ...kept, day: '2026-11-11' }], [], meta)[1].time, '20:30');
});
test('later delays add to shifted time based on original slots', () => {
	const result = syncedShows(shows, tuesday, [], [{ start: 1260, minutes: 15 }], meta);
	assert.deepEqual(
		result.map(s => s.time),
		['20:00', '20:45', '21:15']
	);
});
test('a shared active slot is never freed by a skip', () => {
	const input = [...shows, { minutes: 1230, time: '20:30', name: 'Second show' }];
	const result = syncedShows(input, tuesday, [{ show: 'goblin', skip: true, week: monday }], [], { status: {}, names: {} });
	assert.equal(result.find(s => s.name === 'Chitose').time, '21:00');
});
test('skips from other weeks do not affect this week', () => {
	const skip = { show: 'goblin', skip: true, week: '2026-11-02' };
	assert.equal(syncedShows(shows, tuesday, [skip], [], { status: {}, names: {} }).length, 4);
});
