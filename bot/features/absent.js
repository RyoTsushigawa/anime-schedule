// /abwesend add | remove | list: planned absences, the same ones as the calendar on the schedule site.
// Shows with at most one person left are skipped there (and in the 9:00 Discord post). Saved through
// the site's Cloudflare helper like /delay (DELAYS_URL and DELAYS_KEY); the helper posts each change
// in the channel. Everyone can use it, for anyone, like delays.
import { ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { editReplyBriefly, replyLong } from '../reply.js';
import { send } from './delay.js';
import { allAbsent, allAbsentRules, loadDelays, setFile } from './site-delays.js';
import { parseDay, todayKey } from './status.js';
import { parseTime } from './schedule.js';

const SITE = 'https://ryotsushigawa.github.io/anime-schedule/';
const MAX_DAYS = 92;
const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

// The group's names: the site's Wrapped profiles (one per plan person), plus anyone already entered.
let people = [], peopleAt = 0;
export async function knownPeople() {
	if (Date.now() - peopleAt > 3600_000) {
		peopleAt = Date.now();
		try {
			const res = await fetch(SITE + 'wrapped-profiles.json', { signal: AbortSignal.timeout(8000) });
			if (res.ok) people = Object.keys(await res.json()).filter(n => typeof n === 'string');
		} catch {}
	}
	return [...new Set([...people, ...allAbsent().flatMap(x => x.people)])].sort((a, b) => a.localeCompare(b));
}

const addDays = (key, n) => { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const label = key => new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z'));
const SHORT_DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const condition = x => x.from ? `ab ${x.from}` : x.until ? `bis ${x.until}` : 'ganztägig';

// "day" (default heute) to "until_day": the list of days, or an error message.
function readDays(interaction) {
	const today = todayKey();
	const first = parseDay(interaction.options.getString('day') ?? 'heute', today);
	const lastInput = interaction.options.getString('until_day');
	const last = lastInput ? parseDay(lastInput, today) : first;
	if (!first || !last) return "I couldn't read that date. Try `heute`, `morgen` or `24.10.`";
	if (last < first) return 'The last day is before the first one.';
	const days = [];
	for (let d = first; d <= last; d = addDays(d, 1)) if (days.push(d) > MAX_DAYS) return `At most ${MAX_DAYS} days at once.`;
	return days;
}

async function readPerson(interaction) {
	const typed = interaction.options.getString('person').trim();
	const known = await knownPeople();
	return known.find(p => p.toLowerCase() === typed.toLowerCase()) ?? (known.length ? null : typed);
}

// Sends the new absences of these days to the helper (also used by the Schichtplan, shift-plan.js).
export async function save(days, change) {
	await loadDelays(true);
	const entries = allAbsent().filter(x => days.includes(x.day)).map(x => ({ ...x, people: [...x.people] }));
	const next = change(entries).filter(x => x.people.length);
	setFile(await send({ absent: next, days }));
}

// Enters someone as away on these days (whole day, or only from / until a time); the new entry replaces
// whatever that person had on those days. Also used by "Abwesend eintragen" on a message (absent-message.js).
export async function markAway(person, days, from = null, until = null) {
	await save(days, entries => {
		for (const x of entries) x.people = x.people.filter(p => p !== person);
		for (const day of days) {
			const same = entries.find(x => x.day === day && (x.from ?? null) === (from || null) && (x.until ?? null) === (until || null));
			if (same) same.people.push(person);
			else entries.push({ day, people: [person], ...(from && { from }), ...(until && { until }) });
		}
		return entries;
	});
}
export const markBack = (person, days) => save(days, entries => entries.map(x => ({ ...x, people: x.people.filter(p => p !== person) })));

const handlers = {
	async add(interaction) {
		const days = readDays(interaction);
		if (typeof days === 'string') return interaction.reply(ephemeral(days));
		const fromInput = interaction.options.getString('from_time'), untilInput = interaction.options.getString('until_time');
		if (fromInput && untilInput) return interaction.reply(ephemeral('Either a "from" or an "until" time, not both.'));
		const from = fromInput && parseTime(fromInput), until = untilInput && parseTime(untilInput);
		if ((fromInput && !from) || (untilInput && !until)) return interaction.reply(ephemeral("I couldn't read that time. Use something like `21:00`."));
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const person = await readPerson(interaction);
		if (!person) return interaction.editReply({ content: "I don't know that name. Pick one from the list.", allowedMentions: { parse: [] } });
		try {
			await markAway(person, days, from, until);
			const when = days.length > 1 ? `${label(days[0])} – ${label(days.at(-1))}` : label(days[0]);
			await editReplyBriefly(interaction, `🙋 ${person} abwesend: ${when}${from ? ` ab ${from}` : until ? ` bis ${until}` : ''}.`);
		} catch (e) {
			await interaction.editReply({ content: `Not saved: ${e.message}`, allowedMentions: { parse: [] } });
		}
	},
	async remove(interaction) {
		const days = readDays(interaction);
		if (typeof days === 'string') return interaction.reply(ephemeral(days));
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const person = await readPerson(interaction);
		if (!person) return interaction.editReply({ content: "I don't know that name. Pick one from the list.", allowedMentions: { parse: [] } });
		await loadDelays(true);
		if (!allAbsent().some(x => days.includes(x.day) && x.people.includes(person)))
			return interaction.editReply({ content: `${person} isn't entered as away then.`, allowedMentions: { parse: [] } });
		try {
			await markBack(person, days);
			await editReplyBriefly(interaction, `↩️ ${person} ist wieder da.`);
		} catch (e) {
			await interaction.editReply({ content: `Not removed: ${e.message}`, allowedMentions: { parse: [] } });
		}
	},
	async list(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		await loadDelays(true);
		const today = todayKey();
		const lines = allAbsent().filter(x => x.day >= today).sort((a, b) => a.day.localeCompare(b.day))
			.map(x => `**${label(x.day)}:** ${x.people.join(', ')} (${condition(x)})`);
		// recurring ones from the site ("Wiederkehrend"), e.g. "Marius · Mo, Mi · bis 21:00 · bis 13.09.27"
		const rules = allAbsentRules().filter(r => !r.end || r.end >= today)
			.map(r => `**${r.person}:** ${r.weekdays.map(d => SHORT_DAYS[d]).filter(Boolean).join(', ')} · ${condition(r)}${r.end ? ` · bis ${r.end.slice(8)}.${r.end.slice(5, 7)}.${r.end.slice(2, 4)}` : ''}`);
		const text = [lines.length && `**Abwesend**\n${lines.join('\n')}`, rules.length && `**Wiederkehrend**\n${rules.join('\n')}`].filter(Boolean).join('\n\n');
		await replyLong(interaction, text || 'Nobody is entered as away.');
	}
};

const dayOptions = [
	{ name: 'day', description: 'heute, morgen or e.g. 24.10. (default: today)', type: Opt.String, max_length: 12 },
	{ name: 'until_day', description: 'Last day, for several days', type: Opt.String, max_length: 12 }
];
const personOption = { name: 'person', description: 'Who', type: Opt.String, required: true, autocomplete: true, max_length: 40 };

export default [{
	data: {
		name: 'abwesend', description: 'Planned absences on the schedule site',
		options: [
			{
				name: 'add', description: 'Someone is away', type: Opt.Subcommand, options: [personOption, ...dayOptions,
					{ name: 'from_time', description: 'Only from this time on, e.g. 21:00', type: Opt.String, max_length: 10 },
					{ name: 'until_time', description: 'Only until this time, e.g. 20:00', type: Opt.String, max_length: 10 }]
			},
			{ name: 'remove', description: 'Someone is there after all', type: Opt.Subcommand, options: [personOption, ...dayOptions] },
			{ name: 'list', description: 'Who is away when', type: Opt.Subcommand }
		]
	},
	execute: interaction => handlers[interaction.options.getSubcommand()](interaction),
	async autocomplete(interaction) {
		const typed = String(interaction.options.getFocused() ?? '').toLowerCase();
		const names = (await knownPeople()).filter(n => n.toLowerCase().includes(typed));
		return interaction.respond(names.slice(0, 25).map(n => ({ name: n, value: n })));
	}
}];
