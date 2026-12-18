// /heute [public]: on-demand view of today's live anime schedule, including active delays,
// absences and skipped/paused shows. Private (ephemeral) by default so it never clutters chat.
import { ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { allAbsent, allAbsentRules, allDelaysOn, loadDelays } from './site-delays.js';
import { dailyPost, loadDailyPost, parseDailyPost } from './site-daily.js';
import { liveTodaysShows, todayKey } from './status.js';

const labelDate = key =>
	new Intl.DateTimeFormat('de-DE', {
		weekday: 'long',
		day: '2-digit',
		month: '2-digit',
		timeZone: 'UTC'
	}).format(new Date(key + 'T12:00:00Z'));

const weekdayIndex = key => (new Date(key + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday

// Who is away on a day: one-off entries first, then recurring rules; [{ person, text }]
export function absentEntriesFor(key) {
	const entries = [];
	const seen = new Set();
	for (const x of allAbsent().filter(e => e.day === key)) {
		const base = x.maybe ? 'spontan da' : x.from ? `ab ${x.from}` : x.until ? `bis ${x.until}` : '';
		const detail = [base, x.reason].filter(Boolean).join(', ');
		for (const p of x.people || []) {
			seen.add(p);
			entries.push({ person: p, text: detail ? `${p} (${detail})` : p });
		}
	}
	const wd = weekdayIndex(key);
	for (const r of allAbsentRules()) {
		if (!r.weekdays?.includes(wd)) continue;
		if (r.start && key < r.start) continue;
		if (r.end && key > r.end) continue;
		if (r.skip?.includes(key)) continue;
		if (seen.has(r.person)) continue;
		seen.add(r.person);
		const cond = r.maybe ? 'spontan da' : r.from ? `ab ${r.from}` : r.until ? `bis ${r.until}` : '';
		entries.push({ person: r.person, text: cond ? `${r.person} (${cond})` : r.person });
	}
	return entries;
}

export function absentTextFor(key, parsedDaily) {
	const entries = absentEntriesFor(key);
	if (entries.length) return entries.map(e => e.text).join(', ');
	return parsedDaily?.absent || '';
}

export function formatTodayMessage({ key, shows, delays, absent, skipped, source }) {
	const lines = [`📺 **Heute · ${labelDate(key)}**`];
	if (shows.length) {
		lines.push('', ...shows.map(s => `**${s.time}** ${s.name}`));
	} else {
		lines.push('', '*Heute steht nichts an.*');
	}
	// the times above already include the delays; only how much later, and why
	if (delays.length) {
		const total = delays.reduce((sum, d) => sum + (Number(d.minutes) || 0), 0);
		const why = [...new Set(delays.map(d => d.reason).filter(Boolean))].join(', ');
		lines.push('', `⏰ **Verspätung:** +${total} Min. (Zeiten oben schon angepasst)${why ? ` · ${why}` : ''}`);
	}
	if (absent) lines.push('', `🙋 **Abwesend:** ${absent}`);
	if (skipped.length) lines.push('', `⏭️ **Fällt aus:**\n${skipped.join('\n')}`);
	if (source === 'weekday') lines.push('', '-# Stand: Wochenplan-Fallback (vor dem 09:00-Post).');
	return lines.join('\n').slice(0, 2000);
}

export default [
	{
		data: {
			name: 'heute',
			description: 'Heutiger Live-Plan inkl. Verspätungen, Pausen und Abwesenheiten',
			options: [{ name: 'public', description: 'Im Channel für alle posten (Standard: nur für dich)', type: Opt.Boolean }]
		},
		async execute(interaction) {
			const isPublic = interaction.options.getBoolean('public') ?? false;
			await interaction.deferReply(isPublic ? {} : { flags: MessageFlags.Ephemeral });
			await Promise.all([loadDelays(), loadDailyPost()]);
			const key = todayKey();
			const post = dailyPost();
			const parsedDaily = post?.date === key ? parseDailyPost(post) : null;
			const { shows, source } = liveTodaysShows();
			const delays = allDelaysOn(key);
			const absent = absentTextFor(key, parsedDaily);
			const skipped = parsedDaily?.skipped ?? [];
			const content = formatTodayMessage({ key, shows, delays, absent, skipped, source });
			await interaction.editReply({ content, allowedMentions: { parse: [] } });
		}
	}
];
