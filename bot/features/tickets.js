// /tickets (setup, for admins) and /ticket (inside a ticket): private support channels
// opened with a button, with claim/close and a transcript file when closed.
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, ChannelType, MessageFlags, AttachmentBuilder } from 'discord.js';
import { jsonStore } from '../data.js';
import { replyBriefly, replyLong } from '../reply.js';
import { parseEmojiComponent } from './rolebuttons.js';

// guilds: { "<guildId>": { staffRoleId, categoryId, logChannelId, askReason } }
// open:   { "<channelId>": { guildId, ownerId, reason, openedAt, claimedBy, welcomeId } }
const store = jsonStore('tickets', { guilds: {}, open: {} });
const { guilds, open } = store.data;

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
// "support-<username>", in the form Discord uses for channel names (lowercase, no spaces).
const channelName = username =>
	`support-${
		username
			.toLowerCase()
			.replace(/[^a-z0-9_-]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'user'
	}`.slice(0, 100);
const settingsFor = guildId => (guilds[guildId] ??= {});

const isStaff = (member, settings) =>
	member.permissions.has(Perm.ManageGuild) || (settings.staffRoleId && member.roles.cache.has(settings.staffRoleId));

function describeSettings(guild, s) {
	return [
		`**Staff role:** ${s.staffRoleId ? `<@&${s.staffRoleId}>` : 'none (only admins see tickets)'}`,
		`**Category:** ${s.categoryId ? `<#${s.categoryId}>` : 'none yet (a "Support" category is used or created with the first ticket)'}`,
		`**Log channel:** ${s.logChannelId ? `<#${s.logChannelId}>` : 'none (transcripts are not saved)'}`,
		`**Ask what it's about first:** ${s.askReason === false ? 'no, the channel opens right away' : 'yes'}`
	].join('\n');
}

const ticketButtons = ticket => [
	{
		type: 1,
		components: [
			ticket.claimedBy
				? { type: 2, style: 2, custom_id: 'tk:claim', label: 'Claimed', disabled: true, emoji: { name: '🙋' } }
				: { type: 2, style: 1, custom_id: 'tk:claim', label: 'Claim', emoji: { name: '🙋' } },
			{ type: 2, style: 4, custom_id: 'tk:close', label: 'Close', emoji: { name: '🔒' } }
		]
	}
];

// People whose ticket channel is being created right now, so a double click can't open two.
const opening = new Set();
const closing = new Set();

async function openTicket(interaction, reason, context) {
	const key = `${interaction.guild.id}:${interaction.user.id}`;
	const existing = Object.entries(open).find(([, t]) => t.guildId === interaction.guild.id && t.ownerId === interaction.user.id);
	if (existing) return interaction.reply(ephemeral(`You already have an open ticket: <#${existing[0]}>`));
	if (opening.has(key)) return interaction.reply(ephemeral('Your ticket is being opened, one moment.'));
	opening.add(key);
	try {
		await createTicket(interaction, reason, context);
	} finally {
		opening.delete(key);
	}
}

// Where tickets go: the category chosen with /tickets settings; without one (or when it was deleted), a category
// called "Support", found by name or created once, hidden from everyone but staff (each ticket has its own access).
async function ticketCategory(guild, settings, client) {
	if (settings.categoryId && guild.channels.cache.has(settings.categoryId)) return settings.categoryId;
	let category = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === 'support');
	if (!category)
		category = await guild.channels
			.create({
				name: 'Support',
				type: ChannelType.GuildCategory,
				permissionOverwrites: [
					{ id: guild.id, deny: [Perm.ViewChannel] },
					...(settings.staffRoleId ? [{ id: settings.staffRoleId, allow: [Perm.ViewChannel] }] : []),
					{ id: client.user.id, allow: [Perm.ViewChannel, Perm.ManageChannels] }
				]
			})
			.catch(e => {
				console.error('Could not create the Support category:', e.message);
				return null;
			});
	if (!category) return undefined;
	settings.categoryId = category.id;
	store.save();
	return category.id;
}

