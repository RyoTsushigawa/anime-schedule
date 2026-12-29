import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PermissionFlagsBits as Perm, PermissionsBitField } from 'discord.js';
import { adminRoles, auditPermissions, saveStructure } from '../features/server-safety.js';
import { checkSettings, hideMenus, missingNotice, noticeKey, noticeLines } from '../features/settings-check.js';
import { readData } from '../data.js';

const bits = (...flags) => new PermissionsBitField(flags);
const role = (id, permissions, rest = {}) => ({ id, name: id, position: 1, permissions, managed: false, ...rest });
const channel = (id, { open = true, allow = bits(), ...rest } = {}) => ({
	id,
	name: id,
	type: 0,
	rawPosition: 0,
	parentId: null,
	permissionsFor: () => (open ? bits(Perm.ViewChannel) : bits()),
	permissionOverwrites: { cache: new Map([['g', { id: 'g', type: 0, allow, deny: bits() }]]) },
	isTextBased: () => true,
	isThread: () => false,
	...rest
});
const byId = list => new Map(list.map(x => [x.id, x]));
const guildOf = (channels, roles) => ({
	id: 'g',
	name: 'Test',
	channels: { fetch: async () => byId(channels) },
	roles: { fetch: async () => byId(roles) },
	members: { fetchMe: async () => ({ permissions: bits(Perm.Administrator), roles: { highest: { comparePositionTo: () => 1 } } }) }
});

test('permission audit: a normal server gives no finding', () => {
	const roles = byId([
		role('g', bits(Perm.ViewChannel, Perm.MentionEveryone)),
		role('admin', bits(Perm.Administrator)),
		role('mod', bits(Perm.ManageMessages))
	]);
	const channels = byId([
		channel('team', { open: false }),
		channel('staff', { open: false, parentId: 'team' }),
		channel('chat', { allow: bits(Perm.MentionEveryone) })
	]);
	assert.deepEqual(
		auditPermissions({ id: 'g', client: { user: { id: 'me' } } }, channels, roles, [
			{ id: 'staff', label: 'x' },
			{ id: undefined, label: 'y' }
		]),
		[]
	);
	assert.deepEqual(adminRoles(roles), ['admin']);
});

test('permission audit: @everyone, bot roles, open channels', () => {
	const roles = byId([
		role('g', bits(Perm.ManageMessages)),
		role('bot', bits(Perm.Administrator), { managed: true, tags: { botId: 'other' } }),
		role('bocchi', bits(Perm.Administrator), { managed: true, tags: { botId: 'me' } })
	]);
	const channels = byId([
		channel('team', { open: false }),
		channel('leak', { parentId: 'team' }),
		channel('wild', { allow: bits(Perm.ManageWebhooks) }),
		channel('log')
	]);
	const found = auditPermissions({ id: 'g', client: { user: { id: 'me' } } }, channels, roles, [{ id: 'log', label: 'Ticket-Protokolle' }]);
	assert.equal(found.length, 5);
	assert.match(found[0], /@everyone.*Nachrichten verwalten/);
	assert.match(found[1], /<@&bot>.*Administrator/);
	assert.match(found[2], /<#leak>.*„team“ ist privat/);
	assert.match(found[3], /<#wild>.*Webhooks verwalten/);
	assert.match(found[4], /<#log> \(Ticket-Protokolle\)/);
	assert.deepEqual(adminRoles(roles), []);
});

test('missing channels and roles are collected, and each is told once', async () => {
	const guild = guildOf([channel('ok')], [role('g', bits())]);
	const configs = {
		settings: { guilds: { g: { noticeChannelId: 'ok' } } },
		tickets: { guilds: { g: { logChannelId: 'lost', staffRoleId: 'nobody' } } }
	};
	const gone = [];
	await checkSettings(guild, configs, { hasMessageContent: true, customCommands: () => [] }, {}, gone);
	assert.equal(gone.length, 2);
	assert.match(missingNotice(gone), /channel lost was deleted[^]*role nobody was deleted/);
	assert.equal(missingNotice(gone, gone), null);
	assert.doesNotMatch(missingNotice(gone, gone.slice(0, 1)), /channel lost/);
});

test('anti-spam switched off: no hint about its permissions or the intent', async () => {
	const context = { hasMessageContent: false, customCommands: () => [] };
	const issues = antiSpam => checkSettings(guildOf([], [role('g', bits())]), { settings: { guilds: { g: { antiSpam } } } }, context, {});
	assert.equal((await issues(undefined)).length, 1);
	assert.equal((await issues(false)).length, 0);
});

test('backup: the structure lands next to the data copy, broken data files stay as text', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'bot-'));
	const url = pathToFileURL(dir + '/');
	mkdirSync(join(dir, 'backups', '2026-12-22'), { recursive: true });
	await saveStructure(
		guildOf([channel('chat', { allow: bits(Perm.ViewChannel) })], [role('g', bits(Perm.ViewChannel))]),
		'2026-12-22',
		url
	);
	const saved = JSON.parse(readFileSync(join(dir, 'backups', '2026-12-22', 'server-g.json'), 'utf8'));
	assert.equal(saved.roles[0].permissions, '1024');
	assert.deepEqual(saved.channels[0].overwrites, [{ id: 'g', type: 'role', allow: '1024', deny: '0' }]);
	writeFileSync(join(dir, 'commands.json'), '[1]');
	writeFileSync(join(dir, 'wheels.json'), '{broken');
	writeFileSync(join(dir, 'package.json'), '{}');
	assert.deepEqual(readData(url), { 'commands.json': [1], 'wheels.json': '{broken' });
});

test('hidden notices: left out and counted, back in the other menu, and new again when they change', () => {
	const id = '123456789012345678';
	const guild = { channels: { cache: new Map([[id, { name: 'chat' }]]) }, roles: { cache: new Map() } };
	const wanted = `⚠️ <#${id}>: @everyone darf dort **Webhooks verwalten**. ${'x'.repeat(120)}`;
	const found = [wanted, '⚠️ Tickets: no log channel is configured.'];
	const hidden = [noticeKey(wanted)];
	assert.equal(noticeLines(found, hidden, 'ok'), `${found[1]}\n1 gewollter Hinweis ausgeblendet.`);
	assert.equal(noticeLines([], hidden, 'ok'), 'ok');
	assert.equal(noticeLines([wanted + '!'], hidden, 'ok'), wanted + '!');

	const [hide, show] = hideMenus(guild, found, hidden).map(row => row.components[0]);
	assert.deepEqual([hide.custom_id, hide.options.map(o => o.value)], ['check:hide', [noticeKey(found[1])]]);
	assert.deepEqual([show.custom_id, show.options.map(o => o.value)], ['check:show', hidden]);
	assert.match(show.options[0].label, /^#chat: @everyone darf dort Webhooks verwalten\./);
	assert.ok(show.options[0].label.length <= 100 && show.options[0].description.length <= 100);
	assert.deepEqual(hideMenus(guild, [], hidden), []);
});
