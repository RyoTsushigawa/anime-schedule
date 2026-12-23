// G12 /abgleich and H1: does today's plan read the same everywhere? The site's text for today (week-post.json,
// written with the Daily Post on every plan change) is the reference; compared with it are the Daily Post as it
// stands in Discord (daily-post.json), what the bot's status and /heute use, and today's weekday command when
// /tagesbefehle keeps it in step. /abgleich shows it on demand, only for you. Every 10 minutes the watchdog
// (watchdog.js) checks the same and tells the notice channel once when a difference has lasted 30 minutes.
import { MessageFlags } from 'discord.js';
import { fetchSite } from '../data.js';
import { readCommands } from '../store.js';
import { dailyPost, loadDailyPost } from './site-daily.js';
import { loadDelays } from './site-delays.js';
import { liveTodaysShows, now, showsIn } from './status.js';
import { DIVIDER, weekCommandsOn, weekdayOf } from './week-commands.js';

const DAY = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'UTC' });
// "19:30 Name" per slot; a parallel slot is one line ("A / B"), notes like (Finale) left out
export const planLines = text => showsIn(text).map(s => `${s.time} ${s.name}`);
const ownPart = text => String(text ?? '').split(new RegExp(`^${DIVIDER}[ \\t]*$`, 'm'))[0];

const FILE = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/week-post.json?ref=main';
// The site's texts for the week ({ "YYYY-MM-DD": text }), from the published site (no GitHub request limit). fresh:
// from GitHub like daily-post.json, since right after a change the published copy is minutes behind it
export async function loadWeekDays(fresh = false) {
	const res = fresh
		? await fetch(FILE, {
				headers: { Accept: 'application/vnd.github.raw+json', 'User-Agent': 'custom-commands-bot' },
				signal: AbortSignal.timeout(10000)
			})
		: await fetchSite('week-post.json', 10000, { cache: 'no-store' });
	if (!res.ok) throw Error(`HTTP ${res.status}`);
	const days = (await res.json())?.days;
	if (!days || typeof days !== 'object') throw Error('keine Tage');
	return days;
}

// sources: [{ label, lines }] (lines null: not compared, with `note` why); the site's lines are the reference
export function comparePlans(site, sources) {
	return sources.map(s => {
		if (!s.lines) return { ...s, ok: null };
		const missing = site.filter(l => !s.lines.includes(l));
		const extra = s.lines.filter(l => !site.includes(l));
		return { ...s, ok: !missing.length && !extra.length, missing, extra };
	});
}

// What to compare for `key` (today): null when the site has no text for it
export function todaysSources(key, days, post, live, commands, synced) {
	if (typeof days?.[key] !== 'string') return null;
	const command = commands.find(c => c.name === weekdayOf(key));
	return {
		site: planLines(days[key]),
		sources: [
			post?.date === key
				? { label: 'Daily Post in Discord', lines: planLines(post.text) }
				: { label: 'Daily Post in Discord', lines: null, note: 'für heute noch nicht gepostet (kommt um 09:00)' },
			live.source === 'none'
				? { label: 'Bot-Status und /heute', lines: null, note: 'noch nicht bereit' }
				: {
						label: 'Bot-Status und /heute',
						lines: live.shows.map(s => `${s.time} ${s.name}`),
						note: live.source === 'weekday' ? 'aus dem Tagesbefehl' : ''
					},
			!command
				? { label: `/${weekdayOf(key)}`, lines: null, note: 'gibt es nicht' }
				: synced
					? { label: `/${weekdayOf(key)}`, lines: planLines(ownPart(command.text)) }
					: { label: `/${weekdayOf(key)}`, lines: null, note: 'von Hand gepflegt (/tagesbefehle aus), nicht verglichen' }
		]
	};
}

export function formatCheck(key, site, results) {
	const lines = [
		`🔎 **Abgleich · ${DAY.format(new Date(key + 'T12:00:00Z'))}**`,
		`Seite: ${site.length ? site.join(' · ') : 'nichts geplant'}`,
		''
	];
	for (const r of results) {
		if (r.ok === null) lines.push(`➖ ${r.label}: ${r.note}`);
		else if (r.ok) lines.push(`✅ ${r.label}${r.note ? ` (${r.note})` : ''}`);
		else
			lines.push(
				`⚠️ ${r.label}${r.note ? ` (${r.note})` : ''}: ` +
					[r.missing.length && `fehlt ${r.missing.join(', ')}`, r.extra.length && `anders: ${r.extra.join(', ')}`]
						.filter(Boolean)
						.join(' · ')
			);
	}
	if (results.some(r => r.ok === false))
		lines.push(
			'',
			'-# Nach einer Änderung brauchen Seite und Post ein paar Minuten. Bleibt es so, in Mehr › Wartung „Daily Post“ ansehen.'
		);
	return lines.join('\n').slice(0, 2000);
}

// Today's check: { key, site, results } or { error }
export async function checkToday({ force = false } = {}) {
	let days;
	try {
		days = await loadWeekDays(force);
	} catch (e) {
		return { error: `Der Plan der Seite ist gerade nicht lesbar (${e.message}).` };
	}
	if (force) await Promise.all([loadDailyPost(true), loadDelays(true)]);
	const key = now().key;
	const today = todaysSources(key, days, dailyPost(), liveTodaysShows(), readCommands(), weekCommandsOn());
	if (!today) return { error: 'Die Seite hat für heute noch keinen Text.' };
	return { key, site: today.site, results: comparePlans(today.site, today.sources) };
}

// H1: one notice per difference that has lasted `after` ms; state { sig, since, warned }, changed in place
export function differenceNotice(state, check, at = Date.now(), after = 30 * 60000) {
	const wrong = check?.results?.filter(r => r.ok === false) || [];
	if (!wrong.length) {
		state.sig = state.since = state.warned = null;
		return null;
	}
	const sig = check.key + '|' + wrong.map(r => r.label + ':' + r.missing.concat(r.extra).join(',')).join('|');
	if (state.sig !== sig) Object.assign(state, { sig, since: at, warned: null });
	if (state.warned === sig || at - state.since < after) return null;
	state.warned = sig;
	return `⚠️ **Plan-Abgleich**\nSeit über 30 Minuten zeigt nicht alles denselben Plan für heute.\n${formatCheck(check.key, check.site, check.results)}`;
}

export default [
	{
		data: { name: 'abgleich', description: 'Prüft, ob Seite, Daily Post, Status und Tagesbefehl heute gleich sind (nur für dich)' },
		async execute(interaction) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const check = await checkToday({ force: true });
			await interaction.editReply({
				content: check.error || formatCheck(check.key, check.site, check.results),
				allowedMentions: { parse: [] }
			});
		}
	}
];
