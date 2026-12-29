// "Als Schichtplan merken" on a message (right-click or long-press › Apps): someone's work plan, which they keep
// editing in that same message. The bot reads it (shift-text.js) and enters the late days as absences on the
// schedule site ("abwesend bis 22:00"), follows live edits via messageUpdate, and also re-checks once a day
// at 08:30 (before the 9:00 post) as a safety net.
// It only ever changes absences it entered itself: what someone entered by hand for that person stays.
// Saved in shifts.json: [{ channelId, messageId, person, text, applied: { "YYYY-MM-DD": "22:00" }, checked? }].
import { ApplicationCommandType, ButtonStyle, ComponentType, MessageFlags } from 'discord.js';
import { jsonStore } from '../data.js';
import { knownPeople, save } from './absent.js';
import { rememberPerson, whoIs } from './absent.js';
import { allAbsent, loadDelays } from './site-delays.js';
import { readShifts } from './shift-text.js';
import { todayKey } from './status.js';

const PREFIX = 'shift:';
// the reason on the bot's entries: the site marks them "Schicht" (app-absence.js), and only these are the bot's
const REASON = 'Schichtplan';
const CHECK_AT = 8 * 60 + 30; // 08:30
// the plans to read again now: from 08:30 on, each once a day
export const due = (plans, minutes, today) => (minutes >= CHECK_AT ? plans.filter(p => p.checked !== today) : []);
let minutesFmtTz = null,
	minutesFmt = null;
const localMinutes = () => {
	const tz = process.env.TIMEZONE || 'Europe/Berlin';
	if (tz !== minutesFmtTz) {
		minutesFmtTz = tz;
		minutesFmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
	}
	const p = Object.fromEntries(minutesFmt.formatToParts(new Date()).map(x => [x.type, x.value]));
	return +p.hour * 60 + +p.minute;
};
const store = jsonStore('shifts', { plans: [] });
const quiet = { allowedMentions: { parse: [] } };
const labelFmt = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const label = key => labelFmt.format(new Date(key + 'T12:00:00Z'));
const button = (custom_id, text, style = ButtonStyle.Secondary) => ({ type: ComponentType.Button, custom_id, label: text, style });
const rows = list => {
	const out = [];
	for (let i = 0; i < list.length && out.length < 5; i += 5) out.push({ type: ComponentType.ActionRow, components: list.slice(i, i + 5) });
	return out;
};

// Brings the site in line with the plan's text, from today on. Returns the days now entered ({ day: until }).
export async function apply(plan, text, today = todayKey()) {
	const wanted = readShifts(text, today);
	await loadDelays(true);
	const entryOf = day => allAbsent().find(x => x.day === day && x.people.includes(plan.person));
	// a day is the bot's when the entry there is exactly the one it made; anything else is someone's own entry
	const ours = day => {
		const x = entryOf(day);
		return !!x && !!plan.applied[day] && !x.from && x.until === plan.applied[day] && x.reason === REASON;
	};
	// the website's old Schichtplan job entered late days without a reason: an entry that is that person's alone
	// and says exactly what the plan says gets the reason once, so the bot lists it and follows later edits
	const old = (day, until) => {
		const x = entryOf(day);
		return !!x && x.people.length === 1 && !x.from && !x.maybe && !x.reason && x.until === until;
	};
	const adopt = [...wanted].filter(([d, until]) => d >= today && until && !plan.applied[d] && old(d, until)).map(([d]) => d);
	if (adopt.length) {
		await save(adopt, entries => {
			for (const x of entries)
				if (x.people.length === 1 && x.people[0] === plan.person && !x.from && !x.maybe && !x.reason && x.until === wanted.get(x.day))
					x.reason = REASON;
			return entries;
		});
		for (const day of adopt) plan.applied[day] = wanted.get(day);
	}
	const days = [...new Set([...wanted.keys(), ...Object.keys(plan.applied)])]
		.filter(d => d >= today)
		.filter(d => (entryOf(d) ? ours(d) : true) && (wanted.get(d) ?? null) !== (entryOf(d)?.until ?? null))
		.sort();
	if (days.length)
		await save(days, entries => {
			for (const day of days) {
				for (const x of entries) if (x.day === day) x.people = x.people.filter(p => p !== plan.person);
				const until = wanted.get(day);
				if (!until) continue;
				const same = entries.find(x => x.day === day && !x.from && x.until === until && x.reason === REASON);
				if (same) same.people.push(plan.person);
				else entries.push({ day, people: [plan.person], until, reason: REASON });
			}
			return entries;
		});
	for (const day of days) {
		if (wanted.get(day)) plan.applied[day] = wanted.get(day);
		else delete plan.applied[day];
	}
	for (const day of Object.keys(plan.applied)) if (day < today) delete plan.applied[day];
	plan.text = text;
	return Object.fromEntries(
		Object.entries(plan.applied)
			.filter(([d]) => d >= today)
			.sort()
	);
}

