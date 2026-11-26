// The bot's status shows the next show of the day, read from that day's custom command
// (/montag on Mondays, /dienstag on Tuesdays, …): the lines that start with a time.
// "19:30 Suikoden: The Anime (1ste Folge 1h) @Rolle" → "19:30 Suikoden: The Anime".
// When no show is coming up (before the plan, after the last show, a day without one), the
// status says "Arbeitszeitbetrug". With /status off it stays empty.
// Delays from the schedule site (site-delays.js) move the times: "+20 from 20:00" turns
// "20:00 Frieren" into "20:20 Frieren", and every later show too.
//
// /status on | off | edit | reset | show (admins). A day's plan can be changed for that one
// date with /status edit; the weekday commands themselves stay as they are.
import { ActivityType, ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, MessageFlags } from 'discord.js';
import { jsonStore } from '../data.js';
import { replyBriefly, replyLong } from '../reply.js';
import { delaysOn, loadDelays, onDelaysChange, allMoves, scheduleSyncHealth, checkEvery } from './site-delays.js';
import { syncedShows, metadata, loadStatusMetadata, onStatusMetadataChange, metadataSyncHealth } from './status-sync.js';
import { signalListener } from './site-signal.js';

const TIMEZONE = process.env.TIMEZONE || 'Europe/Berlin';
const WEEKDAYS = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag'];
const LAST_SHOW_MINUTES = 30; // the last show of the evening runs one regular slot
const MAX_LENGTH = 128;      // Discord's limit for a status
const IDLE = 'Arbeitszeitbetrug'; // the status when no show is coming up

// enabled: on/off. overrides: { "YYYY-MM-DD": "19:00 Frieren\n19:30 …" } – a changed plan for one date.
const store = jsonStore('status', { enabled: true, overrides: {} });
const data = store.data;

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

// Just the show name(s): no pings, emoji codes, or additions in brackets.
export function cleanName(text) {
	return text
		.replace(/<(@[!&]?|#)\d+>|<a?:\w+:\d+>/g, '')
		.replace(/\([^)]*\)|\[[^\]]*\]/g, '')
		.replace(/\s*\/\s*/g, ' / ')
		.replace(/\s+/g, ' ')
		.replace(/^[\s/]+|[\s/,.:;-]+$/g, '')
		.trim();
}

// The shows in a day's text: [{ minutes, time: "19:30", name }], sorted by time.
export function showsIn(text) {
	const shows = [];
	for (const line of String(text ?? '').split('\n')) {
		const m = line.match(/^\s*(\d{1,2})[:.](\d{2})\s+(.+)$/);
		if (!m || +m[1] > 23 || +m[2] > 59) continue;
		const name = cleanName(m[3]);
		if (name) shows.push({ minutes: +m[1] * 60 + +m[2], time: `${m[1].padStart(2, '0')}:${m[2]}`, name });
	}
	return shows.sort((a, b) => a.minutes - b.minutes);
}

const clockText = minutes => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

// The day's shows with today's delays added: [{ start, minutes }] each moves everything from start on.
export function delayed(shows, delays = []) {
	return shows.map(s => {
		const extra = delays.filter(d => s.minutes >= d.start).reduce((sum, d) => sum + d.minutes, 0);
		return extra ? { ...s, minutes: s.minutes + extra, time: clockText(s.minutes + extra) } : s;
	}).sort((a, b) => a.minutes - b.minutes);
}

// What the status should say. `override` (if not undefined) replaces the weekday command's text.
export function statusText(commands, weekday, minutes, override, delays = []) {
	const text = override !== undefined ? override : commands.find(c => c.name === WEEKDAYS[weekday])?.text;
	const shows = delayed(showsIn(text), delays);
	const next = shows.find(s => s.minutes > minutes)
		?? (shows.length && minutes < shows.at(-1).minutes + LAST_SHOW_MINUTES ? shows.at(-1) : null);
	if (!next) return '';
	const status = `${next.time} ${next.name}`;
	return status.length > MAX_LENGTH ? status.slice(0, MAX_LENGTH - 1) + '…' : status;
}

// Now in TIMEZONE: { key: "YYYY-MM-DD", weekday, minutes }
function now() {
	const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
		timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
	}).formatToParts(new Date()).map(x => [x.type, x.value]));
	return { key: `${p.year}-${p.month}-${p.day}`, weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), minutes: +p.hour * 60 + +p.minute };
}

