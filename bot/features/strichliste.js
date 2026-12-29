// v8.24 /strich and /strichliste: the group counts any nonsense together ("Kumiko sagt GEH"), one stroke per command.
// Everyone adds entries, Ryo has the last word and can take one off (Ryo, 24 Dec 2026).
// Off until /settings strichliste on:True; the list can still be read after switching it off.
// v8.27: the list lives with the votes helper, shared with the site's strichliste.html, reached through the schedule's
// helper like /delay (DELAYS_URL and DELAYS_KEY). The rules are checked there (workers/season-votes, tallyDo).
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, MessageFlags, escapeMarkdown } from 'discord.js';
import { SITE, jsonStore } from '../data.js';
import { editReplyBriefly, replyLong } from '../reply.js';
import { send } from './delay.js';
import { strichlisteOn } from './settings.js';
import { todayKey } from './status.js';

// What was counted here before v8.27: { "<guildId>": [{ name, off, strokes: [{ id, by, day }] }], sent }. Handed over
// once (sent: true) and kept as it is; the helper counts no stroke twice
const old = jsonStore('strichliste', {});

let items = []; // the list as last seen, for the suggestions while typing
let itemsAt = 0;
async function tally(op, interaction) {
	const by = interaction && {
		user: interaction.user.id,
		name: interaction.member?.displayName ?? interaction.user.username,
		admin: interaction.memberPermissions.has(Perm.ManageGuild)
	};
	const answer = await send({ tally: { ...op, by } });
	items = answer.items;
	itemsAt = Date.now();
	return answer;
}

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const reason = e => `⚠️ ${e.message.replace("the schedule's helper says: ", '')}`;
const countIn = (item, year) => item.strokes.filter(s => s.day.startsWith(`${year}-`)).length;
const strokes = n => `${n} ${n === 1 ? 'Strich' : 'Striche'}`;
const thisYear = () => todayKey().slice(0, 4);

function autocomplete(interaction) {
	// Discord waits three seconds at most: the list as last seen, and a newer one for the next letter
	if (Date.now() - itemsAt > 5 * 60_000) {
		itemsAt = Date.now();
		tally({ op: 'list' }).catch(() => {});
	}
	const typed = String(interaction.options.getFocused() ?? '').toLowerCase();
	return interaction.respond(
		items
			.filter(x => x.name.toLowerCase().includes(typed))
			.sort((a, b) => b.strokes.length - a.strokes.length)
			.slice(0, 25)
			.map(x => ({ name: x.name, value: x.name }))
	);
}

const listHandlers = {
	async zeigen(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const year = interaction.options.getInteger('jahr') ?? thisYear();
		await tally({ op: 'list' });
		const rows = items
			.map(x => [x.name, countIn(x, year)])
			.filter(([, n]) => n)
			.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
		await replyLong(
			interaction,
			[
				...(rows.length
					? [`✏️ **Strichliste ${year}**`, ...rows.map(([name, n]) => `**${n}** · ${escapeMarkdown(name)}`)]
					: [`Für ${year} steht nichts auf der Strichliste. Den ersten Strich macht \`/strich\`.`]),
				`-# Auch auf der Seite: <${SITE}strichliste.html>`
			].join('\n')
		);
	},
	async löschen(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const { name } = await tally({ op: 'remove', was: interaction.options.getString('was') }, interaction);
		await replyLong(
			interaction,
			`🗑️ Wird nicht mehr gezählt: **${escapeMarkdown(name)}**\n-# Machst du selbst wieder einen Strich dafür, kommt es samt den alten Strichen zurück.`
		);
	}
};

async function handOver() {
	const list = Object.values(old.data).filter(Array.isArray).flat();
	if (old.data.sent || !list.length) return;
	await tally({ op: 'import', list });
	old.data.sent = true;
	old.save();
}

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
			if (!strichlisteOn(interaction.guildId))
				return interaction.reply(
					ephemeral('Die Strichliste ist aus. Jemand mit „Server verwalten“ schaltet sie mit `/settings strichliste on:True` ein.')
				);
			await interaction.deferReply();
			try {
				const { name } = await tally({ op: 'add', was: interaction.options.getString('was'), id: interaction.id }, interaction);
				const n = countIn(
					items.find(x => x.name === name),
					thisYear()
				);
				await interaction.editReply({
					content: `✏️ **${escapeMarkdown(name)}** · ${strokes(n)} in diesem Jahr`,
					components: [{ type: 1, components: [{ type: 2, style: 2, label: '↩ Rückgängig', custom_id: `strich:${interaction.id}` }] }],
					allowedMentions: { parse: [] }
				});
			} catch (e) {
				await editReplyBriefly(interaction, reason(e), 10);
			}
		},
		async button(interaction) {
			await interaction.deferUpdate();
			try {
				const { name } = await tally({ op: 'undo', id: interaction.customId.split(':')[1] }, interaction);
				await interaction.editReply({
					content: `✏️ ~~${escapeMarkdown(name)}~~ · Strich zurückgenommen`,
					components: [],
					allowedMentions: { parse: [] }
				});
			} catch (e) {
				await interaction.followUp(ephemeral(reason(e)));
			}
		},
		autocomplete,
		// until it worked once: the helper may be updated a little later than the bot
		everyMinute: () => handOver().catch(e => console.warn('Strichliste not handed over yet:', e.message))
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
		async execute(interaction) {
			try {
				await listHandlers[interaction.options.getSubcommand()](interaction);
			} catch (e) {
				await replyLong(interaction, reason(e));
			}
		},
		autocomplete
	}
];