async function createTicket(interaction, reason, { client }) {
	const guild = interaction.guild;
	const settings = settingsFor(guild.id);
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	const parent = await ticketCategory(guild, settings, client);

	const allow = [Perm.ViewChannel, Perm.SendMessages, Perm.ReadMessageHistory, Perm.AttachFiles, Perm.EmbedLinks];
	const channel = await guild.channels.create({
		name: channelName(interaction.user.username),
		type: ChannelType.GuildText,
		parent,
		topic: `Support ticket for ${interaction.user.username}`,
		permissionOverwrites: [
			{ id: guild.id, deny: [Perm.ViewChannel] },
			{ id: interaction.user.id, allow },
			...(settings.staffRoleId ? [{ id: settings.staffRoleId, allow: [...allow, Perm.ManageMessages] }] : []),
			{ id: client.user.id, allow: [...allow, Perm.ManageChannels] }
		]
	});

	const ticket = { guildId: guild.id, ownerId: interaction.user.id, reason, openedAt: Date.now(), claimedBy: null };
	// Remember the channel even if posting its welcome message fails.
	open[channel.id] = ticket;
	store.save();
	const welcome = await channel.send({
		content: `${interaction.user}` + (settings.staffRoleId ? ` <@&${settings.staffRoleId}>` : ''),
		embeds: [
			{
				title: `Support for ${interaction.member.displayName}`,
				description:
					'Thanks for reaching out! The team will be with you shortly.' +
					(reason ? `\n\n**What it's about:**\n${reason}` : '\n\nPlease describe what you need help with.'),
				color: 0xdbad11,
				footer: { text: 'Close the ticket with the button below or /ticket close' }
			}
		],
		components: ticketButtons(ticket),
		allowedMentions: { users: [interaction.user.id], roles: settings.staffRoleId ? [settings.staffRoleId] : [] }
	});
	ticket.welcomeId = welcome.id;
	store.save();
	await interaction.editReply(`Your ticket is open: ${channel}`);
}

// Collects every message in the channel, oldest first, as plain text.
async function buildTranscript(channel, ticket, closedBy, closeReason, hasMessageContent) {
	const messages = [];
	let before;
	while (messages.length <= 10000) {
		const batch = await channel.messages.fetch({ limit: 100, before });
		if (!batch.size) break;
		messages.push(...batch.values());
		if (messages.length > 10000) throw new Error('This ticket has over 10,000 messages; ask the host to archive it before closing');
		before = batch.last().id;
	}
	messages.reverse();

	const time = date => new Date(date).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
	const lines = [
		`Support ticket #${channel.name} in ${channel.guild.name}`,
		`Opened by: ${await nameOf(channel.client, ticket.ownerId)} on ${time(ticket.openedAt)}`,
		`Reason: ${ticket.reason || '-'}`,
		`Claimed by: ${ticket.claimedBy ? await nameOf(channel.client, ticket.claimedBy) : '-'}`,
		`Closed by: ${closedBy.username} on ${time(Date.now())}${closeReason ? ` (${closeReason})` : ''}`,
		...(hasMessageContent
			? []
			: ['', 'Note: the bot could not read message text (Message Content Intent is off), so some messages are empty.']),
		'',
		'-'.repeat(60),
		''
	];
	for (const m of messages) {
		lines.push(`[${time(m.createdTimestamp)}] ${m.author.username}${m.author.bot ? ' (bot)' : ''}: ${m.content}`);
		for (const e of m.embeds) lines.push(`    [embed] ${[e.title, e.description].filter(Boolean).join(' - ')}`);
		for (const a of m.attachments.values()) lines.push(`    [file] ${a.name}: ${a.url}`);
	}
	return { text: lines.join('\n'), count: messages.length };
}

const nameOf = (client, userId) =>
	client.users
		.fetch(userId)
		.then(u => `${u.username} (${u.id})`)
		.catch(() => userId);

