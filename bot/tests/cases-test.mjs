import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { AuditLogEvent, PermissionFlagsBits as Perm, PermissionsBitField } from 'discord.js';
import commands, { _guilds, banProblem, endDue, onAuditEntry, parseDuration, roleProblem } from '../features/cases.js';
import settings from '../features/settings.js';

// The stores save next to the bot: put back what was there, in case this runs where the bot lives
const files = ['cases.json', 'settings.json'].map(f => new URL(`../${f}`, import.meta.url));
const saved = files.map(f => (existsSync(f) ? readFileSync(f) : null));
after(() => files.forEach((f, i) => (saved[i] ? writeFileSync(f, saved[i]) : rmSync(f, { force: true }))));

const [fallakte, befristet] = commands;
const DAY = 86_400_000;
const rank = n => ({ position: n, comparePositionTo: other => n - other.position });
const role = (id, position, rest = {}) => ({ id, managed: false, ...rank(position), ...rest });
const unknown = code => Object.assign(new Error('x'), { code });

function setup({ mine = 5, bot = 9, rights = [Perm.ManageRoles, Perm.BanMembers], act = async () => {} } = {}) {
	const calls = [];
	const log =
		name =>
		async (...args) => {
			calls.push([name, ...args]);
			await act(name);
		};
	const client = { user: { id: 'bot' }, guilds: { cache: new Map() } };
	const guild = {
		id: 'g',
		ownerId: 'owner',
		client,
		roles: { cache: new Map() },
		members: {
			me: { permissions: new PermissionsBitField([Perm.ManageRoles, Perm.BanMembers]), roles: { highest: rank(bot) } },
			addRole: log('addRole'),
			removeRole: log('removeRole')
		},
		bans: { create: log('ban'), remove: log('unban') }
	};
	client.guilds.cache.set('g', guild);
	const run = async (command, sub, values = {}) => {
		const said = [];
		const say = async m => (said.push(m.content), { id: '1' });
		const get = name => values[name] ?? null;
		const interaction = {
			guildId: 'g',
			guild,
			user: { id: 'mod', username: 'mod' },
			member: { roles: { highest: rank(mine) } },
			memberPermissions: new PermissionsBitField(rights),
			options: {
				getSubcommand: () => sub,
				getUser: get,
				getRole: get,
				getString: get,
				getInteger: get,
				getBoolean: get,
				getMember: () => values.member ?? null
			},
			deferReply: async () => (interaction.deferred = true),
			reply: say,
			editReply: say,
			followUp: say
		};
		await command.execute(interaction, { client });
		return said.join('\n');
	};
	return { calls, client, guild, run };
}
const user = { id: 'u', username: 'Gast', toString: () => '<@u>' };
const member = { roles: { highest: rank(1) }, bannable: true };
const reset = () => delete _guilds.g;

test('durations', () => {
	assert.equal(parseDuration('30m'), 1_800_000);
	assert.equal(parseDuration(' 2 Stunden '), 7_200_000);
	assert.equal(parseDuration('7 Tage'), 7 * DAY);
	assert.equal(parseDuration('1 Tag'), DAY);
	assert.equal(parseDuration('2w'), 14 * DAY);
	for (const bad of ['', '0m', '5', 'morgen', '366 Tage', '-1h', '3 monate']) assert.equal(parseDuration(bad), null, bad);
});

test('off by default: nothing is done or noted', async () => {
	const { run, calls, guild } = setup();
	assert.match(await run(befristet, 'bann', { person: user, member, dauer: '1h', grund: 'x' }), /settings moderation/);
	assert.match(await run(fallakte, 'verwarnen', { person: user, grund: 'x' }), /settings moderation/);
	onAuditEntry({ action: AuditLogEvent.MemberKick, targetId: 'u', executorId: 'mod', changes: [] }, guild);
	assert.deepEqual(calls, []);
	assert.equal(_guilds.g, undefined);
	await run(settings[0], 'moderation', { on: true });
});

test('only what one may do in Discord: rights, own rank, the bot rank', () => {
	const by = (rights, mine = 5, id = 'mod') => ({
		guildId: 'g',
		guild: setup().guild,
		user: { id },
		member: { roles: { highest: rank(mine) } },
		memberPermissions: new PermissionsBitField(rights)
	});
	const all = [Perm.ManageRoles, Perm.BanMembers];
	assert.equal(roleProblem(by(all), role('r', 1)), null);
	assert.match(roleProblem(by([]), role('r', 1)), /Rollen verwalten/);
	assert.match(roleProblem(by(all), role('r', 5)), /unter deiner/);
	assert.match(roleProblem(by(all, 5, 'owner'), role('r', 9)), /Bocchi/);
	assert.match(roleProblem(by(all), role('g', 0)), /nicht vergeben/);
	assert.equal(banProblem(by(all), user, member), null);
	assert.equal(banProblem(by(all), user, null), null);
	assert.match(banProblem(by([Perm.ManageRoles]), user, member), /Mitglieder bannen/);
	assert.match(banProblem(by(all), user, { ...member, roles: { highest: rank(6) } }), /unter deiner/);
	assert.match(banProblem(by(all), { id: 'mod' }, member), /selbst/);
});

