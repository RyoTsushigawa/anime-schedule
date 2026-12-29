// /wheel spin | edit | list | editors
// Picks something at random from a list. Every server has one group wheel
// (admins and chosen editors can edit it) and every member has a personal wheel.
import {
	ApplicationCommandOptionType as Opt,
	PermissionFlagsBits as Perm,
	ButtonStyle,
	ComponentType,
	MessageFlags,
	escapeMarkdown
} from 'discord.js';
import { randomInt } from 'node:crypto';
import { jsonStore } from '../data.js';
import { replyBriefly, replyLong } from '../reply.js';

const MAX_ENTRIES = 60;
const MAX_ENTRY_LENGTH = 60;
const PREFIX = 'wheel:';

// { "<guildId>": { group: { entries, editorUsers, editorRoles }, personal: { "<userId>": [entries] } } }
const store = jsonStore('wheels', {});
const data = store.data;

function guildData(guildId) {
	const g = (data[guildId] ??= {});
	g.group ??= { entries: [], editorUsers: [], editorRoles: [] };
	g.personal ??= {};
	return g;
}

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const isPersonal = interaction => interaction.options.getString('wheel') === 'mine';
const getEntries = (guildId, userId, personal) => {
	const g = guildData(guildId);
	return personal ? (g.personal[userId] ?? []) : g.group.entries;
};
const setEntries = (guildId, userId, personal, entries) => {
	const g = guildData(guildId);
	if (personal) g.personal[userId] = entries;
	else g.group.entries = entries;
	store.save();
};
const wheelName = (interaction, personal) => (personal ? `${interaction.member.displayName}'s wheel` : 'Group wheel');

// Your own wheel is yours. The group wheel: admins, listed editors and editor roles.
function canEdit(interaction, personal, ownerId = interaction.user.id) {
	if (personal) return interaction.user.id === ownerId;
	const { editorUsers, editorRoles } = guildData(interaction.guildId).group;
	return (
		interaction.memberPermissions.has(Perm.ManageGuild) ||
		editorUsers.includes(interaction.user.id) ||
		editorRoles.some(id => interaction.member.roles.cache.has(id))
	);
}

function describeEditors(interaction) {
	const { editorUsers, editorRoles } = guildData(interaction.guildId).group;
	const list = [...editorRoles.map(id => `<@&${id}>`), ...editorUsers.map(id => `<@${id}>`)];
	return `**Editors of the group wheel:** admins${list.length ? ', ' + list.join(', ') : ' only'}`;
}

export function spinButtons({ personal, ownerId, winnerIndex, canDrop }) {
	const scope = personal ? `mine:${ownerId}` : 'group:0';
	const list = [
		{ type: ComponentType.Button, custom_id: `${PREFIX}spin:${scope}`, label: '🔄 Nochmal drehen', style: ButtonStyle.Primary }
	];
	if (canDrop) {
		list.push({
			type: ComponentType.Button,
			custom_id: `${PREFIX}drop:${scope}:${winnerIndex}`,
			label: '🗑️ Gewinner entfernen',
			style: ButtonStyle.Secondary
		});
	}
	return [{ type: ComponentType.ActionRow, components: list }];
}

function buildSpinReply(interaction, { personal, ownerId, remove }) {
	const entries = [...getEntries(interaction.guildId, ownerId, personal)];
	if (entries.length < 2) {
		return { error: `The wheel needs at least two entries. Add some with \`/wheel edit${personal ? ' wheel:Mine' : ''}\`.` };
	}
	if (remove && !canEdit(interaction, personal, ownerId)) {
		return { error: 'Only editors of the group wheel can remove the winner.' };
	}

	const winner = randomInt(entries.length);
	const picked = entries[winner];
	if (remove) {
		const current = [...entries];
		current.splice(winner, 1);
		setEntries(interaction.guildId, ownerId, personal, current);
	}

	return {
		payload: {
			content:
				`🎡 **${escapeMarkdown(wheelName(interaction, personal))}**\n# 🎉 ${escapeMarkdown(picked)}` +
				(remove ? '\n-# Removed from the wheel.' : ''),
			components: spinButtons({ personal, ownerId, winnerIndex: winner, canDrop: !remove }),
			allowedMentions: { parse: [] }
		}
	};
}

async function spin(interaction) {
	const personal = isPersonal(interaction);
	const remove = interaction.options.getBoolean('remove') ?? false;
	const res = buildSpinReply(interaction, { personal, ownerId: interaction.user.id, remove });
	if (res.error) return interaction.reply(ephemeral(res.error));
	await interaction.reply(res.payload);
}

async function edit(interaction) {
	const personal = isPersonal(interaction);
	if (!canEdit(interaction, personal))
		return interaction.reply(ephemeral('You are not an editor of the group wheel. An admin can add you with `/wheel editors`.'));
	const text = getEntries(interaction.guildId, interaction.user.id, personal).join('\n');
	await interaction.showModal({
		custom_id: `wheel:${personal ? 'mine' : 'group'}`,
		title: personal ? 'My wheel' : 'Group wheel',
		components: [
			{
				type: 1,
				components: [
					{
						type: 4,
						custom_id: 'entries',
						label: 'Entries, one per line',
						style: 2,
						max_length: 4000,
						required: false,
						placeholder: 'Frieren\nDandadan\nSolo Leveling',
						...(text ? { value: text.slice(0, 4000) } : {})
					}
				]
			}
		]
	});
}

