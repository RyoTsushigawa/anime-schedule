import test from 'node:test';
import assert from 'node:assert/strict';
import { moveFor, placeOf, previewText, norm, mondayOf } from '../features/move.js';

const show = { key: 'kaijuno8', title: 'Kaiju No. 8', alt: '', tag: 'Mi.', time: '20:00' };
const week = '2026-12-21';
test("G8: the key is the site's, the week starts on Monday", () => {
	assert.equal(norm('Kusuriya no Hitorigoto 3rd Season'), 'kusuriyanohitorigotoseason3');
	assert.equal(mondayOf('2026-12-27'), '2026-12-21');
});
test('G8: this week only, for good, and back to the Guckplan slot', () => {
	assert.deepEqual(moveFor(show, [], week, 'Do.', '21:00', 'week'), {
		show: 'kaijuno8',
		week,
		entry: { show: 'kaijuno8', title: 'Kaiju No. 8', tag: 'Do.', time: '21:00', week }
	});
	assert.deepEqual(moveFor(show, [], week, 'Do.', '21:00', 'always'), {
		show: 'kaijuno8',
		week: '',
		clearWeek: week,
		entry: { show: 'kaijuno8', title: 'Kaiju No. 8', tag: 'Do.', time: '21:00', week: '' }
	});
	// back home: nothing left to save, unless a move for good would win otherwise
	assert.deepEqual(moveFor(show, [], week, 'Mi.', '20:00', 'week'), { show: 'kaijuno8', week });
	const always = [{ show: 'kaijuno8', tag: 'Fr.', time: '21:00', week: '' }];
	assert.equal(moveFor(show, always, week, 'Mi.', '20:00', 'week').entry.time, '20:00');
	assert.deepEqual(moveFor(show, always, week, 'Mi.', '20:00', 'always'), { show: 'kaijuno8', week: '', clearWeek: week });
});
test('G8: the preview says where it is now, what replaces what and who shares the time', () => {
	const moves = [{ show: 'kaijuno8', tag: 'Fr.', time: '21:00', week: '' }];
	const place = placeOf(show, moves, week);
	assert.deepEqual([place.tag, place.time, place.how], ['Fr.', '21:00', 'dauerhaft verschoben']);
	assert.equal(
		previewText(show, place, 'Do.', '20:30', 'always', week, ['Frieren']),
		'**Kaiju No. 8**: Fr. 21:00 (dauerhaft verschoben) → **Do. 20:30**, ab jetzt immer.\nErsetzt die dauerhafte Verschiebung auf Fr. 21:00.\nUm 20:30 steht dort schon: Frieren (läuft dann parallel).'
	);
});