// Re-reads all (or a filtered list of) tracked Schichtplan messages from Discord.
export async function syncTrackedPlans(client, plans = store.data.plans) {
	const results = [];
	for (const plan of [...plans]) {
		const message = await client.channels
			.fetch(plan.channelId)
			.then(c => c.messages.fetch({ message: plan.messageId, force: true }))
			.catch(e => (e.code === 10008 || e.code === 10003 ? 'gone' : null));
		if (message === 'gone') {
			store.data.plans = store.data.plans.filter(p => p !== plan);
			store.save();
			results.push({ person: plan.person, status: 'deleted' });
			continue;
		}
		if (!message) {
			results.push({ person: plan.person, status: 'unreachable' });
			continue;
		}
		try {
			const entered = await apply(plan, message.content);
			plan.checked = todayKey();
			store.save();
			results.push({ person: plan.person, status: 'ok', entered });
		} catch (e) {
			console.error(`Schichtplan of ${plan.person} not applied:`, e.message);
			results.push({ person: plan.person, status: 'error', error: e.message });
		}
	}
	return results;
}

export function formatTrackedPlans(guildId, hasMessageContent) {
	const plans = store.data.plans;
	if (!plans.length) {
		return {
			...quiet,
			content: 'Es werden gerade keine Schichtpläne verfolgt.\nRechtsklick auf eine Nachricht › **Apps › Als Schichtplan merken**.',
			components: []
		};
	}
	const today = todayKey();
	const lines = plans.map(p => {
		const upcoming = Object.entries(p.applied || {})
			.filter(([d]) => d >= today)
			.sort()
			.map(([d, until]) => `${label(d)} da ab ${until}`);
		const link = guildId ? `[Nachricht](https://discord.com/channels/${guildId}/${p.channelId}/${p.messageId})` : `<#${p.channelId}>`;
		const checked = p.checked ? ` · geprüft: ${p.checked === today ? 'heute' : label(p.checked)}` : '';
		return `• **${p.person}** (${link}${checked})\n  ${upcoming.length ? `Eingetragen: ${upcoming.join(', ')}` : 'Gerade keine späten Tage eingetragen.'}`;
	});
	const warning = !hasMessageContent
		? '\n\n⚠️ **Message Content Intent** ist aus — automatische Updates bei Bearbeitungen sind inaktiv.'
		: '';
	const btns = [
		...(hasMessageContent ? [button(`${PREFIX}sync`, '🔄 Jetzt neu einlesen', ButtonStyle.Primary)] : []),
		...plans.slice(0, 4).map(p => button(`${PREFIX}forget:${p.messageId}`, `🗑️ ${p.person} stoppen`))
	];
	return {
		...quiet,
		content: `📅 **Verfolgte Schichtpläne (${plans.length})**\n\n${lines.join('\n')}${warning}`,
		components: rows(btns)
	};
}

const summary = (person, entered, readable) => {
	const list = Object.entries(entered).map(([d, until]) => `${label(d)} da ab ${until}`);
	return (
		`📅 Schichtplan von **${person}** gemerkt.\n` +
		(list.length ? `Abwesend eingetragen: ${list.join(', ')}.` : 'Gerade keine späten Tage (ab 19 Uhr) zum Eintragen.') +
		(readable
			? '\nÄnderungen an der Nachricht übernimmt der Bot sofort beim Bearbeiten (und prüft zusätzlich jeden Morgen um 08:30).'
			: '\n⚠️ Der Bot kann bearbeitete Nachrichten noch nicht lesen: im Discord Developer Portal **Message Content Intent** einschalten und den Bot neu starten.')
	);
};

async function remember(interaction, channelId, messageId, text, person, context) {
	const plans = store.data.plans;
	const plan =
		plans.find(p => p.messageId === messageId) ?? (plans.push({ channelId, messageId, person, text: '', applied: {} }), plans.at(-1));
	plan.person = person;
	plan.channelId = channelId;
	try {
		const entered = await apply(plan, text);
		plan.checked = todayKey();
		store.save();
		await interaction.editReply({
			...quiet,
			content: summary(person, entered, context.hasMessageContent),
			components: rows([button(`${PREFIX}forget:${messageId}`, 'Nicht mehr verfolgen')])
		});
	} catch (e) {
		store.save();
		await interaction.editReply({ ...quiet, content: `Not saved: ${e.message}`, components: [] });
	}
}

