// "Abwesend eintragen" on a message (right-click or long-press › Apps): whoever wrote it is entered as away
// for today, the whole day, the same way as /abwesend add (through the site's helper; it posts the change).
// The answer is only for the one who clicked, with "Rückgängig". When the writer's Discord name doesn't match
// a name of the group, the group's names come as buttons to pick from.
import { ApplicationCommandType, ButtonStyle, ComponentType, MessageFlags } from 'discord.js';
import { knownPeople, markAway, markBack } from './absent.js';
import { todayKey } from './status.js';

const PREFIX = 'absmsg:';
const quiet = { allowedMentions: { parse: [] } };
const label = key => new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z'));

// The group's name for a Discord member: the same name (nickname, display or user name), else one inside
// the other ("Rei" in "Reidroc", "Ryo" in "MaRyo"). null when nothing fits or it isn't clear.
export function personFor(people, names) {
	const wanted = [...new Set(names.filter(Boolean).map(n => n.toLowerCase().trim()))].filter(n => n.length >= 2);
	const exact = people.find(p => wanted.includes(p.toLowerCase()));
	if (exact) return exact;
	const close = people.filter(p => { const q = p.toLowerCase(); return q.length >= 3 && wanted.some(n => n.includes(q) || q.includes(n)); });
	return close.length === 1 ? close[0] : null;
}

const buttons = list => {
	const rows = [];
	for (let i = 0; i < list.length && rows.length < 5; i += 5) rows.push({ type: ComponentType.ActionRow, components: list.slice(i, i + 5) });
	return rows;
};
const button = (custom_id, label, style = ButtonStyle.Secondary) => ({ type: ComponentType.Button, custom_id, label, style });

async function enter(person, day) {
	await markAway(person, [day]);
	return { ...quiet, content: `🙋 **${person}** ist abwesend: heute, ${label(day)}.`, components: buttons([button(`${PREFIX}undo:${day}:${person}`, '↩ Rückgängig')]) };
}

export default [{
	data: { name: 'Abwesend eintragen', type: ApplicationCommandType.Message },
	buttonPrefix: PREFIX,
	async execute(interaction) {
		const message = interaction.targetMessage, day = todayKey();
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const people = await knownPeople();
		const person = personFor(people, [message.member?.displayName, message.author?.globalName, message.author?.username]);
		if (!person) {
			if (!people.length) return interaction.editReply({ ...quiet, content: "I couldn't load the group's names. Try again in a moment, or use /abwesend." });
			return interaction.editReply({ ...quiet, content: `Wer ist ${message.author}? Für heute, ${label(day)}, als abwesend eintragen:`,
				components: buttons(people.slice(0, 25).map(p => button(`${PREFIX}pick:${day}:${p}`, p))) });
		}
		try { await interaction.editReply(await enter(person, day)); }
		catch (e) { await interaction.editReply({ ...quiet, content: `Not saved: ${e.message}` }); }
	},
	async button(interaction) {
		const [, action, day, ...rest] = interaction.customId.split(':'), person = rest.join(':');
		await interaction.deferUpdate();
		try {
			if (action === 'pick') return await interaction.editReply(await enter(person, day));
			if (action === 'undo') {
				await markBack(person, [day]);
				return await interaction.editReply({ ...quiet, content: `↩️ ${person} ist doch da (${label(day)}).`, components: [] });
			}
		} catch (e) {
			await interaction.editReply({ ...quiet, content: `Not saved: ${e.message}`, components: [] });
		}
	}
}];
