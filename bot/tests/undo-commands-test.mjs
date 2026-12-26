import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
// v8.29: ↩ Rückgängig after /abwesend and /verschieben
process.env.DELAYS_URL = 'https://helper.test/';
process.env.DELAYS_KEY = 'test-key-that-is-long-enough-123';
let file;
globalThis.fetch = async (url, o = {}) => {
	const reply = data => ({ ok: true, status: 200, json: async () => structuredClone(data) });
	if (String(url) === 'https://helper.test/') {
		const op = JSON.parse(o.body);
		if (op.absent) file.absent = [...file.absent.filter(x => !op.days.includes(x.day)), ...op.absent];
		if (op.rules) file.absentRules = op.rules;
		if (op.botMove) {
			const m = op.botMove; // as in workers/schedule-delays/index.js
			file.moves = file.moves.filter(x => !(x.show === m.show && (x.week === m.week || (m.clearWeek && x.week === m.clearWeek))));
			if (m.entry) file.moves.push({ ...m.entry, by: op.by });
		}
		return reply(file);
	}
	if (String(url).includes('moves.json')) return reply(file);
	if (String(url).endsWith('wrapped-profiles.json')) return reply({ Rei: [], Terra: [] });
	return { ok: false, status: 404, json: async () => ({}) };
};
const {
	default: [away],
	keepUndo,
	undos
} = await import('../features/absent.js');
const {
	default: [message]
} = await import('../features/absent-message.js');
const {
	default: [move],
	ownMoves,
	undoSteps
} = await import('../features/move.js');
test.after(() => rmSync(new URL('../absent-undo.json', import.meta.url), { force: true }));

const DAYS = ['2030-01-07', '2030-01-08', '2030-01-09']; // Monday to Wednesday
const start = () => ({
	moves: [],
	absent: [{ day: DAYS[1], people: ['Rei', 'Terra'], from: '20:00', reason: 'Schicht' }],
	absentRules: [{ id: 'aaaa1111', person: 'Rei', weekdays: [2], start: '2029-01-01', until: '21:00' }]
});
async function run(sub, strings) {
	let last;
	await away.execute({
		user: { id: '1', username: 'Rei' },
		member: { displayName: 'Rei' },
		options: { getSubcommand: () => sub, getString: k => strings[k] ?? null, getBoolean: () => null },
		deferReply: async () => {},
		reply: async r => (last = r),
		editReply: async r => (last = r)
	});
	return last;
}
async function click(customId) {
	let last;
	const reply = async r => (last = r);
	await message.button({
		customId,
		user: { id: '1', username: 'Rei' },
		member: { displayName: 'Rei' },
		deferReply: async () => {},
		deferUpdate: async () => {},
		editReply: reply,
		reply
	});
	return last.content;
}
const button = r => r.components.flatMap(row => row.components).find(b => b.custom_id.includes(':undo:')).custom_id;
// the entries without the order of the people and days, which may differ
const plain = f => ({
	absent: f.absent.flatMap(({ people, ...x }) => people.map(p => JSON.stringify([p, x.day, x.from, x.until, x.reason]))).sort(),
	rules: f.absentRules
});

for (const sub of ['add', 'remove'])
	test(`/abwesend ${sub} over several days: Rückgängig brings every day back`, async () => {
		file = start();
		const answer = await run(sub, { person: 'Rei', day: '07.01.2030', until_day: '09.01.2030' });
		assert.notDeepEqual(plain(file), plain(start()), answer.content ?? answer);
		assert.match(await click(button(answer)), /Zurückgenommen/);
		assert.deepEqual(plain(file), plain(start()));
	});

test('one of the days changed since: nothing is touched', async () => {
	file = start();
	const answer = await run('add', { person: 'Rei', day: '07.01.2030', until_day: '09.01.2030' });
	file.absent = file.absent.filter(x => x.day !== DAYS[2]);
	const now = structuredClone(file);
	assert.match(await click(button(answer)), /inzwischen geändert/);
	assert.deepEqual(file, now);
});

test('a button from before 8.29 (one day, no list) still works', async () => {
	file = start();
	const answer = await run('add', { person: 'Rei', day: '08.01.2030' });
	const id = button(answer).split(':')[2];
	const { person, change } = undos.data[id];
	undos.data[id] = { person, day: DAYS[1], change: { before: change.before[0], after: change.after[0] }, at: Date.now() };
	assert.match(await click(button(answer)), /gilt wieder: Rei \(weg ab 20:00, Schicht\)/);
	assert.deepEqual(plain(file), plain(start()));
});

test('weekly rules: entering and ending can both be undone', async () => {
	file = start();
	const entered = await run('wiederkehrend', { person: 'Rei', tage: 'Mo' });
	assert.equal(file.absentRules.length, 2, entered.content ?? entered);
	await click(button(entered));
	assert.deepEqual(file.absentRules, start().absentRules);
	file.absentRules[0].start = '2020-01-01';
	const rules = structuredClone(file.absentRules);
	const ended = await run('wiederkehrend-ende', { regel: 'aaaa1111', eintrag: 'aaaa1111', rule: 'aaaa1111' });
	assert.notDeepEqual(file.absentRules, rules, ended.content ?? ended);
	await click(button(ended));
	assert.deepEqual(file.absentRules, rules);
});

test('/verschieben: the steps back restore this week and the one for good', () => {
	const week = '2026-12-21';
	const weekly = { show: 'a', tag: 'Do.', time: '21:00', week };
	const always = { show: 'a', tag: 'Fr.', time: '20:00', week: '' };
	const all = [weekly, always, { show: 'a', week: '2026-12-14' }, { show: 'b', week }];
	assert.deepEqual(ownMoves(all, 'a', week), [weekly, always]);
	assert.deepEqual(undoSteps([weekly, always], 'a', week, 'week'), [{ show: 'a', week, entry: weekly }]);
	assert.deepEqual(undoSteps([], 'a', week, 'week'), [{ show: 'a', week }]);
	assert.deepEqual(undoSteps([weekly, always], 'a', week, 'always'), [
		{ show: 'a', week: '', entry: always },
		{ show: 'a', week, entry: weekly }
	]);
	assert.equal(undoSteps([weekly, weekly], 'a', week, 'week'), null);
});

test('/verschieben: the button puts both entries back, or nothing when the show moved again', async () => {
	const week = '2026-12-21';
	const before = [
		{ show: 'a', tag: 'Fr.', time: '20:00', week: '' },
		{ show: 'a', tag: 'Do.', time: '21:00', week }
	];
	const after = [{ show: 'a', tag: 'Mo.', time: '19:00', week: '' }];
	const press = async () => {
		let last;
		const id = keepUndo({ show: 'a', week, steps: undoSteps(before, 'a', week, 'always'), by: 'Rei', after });
		const editReply = async r => (last = r);
		await move.button({ customId: `move:undo:${id}`, user: { id: '1' }, deferUpdate: async () => {}, editReply });
		return last.content;
	};
	file = { ...start(), moves: structuredClone(after) };
	assert.match(await press(), /Zurückgenommen/);
	assert.deepEqual(
		file.moves,
		before.map(m => ({ ...m, by: 'Rei' }))
	);
	const now = structuredClone(file.moves);
	assert.match(await press(), /inzwischen noch einmal verschoben/);
	assert.deepEqual(file.moves, now);
});
