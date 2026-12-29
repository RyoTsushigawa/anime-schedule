import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, ChannelType, MessageFlags } from 'discord.js';
import { replyBriefly, editReplyBriefly, replyLong } from '../reply.js';
import { group } from './group.js';

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral });

// "30", "30s", "5m", "1h30m" → seconds. Returns null if it can't be read.
export function parseDuration(input) {
	const text = String(input).trim().toLowerCase().replace(/\s+/g, '');
	if (/^\d+$/.test(text)) return Number(text);
	if (!/^(\d+[smhdw])+$/.test(text)) return null;
	const unit = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
	return [...text.matchAll(/(\d+)([smhdw])/g)].reduce((sum, [, n, u]) => sum + Number(n) * unit[u], 0);
}

export function formatDuration(seconds) {
	if (!seconds) return 'off';
	const parts = [
		[86400, 'd'],
		[3600, 'h'],
		[60, 'm'],
		[1, 's']
	].map(([size, label]) => {
		const n = Math.floor(seconds / size);
		seconds %= size;
		return n ? n + label : '';
	});
	return parts.join(' ').replace(/\s+/g, ' ').trim();
}

// @everyone/@here only work for people who are allowed to use them.
const mentionsFor = (interaction, channel) =>
	channel.permissionsFor(interaction.member)?.has(Perm.MentionEveryone)
		? { parse: ['users', 'roles', 'everyone'] }
		: {
				parse: ['users'],
				roles: [...interaction.guild.roles.cache.values()]
					.filter(r => r.mentionable)
					.slice(0, 100)
					.map(r => r.id)
			};

// The bot may post or change things where the member can't; this stops them from using it for that.
const allowedIn = (interaction, channel, permission) => channel?.permissionsFor(interaction.member)?.has(permission);

const echoModal = channelId => ({
	custom_id: 'echo:' + channelId,
	title: 'Send as bot',
	components: [{ type: 1, components: [{ type: 4, custom_id: 'text', label: 'Message', style: 2, max_length: 2000, required: true }] }]
});

// /tools clear | slowmode | echo
export default [
	group({ name: 'tools', description: 'Moderation tools', permission: Perm.ManageMessages }, [
		{
			data: {
				name: 'clear',
				description: 'Delete messages',
				options: [
					{ name: 'amount', description: 'Amount (1-100)', type: Opt.Integer, required: true, min_value: 1, max_value: 100 },
					{ name: 'user', description: 'Only from', type: Opt.User }
				]
			},
			async execute(interaction) {
				const amount = interaction.options.getInteger('amount');
				const user = interaction.options.getUser('user');
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });

				let messages = await interaction.channel.messages.fetch({ limit: 100 });
				if (user) messages = messages.filter(m => m.author.id === user.id);
				messages = messages.first(amount);

				// Discord can't bulk-delete messages older than 14 days; those are skipped.
				const deleted = await interaction.channel.bulkDelete(messages, true);
				const skipped = messages.length - deleted.size;
				const done = `Deleted ${deleted.size} message${deleted.size === 1 ? '' : 's'}` + (user ? ` from ${user}` : '') + '.';
				// Messages that couldn't be deleted are worth reading, so that note stays.
				if (skipped) await interaction.editReply(done + ` ${skipped} older than 14 days couldn't be deleted (a Discord limit).`);
				else await editReplyBriefly(interaction, done);
			}
		},
		{
			data: {
				name: 'slowmode',
				description: 'Slowmode',
				options: [
					{ name: 'duration', description: '10s, 5m, 1h · 0 = off', type: Opt.String, required: true },
					{
						name: 'channel',
						description: 'Channel',
						type: Opt.Channel,
						channel_types: [
							ChannelType.GuildText,
							ChannelType.GuildVoice,
							ChannelType.GuildForum,
							ChannelType.PublicThread,
							ChannelType.PrivateThread
						]
					}
				]
			},
			permission: Perm.ManageChannels,
			async execute(interaction) {
				const seconds = parseDuration(interaction.options.getString('duration'));
				const channel = interaction.options.getChannel('channel') ?? interaction.channel;
				if (seconds === null)
					return interaction.reply(ephemeral("I couldn't read that duration. Try something like `10s`, `5m`, `1h` or `0`."));
				if (seconds > 21600) return interaction.reply(ephemeral('Discord allows at most 6 hours.'));
				if (!allowedIn(interaction, channel, Perm.ManageChannels)) return interaction.reply(ephemeral(`You can't manage ${channel}.`));
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				await channel.setRateLimitPerUser(seconds, `Set by ${interaction.user.username}`);
				await replyBriefly(
					interaction,
					seconds ? `Slowmode in ${channel} is now **${formatDuration(seconds)}**.` : `Slowmode in ${channel} is now off.`
				);
			}
		},
		{
			data: {
				name: 'echo',
				description: 'Send as bot',
				options: [
					{ name: 'message', description: 'Text (empty = textbox)', type: Opt.String, max_length: 2000 },
					{
						name: 'channel',
						description: 'Channel',
						type: Opt.Channel,
						channel_types: [
							ChannelType.GuildText,
							ChannelType.GuildAnnouncement,
							ChannelType.GuildVoice,
							ChannelType.PublicThread,
							ChannelType.PrivateThread
						]
					}
				]
			},
			async execute(interaction) {
				const channel = interaction.options.getChannel('channel') ?? interaction.channel;
				const text = interaction.options.getString('message');
				if (!allowedIn(interaction, channel, Perm.SendMessages))
					return interaction.reply(ephemeral(`You can't write in ${channel} yourself.`));
				if (!text) return interaction.showModal(echoModal(channel.id));
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				// Slash command options can't contain line breaks, so allow \n instead.
				await channel.send({ content: text.replaceAll('\\n', '\n'), allowedMentions: mentionsFor(interaction, channel) });
				await replyBriefly(interaction, `Sent in ${channel}.`);
			},
			modalPrefix: 'echo:',
			async modal(interaction) {
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				const channel = await interaction.guild.channels.fetch(interaction.customId.slice('echo:'.length));
				if (!channel) return replyLong(interaction, 'That channel no longer exists.');
				if (!allowedIn(interaction, channel, Perm.SendMessages)) return replyLong(interaction, `You can't write in ${channel} yourself.`);
				await channel.send({ content: interaction.fields.getTextInputValue('text'), allowedMentions: mentionsFor(interaction, channel) });
				await replyBriefly(interaction, `Sent in ${channel}.`);
			}
		}
	])
];
