// "Als Schichtplan merken" on a message (right-click or long-press › Apps): someone's work plan, which they keep
// editing in that same message. The bot reads it (shift-text.js) and enters the late days as absences on the
// schedule site ("abwesend bis 22:00"), then reads the message again once a day (08:30, before the 9:00 post)
// and follows the edits. One small request a day: nothing more on the host.
// It only ever changes absences it entered itself: what someone entered by hand for that person stays.
// Saved in shifts.json: [{ channelId, messageId, person, text, applied: { "YYYY-MM-DD": "22:00" } }].
import { ApplicationCommandType, ButtonStyle, ComponentType, MessageFlags } from 'discord.js';
import { jsonStore } from '../data.js';
import { knownPeople, save } from './absent.js';
import { personFor } from './absent-message.js';
import { allAbsent, loadDelays } from './site-delays.js';
import { readShifts } from './shift-text.js';
import { todayKey } from './status.js';

const PREFIX = 'shift:';
const CHECK_AT = 8 * 60 + 30; // 08:30
// the plans to read again now: from 08:30 on, each once a day
export const due = (plans, minutes, today) => minutes >= CHECK_AT ? plans.filter(p => p.checked !== today) : [];
const localMinutes = () => {
	const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: process.env.TIMEZONE || 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
		.formatToParts(new Date()).map(x => [x.type, x.value]));
	return +p.hour * 60 + +p.minute;
};
const store = jsonStore('shifts', { plans: [] });
const quiet = { allowedMentions: { parse: [] } };
const label = key => new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z'));
const button = (custom_id, text) => ({ type: ComponentType.Button, custom_id, label: text, style: ButtonStyle.Secondary });
const rows = list => { const out = []; for (let i = 0; i < list.length && out.length < 5; i += 5) out.push({ type: ComponentType.ActionRow, components: list.slice(i, i + 5) }); return out; };

// Brings the site in line with the plan's text, from today on. Returns the days now entered ({ day: until }).
export async function apply(plan, text, today = todayKey()) {
	const wanted = readShifts(text, today);
	await loadDelays(true);
	const entryOf = day => allAbsent().find(x => x.day === day && x.people.includes(plan.person));
	// a day is the bot's when the entry there is exactly the one it made; anything else is someone's own entry
	const ours = day => { const x = entryOf(day); return !!x && !!plan.applied[day] && !x.from && x.until === plan.applied[day]; };
	const days = [...new Set([...wanted.keys(), ...Object.keys(plan.applied)])].filter(d => d >= today)
		.filter(d => (entryOf(d) ? ours(d) : true) && (wanted.get(d) ?? null) !== (entryOf(d)?.until ?? null))
		.sort();
	if (days.length) await save(days, entries => {
		for (const day of days) {
			for (const x of entries) if (x.day === day) x.people = x.people.filter(p => p !== plan.person);
			const until = wanted.get(day);
			if (!until) continue;
			const same = entries.find(x => x.day === day && !x.from && x.until === until);
			if (same) same.people.push(plan.person); else entries.push({ day, people: [plan.person], until });
		}
		return entries;
	});
	for (const day of days) { if (wanted.get(day)) plan.applied[day] = wanted.get(day); else delete plan.applied[day]; }
	for (const day of Object.keys(plan.applied)) if (day < today) delete plan.applied[day];
	plan.text = text;
	return Object.fromEntries(Object.entries(plan.applied).filter(([d]) => d >= today).sort());
}

const summary = (person, entered, readable) => {
	const list = Object.entries(entered).map(([d, until]) => `${label(d)} bis ${until}`);
	return `📅 Schichtplan von **${person}** gemerkt.\n` +
		(list.length ? `Abwesend eingetragen: ${list.join(', ')}.` : 'Gerade keine späten Tage (ab 19 Uhr) zum Eintragen.') +
		(readable ? '\nÄnderungen an der Nachricht liest der Bot jeden Morgen um 08:30 neu.' :
			'\n⚠️ Der Bot kann bearbeitete Nachrichten noch nicht lesen: im Discord Developer Portal **Message Content Intent** einschalten und den Bot neu starten.');
};

async function remember(interaction, channelId, messageId, text, person, context) {
	const plans = store.data.plans;
	const plan = plans.find(p => p.messageId === messageId) ?? (plans.push({ channelId, messageId, person, text: '', applied: {} }), plans.at(-1));
	plan.person = person; plan.channelId = channelId;
	try {
		const entered = await apply(plan, text);
		plan.checked = todayKey();
		store.save();
		await interaction.editReply({ ...quiet, content: summary(person, entered, context.hasMessageContent), components: rows([button(`${PREFIX}forget:${messageId}`, 'Nicht mehr verfolgen')]) });
	} catch (e) {
		store.save();
		await interaction.editReply({ ...quiet, content: `Not saved: ${e.message}`, components: [] });
	}
}

export default [{
	data: { name: 'Als Schichtplan merken', type: ApplicationCommandType.Message },
	buttonPrefix: PREFIX,
	async execute(interaction, context) {
		const message = interaction.targetMessage;
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		if (!readShifts(message.content, todayKey()).size)
			return interaction.editReply({ ...quiet, content: 'In dieser Nachricht finde ich keine Woche wie „Woche 1: 16.11-21.11“.' });
		const people = await knownPeople();
		const person = personFor(people, [message.member?.displayName, message.author?.globalName, message.author?.username]);
		if (person) return remember(interaction, message.channelId, message.id, message.content, person, context);
		// who it is can't be told from the Discord name: pick once; the text is read again when the button comes
		return interaction.editReply({ ...quiet, content: `Wessen Schichtplan ist das (${message.author})?`,
			components: rows(people.slice(0, 25).map(p => button(`${PREFIX}pick:${message.channelId}:${message.id}:${p}`, p))) });
	},
	async button(interaction, context) {
		const [, action, ...rest] = interaction.customId.split(':');
		await interaction.deferUpdate();
		if (action === 'forget') {
			store.data.plans = store.data.plans.filter(p => p.messageId !== rest[0]);
			store.save();
			return interaction.editReply({ ...quiet, content: 'Der Schichtplan wird nicht mehr verfolgt. Schon Eingetragenes bleibt.', components: [] });
		}
		if (action === 'pick') {
			const [channelId, messageId, ...name] = rest;
			const message = await interaction.client.channels.fetch(channelId).then(c => c.messages.fetch(messageId)).catch(() => null);
			if (!message) return interaction.editReply({ ...quiet, content: 'Die Nachricht gibt es nicht mehr.', components: [] });
			return remember(interaction, channelId, messageId, message.content, name.join(':'), context);
		}
	},
	// once a day from 08:30 (bot time zone): read the remembered messages again and follow edits (and drop
	// deleted ones). Was the bot off at 08:30, it catches up when it's back that day.
	async everyMinute(context) {
		if (!context.hasMessageContent) return;
		for (const plan of due(store.data.plans, localMinutes(), todayKey())) {
			const message = await context.client.channels.fetch(plan.channelId).then(c => c.messages.fetch({ message: plan.messageId, force: true }))
				.catch(e => e.code === 10008 || e.code === 10003 ? 'gone' : null);
			if (message === 'gone') { store.data.plans = store.data.plans.filter(p => p !== plan); store.save(); continue; }
			if (!message) continue; // Discord didn't answer: tried again next minute
			try { await apply(plan, message.content); plan.checked = todayKey(); store.save(); }
			catch (e) { console.error(`Schichtplan of ${plan.person} not applied:`, e.message); }
		}
	}
}];
