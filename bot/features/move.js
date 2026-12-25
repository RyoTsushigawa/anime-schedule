// G8 /verschieben: move one show like the site's Edit does, for this week or for good. Only members who may manage
// messages see it (Discord's default; the server can change who in Server Settings › Integrations). The bot first
// shows what would change, saving waits for "Speichern". Saved through the schedule's helper (botMove), which puts
// the move on top of the current moves.json, so nobody else's change is lost.
// Not covered (use the site): shows without their own time that ride in another show's row, double and long slots.
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ApplicationCommandOptionType as Opt,
	MessageFlags,
	PermissionFlagsBits as Perm
} from 'discord.js';
import { fetchSite } from '../data.js';
import { send } from './delay.js';
import { allMoves, loadDelays, setFile } from './site-delays.js';
import { keepUndo, knownPeople, seasonKeys, undoButton, undos, whoIs } from './absent.js';
import { loadWeekDays, planLines } from './plan-check.js';
import { parseTime } from './schedule.js';
import { todayKey } from './status.js';

const PREFIX = 'move:';
const TAGS = ['Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.', 'So.'];
const SHEET_DAYS = { mo: 'Mo.', di: 'Di.', mi: 'Mi.', do: 'Do.', fr: 'Fr.', sa: 'Sa.', so: 'So.' };
// the site's key for a show (common.js norm): moves.json names shows by it
export const norm = s =>
	String(s || '')
		.normalize('NFKD')
		.toLowerCase()
		.replace(/½/g, '12')
		.replace(/\b(\d+)(st|nd|rd|th) season\b/g, 'season $1')
		.replace(/\b(\d+)(st|nd|rd|th) cour\b|\bcour (\d+)\b/g, (m, a, b, c) => `part ${a || c}`)
		.replace(/[^a-z0-9]/g, '');
const addDays = (key, n) => {
	const d = new Date(key + 'T12:00:00Z');
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
};
export const mondayOf = key => addDays(key, -((new Date(key + 'T12:00:00Z').getUTCDay() + 6) % 7));
const short = key => `${key.slice(8)}.${key.slice(5, 7)}.`;

// The Guckplan's shows with their own time: [{ key, title, alt, tag, time }], from the season chronicle (read hourly)
let plan = { at: 0, shows: [] };
async function planShows() {
	if (Date.now() - plan.at < 3600_000 && plan.shows.length) return plan.shows;
	for (const key of seasonKeys()) {
		try {
			const res = await fetchSite(`chronicle/${key}.json`);
			const shows = res.ok ? (await res.json())?.plan?.shows : null;
			if (!Array.isArray(shows) || !shows.length) continue;
			plan = {
				at: Date.now(),
				shows: shows
					.filter(s => s?.title && SHEET_DAYS[s.weekday] && parseTime(s.time || ''))
					.map(s => ({ key: norm(s.title), title: s.title, alt: s.alt || '', tag: SHEET_DAYS[s.weekday], time: parseTime(s.time) }))
			};
			break;
		} catch {}
	}
	return plan.shows;
}