async function list(interaction) {
	const personal = isPersonal(interaction);
	const entries = getEntries(interaction.guildId, interaction.user.id, personal);
	const body = entries.length
		? entries.map((e, i) => `${i + 1}. ${escapeMarkdown(e)}`).join('\n')
		: '*Empty. Add entries with `/wheel edit`.*';
	await replyLong(
		interaction,
		`🎡 **${wheelName(interaction, personal)}** (${entries.length})\n${body}` + (personal ? '' : '\n\n' + describeEditors(interaction))
	);
}

async function editors(interaction) {
	const add = interaction.options.getMentionable('add');
	const remove = interaction.options.getMentionable('remove');
	if (!add && !remove) return replyLong(interaction, describeEditors(interaction));
	if (!interaction.memberPermissions.has(Perm.ManageGuild))
		return interaction.reply(ephemeral('Only admins (Manage Server) can change the editors.'));

	const group = guildData(interaction.guildId).group;
	const listFor = name => (interaction.options.getRole(name) ? group.editorRoles : group.editorUsers);
	if (add && !listFor('add').includes(add.id)) listFor('add').push(add.id);
	if (remove) {
		const l = listFor('remove');
		const i = l.indexOf(remove.id);
		if (i >= 0) l.splice(i, 1);
	}
	store.save();
	await replyBriefly(interaction, describeEditors(interaction));
}

const wheelOption = {
	name: 'wheel',
	description: 'Default: Group',
	type: Opt.String,
	choices: [
		{ name: 'Group', value: 'group' },
		{ name: 'Mine', value: 'mine' }
	]
};
const handlers = { spin, edit, list, editors };

export default [
	{
		data: {
			name: 'wheel',
			description: 'Spin the wheel',
			options: [
				{
					name: 'spin',
					description: 'Spin',
					type: Opt.Subcommand,
					options: [wheelOption, { name: 'remove', description: 'Remove the winner afterwards', type: Opt.Boolean }]
				},
				{ name: 'edit', description: 'Edit entries', type: Opt.Subcommand, options: [wheelOption] },
				{ name: 'list', description: 'Show entries', type: Opt.Subcommand, options: [wheelOption] },
				{
					name: 'editors',
					description: 'Who may edit the group wheel',
					type: Opt.Subcommand,
					options: [
						{ name: 'add', description: 'Person or role', type: Opt.Mentionable },
						{ name: 'remove', description: 'Person or role', type: Opt.Mentionable }
					]
				}
			]
		},
		buttonPrefix: PREFIX,
		execute: interaction => handlers[interaction.options.getSubcommand()](interaction),

		async button(interaction) {
			const [, action, kind, ownerId, indexStr] = interaction.customId.split(':');
			const personal = kind === 'mine';
			if (personal && interaction.user.id !== ownerId) {
				return interaction.reply(ephemeral('Nur die Person, der dieses Rad gehört, kann diese Buttons nutzen.'));
			}
			if (action === 'spin') {
				const res = buildSpinReply(interaction, { personal, ownerId, remove: false });
				if (res.error) return interaction.reply(ephemeral(res.error));
				return interaction.reply(res.payload);
			}
			if (action === 'drop') {
				if (!canEdit(interaction, personal, ownerId)) {
					return interaction.reply(ephemeral('Nur Admins oder Editoren des Gruppenrads dürfen den Gewinner entfernen.'));
				}
				const entries = [...getEntries(interaction.guildId, ownerId, personal)];
				const idx = Number(indexStr);
				// Match by winner text shown in the message first (safer if wheel was edited in between), else fallback to index.
				const headingMatch = interaction.message?.content?.match(/# 🎉 (.+?)(?:\n|$)/);
				const shown = headingMatch ? headingMatch[1].trim() : '';
				const byText = shown ? entries.findIndex(e => escapeMarkdown(e) === shown) : -1;
				const target = byText >= 0 ? byText : Number.isInteger(idx) && idx >= 0 && idx < entries.length ? idx : -1;
				if (target < 0) {
					return interaction.reply(ephemeral('Dieser Eintrag ist nicht mehr auf dem Rad.'));
				}
				const [removed] = entries.splice(target, 1);
				setEntries(interaction.guildId, ownerId, personal, entries);
				await interaction.update({
					content: `${interaction.message.content}\n-# 🗑️ „${escapeMarkdown(removed)}“ wurde vom Rad entfernt (${entries.length} übrig).`,
					components: spinButtons({ personal, ownerId, winnerIndex: 0, canDrop: false }),
					allowedMentions: { parse: [] }
				});
			}
		},

		modalPrefix: 'wheel:',
		async modal(interaction) {
			const personal = interaction.customId === 'wheel:mine';
			if (!canEdit(interaction, personal)) return interaction.reply(ephemeral('You are not an editor of the group wheel.'));
			const lines = interaction.fields
				.getTextInputValue('entries')
				.split('\n')
				.map(l => l.trim())
				.filter(Boolean);
			const entries = lines.slice(0, MAX_ENTRIES).map(l => (l.length > MAX_ENTRY_LENGTH ? l.slice(0, MAX_ENTRY_LENGTH - 1) + '…' : l));
			setEntries(interaction.guildId, interaction.user.id, personal, entries);
			if (lines.length > MAX_ENTRIES)
				return interaction.reply(
					ephemeral(
						`Saved the first ${MAX_ENTRIES} entries. A wheel can't hold more than that; ${lines.length - MAX_ENTRIES} were left out.`
					)
				);
			await replyBriefly(
				interaction,
				`Saved ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} on ${personal ? 'your wheel' : 'the group wheel'}.`
			);
		}
	}
];

export { data as _data }; // for tests