test('a temporary ban is noted, ends on time and only once', async () => {
	reset();
	const { run, calls, client } = setup();
	assert.match(await run(befristet, 'bann', { person: user, member, dauer: '1h', grund: 'Spam' }), /Bann/);
	await endDue(client);
	assert.deepEqual(
		calls.map(c => c[0]),
		['ban']
	);
	await endDue(client, Date.now() + 3_700_000);
	await endDue(client, Date.now() + 3_700_000);
	assert.deepEqual(
		calls.map(c => c[0]),
		['ban', 'unban']
	);
	assert.deepEqual(
		_guilds.g.cases.map(c => c.type),
		['Bann', 'Entbannt']
	);
	assert.match(await run(fallakte, 'zeigen', { person: user }), /Entbannt[^]*Spam/);
});

test('refused by Discord: no timer stays, an earlier one comes back', async () => {
	reset();
	const ok = setup();
	const values = { person: user, member, rolle: role('r', 1), dauer: '1h' };
	await ok.run(befristet, 'rolle', values);
	const { until } = _guilds.g.timed[0];
	const refused = setup({ act: async () => Promise.reject(unknown(50013)) });
	await assert.rejects(refused.run(befristet, 'rolle', { ...values, dauer: '2h' }));
	await assert.rejects(refused.run(befristet, 'bann', { ...values, grund: 'x' }));
	assert.deepEqual(
		_guilds.g.timed.map(t => t.until),
		[until]
	);
	assert.equal(_guilds.g.cases.length, 0);
});

test('ending: person gone = done; another error is kept and tried again after 10 minutes', async () => {
	reset();
	let code = 50013;
	const { run, calls, client } = setup({ act: async name => name === 'removeRole' && code && Promise.reject(unknown(code)) });
	await run(befristet, 'rolle', { person: user, member, rolle: role('r', 1), dauer: '1m' });
	const at = Date.now() + 120_000;
	await endDue(client, at);
	await endDue(client, at + 60_000);
	assert.equal(calls.length, 2);
	assert.match(await run(befristet, 'liste'), /klappt nicht/);
	code = 10007;
	await endDue(client, at + 600_000);
	assert.deepEqual(_guilds.g.timed, []);
});

test('ended by hand or kept: the timer goes', async () => {
	reset();
	const { run, guild } = setup();
	const give = id => run(befristet, 'rolle', { person: user, member, rolle: role(id, 1), dauer: '1h' });
	await give('a');
	await give('b');
	onAuditEntry(
		{ action: AuditLogEvent.MemberRoleUpdate, targetId: 'u', executorId: 'mod', changes: [{ key: '$remove', new: [{ id: 'a' }] }] },
		guild
	);
	assert.deepEqual(
		_guilds.g.timed.map(t => t.role),
		['b']
	);
	assert.match(await run(befristet, 'behalten', { eintrag: String(_guilds.g.timed[0].id) }), /nicht mehr von selbst/);
	assert.deepEqual(_guilds.g.timed, []);
});

test('the audit log fills the case history; own bans and other changes are left out', () => {
	reset();
	const { guild } = setup();
	const entry = (action, executorId, changes = []) => onAuditEntry({ action, targetId: 'u', executorId, reason: 'r', changes }, guild);
	entry(AuditLogEvent.MemberUpdate, 'bot', [{ key: 'communication_disabled_until', new: '2026-12-23T10:00:00Z' }]);
	entry(AuditLogEvent.MemberUpdate, 'mod', [{ key: 'communication_disabled_until', old: '2026-12-23T10:00:00Z' }]);
	entry(AuditLogEvent.MemberUpdate, 'mod', [{ key: 'nick', new: 'x' }]);
	entry(AuditLogEvent.MemberKick, 'mod');
	entry(AuditLogEvent.MemberBanAdd, 'mod');
	entry(AuditLogEvent.MemberBanAdd, 'bot');
	assert.deepEqual(
		_guilds.g.cases.map(c => c.type),
		['Timeout', 'Timeout aufgehoben', 'Kick', 'Bann']
	);
	assert.equal(_guilds.g.cases[0].until, Date.parse('2026-12-23T10:00:00Z'));
});

test('warning: private says so, public pings the person; an entry can be deleted', async () => {
	reset();
	const { run } = setup();
	assert.match(await run(fallakte, 'verwarnen', { person: user, grund: 'Ton' }), /#1[^]*erfährt davon nichts/);
	assert.match(await run(fallakte, 'verwarnen', { person: user, grund: 'Ton', öffentlich: true }), /<@u>, du wurdest verwarnt: Ton/);
	assert.match(await run(fallakte, 'löschen', { nummer: 1 }), /Gelöscht/);
	assert.match(await run(fallakte, 'löschen', { nummer: 1 }), /gibt es nicht/);
	assert.equal(_guilds.g.cases.length, 1);
});
