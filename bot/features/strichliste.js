// v8.24 /strich and /strichliste: the group counts any nonsense together ("Kumiko sagt GEH"), one stroke per command.
// Everyone adds entries, Ryo has the last word and can take one off (Ryo, 24 Dec 2026).
// Off until /settings strichliste on:True; the list can still be read after switching it off.
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, MessageFlags, escapeMarkdown } from 'discord.js';
import { jsonStore } from '../data.js';
import { replyLong } from '../reply.js';
import { strichlisteOn } from './settings.js';
import { cleanDelayReason } from './site-delays.js';
import { todayKey } from './status.js';

const MAX = 200;
// Ryo's Discord ID, the same as OWNER_ID in workers/schedule-delays: the bot's own name list only knows "MaRyo" (two people)
const RYO = '255387990136848385';
// { "<guildId>": [{ name, off, strokes: [{ id, by, day: "YYYY-MM-DD" }] }] }; id = the interaction that made it, for the undo button;
// off: true = taken off by Ryo, only he brings it back
const store = jsonStore('strichliste', {});
const itemsOf = guildId => store.data[guildId] ?? [];
const listed = guildId => itemsOf(guildId).filter(x => !x.off);
const find = (items, name) => items.find(x => x.name.toLowerCase() === name.toLowerCase());

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const countIn = (item, year) => item.strokes.filter(s => s.day.startsWith(`${year}-`)).length;
const strokes = n => `${n} ${n === 1 ? 'Strich' : 'Striche'}`;
const thisYear = () => todayKey().slice(0, 4);

function autocomplete(interaction) {
	const typed = String(interaction.options.getFocused() ?? '').toLowerCase();
	return interaction.respond(
		listed(interaction.guildId)
			.filter(x => x.name.toLowerCase().includes(typed))
			.sort((a, b) => b.strokes.length - a.strokes.length)
			.slice(0, 25)
			.map(x => ({ name: x.name, value: x.name }))
	);
}

const listHandlers = {
	async zeigen(interaction) {
		const year = interaction.options.getInteger('jahr') ?? thisYear();
		const rows = listed(interaction.guildId)
			.map(x => [x.name, countIn(x, year)])
			.filter(([, n]) => n)
			.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
		await replyLong(
			interaction,
			rows.length
				? [`✏️ **Strichliste ${year}**`, ...rows.map(([name, n]) => `**${n}** · ${escapeMarkdown(name)}`)].join('\n')
				: `Für ${year} steht nichts auf der Strichliste. Den ersten Strich macht \`/strich\`.`
		);
	},
	löschen(interaction) {
		if (interaction.user.id !== RYO) return interaction.reply(ephemeral('Einen ganzen Eintrag löschen kann nur Ryo.'));
		const item = find(listed(interaction.guildId), interaction.options.getString('was').trim());
		if (!item) return interaction.reply(ephemeral('Das steht nicht auf der Liste.'));
		item.off = true;
		store.save();
		return interaction.reply(
			ephemeral(
				`🗑️ Wird nicht mehr gezählt: **${escapeMarkdown(item.name)}**\n-# Machst du selbst wieder einen Strich dafür, kommt es samt den alten Strichen zurück.`
			)
		);
	}
};

export default [
	{
		data: {
			name: 'strich',
			description: 'Einen Strich auf eurer gemeinsamen Strichliste machen',
			options: [
				{
					name: 'was',
					description: 'z. B. Kumiko sagt GEH (Neues kommt einfach dazu)',
					type: Opt.String,
					required: true,
					autocomplete: true,
					max_length: 80
				}
			]
		},
		buttonPrefix: 'strich:',
		async execute(interaction) {
			const { guildId, user, id } = interaction;
			if (!strichlisteOn(guildId))
				return interaction.reply(
					ephemeral('Die Strichliste ist aus. Jemand mit „Server verwalten“ schaltet sie mit `/settings strichliste on:True` ein.')
				);
			const name = cleanDelayReason(interaction.options.getString('was'));
			if (!name) return interaction.reply(ephemeral('Höchstens 80 Zeichen, ohne Links und ohne @everyone/@here.'));
			const items = (store.data[guildId] ??= []);
			let item = find(items, name);
			if (item?.off && user.id !== RYO) return interaction.reply(ephemeral('Das hat Ryo von der Strichliste genommen.'));
			if (!item) {
				if (listed(guildId).length >= MAX)
					return interaction.reply(ephemeral(`Mehr als ${MAX} verschiedene Sachen passen nicht auf die Liste.`));
				items.push((item = { name, strokes: [] }));
			}
			delete item.off;
			item.strokes.push({ id, by: user.id, day: todayKey() });
			store.save();
			await interaction.reply({
				content: `✏️ **${escapeMarkdown(item.name)}** · ${strokes(countIn(item, thisYear()))} in diesem Jahr`,
				components: [{ type: 1, components: [{ type: 2, style: 2, label: '↩ Rückgängig', custom_id: `strich:${id}` }] }],
				allowedMentions: { parse: [] }
			});
		},
		// Takes this one stroke back; an entry without strokes leaves the list, which is also how a typo goes away
		async button(interaction) {
			const id = interaction.customId.split(':')[1];
			const items = itemsOf(interaction.guildId);
			const item = items.find(x => x.strokes.some(s => s.id === id));
			if (!item) return interaction.reply(ephemeral('Dieser Strich ist schon weg.'));
			const stroke = item.strokes.find(s => s.id === id);
			if (stroke.by !== interaction.user.id && !interaction.memberPermissions.has(Perm.ManageGuild))
				return interaction.reply(ephemeral('Zurücknehmen kann ihn nur, wer ihn gemacht hat, oder ein Admin.'));
			item.strokes.splice(item.strokes.indexOf(stroke), 1);
			if (!item.strokes.length && !item.off) items.splice(items.indexOf(item), 1);
			store.save();
			await interaction.update({
				content: `✏️ ~~${escapeMarkdown(item.name)}~~ · Strich zurückgenommen`,
				components: [],
				allowedMentions: { parse: [] }
			});
		},
		autocomplete
	},
	{
		data: {
			name: 'strichliste',
			description: 'Eure Strichliste mit allen Zahlen',
			options: [
				{
					name: 'zeigen',
					description: 'Alle Zahlen (nur für dich)',
					type: Opt.Subcommand,
					options: [
						{ name: 'jahr', description: 'z. B. 2026 (sonst das laufende Jahr)', type: Opt.Integer, min_value: 2026, max_value: 2100 }
					]
				},
				{
					name: 'löschen',
					description: 'Einen ganzen Eintrag löschen (nur Ryo)',
					type: Opt.Subcommand,
					options: [{ name: 'was', description: 'Was', type: Opt.String, required: true, autocomplete: true, max_length: 80 }]
				}
			]
		},
		execute: interaction => listHandlers[interaction.options.getSubcommand()](interaction),
		autocomplete
	}
];
