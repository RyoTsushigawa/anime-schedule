import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { PermissionFlagsBits as Perm, PermissionsBitField } from 'discord.js';

// strokes counted before v8.27, still in the bot's own file
const files = ['settings', 'strichliste'].map(n => new URL(`../${n}.json`, import.meta.url));
const keep = files.map(f => [f, existsSync(f) && readFileSync(f)]);
after(() => keep.forEach(([f, saved]) => (saved ? writeFileSync(f, saved) : rmSync(f, { force: true }))));
const old = [{ name: 'Kumiko sagt GEH', strokes: [{ id: '900000000000000001', by: '11111', day: '2026-12-24' }] }];
writeFileSync(files[1], JSON.stringify({ g: old }));
process.env.DELAYS_URL = 'https://delays.test/';
process.env.DELAYS_KEY = 'test-key-1234567890';

const { default: settings } = await import('../features/settings.js');
const [strich, liste] = (await import('../features/strichliste.js')).default;

const said = [];
const say = async m => void said.push(typeof m === 'string' ? { content: m } : m);
const last = () => said.at(-1).content;
const base = {
	guildId: 'g',
	id: '900000000000000002',
	user: { id: '22222', username: 'rei' },
	member: { displayName: 'Rei' },
	memberPermissions: new PermissionsBitField(),
	reply: say,
	editReply: say,
	followUp: say,
	deferReply: async () => {},
	deferUpdate: async () => {},
	deleteReply: async () => {}
};

test('through the helper: hand-over once, a stroke, undo, refusals, the numbers', async t => {
	t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2026-12-24T12:00:00Z') });
	const sent = [];
	let answer = { status: 502, body: { error: 'noch nicht da' } };
	t.mock.method(globalThis, 'fetch', async (_, o) => {
		sent.push(JSON.parse(o.body).tally);
		return new Response(JSON.stringify(answer.body), { status: answer.status });
	});
	const item = (name, ...days) => ({ name, strokes: days.map((day, i) => ({ id: `${i}`, by: 'Rei', day })) });

	// refused at first: tried again the next minute, then never again
	await strich.everyMinute();
	answer = { status: 200, body: { items: old } };
	await strich.everyMinute();
	await strich.everyMinute();
	assert.deepEqual(sent, Array(2).fill({ op: 'import', list: old }));
	assert.deepEqual(JSON.parse(readFileSync(files[1], 'utf8')), { g: old, sent: true });

	const stroke = () => strich.execute({ ...base, options: { getString: () => 'kumiko sagt geh' } });
	await stroke();
	assert.match(last(), /settings strichliste/);
	assert.equal(sent.length, 2, 'off by default');
	await settings[0].execute({
		...base,
		memberPermissions: new PermissionsBitField([Perm.ManageGuild]),
		options: { getSubcommand: () => 'strichliste', getBoolean: () => true }
	});

	answer.body = {
		name: 'Kumiko sagt GEH',
		items: [item('Kumiko sagt GEH', '2025-12-31', '2026-12-24', '2026-12-24'), item('Alt', '2025-01-01')]
	};
	await stroke();
	assert.deepEqual(sent.at(-1), {
		op: 'add',
		was: 'kumiko sagt geh',
		id: base.id,
		by: { user: '22222', name: 'Rei', admin: false }
	});
	assert.match(last(), /\*\*Kumiko sagt GEH\*\* · 2 Striche in diesem Jahr/);
	const [{ components }] = said.at(-1).components;
	await strich.button({ ...base, customId: components[0].custom_id });
	assert.equal(sent.at(-1).id, base.id);
	assert.match(last(), /zurückgenommen/);

	let options;
	await strich.autocomplete({ ...base, options: { getFocused: () => 'GEH' }, respond: async o => void (options = o) });
	assert.deepEqual(options, [{ name: 'Kumiko sagt GEH', value: 'Kumiko sagt GEH' }]);

	const show = jahr => liste.execute({ ...base, options: { getSubcommand: () => 'zeigen', getInteger: () => jahr } });
	await show(null);
	assert.match(last(), /^✏️ \*\*Strichliste 2026\*\*\n\*\*2\*\* · Kumiko sagt GEH\n-# Auch auf der Seite/);
	await show(2028);
	assert.match(last(), /steht nichts/);

	answer = { status: 409, body: { error: 'Einen ganzen Eintrag löschen kann nur Ryo.' } };
	await liste.execute({ ...base, options: { getSubcommand: () => 'löschen', getString: () => 'Alt' } });
	assert.equal(last(), '⚠️ Einen ganzen Eintrag löschen kann nur Ryo.');
	await stroke();
	assert.equal(last(), '⚠️ Einen ganzen Eintrag löschen kann nur Ryo.');
});
