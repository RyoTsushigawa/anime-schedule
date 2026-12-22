// v8.20: what the roles and channels of a server allow (for /settings check), and a copy of its structure.
// Both only read. Channels hidden from the bot are in Discord's list too, so they are covered as well.
import { writeFileSync } from 'node:fs';
import { PermissionFlagsBits as Perm, ChannelType } from 'discord.js';
import { DANGEROUS } from '../roles.js';

const LABELS = {
	Administrator: 'Administrator',
	ManageGuild: 'Server verwalten',
	ManageRoles: 'Rollen verwalten',
	ManageChannels: 'Kanäle verwalten',
	BanMembers: 'Mitglieder bannen',
	KickMembers: 'Mitglieder kicken',
	ModerateMembers: 'Timeout',
	ManageMessages: 'Nachrichten verwalten',
	ManageWebhooks: 'Webhooks verwalten'
};
const label = flag => LABELS[Object.keys(Perm).find(name => Perm[name] === flag)];
// What @everyone may do too much of; mentioning @everyone is fine in this group (Ryo, 22 Dec 2026)
const powers = permissions => DANGEROUS.filter(flag => flag !== Perm.MentionEveryone && permissions.has(flag, false)).map(label);

// hidden: [{ id, label }] = channels whose content is meant for the team only (ticket log, bot signals)
export function auditPermissions(guild, channels, roles, hidden = []) {
	const found = [];
	const everyone = roles.get(guild.id);
	const everyonePowers = powers(everyone.permissions);
	if (everyonePowers.length) found.push(`@everyone darf auf dem ganzen Server: **${everyonePowers.join(', ')}**.`);
	// Bocchi itself keeps Administrator (Ryo, 22 Dec 2026)
	for (const role of roles.values())
		if (role.managed && role.tags?.botId !== guild.client.user.id && role.permissions.has(Perm.Administrator, false))
			found.push(`<@&${role.id}> gehört zu einem Bot und hat **Administrator**. Meist reichen einzelne Rechte.`);

	const visible = c => c.permissionsFor(everyone)?.has(Perm.ViewChannel);
	for (const c of channels.values()) {
		if (!c) continue;
		const extra = powers(c.permissionOverwrites?.cache.get(guild.id)?.allow ?? { has: () => false });
		if (extra.length) found.push(`<#${c.id}>: @everyone darf dort **${extra.join(', ')}**.`);
		const category = c.parentId && channels.get(c.parentId);
		if (category && !visible(category) && visible(c))
			found.push(`<#${c.id}> ist für alle sichtbar, die Kategorie „${category.name}“ ist privat.`);
	}
	for (const { id, label } of hidden) {
		const c = id && channels.get(id);
		if (c && visible(c)) found.push(`<#${id}> (${label}) ist für alle sichtbar.`);
	}
	return found;
}

// The ordinary roles with Administrator: often right, so named as information and not as a problem
export const adminRoles = roles =>
	[...roles.values()].filter(r => !r.managed && r.permissions.has(Perm.Administrator, false)).map(r => r.id);

// Channels, categories, roles and permissions as Discord gives them. The permission numbers can be sent back unchanged.
export async function serverStructure(guild) {
	const [channels, roles] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
	return {
		id: guild.id,
		name: guild.name,
		roles: [...roles.values()]
			.sort((a, b) => b.position - a.position)
			.map(r => ({
				id: r.id,
				name: r.name,
				position: r.position,
				color: r.hexColor,
				hoist: r.hoist,
				mentionable: r.mentionable,
				managed: r.managed,
				permissions: String(r.permissions.bitfield)
			})),
		channels: [...channels.values()]
			.filter(Boolean)
			.sort((a, b) => a.rawPosition - b.rawPosition)
			.map(c => ({
				id: c.id,
				name: c.name,
				type: ChannelType[c.type],
				parentId: c.parentId,
				position: c.rawPosition,
				topic: c.topic,
				nsfw: c.nsfw,
				slowmode: c.rateLimitPerUser,
				userLimit: c.userLimit,
				bitrate: c.bitrate,
				overwrites: [...c.permissionOverwrites.cache.values()].map(o => ({
					id: o.id,
					type: o.type === 0 ? 'role' : 'member',
					allow: String(o.allow.bitfield),
					deny: String(o.deny.bitfield)
				}))
			}))
	};
}

// Next to the data files of that day (backups/<day>/, data.js); it goes with them after seven days
export async function saveStructure(guild, day, dir = new URL('../', import.meta.url)) {
	writeFileSync(new URL(`backups/${day}/server-${guild.id}.json`, dir), JSON.stringify(await serverStructure(guild), null, 2) + '\n');
}
