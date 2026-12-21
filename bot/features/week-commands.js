// /tagesbefehle: the weekday commands (/montag … /sonntag) follow the site's plan by themselves (opt-in).
// The site's morning job (and every plan edit) writes week-post.json: each day of this week as the Discord button
// on the site writes it. The bot reads it when that run's signal arrives (SIGNAL_CHANNEL, see site-signal.js), else at
// most every 10 minutes, hourly with the signal set up (only when it changed, by ETag), and replaces
// the plan part of each existing weekday command. Everything below a line "---" in a command is your own text and
// stays as it is. Commands that don't exist are not created. Off by default; the text before the first sync is
// kept and can be put back with /tagesbefehle aus zurücksetzen:true.
import { ApplicationCommandOptionType as Opt, ChannelType, PermissionFlagsBits as Perm, MessageFlags } from 'discord.js';
import { jsonStore } from '../data.js';
import { readCommands, saveCommand } from '../store.js';
import { signalListener } from './site-signal.js';

const FILE = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/week-post.json?ref=main';
let EVERY_MS = 10 * 60 * 1000;
export const WEEKDAYS = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag'];
export const DIVIDER = '---';

// enabled: the switch; backup: each command's text before the first sync; etag/lastSync/lastError: the last read;
// plans: the site's text per date at the last read; pingChannelId: where "@Montag bearbeitet" goes (null = no ping)
const store = jsonStore('week-commands', {
	enabled: false,
	backup: {},
	etag: null,
	lastSync: null,
	lastError: null,
	errorSince: null,
	updated: null,
	plans: {},
	pingChannelId: null
});
const state = store.data;
let checked = 0,
	inFlight = null;

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
// D4: the failing sync (since when, why) while the weekday commands are on, for the watchdog's notice
export const syncTrouble = () => (state.enabled && state.errorSince ? { since: state.errorSince, error: state.lastError } : null);
export const weekCommandsOn = () => !!state.enabled;
export const weekdayOf = iso => WEEKDAYS[(new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7];

// The plan from the site on top, your own text (below the first line that is only "---") kept underneath.
// null when the two together don't fit Discord's 2000 characters (then the command stays as it is).
export function mergeText(current, plan) {
	const match = /^---[ \t]*$/m.exec(String(current ?? ''));
	const own = match
		? String(current)
				.slice(match.index + match[0].length)
				.trim()
		: '';
	const text = own ? `${String(plan).trim()}\n\n${DIVIDER}\n${own}` : String(plan).trim();
	return text.length <= 2000 ? text : null;
}

// What to change: { name: newText } for each existing weekday command whose plan part differs.
export function planUpdates(days, commands) {
	const updates = {};
	for (const [iso, plan] of Object.entries(days || {})) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || typeof plan !== 'string' || !plan.trim()) continue;
		const name = weekdayOf(iso),
			command = commands.find(c => c.name === name);
		if (!command) continue;
		const next = mergeText(command.text, plan);
		if (next !== null && next !== command.text) updates[name] = next;
	}
	return updates;
}

const berlinDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());

// The shows of a day's text ("19:00 Name" lines): absences and other notes don't count as a change.
const showLines = text =>
	String(text ?? '')
		.split('\n')
		.filter(line => /^\d{1,2}:\d{2}\s/.test(line.trim()))
		.join('\n');

// Today's weekday if its shows changed since the last read (a first read compares nothing); otherwise none.
export function editedDays(previous, days, today) {
	const before = previous?.[today],
		after = days?.[today];
	return typeof before === 'string' && typeof after === 'string' && showLines(before) !== showLines(after) ? [weekdayOf(today)] : [];
}

// One short message, e.g. "@Montag @Dienstag bearbeitet". A role named like the day is pinged, otherwise the name is written.
async function pingEdited(client, names) {
	if (!names.length || !state.pingChannelId || !client) return;
	const channel = await client.channels.fetch(state.pingChannelId).catch(() => null);
	if (!channel?.isTextBased?.()) return console.error('Weekday ping: channel not found');
	const roles = names.map(n => channel.guild?.roles.cache.find(r => r.name.toLowerCase() === n));
	const tags = names.map((n, i) => (roles[i] ? `<@&${roles[i].id}>` : n[0].toUpperCase() + n.slice(1)));
	await channel
		.send({ content: `${tags.join(' ')} bearbeitet`, allowedMentions: { roles: roles.filter(Boolean).map(r => r.id) } })
		.catch(e => console.error('Weekday ping failed:', e.message));
}

export async function syncWeek(force = false, client = null) {
	if (inFlight) return inFlight;
	if (!force && Date.now() - checked < EVERY_MS) return null;
	checked = Date.now();
	inFlight = (async () => {
		try {
			const headers = { Accept: 'application/vnd.github.raw+json', 'User-Agent': 'custom-commands-bot' };
			if (state.etag && !force) headers['If-None-Match'] = state.etag;
			const res = await fetch(FILE, { headers, signal: AbortSignal.timeout(10000) });
			if (res.status === 304) {
				state.lastError = state.errorSince = null;
				return { changed: [] };
			}
			if (res.status === 404) throw Error('week-post.json gibt es noch nicht (der 9-Uhr-Post schreibt sie)');
			if (!res.ok) throw Error(`GitHub HTTP ${res.status}`);
			const body = await res.json();
			const updates = planUpdates(body?.days, readCommands());
			for (const [name, text] of Object.entries(updates)) {
				if (!(name in state.backup)) state.backup[name] = readCommands().find(c => c.name === name)?.text ?? '';
				const problem = saveCommand(name, { text });
				if (problem) throw Error(`/${name}: ${problem}`);
			}
			const edited = editedDays(state.plans, body?.days, berlinDay()).filter(name => name in updates);
			if (body?.days && typeof body.days === 'object') state.plans = body.days;
			await pingEdited(client, edited);
			state.etag = res.headers?.get?.('etag') || null;
			state.updated = body?.updated || null;
			state.lastSync = new Date().toISOString();
			state.lastError = state.errorSince = null;
			return { changed: Object.keys(updates) };
		} catch (e) {
			state.lastError = e.message;
			state.errorSince ??= new Date().toISOString();
			console.error('Weekday commands sync failed:', e.message);
			return { error: e.message };
		} finally {
			store.save();
		}
	})().finally(() => {
		inFlight = null;
	});
	return inFlight;
}

