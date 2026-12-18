// /info user | role | server
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, ChannelType } from 'discord.js';
import { group } from './group.js';

const ts = (date, style = 'D') => `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
const when = date => (date ? `${ts(date)} (${ts(date, 'R')})` : 'Unknown');

// Permissions worth pointing out; the full list would be too long to read.
const KEY_PERMISSIONS = {
	Administrator: 'Administrator',
	ManageGuild: 'Manage Server',
	ManageRoles: 'Manage Roles',
	ManageChannels: 'Manage Channels',
	ManageMessages: 'Manage Messages',
	KickMembers: 'Kick Members',
	BanMembers: 'Ban Members',
	ModerateMembers: 'Timeout Members',
	MentionEveryone: 'Mention @everyone',
	ManageWebhooks: 'Manage Webhooks',
	ManageNicknames: 'Manage Nicknames'
};
const keyPermissions = permissions =>
	permissions.has(Perm.Administrator)
		? 'Administrator (all permissions)'
		: Object.entries(KEY_PERMISSIONS)
				.filter(([flag]) => permissions.has(Perm[flag]))
				.map(([, label]) => label)
				.join(', ') || 'None';

// Joins items until Discord's 1024-character field limit, then adds "+N more".
function fitList(items, separator = ' ') {
	let out = '';
	for (let i = 0; i < items.length; i++) {
		const next = (out ? separator : '') + items[i];
		const rest = `${separator}+${items.length - i} more`;
		if (out.length + next.length + rest.length > 1024) return out + rest;
		out += next;
	}
	return out || 'None';
}

export default [
	group({ name: 'info', description: 'Info' }, [
		{
			data: {
				name: 'user',
				description: 'Member info',
				options: [{ name: 'user', description: 'Member', type: Opt.User }]
			},
			async execute(interaction) {
				await interaction.deferReply();
				const user = await (interaction.options.getUser('user') ?? interaction.user).fetch();
				const member = interaction.options.getMember('user') ?? (interaction.options.getUser('user') ? null : interaction.member);

				const fields = [
					{ name: 'User', value: `${user} (\`${user.username}\`)${user.bot ? ' 🤖 Bot' : ''}`, inline: false },
					{ name: 'ID', value: `\`${user.id}\``, inline: true },
					{ name: 'Account created', value: when(user.createdAt), inline: true }
				];
				if (member) {
					fields.push({ name: 'Joined server', value: when(member.joinedAt), inline: true });
					if (member.nickname) fields.push({ name: 'Nickname', value: member.nickname, inline: true });
					if (member.premiumSince) fields.push({ name: 'Boosting since', value: when(member.premiumSince), inline: true });
					if (member.communicationDisabledUntil > new Date())
						fields.push({ name: 'Timed out until', value: when(member.communicationDisabledUntil), inline: true });
					const roles = member.roles.cache.filter(r => r.id !== interaction.guild.id).sort((a, b) => b.position - a.position);
					fields.push({ name: `Roles (${roles.size})`, value: fitList([...roles.values()].map(String)) });
					fields.push({ name: 'Key permissions', value: keyPermissions(member.permissions) });
				} else {
					fields.push({ name: 'Server', value: 'Not a member of this server', inline: true });
				}

				await interaction.editReply({
					embeds: [
						{
							author: { name: member?.displayName ?? user.displayName, icon_url: user.displayAvatarURL() },
							thumbnail: { url: (member ?? user).displayAvatarURL({ size: 256 }) },
							color: member?.displayColor || user.accentColor || 0xdbad11,
							fields,
							image: user.bannerURL() ? { url: user.bannerURL({ size: 512 }) } : undefined
						}
					],
					allowedMentions: { parse: [] }
				});
			}
		},
		{
			data: {
				name: 'role',
				description: 'Role info',
				options: [{ name: 'role', description: 'Role', type: Opt.Role, required: true }]
			},
			async execute(interaction) {
				const role = interaction.options.getRole('role');
				const flags = [
					role.hoist && 'Shown separately',
					role.mentionable && 'Mentionable',
					role.managed && 'Managed by an integration'
				].filter(Boolean);
				await interaction.reply({
					embeds: [
						{
							title: role.name,
							color: role.color || undefined,
							thumbnail: role.iconURL() ? { url: role.iconURL() } : undefined,
							fields: [
								{ name: 'Mention', value: `${role}`, inline: true },
								{ name: 'ID', value: `\`${role.id}\``, inline: true },
								{ name: 'Colour', value: role.color ? role.hexColor : 'Default', inline: true },
								{ name: 'Position', value: `${role.position} of ${interaction.guild.roles.cache.size - 1}`, inline: true },
								{ name: 'Created', value: when(role.createdAt), inline: true },
								...(flags.length ? [{ name: 'Settings', value: flags.join(', '), inline: true }] : []),
								{ name: 'Key permissions', value: keyPermissions(role.permissions) }
							]
						}
					],
					allowedMentions: { parse: [] }
				});
			}
		},
		{
			data: { name: 'server', description: 'Server info' },
			async execute(interaction) {
				const guild = interaction.guild;
				await interaction.deferReply();
				const owner = await guild.fetchOwner().catch(() => null);
				const channels = guild.channels.cache;
				const count = (...types) => channels.filter(c => types.includes(c.type)).size;
				await interaction.editReply({
					embeds: [
						{
							title: guild.name,
							description: guild.description || undefined,
							thumbnail: guild.iconURL() ? { url: guild.iconURL({ size: 256 }) } : undefined,
							color: 0xdbad11,
							fields: [
								{ name: 'Owner', value: owner ? `${owner}` : 'Unknown', inline: true },
								{ name: 'ID', value: `\`${guild.id}\``, inline: true },
								{ name: 'Created', value: when(guild.createdAt), inline: true },
								{ name: 'Members', value: `${guild.memberCount}`, inline: true },
								{
									name: 'Channels',
									value: `💬 ${count(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum)} · 🔊 ${count(ChannelType.GuildVoice, ChannelType.GuildStageVoice)}`,
									inline: true
								},
								{ name: 'Roles', value: `${guild.roles.cache.size - 1}`, inline: true },
								{ name: 'Boosts', value: `${guild.premiumSubscriptionCount ?? 0} (level ${guild.premiumTier})`, inline: true },
								{ name: 'Emojis', value: `${guild.emojis.cache.size}`, inline: true },
								{ name: 'Stickers', value: `${guild.stickers.cache.size}`, inline: true }
							],
							image: guild.bannerURL() ? { url: guild.bannerURL({ size: 1024 }) } : undefined
						}
					],
					allowedMentions: { parse: [] }
				});
			}
		}
	])
];
