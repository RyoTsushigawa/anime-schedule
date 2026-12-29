import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
// v8.31: after an absence that frees a slot, the bot asks whether the later shows move up
process.env.DELAYS_URL = 'https://helper.test/';
process.env.DELAYS_KEY = 'test-key-that-is-long-enough-123';
const { mondayOf } = await import('../features/move.js');
const { todayKey } = await import('../features/status.js');
const day = todayKey();
const row = (planned, name, ...who) => ({ planned, at: planned, show: name.toLowerCase(), name, who });
let file, slots, fail;
globalThis.fetch = async (url, o = {}) => {
	const u = String(url);
	const reply = data => ({ ok: true, status: 200, json: async () => structuredClone(data) });
	if (u === 'https://helper.test/') {
		const op = JSON.parse(o.body);
		if (op.botPauses && fail) return { ok: false, status: 502, json: async () => ({ error: 'GitHub antwortet 502' }) };
		if (op.absent) file.absent = [...file.absent.filter(x => !op.days.includes(x.day)), ...op.absent];
		if (op.botPauses) {
			file.moves = file.moves.filter(m => !(m.show === '@pauses' && op.botPauses.days.includes(m.day)));
			if (op.botPauses.keep) for (const d of op.botPauses.days) file.moves.push({ show: '@pauses', week: mondayOf(d), day: d, by: op.by });
		}
		return reply(file);
	}
	if (u.includes('moves.json')) return reply(file);
	if (u.endsWith('week-post.json')) return reply({ days: {}, slots });
	if (u.endsWith('wrapped-profiles.json')) return reply({ Rei: [], Terra: [], Belly: [], MaRyo: [] });
	return { ok: false, status: 404, json: async () => ({}) };
};
const {
	default: [message]
} = await import('../features/absent-message.js');
const {
	default: [away]
} = await import('../features/absent.js');
const { freedSlots } = await import('../features/free-slot.js');
test.after(() => rmSync(new URL('../absent-undo.json', import.meta.url), { force: true }));

const EVENING = [
	row('19:00', 'Alpha', 'Rei', 'Terra', 'Belly'),
	row('19:30', 'Beta', 'Rei', 'Terra'),
	row('20:00', 'Gamma', 'Terra', 'Belly')
];
function reset(rows = EVENING) {
	file = { moves: [], absent: [] };
	slots = { [day]: rows };
	fail = false;
}
async function press(customId, shown) {
	let last;
	const editReply = async r => (last = r);
	await message.button({
		customId,
		message: shown,
		user: { id: '1', username: 'Rei' },
		member: { displayName: 'Rei' },
		deferReply: async () => {},
		deferUpdate: async () => {},
		editReply,
		reply: editReply
	});
	return last;
}
const id = (r, label) => r.components.flatMap(x => x.components).find(b => b.label === label)?.custom_id;

test('Heute raus: a slot drops out, "Zeiten beibehalten" is saved for the day, Rückgängig takes both back', async () => {
	reset();
	const asked = await press('absmsg:daily:' + day);
	assert.match(asked.content, /Damit fällt aus \(.+\): 19:30 Beta\nSollen die Serien danach aufrücken\?/);
	assert.deepEqual(file.moves, []);
	const kept = await press(id(asked, 'Zeiten beibehalten'), asked);
	assert.match(kept.content, /Rei\*\* ist abwesend.*\nDie Zeiten bleiben/);
	assert.deepEqual(file.moves, [{ show: '@pauses', week: mondayOf(day), day, by: 'Rei' }]);
	assert.equal(id(kept, 'Aufrücken'), undefined);
	await press(id(kept, '↩ Rückgängig'), kept);
	assert.deepEqual(file, { moves: [], absent: [] });
});

test('Aufrücken saves nothing more; a second click on the old question changes nothing', async () => {
	reset();
	const asked = await press('absmsg:daily:' + day);
	assert.match((await press(id(asked, 'Aufrücken'), asked)).content, /rücken auf/);
	assert.match((await press(id(asked, 'Zeiten beibehalten'), asked)).content, /abgelaufen/);
	assert.deepEqual(file.moves, []);
});

test('no question: no slot drops out, nothing comes after it, or the times are kept already', async () => {
	for (const rows of [[EVENING[0], EVENING[2]], EVENING.slice(0, 2), []]) {
		reset(rows);
		assert.doesNotMatch((await press('absmsg:daily:' + day)).content, /aufrücken/);
	}
	reset();
	file.moves = [{ show: '@pauses', week: mondayOf(day), day }];
	assert.doesNotMatch((await press('absmsg:daily:' + day)).content, /aufrücken/);
});

test('when saving the times fails, the question stays to try again', async () => {
	reset();
	const asked = await press('absmsg:daily:' + day);
	fail = true;
	const failed = await press(id(asked, 'Zeiten beibehalten'), asked);
	assert.match(failed.content, /Zeiten nicht gespeichert.*502/);
	assert.equal(failed.components, undefined, 'the buttons are left as they are');
	fail = false;
	await press(id(asked, 'Zeiten beibehalten'), asked);
	assert.equal(file.moves.length, 1);
});

test('/abwesend add on a later day, where the slots are not known yet: asked with "falls"', async () => {
	reset();
	let last;
	await away.execute({
		user: { id: '1', username: 'Rei' },
		member: { displayName: 'Rei' },
		options: { getSubcommand: () => 'add', getString: k => ({ person: 'Terra', day: '07.01.2030' })[k] ?? null, getBoolean: () => null },
		deferReply: async () => {},
		editReply: async r => (last = r)
	});
	assert.match(last.content, /Terra abwesend.*\n\nFalls dadurch ein Slot wegfällt: sollen die Serien danach aufrücken\?/);
	await press(id(last, 'Zeiten beibehalten'), last);
	assert.deepEqual(file.moves, [{ show: '@pauses', week: '2030-01-07', day: '2030-01-07', by: 'Rei' }]);
});

test('which slots drop out: as on the site', async () => {
	const { setFile } = await import('../features/site-delays.js');
	const away = (...absent) => setFile({ moves: [], absent: absent.map(x => ({ day, ...x })) });
	away({ people: ['Rei'], from: '19:30' });
	assert.deepEqual(
		freedSlots(day, [row('19:00', 'A', 'Rei', 'Terra'), row('19:30', 'B', 'Rei', 'Terra'), row('00:30', 'C', 'Terra', 'Belly')], 'Rei'),
		['19:30 B']
	);
	away({ people: ['Rei'] });
	// a parallel show still runs; MaRyo counts as two; someone else already emptied it
	const rest = row('21:00', 'Z', 'Terra', 'Belly');
	assert.deepEqual(freedSlots(day, [row('19:30', 'B', 'Rei', 'Terra'), row('19:30', 'C', 'Terra', 'Belly'), rest], 'Rei'), []);
	assert.deepEqual(freedSlots(day, [row('19:30', 'B', 'Rei', 'MaRyo'), rest], 'Rei'), []);
	assert.deepEqual(freedSlots(day, [row('19:30', 'B', 'Terra'), rest], 'Rei'), []);
});
