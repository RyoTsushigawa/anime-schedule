// G9 /planänderungen: the latest saves of moves.json (the site's moves, delays and absences), what each changed and
// who (since #607 the commit message ends with " (Person)"), only for you. One GitHub API call for the list (the
// shared 60 an hour without a login); the versions themselves come from raw.githubusercontent.com, which has no
// such limit, and never change, so they are kept.
import { ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { replyLong } from '../reply.js';

const REPO = 'RyoTsushigawa/anime-schedule';
const COMMITS = `https://api.github.com/repos/${REPO}/commits?path=moves.json&per_page=`;
const SHORT_DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const versions = new Map();

const dayLabel = iso => {
	const d = new Date(iso + 'T12:00:00Z');
	return `${SHORT_DAYS[(d.getUTCDay() + 6) % 7]} ${iso.slice(8)}.${iso.slice(5, 7)}.`;
};
const kind = x => (x.maybe ? 'spontan da' : x.from ? `weg ab ${x.from}` : x.until ? `da ab ${x.until}` : 'ganztägig');

// every entry of one moves.json version: id -> [type, entry]
function entries(file) {
	const out = new Map();
	for (const m of file?.moves || []) out.set(`m${m.show}|${m.week || ''}|${m.day || ''}`, ['move', m]);
	for (const d of file?.delays || []) out.set('d' + d.id, ['delay', d]);
	for (const a of file?.absent || []) out.set('a' + JSON.stringify(a), ['absent', a]);
	for (const r of file?.absentRules || []) out.set('r' + r.id, ['rule', r]);
	for (const s of file?.absentShows || []) out.set(`s${s.day}|${s.person}|${s.show}`, ['show', s]);
	return out;
}
function line([type, x], removed) {
	const title = x.title || x.show;
	if (type === 'move' && x.show === '@pauses') return `${dayLabel(x.day)}: Zeiten beibehalten${removed ? ' aus' : ''}`;
	if (type === 'move') {
		const scope = x.week ? `Woche ab ${dayLabel(x.week)}` : 'dauerhaft';
		if (removed) return `${title} wieder nach Guckplan (${scope})`;
		if (x.skip) return `${title} übersprungen (${scope})`;
		return `${title} auf ${[x.tag, x.time].filter(Boolean).join(' ')}${x.double ? ' doppelt' : x.long ? ' lang' : ''} (${scope})`;
	}
	if (type === 'delay')
		return removed
			? `Verspätung am ${dayLabel(x.day)} entfernt`
			: `Verspätung ${dayLabel(x.day)}: +${x.minutes} Min.${x.at ? ` ab ${x.at}` : ''}${x.reason ? ` (${x.reason})` : ''}`;
	if (type === 'absent')
		return `${removed ? 'Nicht mehr abwesend' : 'Abwesend'} ${dayLabel(x.day)}: ${(x.people || []).join(', ')}${removed ? '' : ` (${kind(x)})`}`;
	if (type === 'rule')
		return `${removed ? 'Wöchentlich abwesend beendet' : 'Wöchentlich abwesend'}: ${x.person}, ${(x.weekdays || []).map(d => SHORT_DAYS[d]).join(', ')}${removed ? '' : ` (${kind(x)})`}`;
	return `${x.person} ${removed ? 'doch bei' : 'nicht bei'} ${title} am ${dayLabel(x.day)}`;
}
// what one save changed, as lines (unchanged entries left out)
export function changeLines(before, after) {
	const a = entries(before),
		b = entries(after),
		out = [];
	for (const [id, entry] of b) if (JSON.stringify(entry) !== JSON.stringify(a.get(id))) out.push(line(entry, false));
	for (const [id, entry] of a) if (!b.has(id)) out.push(line(entry, true));
	return out;
}
const TIME = new Intl.DateTimeFormat('de-DE', {
	weekday: 'short',
	day: '2-digit',
	month: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	timeZone: 'Europe/Berlin'
});
export function formatHistory(commits, files) {
	const blocks = [];
	for (const c of commits) {
		if (!files.has(c.sha) || !files.has(c.parent)) continue;
		const lines = changeLines(files.get(c.parent), files.get(c.sha));
		if (!lines.length) continue;
		const who = /\(([^()]+)\)\s*$/.exec(c.message.split('\n')[0])?.[1];
		blocks.push(
			`**${TIME.format(new Date(c.at))}${who ? ` · ${who}` : ''}**\n${lines.slice(0, 8).join('\n')}${lines.length > 8 ? `\n… und ${lines.length - 8} weitere` : ''}`
		);
	}
	return blocks.length ? blocks.join('\n\n') : 'In den letzten Speicherungen hat sich nichts am Plan geändert.';
}
async function version(sha) {
	if (!versions.has(sha))
		versions.set(
			sha,
			fetch(`https://raw.githubusercontent.com/${REPO}/${sha}/moves.json`)
				.then(r => (r.ok ? r.json() : Promise.reject(new Error(`GitHub ${r.status}`))))
				.catch(e => {
					versions.delete(sha);
					throw e;
				})
		);
	return versions.get(sha);
}

export default [
	{
		data: {
			name: 'planänderungen',
			description: 'Die letzten Änderungen an Verschiebungen, Verspätungen und Abwesenheiten (nur für dich)',
			options: [{ name: 'anzahl', description: 'Wie viele Speicherungen (Standard 10)', type: Opt.Integer, min_value: 1, max_value: 30 }]
		},
		async execute(interaction) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			try {
				const res = await fetch(COMMITS + (interaction.options.getInteger('anzahl') ?? 10), {
					headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-bot' }
				});
				if (!res.ok) throw new Error(`GitHub ${res.status}`);
				const commits = (await res.json()).map(c => ({
					sha: c.sha,
					parent: c.parents?.[0]?.sha,
					at: c.commit.committer?.date,
					message: c.commit.message
				}));
				const files = new Map();
				for (const sha of new Set(commits.flatMap(c => [c.sha, c.parent]).filter(Boolean)))
					files.set(sha, await version(sha).catch(() => null));
				for (const [sha, f] of files) if (!f) files.delete(sha);
				await replyLong(interaction, formatHistory(commits, files));
			} catch (e) {
				await interaction.editReply({ content: `Verlauf gerade nicht erreichbar: ${e.message}`, allowedMentions: { parse: [] } });
			}
		}
	}
];
