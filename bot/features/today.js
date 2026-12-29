// /heute [public]: on-demand view of today's live anime schedule, including active delays,
// absences and skipped/paused shows. Private (ephemeral) by default so it never clutters chat.
import { ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { animeCatalog, norm } from './anime.js';
import { allAbsent, allAbsentRules, allAbsentShows, allDelaysOn, loadDelays } from './site-delays.js';
import { dailyPost, loadDailyPost, parseDailyPost } from './site-daily.js';
import { evening, liveTodaysShows } from './status.js';
import { loadStatusMetadata, metadata } from './status-sync.js';

const labelDate = key =>
	new Intl.DateTimeFormat('de-DE', {
		weekday: 'long',
		day: '2-digit',
		month: '2-digit',
		timeZone: 'UTC'
	}).format(new Date(key + 'T12:00:00Z'));

const weekdayIndex = key => (new Date(key + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday

// The site's words (awayLabel in app-moves.js): "ab"/"bis" alone read the wrong way round too easily
export const awayLabel = x => (x.maybe ? 'spontan da' : x.from ? `weg ab ${x.from}` : x.until ? `da ab ${x.until}` : 'ganztägig');
const partLabel = x => (x.maybe || x.from || x.until ? awayLabel(x) : '');

// Who is away on a day: one-off entries first, then recurring rules, then single episodes only; [{ person, text }]
export function absentEntriesFor(key) {
	const entries = [];
	const seen = new Set();
	for (const x of allAbsent().filter(e => e.day === key)) {
		const detail = [partLabel(x), x.reason].filter(Boolean).join(', ');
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
		const cond = partLabel(r);
		entries.push({ person: r.person, text: cond ? `${r.person} (${cond})` : r.person });
	}
	for (const { person } of allAbsentShows().filter(x => x.day === key)) {
		if (seen.has(person)) continue;
		seen.add(person);
		entries.push({ person, text: `${person} (teilweise)` });
	}
	return entries;
}

export function absentTextFor(key, parsedDaily) {
	const entries = absentEntriesFor(key);
	if (entries.length) return entries.map(e => e.text).join(', ');
	return parsedDaily?.absent || '';
}

// "A (Finale) / B" → each title with its German streams behind it, for the titles the site knows
export function withLinks(label, meta = metadata()) {
	return label
		.split(' / ')
		.map(title => {
			const name = norm(title.replace(/\([^)]*\)|\[[^\]]*\]/g, ''));
			const item = name && animeCatalog(meta).find(x => x.aliases.some(a => norm(a) === name));
			const links = (item?.streams ?? [])
				.filter(s => s?.name && /^https:\/\/[^\s<>]+$/.test(s.url || ''))
				.map(s => `[${s.name}](<${s.url}>)`);
			return links.length ? `${title} · ${links.join(' · ')}` : title;
		})
		.join(' / ');
}

export function formatTodayMessage({ key, shows, delays, absent, skipped, source, links = label => label }) {
	const lines = [`📺 **Heute · ${labelDate(key)}**`];
	if (shows.length) {
		lines.push('', ...shows.map(s => `**${s.time}** ${links(s.label ?? s.name)}`));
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
	return lines.join('\n');
}

export default [
	{
		data: {
			name: 'heute',
			description: 'Heutiger Live-Plan mit Streams, Verspätungen, Pausen und Abwesenheiten',
			options: [{ name: 'public', description: 'Im Channel für alle posten (Standard: nur für dich)', type: Opt.Boolean }]
		},
		async execute(interaction) {
			const isPublic = interaction.options.getBoolean('public') ?? false;
			await interaction.deferReply(isPublic ? {} : { flags: MessageFlags.Ephemeral });
			await Promise.all([loadDelays(), loadDailyPost(), loadStatusMetadata()]);
			const night = evening();
			const key = night.key;
			const post = dailyPost();
			const parsedDaily = post?.date === key ? parseDailyPost(post) : null;
			const { shows, source } = liveTodaysShows(night);
			const delays = allDelaysOn(key);
			const absent = absentTextFor(key, parsedDaily);
			const skipped = parsedDaily?.skipped ?? [];
			const day = { key, shows, delays, absent, skipped, source };
			let content = formatTodayMessage({ ...day, links: withLinks });
			if (content.length > 2000) content = formatTodayMessage(day).slice(0, 2000); // Discord's limit: the plan matters more than the links
			await interaction.editReply({ content, allowedMentions: { parse: [] } });
		}
	}
];
