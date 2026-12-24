import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { PermissionFlagsBits as Perm, PermissionsBitField } from 'discord.js';
import settings from '../features/settings.js';
import list from '../features/strichliste.js';

const [strich, liste] = list;
const keep = ['settings', 'strichliste'].map(n => new URL(`../${n}.json`, import.meta.url)).map(f => [f, existsSync(f) && readFileSync(f)]);
after(() => keep.forEach(([f, saved]) => (saved ? writeFileSync(f, saved) : rmSync(f, { force: true }))));

const said = [];
const say = async m => void said.push(m);
const admin = new PermissionsBitField([Perm.ManageGuild]);
const base = {
	guildId: 'test-guild',
	reply: say,
	update: say,
	followUp: say,
	deleteReply: async () => {},
	memberPermissions: new PermissionsBitField()
};
const last = () => said.at(-1).content;
let next = 1;
const stroke = (user, was) => strich.execute({ ...base, id: String(next++), user: { id: user }, options: { getString: () => was } });
const undo = (user, id, memberPermissions = base.memberPermissions) =>
	strich.button({ ...base, customId: `strich:${id}`, user: { id: user }, memberPermissions });
const edit = (sub, user, was) =>
	liste.execute({ ...base, user: { id: user, username: 'Ryo' }, options: { getSubcommand: () => sub, getString: () => was } });
const show = jahr => liste.execute({ ...base, options: { getSubcommand: () => 'zeigen', getInteger: () => jahr } });
const RYO = '255387990136848385';

test('off by default, only Ryo decides what is counted, counts per year, undo', async t => {
	t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2026-12-24T12:00:00Z') });
	await stroke('u1', 'Kumiko sagt GEH');
	assert.match(last(), /settings strichliste/);
	await settings[0].execute({
		...base,
		memberPermissions: admin,
		options: { getSubcommand: () => 'strichliste', getBoolean: () => true }
	});
	assert.match(last(), /is on/);

	// someone else who calls himself Ryo
	for (const sub of ['neu', 'löschen']) {
		await edit(sub, '22222222', 'Kumiko sagt GEH');
		assert.match(last(), /legt nur Ryo fest/);
	}
	await stroke('u1', 'Kumiko sagt GEH');
	assert.match(last(), /steht nicht auf der Strichliste/);

	await edit('neu', RYO, 'https://example.com');
	assert.match(last(), /ohne Links/);
	await edit('neu', RYO, ' Kumiko  sagt GEH ');
	assert.match(last(), /Wird gezählt: \*\*Kumiko sagt GEH\*\*$/);
	await edit('neu', RYO, 'kumiko sagt geh');
	assert.match(last(), /schon auf der Liste/);
	await show(null);
	assert.equal(last(), '✏️ **Strichliste 2026**\n**0** · Kumiko sagt GEH');

	next = 1;
	await stroke('u1', 'Kumiko sagt GEH');
	assert.match(last(), /1 Strich in diesem Jahr/);
	await stroke('u2', 'kumiko sagt geh');
	await stroke('u1', 'Kumiko sagt GEH');
	assert.match(last(), /3 Striche/);

	await undo('u2', 3);
	assert.match(last(), /nur, wer ihn gemacht hat/);
	await undo('u2', 3, admin);
	assert.match(last(), /zurückgenommen/);
	await undo('u1', 3);
	assert.match(last(), /schon weg/);

	// taken off the list: no strokes, not suggested, and back with its old strokes
	const suggest = async () => {
		let options;
		await strich.autocomplete({ ...base, options: { getFocused: () => 'geh' }, respond: async o => void (options = o) });
		return options;
	};
	assert.deepEqual(await suggest(), [{ name: 'Kumiko sagt GEH', value: 'Kumiko sagt GEH' }]);
	await edit('löschen', RYO, 'Kumiko sagt GEH');
	assert.match(last(), /samt 2 Strichen zurück/);
	assert.deepEqual(await suggest(), []);
	await stroke('u1', 'Kumiko sagt GEH');
	assert.match(last(), /steht nicht/);
	await show(null);
	assert.match(last(), /steht nichts/);
	await edit('neu', RYO, 'Kumiko sagt GEH');
	assert.match(last(), /bisher 2 Striche/);

	// 23:30 UTC on New Year's Eve is already 2027 in Germany
	t.mock.timers.setTime(Date.parse('2026-12-31T23:30:00Z'));
	await stroke('u1', 'Kumiko sagt GEH');
	assert.match(last(), /1 Strich in diesem Jahr/);
	await show(null);
	assert.equal(last(), '✏️ **Strichliste 2027**\n**1** · Kumiko sagt GEH');
	await show(2026);
	assert.equal(last(), '✏️ **Strichliste 2026**\n**2** · Kumiko sagt GEH');
	await show(2028);
	assert.match(last(), /steht nichts/);
});
