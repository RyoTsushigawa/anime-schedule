// Read-only checks of this server's saved configuration. Never loads .env.
import { readFileSync } from 'node:fs';
import { PermissionFlagsBits as Perm, ChannelType, MessageFlags } from 'discord.js';
import { replyLong } from '../reply.js';
import { selfRoleProblem } from '../roles.js';

export async function checkSettings(guild, configs, context) {
	const issues = [];
	const add = text => issues.push(`⚠️ ${text}`);
	const [channels, roles, me] = await Promise.all([
		guild.channels.fetch(), guild.roles.fetch(), guild.members.fetchMe()
	]);
	const permissionNames = {
		ViewChannel: 'View Channel', SendMessages: 'Send Messages', EmbedLinks: 'Embed Links',
		ReadMessageHistory: 'Read Message History', AddReactions: 'Add Reactions',
		AttachFiles: 'Attach Files', ManageChannels: 'Manage Channels', ManageRoles: 'Manage Roles'
	};
	function permissions(label, permissions, names) {
		const missing = names.filter(name => !permissions?.has(Perm[name]));
		if (missing.length) add(`${label}: allow the bot **${missing.map(n => permissionNames[n]).join(', ')}**.`);
	}
	function channel(id, label, names, type) {
		if (!id) return;
		const c = channels.get(id);
		if (!c) { add(`${label}: channel ${id} was deleted or is unavailable. Choose a new channel.`); return; }
		if (type !== undefined ? c.type !== type : !c.isTextBased() || c.isThread()) {
			add(`${label}: channel ${id} has an unsupported type. Choose a new channel.`);
			return;
		}
		permissions(`${label} (<#${id}>)`, c.permissionsFor(me), names);
	}
	function role(id, label, assignable = false, selfRole = false) {
		if (!id) return;
		const r = roles.get(id);
		if (!r) { add(`${label}: role ${id} was deleted. Choose a new role.`); return; }
		if (!assignable) return;
		if (selfRole) {
			const problem = selfRoleProblem(guild, r, me);
			if (problem) add(`${label}: ${problem}`);
		}
		permissions(label, me.permissions, ['ManageRoles']);
		if (r.id === guild.id || r.managed || me.roles.highest.comparePositionTo(r) <= 0)
			add(`${label}: the bot cannot assign <@&${id}>. Choose an ordinary role below the bot's highest role.`);
	}
	const send = ['ViewChannel', 'SendMessages'];
	const notices = configs.settings?.guilds?.[guild.id];
	if (notices?.enabled !== false) channel(notices?.noticeChannelId, 'Restart notices — /settings restart-notice', send);
	const schedule = configs.schedule?.guilds?.[guild.id];
	for (const entry of schedule?.entries ?? []) {
		if (!schedule.enabled || !entry.enabled) continue;
		const label = `Schedule #${entry.id} — /schedule remove`;
		const command = context.customCommands().find(c => c.name === entry.command);
		if (!command) add(`${label}: /${entry.command} no longer exists. Remove and recreate this entry.`);
		channel(entry.channelId, label, [...send,
			...(command?.embed ? ['EmbedLinks'] : []),
			...((entry.reactions ?? command?.reactions)?.length ? ['AddReactions', 'ReadMessageHistory'] : [])]);
	}
	for (const [id, panel] of Object.entries(configs.rolebuttons ?? {})) {
		if (panel.guildId !== guild.id) continue;
		const label = `Role panel ${id} — /rolebuttons`;
		channel(panel.channelId, label, [...send, 'EmbedLinks', 'ReadMessageHistory']);
		for (const button of panel.buttons ?? []) role(button.roleId, label, true, true);
	}
	// Buttons embedded in custom commands can also assign roles.
	for (const command of context.customCommands())
		for (const button of command.roleButtons ?? []) role(button.roleId, `/${command.name} role button`, true, true);
	const tickets = configs.tickets?.guilds?.[guild.id];
	if (tickets) {
		permissions('Tickets — /tickets settings', me.permissions, ['ManageChannels', 'ManageRoles']);
		channel(tickets.categoryId, 'Ticket category — /tickets settings', ['ViewChannel', 'ManageChannels', 'ManageRoles'], ChannelType.GuildCategory);
		channel(tickets.logChannelId, 'Ticket log — /tickets settings', [...send, 'EmbedLinks', 'AttachFiles']);
		role(tickets.staffRoleId, 'Ticket staff — /tickets settings');
		if (!tickets.logChannelId) add('Tickets: no log channel is configured. Choose one with /tickets settings to save transcripts.');
		if (!context.hasMessageContent) add('Ticket transcripts cannot include message text: the host needs to enable Message Content Intent in the Discord Developer Portal and restart the bot.');
	}
	return [...new Set(issues)];
}

export default {
	data: { name: 'check', description: 'Check saved channels, roles and bot permissions' },
	async execute(interaction, context) {
		if (!interaction.memberPermissions.has(Perm.ManageGuild))
			return replyLong(interaction, 'You need Manage Server to check the bot settings.');
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const configs = {}, errors = [];
		for (const name of ['settings', 'schedule', 'rolebuttons', 'tickets']) {
			try { configs[name] = JSON.parse(readFileSync(new URL(`../${name}.json`, import.meta.url), 'utf8')); }
			catch (error) {
				if (error.code !== 'ENOENT') errors.push(`⚠️ Could not read ${name}.json. Ask the host to check this file.`);
			}
		}
		try {
			const issues = [...errors, ...await checkSettings(interaction.guild, configs, context)];
			await replyLong(interaction, '**Settings check**\n' + (issues.length ? issues.join('\n') : '✅ No problems found in the configured channels, roles and permissions.') + '\n\nThis checks saved settings; it does not send test posts or change anything.');
		} catch {
			await replyLong(interaction, 'I could not check the server channels, roles or bot membership. Try again; if it persists, ask the host to check the bot connection and permissions.');
		}
	}
};