// Debounce live message edits per messageId so rapid successive edits only call the helper once.
const editTimers = new Map();

export default [
	{
		data: { name: 'Als Schichtplan merken', type: ApplicationCommandType.Message },
		buttonPrefix: PREFIX,
		async execute(interaction, context) {
			const message = interaction.targetMessage;
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			if (!readShifts(message.content, todayKey()).size)
				return interaction.editReply({ ...quiet, content: 'In dieser Nachricht finde ich keine Woche wie „Woche 1: 16.11-21.11“.' });
			const people = await knownPeople();
			const person = whoIs(people, message.author, message.member);
			if (person) return remember(interaction, message.channelId, message.id, message.content, person, context);
			// who it is can't be told from the Discord name: pick once; the text is read again when the button comes
			return interaction.editReply({
				...quiet,
				content: `Wessen Schichtplan ist das (${message.author})?`,
				components: rows(people.slice(0, 25).map(p => button(`${PREFIX}pick:${message.channelId}:${message.id}:${p}`, p)))
			});
		},
		async button(interaction, context) {
			const [, action, ...rest] = interaction.customId.split(':');
			await interaction.deferUpdate();
			if (action === 'forget') {
				store.data.plans = store.data.plans.filter(p => p.messageId !== rest[0]);
				store.save();
				return interaction.editReply({
					...quiet,
					content: 'Der Schichtplan wird nicht mehr verfolgt. Schon Eingetragenes bleibt.',
					components: []
				});
			}
			if (action === 'sync') {
				if (!context.hasMessageContent) {
					return interaction.editReply({
						...quiet,
						content: '⚠️ Ohne **Message Content Intent** kann der Bot die Nachrichten nicht neu einlesen.',
						components: []
					});
				}
				const results = await syncTrackedPlans(interaction.client);
				const note = results.length
					? '\n\n✅ Neu eingelesen: ' +
						results
							.map(r => (r.status === 'ok' ? `${r.person} (${Object.keys(r.entered).length} Tage)` : `${r.person} (${r.status})`))
							.join(', ')
					: '';
				const view = formatTrackedPlans(interaction.guildId, context.hasMessageContent);
				return interaction.editReply({ ...view, content: (view.content + note).slice(0, 2000) });
			}
			if (action === 'pick') {
				const [channelId, messageId, ...name] = rest;
				const message = await interaction.client.channels
					.fetch(channelId)
					.then(c => c.messages.fetch(messageId))
					.catch(() => null);
				if (!message) return interaction.editReply({ ...quiet, content: 'Die Nachricht gibt es nicht mehr.', components: [] });
				rememberPerson(message.author?.id, name.join(':'));
				return remember(interaction, channelId, messageId, message.content, name.join(':'), context);
			}
		},
		// Follow edits to tracked Schichtplan messages right away instead of waiting until 08:30.
		onMessageUpdate(_oldMessage, newMessage, context) {
			if (!context.hasMessageContent || !store.data.plans.length) return;
			const plan = store.data.plans.find(p => p.messageId === newMessage.id);
			if (!plan) return;
			clearTimeout(editTimers.get(plan.messageId));
			editTimers.set(
				plan.messageId,
				setTimeout(async () => {
					editTimers.delete(plan.messageId);
					try {
						const full = newMessage.partial ? await newMessage.fetch().catch(() => null) : newMessage;
						if (!full || full.content === plan.text) return;
						await apply(plan, full.content);
						plan.checked = todayKey();
						store.save();
						console.log(`Schichtplan of ${plan.person} updated live after message edit.`);
					} catch (e) {
						console.error(`Live Schichtplan update for ${plan.person} failed:`, e.message);
					}
				}, 3000)
			);
		},
		onMessageDelete(message) {
			if (!store.data.plans.length) return;
			const before = store.data.plans.length;
			store.data.plans = store.data.plans.filter(p => p.messageId !== message.id);
			if (store.data.plans.length !== before) store.save();
		},
		onShutdown() {
			for (const t of editTimers.values()) clearTimeout(t);
			editTimers.clear();
		},
		// Safety net once a day from 08:30 (bot time zone): re-read tracked messages in case an edit happened
		// while the bot was restarting, and drop deleted ones.
		async everyMinute(context) {
			if (!context.hasMessageContent || !store.data.plans.length) return;
			const list = due(store.data.plans, localMinutes(), todayKey());
			if (list.length) await syncTrackedPlans(context.client, list);
		}
	}
];