const fmt = iso =>
	iso ? new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' }) : '–';
export function statusText() {
	const names = readCommands().map(c => c.name);
	const present = WEEKDAYS.filter(d => names.includes(d));
	return [
		state.enabled ? '✅ **Tagesbefehle folgen dem Plan der Seite.**' : '⏸️ **Tagesbefehle werden von Hand gepflegt.**',
		`Befehle: ${present.length ? present.map(d => '/' + d).join(' ') : 'keine'}${
			present.length < 7
				? ` (fehlend: ${WEEKDAYS.filter(d => !present.includes(d))
						.map(d => '/' + d)
						.join(' ')}, werden nicht angelegt)`
				: ''
		}`,
		`Zuletzt abgeglichen: ${fmt(state.lastSync)}${state.lastError ? ` · ⚠️ ${state.lastError}` : ''}`,
		`Ping bei Änderung: ${state.pingChannelId ? `<#${state.pingChannelId}> (Rollen mit dem Namen des Tages, z. B. @Montag)` : 'aus'}`,
		`Eigener Text: alles unter einer Zeile \`${DIVIDER}\` in einem Befehl bleibt bei jedem Abgleich erhalten.`
	].join('\n');
}

export default [
	{
		data: {
			name: 'tagesbefehle',
			description: '/montag … /sonntag automatisch aus dem Plan der Seite',
			default_member_permissions: String(Perm.ManageGuild),
			dm_permission: false,
			options: [
				{ name: 'an', description: 'Automatisch aktualisieren (eigener Text unter --- bleibt)', type: Opt.Subcommand },
				{
					name: 'aus',
					description: 'Wieder von Hand pflegen',
					type: Opt.Subcommand,
					options: [{ name: 'zuruecksetzen', description: 'Den Text von vor dem ersten Abgleich wiederherstellen', type: Opt.Boolean }]
				},
				{ name: 'jetzt', description: 'Sofort abgleichen', type: Opt.Subcommand },
				{ name: 'status', description: 'Wie es gerade steht', type: Opt.Subcommand },
				{
					name: 'ping',
					description: 'Ändert sich der heutige Plan, kurz @Tag pingen (ohne Kanal: aus)',
					type: Opt.Subcommand,
					options: [
						{
							name: 'kanal',
							description: 'Wohin die Nachricht geht',
							type: Opt.Channel,
							channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement]
						}
					]
				}
			]
		},
		async execute(interaction) {
			const sub = interaction.options.getSubcommand();
			if (sub === 'status') return interaction.reply(ephemeral(statusText()));
			if (sub === 'ping') {
				state.pingChannelId = interaction.options.getChannel('kanal')?.id ?? null;
				store.save();
				return interaction.reply(
					ephemeral(
						state.pingChannelId
							? `Geänderte Tage werden in <#${state.pingChannelId}> gepingt. Der Ping kommt nur an, wenn die Rolle erwähnbar ist oder der Bot "Alle erwähnen" darf.`
							: 'Ping bei Änderung ist aus.'
					)
				);
			}
			if (sub === 'aus') {
				state.enabled = false;
				let restored = [];
				if (interaction.options.getBoolean('zuruecksetzen')) {
					for (const [name, text] of Object.entries(state.backup)) if (text && !saveCommand(name, { text })) restored.push('/' + name);
					state.backup = {};
				}
				store.save();
				return interaction.reply(
					ephemeral('⏸️ Tagesbefehle werden wieder von Hand gepflegt.' + (restored.length ? ` Zurückgesetzt: ${restored.join(' ')}.` : ''))
				);
			}
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			if (sub === 'an') {
				state.enabled = true;
				store.save();
			}
			if (!state.enabled) return interaction.editReply('Erst mit `/tagesbefehle an` einschalten.');
			const result = await syncWeek(true, interaction.client);
			const line = result?.error
				? `⚠️ Abgleich fehlgeschlagen: ${result.error}`
				: result?.changed?.length
					? `Aktualisiert: ${result.changed.map(n => '/' + n).join(' ')}.`
					: 'Alles schon aktuell.';
			return interaction.editReply({
				content: `${sub === 'an' ? '✅ Eingeschaltet. ' : ''}${line}\n\n${statusText()}`,
				allowedMentions: { parse: [] }
			});
		},
		// With SIGNAL_CHANNEL set, the daily-post run says when it wrote week-post.json, so the regular check is hourly
		init({ client }) {
			const channelId = process.env.SIGNAL_CHANNEL?.trim();
			if (!channelId) return;
			EVERY_MS = 60 * 60 * 1000;
			client.on(
				'messageCreate',
				signalListener({
					channelId,
					later: () => {},
					now: () => {
						if (state.enabled) {
							checked = 0;
							syncWeek(false, client);
						}
					}
				})
			);
		},
		async everyMinute({ client }) {
			if (state.enabled) await syncWeek(false, client);
		}
	}
];
