// /rolebuttons: panels with buttons members click to get or remove roles.
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, ChannelType, MessageFlags } from 'discord.js';
import { jsonStore } from '../data.js';
import { replyBriefly, replyLong } from '../reply.js';
import { selfRoleProblem, roleChangeError } from '../roles.js';

// { "<messageId>": { guildId, channelId, title, text, color, onlyOne, buttons: [{ roleId, label, emoji, style }] } }
const store = jsonStore('rolebuttons', {});
const panels = store.data;

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
// The four button colours Discord allows.
const STYLES = { grey: 2, blue: 1, green: 3, red: 4 };

const panelProblem = panel =>
	(panelDescription(panel)?.length ?? 0) > 4096
		? 'The panel text and role list exceed 4096 characters. Shorten the text or turn show_roles off.'
		: null;

// The embed lists the panel's roles as mentions, which Discord shows in each role's colour.
function panelDescription(panel) {
	const parts = [panel.text];
	if (panel.showRoles && panel.buttons.length) parts.push(panel.buttons.map(b => `${b.emoji ?? '•'} <@&${b.roleId}>`).join('\n'));
	if (!panel.buttons.length) parts.push('*No buttons yet. Add some with `/rolebuttons add`.*');
	return parts.filter(Boolean).join('\n\n') || undefined;
}

// Roles that would be dangerous to hand out to anyone who clicks a button.
const DANGEROUS = [
	Perm.Administrator,
	Perm.ManageGuild,
	Perm.ManageRoles,
	Perm.ManageChannels,
	Perm.BanMembers,
	Perm.KickMembers,
	Perm.ModerateMembers,
	Perm.ManageMessages,
	Perm.ManageWebhooks,
	Perm.MentionEveryone
];

function panelMessage(panel) {
	const rows = [];
	panel.buttons.forEach((b, i) => {
		if (i % 5 === 0) rows.push({ type: 1, components: [] });
		rows.at(-1).components.push({
			type: 2,
			style: b.style ?? 2,
			custom_id: `rb:${b.roleId}`,
			label: b.label || undefined,
			emoji: b.emoji ? parseEmojiComponent(b.emoji) : undefined
		});
	});
	return {
		embeds: [
			{
				title: panel.title || undefined,
				description: panelDescription(panel),
				color: parseInt(panel.color || 'dbad11', 16),
				footer: panel.onlyOne ? { text: 'You can only pick one of these roles.' } : undefined
			}
		],
		components: rows
	};
}

// "✅" → { name: "✅" }, "<:pepe:123>" → { name: "pepe", id: "123" }
export function parseEmojiComponent(emoji) {
	const custom = emoji.match(/^<(a?):(\w+):(\d+)>$/);
	return custom ? { animated: !!custom[1], name: custom[2], id: custom[3] } : { name: emoji };
}

async function refresh(guild, messageId) {
	const panel = panels[messageId];
	const channel = await guild.channels.fetch(panel.channelId);
	if (!channel) throw Object.assign(new Error('Panel channel was deleted'), { code: 10003 });
	const message = await channel.messages.fetch(messageId);
	await message.edit(panelMessage(panel));
}

// Checks whether a role may go on a button; returns an error message or null.
function roleProblem(interaction, role) {
	const me = interaction.guild.members.me;
	if (role.id === interaction.guild.id) return "@everyone can't be put on a button.";
	if (role.managed) return `${role} belongs to a bot or integration and can't be given out by hand.`;
	if (DANGEROUS.some(p => role.permissions.has(p)))
		return `${role} has moderator permissions. Putting it on a button would let anyone take it.`;
	if (interaction.user.id !== interaction.guild.ownerId && role.position >= interaction.member.roles.highest.position)
		return `${role} is at or above your own highest role.`;
	if (role.position >= me.roles.highest.position)
		return `${role} is above the bot's role. Move the bot's role above it in Server Settings → Roles.`;
	return null;
}

const panelOption = { name: 'panel', description: 'Panel', type: Opt.String, required: true, autocomplete: true };

function findPanel(interaction) {
	const id = interaction.options.getString('panel');
	const panel = panels[id];
	return panel?.guildId === interaction.guild.id ? [id, panel] : [];
}

const textModal = (customId, title, panel) => ({
	custom_id: customId,
	title,
	components: [
		{
			type: 1,
			components: [
				{
					type: 4,
					custom_id: 'title',
					label: 'Title',
					style: 1,
					max_length: 256,
					required: false,
					placeholder: 'Pick your roles',
					...(panel?.title ? { value: panel.title } : {})
				}
			]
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
					placeholder: 'Click a button to get or remove a role.',
					...(panel?.text ? { value: panel.text } : {})
				}
			]
		},
		{
			type: 1,
			components: [
				{
					type: 4,
					custom_id: 'color',
					label: 'Colour (hex)',
					style: 1,
					max_length: 7,
					required: false,
					placeholder: '#dbad11',
					...(panel?.color ? { value: '#' + panel.color } : {})
				}
			]
		}
	]
});