const weekdayOf = key => new Date(key + 'T12:00:00Z').getUTCDay();
const showDay = key => { const [y, m, d] = key.split('-'); return `${d}.${m}.${y}`; };
const syncAge = ({ lastSuccess, lastError }) => {
	if (!lastSuccess) return lastError ? `not synced yet (${lastError})` : 'waiting for first sync';
	const minutes = Math.max(0, Math.floor((Date.now() - lastSuccess) / 60000));
	const age = minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)}h ${minutes % 60}m ago`;
	return lastError ? `${age} (latest attempt failed)` : age;
};
const addDays = (key, n) => { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// "heute", "morgen", "24.10.", "24.10.2026" → "YYYY-MM-DD" (a date without a year is the next one to come).
export function parseDay(input, todayKey) {
	const text = String(input ?? 'heute').trim().toLowerCase();
	if (text === 'heute' || text === 'today') return todayKey;
	if (text === 'morgen' || text === 'tomorrow') return addDays(todayKey, 1);
	const m = text.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/);
	if (!m) return null;
	const year = Number(todayKey.slice(0, 4));
	const make = y => `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
	const valid = key => {
		const date = new Date(key + 'T12:00:00Z');
		return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === key;
	};
	if (m[3]) {
		const key = make(m[3]);
		return valid(key) ? key : null;
	}
	// February 29 may be several years away (eight across a non-leap century).
	for (let y = year; y <= year + 8; y++) {
		const key = make(y);
		if (key >= todayKey && valid(key)) return key;
	}
	return null;
}

let context = null;
let shown = null;
function update() {
	if (!context) return;
	const n = now();
	// Changes for days that are over aren't needed anymore.
	for (const key of Object.keys(data.overrides)) if (key < n.key) { delete data.overrides[key]; store.save(); }
	const text = data.enabled ? currentStatus(n) || IDLE : '';
	if (text === shown) return; // only talk to Discord when something changes
	context.client.user.setPresence({ activities: text ? [{ type: ActivityType.Custom, name: 'Custom Status', state: text }] : [] });
	shown = text;
}
const refresh = () => { try { update(); } catch (e) { console.error('Updating the status failed:', e.message); } };

// The live status uses the original weekday timetable as a fallback, then applies the
// website's moves/skips/broadcast breaks and delays. A manual /status edit for a date
// is deliberate and takes priority over the automatic feed.
function currentStatus(n) {
  if (data.overrides[n.key] !== undefined)
    return statusText(context.customCommands(), n.weekday, n.minutes, data.overrides[n.key], delaysOn(n.key));
  const shows = syncedShows(showsIn(planFor(n.key)), n.key, allMoves(), delaysOn(n.key), metadata());
  const next = shows.find(s => s.minutes > n.minutes)
    ?? (shows.length && n.minutes < shows.at(-1).minutes + LAST_SHOW_MINUTES ? shows.at(-1) : null);
  if (!next) return '';
  const status = `${next.time} ${next.name}`;
  return status.length > MAX_LENGTH ? status.slice(0, MAX_LENGTH - 1) + '…' : status;
}

// Original planned clock times are needed when sending /delay to the website's
// helper. Hide skipped shows, but do not feed shifted watch times back as anchors.
export const todaysShows = () => {
  const n = now();
  if (!context) return [];
  if (data.overrides[n.key] !== undefined) return showsIn(planFor(n.key));
  const base = showsIn(planFor(n.key));
  const visible = syncedShows(base, n.key, allMoves(), [], metadata());
  // The status converter changes times when gaps close; use the original time
  // as the stable identity rather than the shifted display clock.
  return base.filter(s => visible.some(v => v.name === s.name && !v.skip));
};
export const todayKey = () => now().key;

// The plan for a date, as "HH:MM Name" lines: the change for that day, or the weekday command.
const planFor = key => data.overrides[key] !== undefined ? data.overrides[key]
	: showsIn(context?.customCommands().find(c => c.name === WEEKDAYS[weekdayOf(key)])?.text).map(s => `${s.time} ${s.name}`).join('\n');

const dateOption = { name: 'date', description: 'heute, morgen or e.g. 24.10. (default: today)', type: Opt.String, max_length: 12 };

