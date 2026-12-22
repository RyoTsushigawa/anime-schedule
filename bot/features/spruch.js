// /spruch neu | liste | löschen: the group's own lines for the bot's status when nothing is on, next to
// "Arbeitszeitbetrug" (status.js shows a different one each day). Everyone can add; deleting: whoever added it, or Manage Server.
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, MessageFlags } from 'discord.js';
import { replyLong } from '../reply.js';
import { cleanDelayReason } from './site-delays.js';
import { _data as data, _store as store, idleLine, refresh, todayKey } from './status.js';

const MAX = 100;
const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const mayDelete = (interaction, x) => x.by === interaction.user.id || interaction.memberPermissions.has(Perm.ManageGuild);

const handlers = {
	neu(interaction) {
		const text = cleanDelayReason(interaction.options.getString('text'));
		if (!text)
			return interaction.reply(ephemeral('Ein Spruch darf höchstens 80 Zeichen lang sein und keine Links oder @everyone/@here enthalten.'));
		if (same(text, 'Arbeitszeitbetrug') || data.idle.some(x => same(x.text, text)))
			return interaction.reply(ephemeral('Den Spruch gibt es schon.'));
		if (data.idle.length >= MAX)
			return interaction.reply(ephemeral(`Mehr als ${MAX} Sprüche gehen nicht. Erst einen mit \`/spruch löschen\` entfernen.`));
		data.idle.push({ text, by: interaction.user.id });
		store.save();
		refresh();
		return interaction.reply(
			ephemeral(`💬 Gemerkt: *${text}*\n-# Bocchi zeigt jeden Tag einen anderen Spruch, wenn gerade nichts ansteht.`)
		);
	},
	liste(interaction) {
		return replyLong(
			interaction,
			['💬 **Status-Sprüche**', 'Arbeitszeitbetrug', ...data.idle.map(x => x.text), `-# Heute dran: ${idleLine(todayKey())}`].join('\n')
		);
	},
	löschen(interaction) {
		const x = data.idle.find(x => same(x.text, interaction.options.getString('spruch').trim()));
		if (!x) return interaction.reply(ephemeral('Diesen Spruch gibt es nicht (mehr).'));
		if (!mayDelete(interaction, x)) return interaction.reply(ephemeral('Löschen kann ihn nur, wer ihn eingetragen hat, oder ein Admin.'));
		data.idle.splice(data.idle.indexOf(x), 1);
		store.save();
		refresh();
		return interaction.reply(ephemeral(`🗑️ Gelöscht: *${x.text}*`));
	}
};

export default [
	{
		data: {
			name: 'spruch',
			description: 'Sprüche für Bocchis Status, wenn gerade nichts ansteht',
			options: [
				{
					name: 'neu',
					description: 'Einen Spruch dazutun',
					type: Opt.Subcommand,
					options: [{ name: 'text', description: 'z. B. Arbeitszeitbetrug', type: Opt.String, required: true, max_length: 80 }]
				},
				{ name: 'liste', description: 'Alle Sprüche (nur für dich)', type: Opt.Subcommand },
				{
					name: 'löschen',
					description: 'Einen eigenen Spruch löschen (Admins: jeden)',
					type: Opt.Subcommand,
					options: [{ name: 'spruch', description: 'Welcher', type: Opt.String, required: true, autocomplete: true, max_length: 100 }]
				}
			]
		},
		execute: interaction => handlers[interaction.options.getSubcommand()](interaction),
		autocomplete(interaction) {
			const typed = String(interaction.options.getFocused() ?? '').toLowerCase();
			return interaction.respond(
				data.idle
					.filter(x => mayDelete(interaction, x) && x.text.toLowerCase().includes(typed))
					.slice(0, 25)
					.map(x => ({ name: x.text, value: x.text }))
			);
		}
	}
];