async function closeTicket(interaction, closeReason, { hasMessageContent }) {
	const channel = interaction.channel;
	const ticket = open[channel.id];
	if (!ticket) return interaction.reply(ephemeral('This channel is not an open ticket.'));
	const settings = settingsFor(interaction.guild.id);
	if (interaction.user.id !== ticket.ownerId && !isStaff(interaction.member, settings))
		return interaction.reply(ephemeral('Only the person who opened the ticket or staff can close it.'));
	if (closing.has(channel.id)) return interaction.reply(ephemeral('This ticket is already being closed.'));
	closing.add(channel.id);
	let scheduled = false;
	try {
		await interaction.reply({
			content: settings.logChannelId
				? '🔒 Closing ticket, saving the transcript...'
				: '🔒 Closing ticket. No log channel is configured, so no transcript will be saved.',
			allowedMentions: { parse: [] }
		});
		if (settings.logChannelId) {
			const transcript = await buildTranscript(channel, ticket, interaction.user, closeReason, hasMessageContent);
			const { text, count } = transcript;
			// Date and time in the file name keep transcripts of the same person apart.
			const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
			const file = new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `${channel.name}_${stamp}.txt` });
			const summary = {
				title: `Support ticket closed: #${channel.name}`,
				color: 0xdbad11,
				fields: [
					{ name: 'Opened by', value: `<@${ticket.ownerId}>`, inline: true },
					{ name: 'Closed by', value: `${interaction.user}`, inline: true },
					{ name: 'Claimed by', value: ticket.claimedBy ? `<@${ticket.claimedBy}>` : '-', inline: true },
					{ name: 'Reason', value: (ticket.reason || '-').slice(0, 1024) },
					...(closeReason ? [{ name: 'Close reason', value: closeReason.slice(0, 1024) }] : []),
					{ name: 'Messages', value: `${count}`, inline: true },
					{ name: 'Opened', value: `<t:${Math.floor(ticket.openedAt / 1000)}:f>`, inline: true }
				]
			};

			// Without a log channel, tickets close without a transcript (as /tickets settings says).
			// A log channel that is set but can't be reached keeps the ticket open, so nothing is lost.
			const logChannel = await interaction.guild.channels.fetch(settings.logChannelId).catch(() => null);
			if (!logChannel) throw new Error('the log channel is gone; choose another one with /tickets settings');
			await logChannel.send({ embeds: [summary], files: [file], allowedMentions: { parse: [] } });
		}
		// Keep the record until deletion succeeds, including across a crash or failed delete.
		setTimeout(async () => {
			try {
				await channel.delete(`Ticket closed by ${interaction.user.username}`);
				delete open[channel.id];
				store.save();
			} catch (e) {
				console.error('Ticket deletion failed:', e.message);
				await interaction
					.followUp(
						ephemeral(
							(settings.logChannelId ? 'The transcript was saved, but ' : '') +
								'I could not delete the ticket channel. Check Manage Channels and try again.'
						)
					)
					.catch(() => {});
			} finally {
				closing.delete(channel.id);
			}
		}, 5000);
		scheduled = true;
	} catch (e) {
		const message = ephemeral(`Couldn't save the transcript (${e.message}), so the ticket stays open.`);
		await (interaction.replied ? interaction.followUp(message) : interaction.reply(message)).catch(() => {});
	} finally {
		if (!scheduled) closing.delete(channel.id);
	}
}

function inTicket(interaction) {
	const ticket = open[interaction.channelId];
	if (!ticket) return { error: 'Use this inside a ticket channel.' };
	const settings = settingsFor(interaction.guild.id);
	return { ticket, settings, staff: isStaff(interaction.member, settings) };
}

const panelModal = channelId => ({
	custom_id: `tkpanel:${channelId}`,
	title: 'Ticket panel',
	components: [
		{
			type: 1,
			components: [{ type: 4, custom_id: 'title', label: 'Title', style: 1, max_length: 256, required: false, value: 'Support' }]
		},
		{
			type: 1,
			components: [
				{
					type: 4,
					custom_id: 'text',
					label: 'Text',
					style: 2,
					max_length: 4000,
					required: false,
					value: 'Need help? Click the button below to open a private ticket with the team.'
				}
			]
		},
		{
			type: 1,
			components: [
				{ type: 4, custom_id: 'label', label: 'Button text (optional)', style: 1, max_length: 80, required: false, value: 'Open ticket' }
			]
		},
		{
			type: 1,
			components: [
				{
					type: 4,
					custom_id: 'emoji',
					label: 'Button emoji (optional)',
					style: 1,
					max_length: 100,
					required: false,
					value: '🎫',
					placeholder: 'e.g. 📩 or :envelope_with_arrow:'
				}
			]
		}
	]
});

