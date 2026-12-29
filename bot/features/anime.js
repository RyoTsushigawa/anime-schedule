// /anime <titel> [public]: quick lookup of streaming links, next episode air time and group nickname
// using streams-de.json and nicknames.json (already fetched and cached by status-sync.js — zero extra requests).
import { ApplicationCommandOptionType as Opt, MessageFlags, escapeMarkdown } from 'discord.js';
import { loadStatusMetadata, metadata } from './status-sync.js';

export const norm = v =>
	String(v || '')
		.replace(/<a?:\w+:\d+>|:\w{2,32}:/g, '')
		.normalize('NFKD')
		.toLowerCase()
		.replace(/\p{M}/gu, '')
		.replace(/[^a-z0-9]/g, '');

const catalogCache = new WeakMap();

// Builds a deduplicated catalog from streams-de.json + nicknames.json (cached per metadata snapshot).
export function animeCatalog(meta = metadata()) {
	if (meta && typeof meta === 'object' && catalogCache.has(meta)) return catalogCache.get(meta);
	const status = meta?.status || {};
	const streams = meta?.streams || {};
	const names = meta?.names || {};
	const ids = new Set([...Object.keys(status), ...Object.keys(streams)]);
	const list = [];
	for (const id of ids) {
		if (!/^\d+$/.test(id)) continue;
		const entry = status[id] || {};
		const titles = Array.isArray(entry.titles) ? entry.titles.filter(Boolean) : [];
		const nick = (names[id] || titles.map(t => names['t:' + t.toLowerCase()]).find(Boolean) || '')
			.replace(/<a?:\w+:\d+>|:\w{2,32}:/g, '')
			.trim();
		const primary = nick || titles[1] || titles[0];
		if (!primary) continue;
		const aliases = [...new Set([nick, ...titles].filter(Boolean))];
		list.push({
			id,
			primary,
			nick: nick || null,
			titles,
			aliases,
			searchKey: aliases.map(norm).join(' '),
			entry,
			streams: Array.isArray(streams[id]) ? streams[id] : []
		});
	}
	list.sort((a, b) => a.primary.localeCompare(b.primary));
	if (meta && typeof meta === 'object') catalogCache.set(meta, list);
	return list;
}

export function searchAnime(query, meta = metadata()) {
	const list = animeCatalog(meta);
	const raw = String(query || '').trim();
	if (!raw) return list;
	if (/^\d+$/.test(raw)) {
		const exact = list.find(x => x.id === raw);
		if (exact) return [exact];
	}
	const q = norm(raw);
	if (!q) return list;
	return list
		.map(item => {
			const exact = item.aliases.some(a => norm(a) === q)
				? 3
				: item.aliases.some(a => norm(a).startsWith(q))
					? 2
					: item.searchKey.includes(q)
						? 1
						: 0;
			return { item, score: exact };
		})
		.filter(x => x.score > 0)
		.sort((a, b) => b.score - a.score || a.item.primary.localeCompare(b.item.primary))
		.map(x => x.item);
}

const STATUS_LABEL = {
	RELEASING: 'Läuft aktuell',
	FINISHED: 'Abgeschlossen',
	NOT_YET_RELEASED: 'Noch nicht gestartet',
	HIATUS: 'Pausiert',
	CANCELLED: 'Abgebrochen'
};

export function formatAnimeCard(item, nowSec = Math.floor(Date.now() / 1000)) {
	const heading =
		item.nick && item.titles.length && norm(item.nick) !== norm(item.titles[item.titles.length - 1])
			? `🎬 **${escapeMarkdown(item.nick)}** *(${escapeMarkdown(item.titles[item.titles.length - 1])})*`
			: `🎬 **${escapeMarkdown(item.primary)}**`;
	const lines = [heading];

	const airing = item.entry?.airingStatus;
	const epCount = airing?.episodes ? ` (${airing.episodes} Folgen)` : '';
	if (airing?.status && STATUS_LABEL[airing.status]) {
		lines.push(`**Status:** ${STATUS_LABEL[airing.status]}${epCount}`);
	}

	const next = item.entry?.next;
	if (next && Number.isFinite(Number(next.at))) {
		const at = Math.floor(Number(next.at));
		const ep = next.episode ? `Folge ${next.episode}` : 'Nächste Folge';
		lines.push(`**Nächste Folge:** ${ep} · <t:${at}:F> (<t:${at}:R>)`);
	}

	const upcomingRecap = (item.entry?.recaps || []).find(r => Number(r.at) >= nowSec - 86400);
	if (upcomingRecap) {
		const at = Math.floor(Number(upcomingRecap.at));
		lines.push(`⚠️ **Recap/Pause:** <t:${at}:d>`);
	}
	const upcomingNote = (item.entry?.notes || []).find(n => Number(n.at) >= nowSec - 86400);
	if (upcomingNote?.text) {
		lines.push(`ℹ️ **Hinweis:** ${escapeMarkdown(String(upcomingNote.text).slice(0, 180))}`);
	}

	if (item.streams.length) {
		const links = item.streams
			.filter(s => s?.name && /^https?:\/\//.test(s?.url || ''))
			.map(s => `[${escapeMarkdown(s.name)}](<${s.url}>)${s.extra ? ` (${escapeMarkdown(s.extra)})` : ''}`);
		if (links.length) lines.push(`**Streams (DE):** ${links.join(' · ')}`);
	} else {
		lines.push('**Streams (DE):** Keine Links in `streams-de.json` hinterlegt.');
	}

	const refs = [`[AniList](<https://anilist.co/anime/${item.id}>)`];
	if (/^https?:\/\//.test(item.entry?.url || '')) refs.push(`[LiveChart](<${item.entry.url}>)`);
	lines.push(`**Infos:** ${refs.join(' · ')}`);
	return lines.join('\n').slice(0, 2000);
}

export default [
	{
		data: {
			name: 'anime',
			description: 'Streaming-Links und nächste Folge eines Anime nachschlagen',
			options: [
				{
					name: 'titel',
					description: 'Titel oder Gruppen-Spitzname',
					type: Opt.String,
					required: true,
					autocomplete: true,
					max_length: 100
				},
				{ name: 'public', description: 'Im Channel für alle posten (Standard: nur für dich)', type: Opt.Boolean }
			]
		},
		async execute(interaction) {
			const isPublic = interaction.options.getBoolean('public') ?? false;
			await interaction.deferReply(isPublic ? {} : { flags: MessageFlags.Ephemeral });
			await loadStatusMetadata();
			const query = interaction.options.getString('titel');
			const matches = searchAnime(query);
			if (!matches.length) {
				return interaction.editReply({
					content: `Keinen Eintrag für „${escapeMarkdown(query)}“ gefunden.`,
					allowedMentions: { parse: [] }
				});
			}
			await interaction.editReply({ content: formatAnimeCard(matches[0]), allowedMentions: { parse: [] } });
		},
		async autocomplete(interaction) {
			await loadStatusMetadata();
			const typed = String(interaction.options.getFocused() ?? '');
			const matches = searchAnime(typed).slice(0, 25);
			return interaction.respond(
				matches.map(item => {
					const alt = item.nick && item.titles[0] && norm(item.nick) !== norm(item.titles[0]) ? ` (${item.titles[0]})` : '';
					return { name: `${item.primary}${alt}`.slice(0, 100), value: item.id };
				})
			);
		}
	}
];