// Where a show is this week: this week's move, else one for good, else its Guckplan slot
export function placeOf(show, moves, week) {
	const own = moves.find(m => m.show === show.key && m.week === week && !m.skip);
	const always = moves.find(m => m.show === show.key && !m.week && !m.skip);
	const at = own || always;
	return at?.tag && at?.time
		? { tag: at.tag, time: at.time, how: own ? 'diese Woche verschoben' : 'dauerhaft verschoben', always }
		: { tag: show.tag, time: show.time, how: 'laut Guckplan', always };
}
// What the helper gets: { show, week, clearWeek?, entry? } (see workers/schedule-delays botMove)
export function moveFor(show, moves, week, tag, time, scope) {
	const home = tag === show.tag && time === show.time;
	const was = moves.find(m => m.show === show.key && m.week === week);
	if (scope === 'always')
		return {
			show: show.key,
			week: '',
			clearWeek: week,
			...(!home && { entry: { show: show.key, title: show.title, tag, time, week: '' } })
		};
	const always = moves.some(m => m.show === show.key && !m.week);
	const keep = { ...(was?.double && { double: true }), ...(was?.long && { long: true }) };
	return {
		show: show.key,
		week,
		...((!home || always || was?.double || was?.long) && { entry: { show: show.key, title: show.title, tag, time, week, ...keep } })
	};
}
// What the helper needs to put a show back to `before`, its own entries for this week and for good (the only two a move
// touches). null: more than one entry in the same place, which the helper can't write back.
export const ownMoves = (moves, show, week) => moves.filter(m => m.show === show && (!m.week || m.week === week));
export function undoSteps(before, show, week, scope) {
	const at = w => before.filter(m => (m.week || '') === w);
	if (at(week).length > 1 || at('').length > 1) return null;
	const step = w => ({ show, week: w, ...(at(w).length && { entry: { ...at(w)[0], week: w } }) });
	return scope === 'always' ? [step(''), ...(at(week).length ? [step(week)] : [])] : [step(week)];
}
export function previewText(show, place, tag, time, scope, week, sameTime) {
	const lines = [
		`**${show.alt || show.title}**: ${place.tag} ${place.time} (${place.how}) → **${tag} ${time}**, ${scope === 'always' ? 'ab jetzt immer' : `nur diese Woche (ab Mo ${short(week)})`}.`
	];
	if (scope === 'always' && place.always) lines.push(`Ersetzt die dauerhafte Verschiebung auf ${place.always.tag} ${place.always.time}.`);
	if (sameTime.length) lines.push(`Um ${time} steht dort schon: ${sameTime.join(', ')} (läuft dann parallel).`);
	if (tag === show.tag && time === show.time) lines.push('Das ist wieder die Zeit aus dem Guckplan.');
	return lines.join('\n');
}

const pending = new Map(); // id -> { user, op, by, text, at }

async function undoMove(interaction, id) {
	await interaction.deferUpdate();
	const u = undos.data[id];
	const say = (content, components = []) => interaction.editReply({ content, components, allowedMentions: { parse: [] } });
	if (!u) return say('Das lässt sich hier nicht mehr zurücknehmen. Zum Ändern `/verschieben` nehmen.');
	await loadDelays(true);
	if (JSON.stringify(ownMoves(allMoves(), u.show, u.week)) !== JSON.stringify(u.after))
		return say('Die Serie wurde inzwischen noch einmal verschoben, darum ist alles geblieben, wie es ist.');
	try {
		// one by one, each noted: when the second fails, the button goes on from there
		while (u.steps.length) {
			setFile(await send({ botMove: u.steps[0], by: u.by }));
			u.steps.shift();
			u.after = ownMoves(allMoves(), u.show, u.week);
			undos.save();
		}
	} catch (e) {
		return say(`Noch nicht zurückgenommen: ${e.message}`, undoButton(`${PREFIX}undo:${id}`));
	}
	delete undos.data[id];
	undos.save();
	return say('↩️ Zurückgenommen. Die Serie steht wieder da, wo sie vorher war.');
}