function readTextModal(interaction) {
	const title = interaction.fields.getTextInputValue('title').trim();
	const text = interaction.fields.getTextInputValue('text').trim();
	const color = interaction.fields.getTextInputValue('color').trim();
	if (color && !/^#?[0-9a-f]{6}$/i.test(color)) return { error: `"${color}" isn't a colour. Use a hex code like #dbad11.` };
	return { title, text, color: color ? color.replace('#', '').toLowerCase() : undefined };
}

export default [
	{
		data: {
			name: 'rolebuttons',
			description: 'Role buttons',
			default_member_permissions: String(Perm.ManageRoles),
			options: [
				{
					name: 'create',
					description: 'New panel',
					type: Opt.Subcommand,
					options: [
						{
							name: 'channel',
							description: 'Channel',
							type: Opt.Channel,
							required: true,
							channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement]
						},
						{ name: 'only_one', description: 'One role only', type: Opt.Boolean },
						{ name: 'show_roles', description: 'List roles', type: Opt.Boolean }
					]
				},
				{
					name: 'add',
					description: 'Add button',
					type: Opt.Subcommand,
					options: [
						panelOption,
						{ name: 'role', description: 'Role', type: Opt.Role, required: true },
						{ name: 'label', description: 'Label', type: Opt.String, max_length: 80 },
						{ name: 'emoji', description: 'Emoji', type: Opt.String },
						{ name: 'colour', description: 'Colour', type: Opt.String, choices: Object.keys(STYLES).map(c => ({ name: c, value: c })) }
					]
				},
				{
					name: 'remove',
					description: 'Remove button',
					type: Opt.Subcommand,
					options: [panelOption, { name: 'role', description: 'Role', type: Opt.Role, required: true }]
				},
				{
					name: 'edit',
					description: 'Edit panel',
					type: Opt.Subcommand,
					options: [
						panelOption,
						{ name: 'only_one', description: 'One role only', type: Opt.Boolean },
						{ name: 'show_roles', description: 'List roles', type: Opt.Boolean }
					]
				},
				{ name: 'delete', description: 'Delete panel', type: Opt.Subcommand, options: [panelOption] }
			]
		},

		async execute(interaction, { checkEmojis }) {
			const sub = interaction.options.getSubcommand();

			if (sub === 'create') {
				const channel = interaction.options.getChannel('channel');
				const onlyOne = interaction.options.getBoolean('only_one') ? '1' : '0';
				const showRoles = interaction.options.getBoolean('show_roles') ? '1' : '0';
				return interaction.showModal(textModal(`rbnew:${channel.id}:${onlyOne}:${showRoles}`, 'New role button panel'));
			}

			const [id, panel] = findPanel(interaction);
			if (!panel) return interaction.reply(ephemeral("I couldn't find that panel. Pick one from the list."));

			if (sub === 'edit') {
				const onlyOne = interaction.options.getBoolean('only_one');
				const showRoles = interaction.options.getBoolean('show_roles');
				if (onlyOne === null && showRoles === null)
					return interaction.showModal(textModal(`rbedit:${id}`, 'Edit role button panel', panel));
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				const updated = { ...panel };
				if (onlyOne !== null) updated.onlyOne = onlyOne;
				if (showRoles !== null) updated.showRoles = showRoles;
				const problem = panelProblem(updated);
				if (problem) return replyLong(interaction, problem);
				Object.assign(panel, updated);
				store.save();
				await refresh(interaction.guild, id);
				return replyBriefly(interaction, 'Panel updated.');
			}

			if (sub === 'delete') {
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				const channel = await interaction.guild.channels.fetch(panel.channelId).catch(() => null);
				await channel?.messages.delete(id).catch(() => {});
				delete panels[id];
				store.save();
				return replyBriefly(interaction, 'Panel deleted.');
			}

			const role = interaction.options.getRole('role');

			if (sub === 'remove') {
				const before = panel.buttons.length;
				panel.buttons = panel.buttons.filter(b => b.roleId !== role.id);
				if (panel.buttons.length === before) return interaction.reply(ephemeral(`That panel has no button for ${role}.`));
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				store.save();
				await refresh(interaction.guild, id);
				return replyBriefly(interaction, `Removed the button for ${role}.`);
			}

			// add
			const problem = roleProblem(interaction, role);
			if (problem) return interaction.reply(ephemeral(problem));
			if (panel.buttons.length >= 25 && !panel.buttons.some(b => b.roleId === role.id))
				return interaction.reply(ephemeral('A panel can have at most 25 buttons. Create another panel for more.'));

			let emoji;
			const emojiInput = interaction.options.getString('emoji');
			if (emojiInput) {
				const result = checkEmojis(emojiInput, interaction.guild);
				if (result.error || result.emojis.length !== 1)
					return interaction.reply(ephemeral(result.error || 'Please give exactly one emoji.'));
				emoji = result.emojis[0];
			}

			const button = {
				roleId: role.id,
				label: interaction.options.getString('label') ?? (emoji ? undefined : role.name.slice(0, 80)),
				emoji,
				style: STYLES[interaction.options.getString('colour') ?? 'grey']
			};
			if (!button.label && !button.emoji) button.label = role.name.slice(0, 80);

			const existing = panel.buttons.findIndex(b => b.roleId === role.id);
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const buttons = [...panel.buttons];
			if (existing >= 0) buttons[existing] = button;
			else buttons.push(button);
			const panelError = panelProblem({ ...panel, buttons });
			if (panelError) return replyLong(interaction, panelError);
			panel.buttons = buttons;
			store.save();
			await refresh(interaction.guild, id);
			await replyBriefly(interaction, `${existing >= 0 ? 'Updated' : 'Added'} the button for ${role}.`);
		},

		async autocomplete(interaction) {
			const typed = interaction.options.getFocused().toLowerCase();
			const choices = Object.entries(panels)
				.filter(([, p]) => p.guildId === interaction.guild.id)
				.map(([id, p]) => {
					const channel = interaction.guild.channels.cache.get(p.channelId);
					return {
						name: `#${channel?.name ?? 'deleted-channel'} · ${p.title || 'Untitled'} (${p.buttons.length} buttons)`.slice(0, 100),
						value: id
					};
				})
				.filter(c => c.name.toLowerCase().includes(typed));
			await interaction.respond(choices.slice(0, 25));
		},

		modalPrefix: 'rb',
		async modal(interaction) {
			const content = readTextModal(interaction);
			if (content.error) return interaction.reply(ephemeral(content.error));
			const { title, text, color } = content;
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });

			if (interaction.customId.startsWith('rbedit:')) {
				const id = interaction.customId.slice('rbedit:'.length);
				if (!panels[id]) return replyLong(interaction, 'That panel no longer exists.');
				const updated = { ...panels[id], title, text, color };
				const problem = panelProblem(updated);
				if (problem) return replyLong(interaction, problem);
				Object.assign(panels[id], updated);
				store.save();
				await refresh(interaction.guild, id);
				return replyBriefly(interaction, 'Panel updated.');
			}

			const [, channelId, onlyOne, showRoles] = interaction.customId.split(':');
			const panel = {
				guildId: interaction.guild.id,
				channelId,
				title: title || 'Pick your roles',
				text,
				color,
				onlyOne: onlyOne === '1',
				showRoles: showRoles === '1',
				buttons: []
			};
			const channel = await interaction.guild.channels.fetch(channelId);
			const message = await channel.send(panelMessage(panel));
			panels[message.id] = panel;
			store.save();
			await replyBriefly(interaction, `Panel posted in ${channel}. Now add buttons with \`/rolebuttons add\`.`);
		},

		buttonPrefix: 'rb:',
		async button(interaction) {
			const roleId = interaction.customId.slice('rb:'.length);
			const panel = panels[interaction.message.id];
			if (!panel?.buttons.some(b => b.roleId === roleId)) return interaction.reply(ephemeral('This button is no longer active.'));

			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const member = await interaction.guild.members.fetch(interaction.user.id);
			const hasRole = member.roles.cache.has(roleId);
			try {
				if (hasRole) {
					await member.roles.remove(roleId);
					return replyBriefly(interaction, `Removed <@&${roleId}>.`);
				}
				const role = await interaction.guild.roles.fetch(roleId, { force: true });
				const problem = selfRoleProblem(interaction.guild, role);
				if (problem) return replyLong(interaction, problem);
				// With "only one", picking a role swaps out the panel's other roles.
				const others = panel.onlyOne ? panel.buttons.map(b => b.roleId).filter(id => id !== roleId && member.roles.cache.has(id)) : [];
				if (others.length) await member.roles.remove(others);
				await member.roles.add(roleId);
				await replyBriefly(
					interaction,
					`Added <@&${roleId}>.` + (others.length ? ` Removed ${others.map(id => `<@&${id}>`).join(', ')}.` : '')
				);
			} catch (error) {
				await replyLong(interaction, roleChangeError(error)).catch(() => {});
			}
		},

		// Redraw every panel on startup, so changes to how panels look apply to existing ones too.
		// Panels whose message or channel was deleted while the bot was offline are forgotten.
		async init({ client }) {
			for (const [id, panel] of Object.entries(panels)) {
				const guild = client.guilds.cache.get(panel.guildId);
				if (guild)
					await refresh(guild, id).catch(e => {
						if (e.code === 10003 || e.code === 10008) {
							delete panels[id];
							store.save();
						} // Unknown Channel / Unknown Message
						else console.error(`Couldn't refresh role button panel ${id}:`, e.message);
					});
			}
		},

		// Forget panels whose message was deleted by hand.
		onMessageDelete(message) {
			if (panels[message.id]) {
				delete panels[message.id];
				store.save();
			}
		},
		onChannelDelete(channel) {
			let changed = false;
			for (const [id, panel] of Object.entries(panels)) {
				if (panel.channelId === channel.id) {
					delete panels[id];
					changed = true;
				}
			}
			if (changed) store.save();
		}
	}
];
