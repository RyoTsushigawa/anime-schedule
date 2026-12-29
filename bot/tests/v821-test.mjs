import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
// v8.21: undo restores the day, the site's words, /heute with notes and streams, the evening until 06:00, /spruch
process.env.DELAYS_URL = 'https://helper.test/';
process.env.DELAYS_KEY = 'test-key-that-is-long-enough-123';
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T18:00:00+01:00') });
const DAY = '2026-12-24'; // a Thursday
const start = {
	moves: [],
	absent: [{ day: DAY, from: '20:00', people: ['Rei', 'Terra'], reason: 'Schicht' }],
	absentRules: [{ id: 'aaaa1111', person: 'Marius', weekdays: [3], start: '2026-11-20', until: '21:00' }],
	absentShows: [{ day: DAY, person: 'Belly', show: 'bluebox', title: 'Blue Box' }]
};
let file = structuredClone(start);
globalThis.fetch = async (url, o = {}) => {
	const reply = data => ({ ok: true, status: 200, json: async () => structuredClone(data) });
	if (String(url) === 'https://helper.test/') {
		const op = JSON.parse(o.body);
		if (op.add) file.delays = [...(file.delays || []), op.add];
		if (op.absent) file.absent = [...file.absent.filter(x => !op.days.includes(x.day)), ...op.absent];
		if (op.rules) file.absentRules = op.rules;
		return reply(file);
	}
	if (String(url).includes('moves.json')) return reply(file);
	if (String(url).endsWith('wrapped-profiles.json')) return reply({ Rei: [], Marius: [], Belly: [], Terra: [] });
	return { ok: false, status: 404, json: async () => ({}) };
};
mock.method(console, 'error', () => {});
const { default: status, idleLine, _data, todaysShows, evening } = await import('../features/status.js');
const {
	default: [message]
} = await import('../features/absent-message.js');
const {
	default: [heute],
	absentTextFor,
	formatTodayMessage,
	withLinks
} = await import('../features/today.js');
const {
	default: [delay]
} = await import('../features/delay.js');
const {
	default: [spruch]
} = await import('../features/spruch.js');
const { dailyShowsWithDelays, setDailyPost } = await import('../features/site-daily.js');
const { setFile } = await import('../features/site-delays.js');
test.after(() => {
	for (const f of ['absent-undo', 'status']) rmSync(new URL(`../${f}.json`, import.meta.url), { force: true });
});
status[0].init({ client: { on() {}, user: { setPresence() {} } }, customCommands: () => [] });

async function click(customId, name = 'Rei') {
	let last;
	const reply = async r => (last = r);
	await message.button({
		customId,
		user: { id: '1', username: name },
		member: { displayName: name },
		deferReply: async () => {},
		deferUpdate: async () => {},
		editReply: reply,
		reply
	});
	return { text: last.content, buttons: (last.components || []).flatMap(r => r.components).filter(b => /:(undo|move):/.test(b.custom_id)) };
}
const reset = () => setFile((file = structuredClone(start)));

test('absences read as on the site, single episodes too', () => {
	reset();
	assert.equal(absentTextFor(DAY), 'Rei (weg ab 20:00, Schicht), Terra (weg ab 20:00, Schicht), Marius (da ab 21:00), Belly (teilweise)');
});

test('Rückgängig brings back the earlier entry and the weekly absence', async () => {
	for (const who of ['Rei', 'Marius']) {
		reset();
		const before = absentTextFor(DAY).split('), ').sort();
		const away = await click(`absmsg:daily:${DAY}`, who);
		assert.match(absentTextFor(DAY), new RegExp(`${who}(,|$)`));
		const back = await click(away.buttons[0].custom_id);
		assert.match(back.text, who === 'Rei' ? /gilt wieder: Rei \(weg ab 20:00, Schicht\)/ : /gilt wieder: Marius \(da ab 21:00\)/);
		assert.deepEqual(absentTextFor(DAY).split('), ').sort().join().length, before.join().length);
		assert.ok(!file.absentRules[0].skip?.includes(DAY));
	}
});

test('Stattdessen morgen gives today its earlier entry back', async () => {
	reset();
	const away = await click(`absmsg:daily:${DAY}`);
	await click(away.buttons[1].custom_id);
	assert.match(absentTextFor(DAY), /Rei \(weg ab 20:00, Schicht\)/);
	assert.match(absentTextFor('2026-12-25'), /^Rei$/);
});