async function execute(interaction) {
	const scope = interaction.options.getString('umfang') ?? 'week';
	const tag = interaction.options.getString('tag');
	const time = parseTime(interaction.options.getString('zeit'));
	if (!time)
		return interaction.reply({ content: 'Die Uhrzeit konnte ich nicht lesen. Zum Beispiel `21:00`.', flags: MessageFlags.Ephemeral });
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	const [shows] = await Promise.all([planShows(), loadDelays(true)]);
	const show = shows.find(s => s.key === interaction.options.getString('serie'));
	if (!show) return interaction.editReply('Diese Serie steht nicht mit eigener Zeit im Guckplan. Bitte aus der Liste wählen.');
	const week = mondayOf(todayKey());
	const moves = allMoves();
	const place = placeOf(show, moves, week);
	const date = addDays(week, TAGS.indexOf(tag));
	const days = await loadWeekDays().catch(() => ({}));
	const sameTime = planLines(days[date] || '')
		.filter(l => l.startsWith(time + ' '))
		.map(l => l.slice(6));
	const people = await knownPeople();
	const by = whoIs(people, interaction.user, interaction.member) || interaction.member?.displayName || interaction.user.username;
	const id = Math.random().toString(36).slice(2, 10);
	for (const [k, p] of pending) if (Date.now() - p.at > 15 * 60000) pending.delete(k);
	const text = previewText(show, place, tag, time, scope, week, sameTime);
	pending.set(id, { user: interaction.user.id, week, scope, op: moveFor(show, moves, week, tag, time, scope), by, text, at: Date.now() });
	await interaction.editReply({
		content: text + '\nSpeichern?',
		components: [
			new ActionRowBuilder().addComponents(
				new ButtonBuilder().setCustomId(`${PREFIX}save:${id}`).setLabel('Speichern').setStyle(ButtonStyle.Primary),
				new ButtonBuilder().setCustomId(`${PREFIX}cancel:${id}`).setLabel('Abbrechen').setStyle(ButtonStyle.Secondary)
			)
		],
		allowedMentions: { parse: [] }
	});
}

export default [
	{
		data: {
			name: 'verschieben',
			description: 'Eine Serie verschieben, wie „Bearbeiten“ auf der Seite (mit Vorschau)',
			default_member_permissions: String(Perm.ManageMessages),
			options: [
				{ name: 'serie', description: 'Welche', type: Opt.String, required: true, autocomplete: true, max_length: 200 },
				{ name: 'tag', description: 'Neuer Tag', type: Opt.String, required: true, choices: TAGS.map(t => ({ name: t, value: t })) },
				{ name: 'zeit', description: 'Neue Uhrzeit, z. B. 21:00', type: Opt.String, required: true, max_length: 10 },
				{
					name: 'umfang',
					description: 'Nur diese Woche (Standard) oder ab jetzt immer',
					type: Opt.String,
					choices: [
						{ name: 'Nur diese Woche', value: 'week' },
						{ name: 'Immer', value: 'always' }
					]
				}
			]
		},
		buttonPrefix: PREFIX,
		execute,
		async button(interaction) {
			const [, action, id] = interaction.customId.split(':');
			if (action === 'undo') return undoMove(interaction, id);
			const p = pending.get(id);
			if (!p || p.user !== interaction.user.id)
				return interaction.reply({
					content: 'Diese Vorschau ist abgelaufen. Bitte `/verschieben` noch einmal.',
					flags: MessageFlags.Ephemeral
				});
			pending.delete(id);
			await interaction.deferUpdate();
			if (action !== 'save') return interaction.editReply({ content: 'Nichts verschoben.', components: [] });
			try {
				await loadDelays(true);
				const { show } = p.op;
				const steps = undoSteps(ownMoves(allMoves(), show, p.week), show, p.week, p.scope);
				setFile(await send({ botMove: p.op, by: p.by }));
				const undo = steps && keepUndo({ show, week: p.week, steps, by: p.by, after: ownMoves(allMoves(), show, p.week) });
				await interaction.editReply({
					content: `✅ Gespeichert.\n${p.text}`,
					components: undo ? undoButton(`${PREFIX}undo:${undo}`) : [],
					allowedMentions: { parse: [] }
				});
			} catch (e) {
				await interaction.editReply({ content: `Nicht gespeichert: ${e.message}`, components: [], allowedMentions: { parse: [] } });
			}
		},
		async autocomplete(interaction) {
			const typed = norm(interaction.options.getFocused() ?? '');
			const week = mondayOf(todayKey());
			const moves = allMoves();
			const shows = (await planShows()).filter(s => !typed || norm(s.title + s.alt).includes(typed));
			return interaction.respond(
				shows.slice(0, 25).map(s => {
					const at = placeOf(s, moves, week);
					return { name: `${s.alt || s.title} · ${at.tag} ${at.time}`.slice(0, 100), value: s.key };
				})
			);
		}
	}
];
