// The question after an absence entered through the bot (/abwesend add, "Heute raus" and the other buttons, "Abwesend
// eintragen"): when a slot drops out because of it, do the shows after it move up, or do the times stay? Moving up is
// what the site does by itself; "Zeiten beibehalten" saves the same entry as the switch on that day in the Plan
// ({ show: '@pauses', day } in moves.json, helper op botPauses).
// Which slots drop out comes from week-post.json "slots" (this week, written by tools/discord-daily.mjs) and the
// absences as they are now. For later days that isn't known yet, so the question says "falls".
// Not asked: weekly absences and the Schichtplan.
import { ButtonStyle, ComponentType } from 'discord.js';
import { fetchSite, planMinutes } from '../data.js';
import { knownPeople, ruleActiveOn, undos, whoIs } from './absent.js';
import { send } from './delay.js';
import { allAbsent, allAbsentRules, allAbsentShows, allMoves, loadDelays, setFile } from './site-delays.js';
import { todayKey } from './status.js';

const MAX_DAYS = 31; // the helper takes no more at once
const minutes = time => planMinutes(...time.split(':').map(Number));
const label = key =>
	new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(
		new Date(key + 'T12:00:00Z')
	);
const timesKept = day => allMoves().some(m => m.show === '@pauses' && m.day === day);

// as awayAt on the site (app-moves.js)
function isAway(day, person, row) {
	const at = minutes(row.at);
	const covers = x => (!x.from || at >= minutes(x.from)) && (!x.until || at < minutes(x.until));
	return (
		allAbsent().some(x => x.day === day && x.people.includes(person) && covers(x)) ||
		allAbsentRules().some(r => r.person === person && ruleActiveOn(r, day) && covers(r)) ||
		allAbsentShows().some(x => x.day === day && x.person === person && x.show === row.show)
	);
}

// The slots of a day that drop out because `person` is away, with something still on after them: ["20:00 A / B"].
// As on the site: a show is out with at most one left (MaRyo is two people), a slot when all its shows are.
// shortcut: with each show's time as last published, not as earlier skips move it; matters only for "ab"/"bis" absences
export function freedSlots(day, rows, person) {
	const slots = new Map();
	for (const row of rows) slots.set(row.planned, [...(slots.get(row.planned) || []), row]);
	const out = (group, ignore) =>
		group.every(row => row.who.filter(p => p === ignore || !isAway(day, p, row)).reduce((n, p) => n + (p === 'MaRyo' ? 2 : 1), 0) <= 1);
	const sorted = [...slots.values()].sort((a, b) => minutes(a[0].planned) - minutes(b[0].planned));
	const last = sorted.findLastIndex(group => !out(group));
	return sorted
		.slice(0, Math.max(0, last))
		.filter(group => out(group) && !out(group, person))
		.map(group => `${group[0].at} ${[...new Set(group.map(row => row.name))].join(' / ')}`);
}

async function weekSlots() {
	try {
		const res = await fetchSite('week-post.json', 5000, { cache: 'no-store' });
		return (res.ok && (await res.json())?.slots) || {};
	} catch {
		return {};
	}
}

// Puts the question under `answer` (the reply about the saved absence) when there is something to ask.
// `id`: the answer's entry in absent-undo.json, which also remembers the question.
export async function askMoveUp(answer, id, person, days) {
	const open = days.filter(day => day >= todayKey() && !timesKept(day));
	if (!open.length) return answer;
	const slots = await weekSlots();
	const freed = open.filter(day => slots[day]).map(day => [day, freedSlots(day, slots[day], person)]);
	const known = freed.filter(([, names]) => names.length);
	let later = open.filter(day => !slots[day]);
	if (known.length + later.length > MAX_DAYS) later = [];
	if (!known.length && !later.length) return answer;
	const lines = known.map(([day, names]) => `Damit fällt aus (${label(day)}): ${names.join(' · ')}`);
	const ask = later.length ? `Falls ${known.length ? 'an den anderen Tagen noch' : 'dadurch'} ein Slot wegfällt: s` : 'S';
	const button = (action, text) => ({
		type: ComponentType.Button,
		custom_id: `absmsg:${action}:${id}`,
		label: text,
		style: ButtonStyle.Primary
	});
	Object.assign(undos.data[id], { ask: [...known.map(([day]) => day), ...later], text: answer.content });
	undos.save();
	return {
		...answer,
		content: [answer.content, '', ...lines, `${ask}ollen die Serien danach aufrücken? Ohne Antwort rücken sie auf.`].join('\n'),
		components: [
			{ type: ComponentType.ActionRow, components: [button('up', 'Aufrücken'), button('keep', 'Zeiten beibehalten')] },
			...answer.components
		]
	};
}

const save = async (interaction, days, keep) => {
	const by =
		whoIs(await knownPeople(), interaction.user, interaction.member) || interaction.member?.displayName || interaction.user?.username;
	setFile(await send({ botPauses: { days, keep }, by }));
};

export async function answerMoveUp(interaction, id, keep) {
	const u = undos.data[id];
	const allowedMentions = { parse: [] };
	if (!u?.ask)
		return interaction.editReply({
			content: 'Diese Frage ist abgelaufen. „Zeiten beibehalten“ lässt sich auf der Seite am Tag umschalten.',
			components: [],
			allowedMentions
		});
	if (keep) {
		try {
			await loadDelays(true);
			const days = u.ask.filter(day => !timesKept(day));
			if (days.length) await save(interaction, days, true);
			u.kept = days; // for Rückgängig: only what this answer switched on
		} catch (e) {
			// the buttons stay, to try again
			return interaction.editReply({ content: `${u.text}\n\nZeiten nicht gespeichert: ${e.message}. Bitte noch einmal.`, allowedMentions });
		}
	}
	delete u.ask;
	undos.save();
	return interaction.editReply({
		content: `${u.text}\n${keep ? 'Die Zeiten bleiben, ein freier Slot bleibt leer.' : 'Die Serien danach rücken auf.'}`,
		components: interaction.message.components.slice(1),
		allowedMentions
	});
}

// Rückgängig of the absence: "Zeiten beibehalten" goes too when it came with it
export async function dropKept(u, interaction) {
	if (!u.kept?.length) return;
	try {
		await save(interaction, u.kept, false);
	} catch (e) {
		console.error('"Zeiten beibehalten" not taken back:', e.message);
	}
}