test('Rückgängig leaves a day alone that someone changed since, and an unknown button too', async () => {
	reset();
	const away = await click(`absmsg:daily:${DAY}`);
	file.absent = [{ day: DAY, until: '22:00', people: ['Rei'] }];
	assert.match((await click(away.buttons[0].custom_id)).text, /inzwischen geändert/);
	assert.match((await click(`absmsg:undo:${DAY}:u2100:Rei`)).text, /nicht mehr zurücknehmen/);
	assert.deepEqual(file.absent, [{ day: DAY, until: '22:00', people: ['Rei'] }]);
});

const post = {
	date: DAY,
	text: 'Heute stehen an:\n\n19:00 Dark Machine (Finale) <:x:123> / Blue Box (x2)\n23:30 Ao Ashi\n\nPasst?',
	shows: [
		{ time: '19:00', planned: '19:00', name: 'Dark Machine / Blue Box', slots: 2 },
		{ time: '23:30', planned: '23:30', name: 'Ao Ashi' }
	]
};
test('/heute keeps (Finale) and (x2) and links the streams of the shows the site knows', () => {
	const meta = {
		status: { 1: { titles: ['Ao no Hako', 'Blue Box'] } },
		streams: {
			1: [
				{ name: 'Netflix', url: 'https://netflix.test/1' },
				{ name: 'Bad', url: 'javascript:1' }
			]
		},
		names: {}
	};
	const shows = dailyShowsWithDelays(post, DAY);
	assert.equal(shows[0].name, 'Dark Machine / Blue Box');
	const text = formatTodayMessage({ key: DAY, shows, delays: [], absent: '', skipped: [], links: l => withLinks(l, meta) });
	assert.match(
		text,
		/\*\*19:00\*\* Dark Machine \(Finale\) \/ Blue Box \(x2\) · \[Netflix\]\(<https:\/\/netflix\.test\/1>\)\n\*\*23:30\*\* Ao Ashi/
	);
});

test('after midnight /heute and /delay stay with the evening, until 06:00', async () => {
	reset();
	setDailyPost(post);
	mock.timers.setTime(Date.parse('2026-12-25T00:20:00+01:00'));
	assert.equal(evening().key, DAY);
	assert.deepEqual(
		todaysShows(evening()).map(s => s.time),
		['19:00', '23:30']
	);
	let shown = '';
	const i = { options: { getBoolean: () => null }, deferReply: async () => {}, editReply: async r => (shown = r.content) };
	await heute.execute(i);
	assert.match(shown, /Donnerstag, 24\.12\.[\s\S]*Ao Ashi/);
	const get = { from: '23:30', reason: 'Essen' };
	await delay.execute({
		...i,
		options: { getSubcommand: () => 'add', getString: n => get[n] ?? null, getInteger: () => 15, getBoolean: () => null }
	});
	assert.equal(file.delays[0].day, DAY);
	mock.timers.setTime(Date.parse('2026-12-25T06:00:00+01:00'));
	assert.equal(evening().key, '2026-12-25');
});

test('/spruch: everyone adds, a different line each day, only the author or an admin deletes', async () => {
	_data.idle = [];
	const run = async (sub, text, id = '1', admin = false) => {
		let out;
		await spruch.execute({
			user: { id },
			memberPermissions: { has: () => admin },
			options: { getSubcommand: () => sub, getString: () => text },
			reply: async r => (out = r.content)
		});
		return out;
	};
	assert.equal(idleLine(DAY), 'Arbeitszeitbetrug');
	assert.match(await run('neu', 'Snacks holen'), /Gemerkt/);
	assert.match(await run('neu', 'snacks holen'), /gibt es schon/);
	assert.match(await run('neu', 'https://x.de'), /keine Links/);
	assert.deepEqual([idleLine('2026-12-24'), idleLine('2026-12-25')].sort(), ['Arbeitszeitbetrug', 'Snacks holen']);
	assert.match(await run('löschen', 'Snacks holen', '2'), /nur, wer ihn eingetragen/);
	assert.match(await run('löschen', 'Snacks holen', '2', true), /Gelöscht/);
	assert.deepEqual(_data.idle, []);
});