const handlers = {
	async on(interaction) {
		data.enabled = true;
		store.save();
		refresh();
		await replyBriefly(interaction, '📺 The status is on.');
	},
	async off(interaction) {
		data.enabled = false;
		store.save();
		refresh();
		await replyBriefly(interaction, 'The status is off.');
	},
	async edit(interaction) {
		const key = parseDay(interaction.options.getString('date'), now().key);
		if (!key) return interaction.reply(ephemeral("I couldn't read that date. Try `heute`, `morgen` or `24.10.`"));
		const plan = planFor(key);
		await interaction.showModal({
			custom_id: `status:${key}`,
			title: `Plan for ${WEEKDAYS[weekdayOf(key)][0].toUpperCase() + WEEKDAYS[weekdayOf(key)].slice(1)}, ${showDay(key)}`,
			components: [{
				type: 1, components: [{
					type: 4, custom_id: 'plan', label: 'One show per line: 19:00 Name', style: 2, max_length: 2000, required: false,
					placeholder: '19:00 Frieren\n19:30 Dandadan / Blue Box\n(empty = nothing that day)', ...(plan ? { value: plan } : {})
				}]
			}]
		});
	},
	async reset(interaction) {
		const key = parseDay(interaction.options.getString('date'), now().key);
		if (!key) return interaction.reply(ephemeral("I couldn't read that date. Try `heute`, `morgen` or `24.10.`"));
		if (data.overrides[key] === undefined) return interaction.reply(ephemeral(`${showDay(key)} has no changed plan.`));
		delete data.overrides[key];
		store.save();
		refresh();
		await replyBriefly(interaction, `${showDay(key)} uses the normal plan again.`);
	},
	async show(interaction) {
		const n = now();
		const current = data.enabled ? currentStatus(n) || IDLE : '';
		const changes = Object.keys(data.overrides).sort().map(key => `**${showDay(key)}:** ${showsIn(data.overrides[key]).map(s => `${s.time} ${s.name}`).join(' · ') || '*nothing*'}`);
		await replyLong(interaction, [
			`**Status:** ${data.enabled ? 'on' : 'off'}`,
			`**Right now:** ${current || '*(empty)*'}`,
			`**Website schedule:** ${syncAge(scheduleSyncHealth())}`,
			`**Breaks & nicknames:** ${syncAge(metadataSyncHealth())}`,
			changes.length ? `**Changed plans:**\n${changes.join('\n')}` : '**Changed plans:** none'
		].join('\n'));
	}
};

export default [{
	data: {
		name: 'status', description: "The bot's status: today's next show",
		default_member_permissions: String(Perm.ManageGuild),
		options: [
			{ name: 'on', description: 'Turn it on', type: Opt.Subcommand },
			{ name: 'off', description: 'Turn it off', type: Opt.Subcommand },
			{ name: 'edit', description: "Change one day's plan", type: Opt.Subcommand, options: [dateOption] },
			{ name: 'reset', description: 'Back to the normal plan', type: Opt.Subcommand, options: [dateOption] },
			{ name: 'show', description: 'Current status and changed days', type: Opt.Subcommand }
		]
	},
	execute: interaction => handlers[interaction.options.getSubcommand()](interaction),

	modalPrefix: 'status:',
	async modal(interaction) {
		const key = interaction.customId.slice('status:'.length);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key < now().key)
			return replyLong(interaction, 'That date has passed. Open /status edit again for the date you want.');
		const text = interaction.fields.getTextInputValue('plan');
		const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
		const unreadable = lines.filter(l => !showsIn(l).length);
		if (unreadable.length) return replyLong(interaction, `These lines don't start with a time: ${unreadable.map(l => `\`${l}\``).join(', ')}\nWrite each show as \`19:00 Name\`.`);
		data.overrides[key] = showsIn(text).map(s => `${s.time} ${s.name}`).join('\n');
		store.save();
		refresh();
		await replyBriefly(interaction, `Plan for ${showDay(key)} saved${data.overrides[key] ? '' : ' (nothing that day)'}. It only applies to that day.`);
	},

	init(ctx) {
		context = ctx;
		// After Discord reconnects the bot, its status is gone; send it again right away.
		const resend = () => { shown = null; refresh(); };
		ctx.client.on('shardReady', resend);
		ctx.client.on('shardResume', resend);
		onDelaysChange(refresh);
		onStatusMetadataChange(refresh);
		loadDelays(true);
		loadStatusMetadata(true);
		// SIGNAL_CHANNEL: the site says when something changed, so the regular check can be rare
		const channelId = process.env.SIGNAL_CHANNEL?.trim();
		if (channelId) {
			checkEvery(60 * 60 * 1000);
			ctx.client.on('messageCreate', signalListener({ channelId, now: () => loadDelays(true), later: () => loadStatusMetadata(true) }));
			console.log('Listening for schedule changes in the signal channel');
		}
	},
	// Called by the bot's shared clock right after the start of every minute. The site's delays
	// are read at most every ten minutes (hourly with SIGNAL_CHANNEL, see site-signal.js); metadata at most hourly. The minute tick
	// only recalculates locally (no network unless a refresh is due). Changes from
	// /delay are also reflected immediately through onDelaysChange.
	everyMinute() {
		refresh();
		loadDelays();
		loadStatusMetadata();
	}
}];

export { data as _data, store as _store }; // for tests
