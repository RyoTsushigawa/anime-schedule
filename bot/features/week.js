// /woche [person]: this week's plan from week-post.json (the site writes it each morning and on every plan edit),
// one block per day with the absences; with a person only that person's. Only for you; read on demand.
import { ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { replyLong } from '../reply.js';
import { knownPeople } from './absent.js';
import { loadDelays } from './site-delays.js';
import { absentEntriesFor } from './today.js';
import { loadDailyPost } from './site-daily.js';
import { liveTodaysShows, todayKey } from './status.js';

const FILE = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/week-post.json?ref=main';
const DAY = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// G2: today's lines come from where /heute and the status take them (`today`: { key, lines }), delays included
export function formatWeek(days, absentFor, person = '', today = null) {
	const lines = [person ? `📅 **Woche · ${person}**` : '📅 **Woche**'];
	for (const key of Object.keys(days).sort()) {
		const shows =
			today?.key === key
				? today.lines
				: String(days[key])
						.split('\n')
						.filter(line => /^\d{1,2}:\d\d /.test(line));
		const away = absentFor(key).filter(e => !person || e.person.toLowerCase() === person.toLowerCase());
		lines.push('', `**${DAY.format(new Date(key + 'T12:00:00Z'))}**${shows.length ? '' : ' · nichts geplant'}`, ...shows);
		if (away.length) lines.push(`-# Abwesend: ${away.map(e => e.text).join(', ')}`);
	}
	return lines.join('\n');
}

export default [
	{
		data: {
			name: 'woche',
			description: 'Der Plan dieser Woche mit Abwesenheiten (nur für dich)',
			options: [
				{ name: 'person', description: 'Nur die Abwesenheiten dieser Person', type: Opt.String, autocomplete: true, max_length: 40 }
			]
		},
		async execute(interaction) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const person = interaction.options.getString('person')?.trim() || '';
			let days;
			try {
				const res = await fetch(FILE, {
					headers: { Accept: 'application/vnd.github.raw+json', 'User-Agent': 'custom-commands-bot' },
					signal: AbortSignal.timeout(10000)
				});
				if (!res.ok) throw Error(`GitHub HTTP ${res.status}`);
				days = (await res.json())?.days;
				if (!days || typeof days !== 'object') throw Error('keine Tage');
			} catch (e) {
				return interaction.editReply(`Der Wochenplan ist gerade nicht lesbar (${e.message}).`);
			}
			await Promise.all([loadDelays(), loadDailyPost()]);
			const live = liveTodaysShows();
			const today = live.source === 'daily-post' ? { key: todayKey(), lines: live.shows.map(s => `${s.time} ${s.label ?? s.name}`) } : null;
			await replyLong(interaction, formatWeek(days, absentEntriesFor, person, today));
		},
		async autocomplete(interaction) {
			const typed = String(interaction.options.getFocused() ?? '').toLowerCase();
			const names = (await knownPeople()).filter(n => n.toLowerCase().includes(typed));
			return interaction.respond(names.slice(0, 25).map(n => ({ name: n, value: n })));
		}
	}
];