const reasonModal = {
	custom_id: 'tkreason',
	title: 'Open a ticket',
	components: [
		{
			type: 1,
			components: [{ type: 4, custom_id: 'reason', label: 'What do you need help with?', style: 2, max_length: 1000, required: true }]
		}
	]
};

const settingOptions = [
	{ name: 'staff_role', description: 'Staff role', type: Opt.Role },
	{ name: 'category', description: 'Category', type: Opt.Channel, channel_types: [ChannelType.GuildCategory] },
	{ name: 'log_channel', description: 'Log channel', type: Opt.Channel, channel_types: [ChannelType.GuildText] },
	{ name: 'ask_reason', description: 'Ask for a reason', type: Opt.Boolean }
];

function applySettings(interaction, settings) {
	const staff = interaction.options.getRole('staff_role');
	const category = interaction.options.getChannel('category');
	const log = interaction.options.getChannel('log_channel');
	const askReason = interaction.options.getBoolean('ask_reason');
	if (staff) settings.staffRoleId = staff.id;
	if (category) settings.categoryId = category.id;
	if (log) settings.logChannelId = log.id;
	if (askReason !== null) settings.askReason = askReason;
	store.save();
	return !!(staff || category || log || askReason !== null);
}

export default [
	{
		data: {
			name: 'tickets',
			description: 'Tickets',
			default_member_permissions: String(Perm.ManageGuild),
			options: [
				{
					name: 'setup',
					description: 'Post panel',
					type: Opt.Subcommand,
					options: [
						{
							name: 'channel',
							description: 'Channel',
							type: Opt.Channel,
							required: true,
							channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement]
						},
						...settingOptions
					]
				},
				{ name: 'settings', description: 'Settings', type: Opt.Subcommand, options: settingOptions }
			]
		},
		async execute(interaction, { hasMessageContent }) {
			const settings = settingsFor(interaction.guild.id);
			const changed = applySettings(interaction, settings);
			if (interaction.options.getSubcommand() === 'setup')
				return interaction.showModal(panelModal(interaction.options.getChannel('channel').id));

			const warning = hasMessageContent ? '' : '\n⚠️ Message Content Intent is off, so transcripts will be missing message text.';
			// A clean "saved" removes itself; just looking at the settings (or a warning) stays.
			if (changed && !warning) return replyBriefly(interaction, `Settings saved.\n${describeSettings(interaction.guild, settings)}`);
			await interaction.reply(
				ephemeral(`${changed ? 'Settings saved.' : 'Current ticket settings:'}\n${describeSettings(interaction.guild, settings)}` + warning)
			);
		},
		modalPrefix: 'tkpanel:',
		async modal(interaction, { hasMessageContent, checkEmojis }) {
			const title = interaction.fields.getTextInputValue('title').trim();
			const text = interaction.fields.getTextInputValue('text').trim();
			const label = interaction.fields.getTextInputValue('label').trim();
			const emojiInput = interaction.fields.getTextInputValue('emoji').trim();

			let emoji;
			if (emojiInput) {
				const result = checkEmojis(emojiInput, interaction.guild);
				if (result.error || result.emojis.length !== 1)
					return interaction.reply(ephemeral(result.error || 'Please give exactly one emoji for the button.'));
				emoji = parseEmojiComponent(result.emojis[0]);
			}
			if (!label && !emoji) return interaction.reply(ephemeral('The button needs a text, an emoji, or both.'));
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const channel = await interaction.guild.channels.fetch(interaction.customId.slice('tkpanel:'.length));

			await channel.send({
				embeds: [{ title: title || undefined, description: text || undefined, color: 0xdbad11 }],
				components: [{ type: 1, components: [{ type: 2, style: 1, custom_id: 'tk:open', label: label || undefined, emoji }] }]
			});
			const done =
				`Ticket panel posted in ${channel}.\n${describeSettings(interaction.guild, settingsFor(interaction.guild.id))}` +
				'\nChange these any time with `/tickets settings`.';
			if (hasMessageContent) return replyBriefly(interaction, done);
			await replyLong(interaction, done + '\n⚠️ Message Content Intent is off, so transcripts will be missing message text.');
		}
	},
	{
		data: {
			name: 'ticket',
			description: 'Ticket actions',
			options: [
				{
					name: 'close',
					description: 'Close',
					type: Opt.Subcommand,
					options: [{ name: 'reason', description: 'Reason', type: Opt.String, max_length: 500 }]
				},
				{
					name: 'add',
					description: 'Add member',
					type: Opt.Subcommand,
					options: [{ name: 'user', description: 'Member', type: Opt.User, required: true }]
				},
				{
					name: 'remove',
					description: 'Remove member',
					type: Opt.Subcommand,
					options: [{ name: 'user', description: 'Member', type: Opt.User, required: true }]
				}
			]
		},
		async execute(interaction, context) {
			const sub = interaction.options.getSubcommand();
			if (sub === 'close') return closeTicket(interaction, interaction.options.getString('reason'), context);

			const { ticket, staff, error } = inTicket(interaction);
			if (error) return interaction.reply(ephemeral(error));
			if (!staff) return interaction.reply(ephemeral('Only staff can add or remove people.'));
			const user = interaction.options.getUser('user');

			if (sub === 'add') {
				await interaction.deferReply();
				await interaction.channel.permissionOverwrites.edit(user.id, {
					ViewChannel: true,
					SendMessages: true,
					ReadMessageHistory: true,
					AttachFiles: true,
					EmbedLinks: true
				});
				return interaction.editReply({
					content: `${user} was added to the ticket by ${interaction.user}.`,
					allowedMentions: { users: [user.id] }
				});
			}
			if (user.id === ticket.ownerId)
				return interaction.reply(ephemeral("You can't remove the person who opened the ticket. Close it instead."));
			await interaction.deferReply();
			await interaction.channel.permissionOverwrites.delete(user.id);
			await interaction.editReply({
				content: `${user} was removed from the ticket by ${interaction.user}.`,
				allowedMentions: { parse: [] }
			});
		},
		modalPrefix: 'tkreason',
		async modal(interaction, context) {
			await openTicket(interaction, interaction.fields.getTextInputValue('reason').trim(), context);
		},
		buttonPrefix: 'tk:',
		async init({ client }) {
			for (const [id, ticket] of Object.entries(open)) {
				const guild = client.guilds.cache.get(ticket.guildId);
				if (!guild) continue;
				try {
					if (await guild.channels.fetch(id)) continue;
				} catch (error) {
					if (error.code !== 10003) continue;
				}
				delete open[id];
				store.save();
			}
		},
		async button(interaction, context) {
			const action = interaction.customId.slice('tk:'.length);

			if (action === 'open') {
				const existing = Object.entries(open).find(([, t]) => t.guildId === interaction.guild.id && t.ownerId === interaction.user.id);
				if (existing) return interaction.reply(ephemeral(`You already have an open ticket: <#${existing[0]}>`));
				if (settingsFor(interaction.guild.id).askReason === false) return openTicket(interaction, '', context);
				return interaction.showModal(reasonModal);
			}

			const { ticket, staff, error } = inTicket(interaction);
			if (error) return interaction.reply(ephemeral('This ticket is already closed.'));

			if (action === 'claim') {
				if (!staff) return interaction.reply(ephemeral('Only staff can claim tickets.'));
				if (ticket.claimedBy) return interaction.reply(ephemeral(`Already claimed by <@${ticket.claimedBy}>.`));
				ticket.claimedBy = interaction.user.id;
				store.save();
				await interaction.update({ components: ticketButtons(ticket) });
				return interaction.followUp({
					content: `🙋 ${interaction.user} has claimed this ticket and will help you.`,
					allowedMentions: { parse: [] }
				});
			}

			if (action === 'close') {
				if (interaction.user.id !== ticket.ownerId && !staff)
					return interaction.reply(ephemeral('Only the person who opened the ticket or staff can close it.'));
				return interaction.reply({
					...ephemeral('Close this ticket? The channel will be deleted and a transcript saved.'),
					components: [{ type: 1, components: [{ type: 2, style: 4, custom_id: 'tk:confirmclose', label: 'Yes, close it' }] }]
				});
			}

			if (action === 'confirmclose') return closeTicket(interaction, null, context);
		},
		// If someone deletes a ticket channel by hand, forget it so its owner can open a new one.
		onChannelDelete(channel) {
			if (open[channel.id]) {
				delete open[channel.id];
				store.save();
			}
		}
	}
];
