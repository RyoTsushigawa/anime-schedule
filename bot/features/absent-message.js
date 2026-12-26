// "Abwesend eintragen" on a message (right-click or long-press › Apps): enters the writer as away
// through the site's helper (which posts the change). Reads simple hints from the message text
// ("morgen", weekday names, "erst ab 21 Uhr", "ab 20:30 weg") and defaults to today, whole day.
// The answer is only for the one who clicked, with "↩ Rückgängig" and a quick today/tomorrow switch.
// When the writer's Discord name doesn't match a name of the group, the group's names come as buttons.
import { ApplicationCommandType, ButtonStyle, ComponentType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { planMinutes } from '../data.js';
import { keepUndo, knownPeople, markAway, undoAway, undoRule, undos, personFor, rememberPerson, savedPerson, whoIs } from './absent.js';
import { parseDay, todayKey, todaysShows } from './status.js';
import { absentEntriesFor, awayLabel } from './today.js';
import { answerMoveUp, askMoveUp, dropKept } from './free-slot.js';

export { personFor };

const PREFIX = 'absmsg:';
const quiet = { allowedMentions: { parse: [] } };
const addDays = (key, n) => {
	const d = new Date(key + 'T12:00:00Z');
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
};
const label = key =>
	new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(
		new Date(key + 'T12:00:00Z')
	);
const WEEKDAYS = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag'];

const clock = (h, m = '00') => {
	const hh = Number(h),
		mm = Number(m ?? 0);
	return hh >= 0 && hh < 24 && mm >= 0 && mm < 60 ? `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` : null;
};

// Detects optional day/time/spontan cues in a short German Discord message, e.g.:
//   "bin morgen nicht da"             → { day: tomorrow, from: null, until: null, maybe: false }
//   "komme heute erst ab 21 Uhr"      → { day: today,    from: null, until: '21:00', maybe: false }
//   "muss freitag ab 20:30 weg"       → { day: nextFri,  from: '20:30', until: null, maybe: false }
//   "komme heute vielleicht spontan"  → { day: today,    from: null, until: null, maybe: true }
// Returns { day, from, until, maybe } (defaults to today, whole day when no cue is found).
export function parseAbsenceHint(content, today = todayKey()) {
	const text = String(content ?? '').trim();
	let day = today;
	let from = null;
	let until = null;
	let maybe = false;
	if (!text) return { day, from, until, maybe };

	const lower = text.toLowerCase();
	// "heute", "morgen", "übermorgen": the one named first is the day the message is about
	// ("kann heute nicht, morgen aber schon" is about today)
	const at = re => {
		const m = re.exec(lower);
		return m ? m.index : Infinity;
	};
	const named = [
		[at(/(?<![\p{L}])heute(?![\p{L}])/u), 0],
		[at(/(?<![\p{L}])morgen(?![\p{L}])/u), 1],
		[at(/(?<![\p{L}])(?:übermorgen|uebermorgen)(?![\p{L}])/u), 2]
	]
		.filter(([i]) => i < Infinity)
		.sort((a, b) => a[0] - b[0]);
	if (named.length) {
		day = addDays(today, named[0][1]);
	} else {
		const dateMatch = text.match(/(?<!\d)(\d{1,2}\.\d{1,2}\.(?:\d{4})?)(?!\d)/);
		const parsed = dateMatch && parseDay(dateMatch[1], today);
		if (parsed) {
			day = parsed;
		} else {
			const wdMatches = WEEKDAYS.flatMap((name, wd) => (new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])`, 'iu').test(lower) ? [wd] : []));
			if (wdMatches.length === 1) {
				const todayWd = (new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7;
				const diff = (wdMatches[0] - todayWd + 7) % 7;
				day = addDays(today, diff);
			}
		}
	}

	// Time hints: distinguish "available from X" (= away until X) vs. "leaving at X" (= away from X).
	const timePattern = '(\\d{1,2})(?:[:.](\\d{2}))?\\s*(?:uhr)?';
	const awayFrom =
		text.match(
			new RegExp(
				`(?:muss|bin|gehe|bin\\s+ich|muss\\s+ich)\\s+(?:heute\\s+|morgen\\s+)?(?:ab|um)\\s+${timePattern}\\s*(?:weg|raus|off|nicht\\s+mehr|los)`,
				'i'
			)
		) ||
		text.match(new RegExp(`\\bab\\s+${timePattern}\\s+(?:weg|raus|off|nicht\\s+mehr|keine\\s+zeit)`, 'i')) ||
		text.match(new RegExp(`\\bnur\\s+bis\\s+${timePattern}`, 'i')) ||
		text.match(new RegExp(`\\bbis\\s+${timePattern}\\s+(?:da|zeit|dabei)`, 'i'));

	const awayUntil =
		text.match(new RegExp(`\\berst\\s+(?:ab|um)\\s+${timePattern}`, 'i')) ||
		text.match(new RegExp(`\\bab\\s+${timePattern}\\s+(?:da|dabei|zeit|frei|zurück|zuhause|on)`, 'i')) ||
		text.match(new RegExp(`\\bbis\\s+${timePattern}\\s+(?:weg|nicht\\s+da|arbeiten|unterwegs|raus|beschäftigt)`, 'i'));

	if (awayFrom) {
		const t = clock(awayFrom[1], awayFrom[2]);
		if (t) from = t;
	} else if (awayUntil) {
		const t = clock(awayUntil[1], awayUntil[2]);
		if (t) until = t;
	} else if (/(?<![\p{L}])(spontan|vielleicht|evtl|eventuell)(?![\p{L}])/iu.test(lower)) {
		maybe = true;
	}

	return { day, from, until, maybe };
}

const buttons = list => {
	const rows = [];
	for (let i = 0; i < list.length && rows.length < 5; i += 5)
		rows.push({ type: ComponentType.ActionRow, components: list.slice(i, i + 5) });
	return rows;
};
const button = (custom_id, text, style = ButtonStyle.Secondary) => ({ type: ComponentType.Button, custom_id, label: text, style });

// Compact time/kind token for button custom_ids ("", "m", "f2100", "u2030") so custom_id stays well under 100 chars.
const encodeTime = (from, until, maybe) => (maybe ? 'm' : from ? `f${from.replace(':', '')}` : until ? `u${until.replace(':', '')}` : '');
const decodeTime = token => {
	if (token === 'm') return { from: null, until: null, maybe: true };
	if (!token) return { from: null, until: null, maybe: false };
	const m = /^([fu])(\d{2})(\d{2})$/.exec(token);
	if (!m) return { from: null, until: null, maybe: false };
	const t = `${m[2]}:${m[3]}`;
	return m[1] === 'f' ? { from: t, until: null, maybe: false } : { from: null, until: t, maybe: false };
};

const formatWhen = (day, today, from, until) => {
	const dayPart = day === today ? `heute, ${label(day)}` : day === addDays(today, 1) ? `morgen, ${label(day)}` : label(day);
	const timePart = from || until ? `, ${awayLabel({ from, until })}` : '';
	return `${dayPart}${timePart}`;
};

async function enter(person, day, from = null, until = null, today = todayKey(), maybe = false) {
	const change = await markAway(person, [day], from, until, { maybe });
	const id = keepUndo({ person, day, from, until, maybe, change });
	const altDay = day === today ? addDays(today, 1) : today;
	const altLabel = day === today ? '📅 Stattdessen morgen' : '📅 Stattdessen heute';
	const answer = {
		...quiet,
		content: maybe
			? `🙋 **${person}** ist spontan da: ${formatWhen(day, today, null, null)}.`
			: `🙋 **${person}** ist abwesend: ${formatWhen(day, today, from, until)}.`,
		components: buttons([button(`${PREFIX}undo:${id}`, '↩ Rückgängig'), button(`${PREFIX}move:${id}:${altDay}`, altLabel)])
	};
	return askMoveUp(answer, id, person, [day]);
}

async function dailyAway(interaction, day, maybe = false) {
	const today = todayKey();
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	if (day !== today)
		return interaction.editReply({
			...quiet,
			content: `Dieser Tagesplan ist von ${label(day)}. Für heute den neuen Post nehmen oder /abwesend.`
		});
	try {
		const people = await knownPeople();
		const person = whoIs(people, interaction.user, interaction.member);
		if (!person) {
			if (!people.length)
				return interaction.editReply({
					...quiet,
					content: 'Die Namen der Gruppe ließen sich gerade nicht laden. Gleich nochmal versuchen oder /abwesend nehmen.'
				});
			return interaction.editReply({
				...quiet,
				content: `Wer bist du? Für heute als ${maybe ? 'spontan da' : 'abwesend'} eintragen:`,
				components: buttons(
					people.slice(0, 25).map(p => button(`${PREFIX}who:${interaction.user.id}:${day}:${encodeTime(null, null, maybe)}:${p}`, p))
				)
			});
		}
		await interaction.editReply(await enter(person, day, null, null, today, maybe));
	} catch (e) {
		await interaction.editReply({ ...quiet, content: `Nicht gespeichert: ${e.message}` });
	}
}

// "Später da" / "Früher weg" under the daily post: today's show times to pick from. The first show is left out
// (from it on is the whole evening, that's "Heute raus"). → [{ label, tok }] with the time token for enter().
// in the evening's order: 00:30 comes after 23:30
const inEvening = time => planMinutes(...time.split(':').map(Number));
export function timeChoices(shows, kind) {
	const times = [...new Set(shows.map(s => s.time))].sort((a, b) => inEvening(a) - inEvening(b)).slice(1, 26);
	return times.map(t => ({
		label: kind === 'later' ? `ab ${t} da` : `ab ${t} weg`,
		tok: encodeTime(kind === 'early' ? t : null, kind === 'later' ? t : null, false)
	}));
}

async function dailyTimes(interaction, kind, day) {
	if (day !== todayKey())
		return interaction.reply({
			...quiet,
			flags: MessageFlags.Ephemeral,
			content: `Dieser Tagesplan ist von ${label(day)}. Für heute den neuen Post nehmen oder /abwesend.`
		});
	const choices = timeChoices(todaysShows(), kind);
	if (!choices.length)
		return interaction.reply({
			...quiet,
			flags: MessageFlags.Ephemeral,
			content: 'Heute gibt es dafür keine passende Uhrzeit im Plan. Sonst /abwesend nehmen.'
		});
	return interaction.reply({
		...quiet,
		flags: MessageFlags.Ephemeral,
		content: kind === 'later' ? 'Ab wann bist du heute da?' : 'Ab wann bist du heute weg?',
		components: buttons(choices.map(c => button(`${PREFIX}at:${day}:${c.tok}`, c.label)))
	});
}

export default [
	{
		data: { name: 'Abwesend eintragen', type: ApplicationCommandType.Message },
		buttonPrefix: PREFIX,
		async execute(interaction) {
			const message = interaction.targetMessage,
				today = todayKey();
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const { day, from, until, maybe } = parseAbsenceHint(message.content, today);
			const people = await knownPeople();
			const person = whoIs(people, message.author, message.member);
			if (!person) {
				if (!people.length)
					return interaction.editReply({
						...quiet,
						content: "I couldn't load the group's names. Try again in a moment, or use /abwesend."
					});
				const timeTok = encodeTime(from, until, maybe);
				return interaction.editReply({
					...quiet,
					content: `Wer ist ${message.author}? Für ${formatWhen(day, today, from, until)} als ${maybe ? 'spontan da' : 'abwesend'} eintragen:`,
					components: buttons(people.slice(0, 25).map(p => button(`${PREFIX}who:${message.author.id}:${day}:${timeTok}:${p}`, p)))
				});
			}
			try {
				await interaction.editReply(await enter(person, day, from, until, today, maybe));
			} catch (e) {
				await interaction.editReply({ ...quiet, content: `Not saved: ${e.message}` });
			}
		},
		async button(interaction) {
			const parts = interaction.customId.split(':');
			const action = parts[1];
			// "Heute raus" / "Spontan da" under the daily post: enters whoever clicks, answered only for them (the post stays as it is)
			if (action === 'daily') return dailyAway(interaction, parts[2]);
			if (action === 'maybe') return dailyAway(interaction, parts[2], true);
			if (action === 'later' || action === 'early') return dailyTimes(interaction, action, parts[2]);
			await interaction.deferUpdate();
			try {
				// a time picked after "Später da" / "Früher weg": whoever clicks, today (the group's names if unclear)
				if (action === 'at') {
					const [, , day, timeTok] = parts;
					if (day !== todayKey())
						return await interaction.editReply({
							...quiet,
							content: `Das war für ${label(day)}. Für heute den neuen Post nehmen oder /abwesend.`,
							components: []
						});
					const { from, until } = decodeTime(timeTok);
					const people = await knownPeople();
					const person = whoIs(people, interaction.user, interaction.member);
					if (!person)
						return await interaction.editReply({
							...quiet,
							content: people.length
								? `Wer bist du? Für heute ${from ? `ab ${from} weg` : `erst ab ${until} da`}:`
								: 'Die Namen der Gruppe ließen sich gerade nicht laden. Gleich nochmal versuchen oder /abwesend nehmen.',
							components: buttons(people.slice(0, 25).map(p => button(`${PREFIX}who:${interaction.user.id}:${day}:${timeTok}:${p}`, p)))
						});
					return await interaction.editReply(await enter(person, day, from, until));
				}
				// who: the picked name is remembered for that Discord account (pick: buttons from before 8.5)
				if (action === 'who' || action === 'pick') {
					if (action === 'who') {
						const [id] = parts.splice(2, 1);
						rememberPerson(id, parts.slice(4).join(':'));
					}
					const [, , day, timeTok, ...rest] = parts;
					const { from, until, maybe } = decodeTime(timeTok);
					const person = rest.join(':');
					return await interaction.editReply(await enter(person, day, from, until, todayKey(), maybe));
				}
				if (action === 'up' || action === 'keep') return await answerMoveUp(interaction, parts[2], action === 'keep');
				if (action === 'undo' || action === 'move') {
					const [, , id, newDay] = parts;
					const u = undos.data[id];
					const days = u?.days ?? [u?.day]; // days: from /abwesend, which can enter several at once
					if (!u || !(await (u.rule ? undoRule(u.rule, u.change) : undoAway(u.person, days, u.change))))
						return await interaction.editReply({
							...quiet,
							content: `${u ? 'Das wurde inzwischen geändert' : 'Das lässt sich hier nicht mehr zurücknehmen'}, darum ist alles geblieben, wie es ist. Zum Ändern /abwesend nehmen.`,
							components: []
						});
					delete undos.data[id];
					undos.save();
					await dropKept(u, interaction);
					if (action === 'move') return await interaction.editReply(await enter(u.person, newDay, u.from, u.until, todayKey(), u.maybe));
					if (u.rule || days.length > 1)
						return await interaction.editReply({
							...quiet,
							content: '↩️ Zurückgenommen. Es gilt wieder, was vorher eingetragen war.',
							components: []
						});
					const [day] = days;
					const still = absentEntriesFor(day).find(e => e.person === u.person);
					return await interaction.editReply({
						...quiet,
						content: still
							? `↩️ Zurückgenommen. Für ${label(day)} gilt wieder: ${still.text}.`
							: `↩️ ${u.person} ist doch da (${label(day)}).`,
						components: []
					});
				}
			} catch (e) {
				await interaction.editReply({ ...quiet, content: `Not saved: ${e.message}`, components: [] });
			}
		}
	},
	{
		// right-click a member › Apps › Name zuordnen: binds their Discord account (by ID, so renaming doesn't matter)
		// to a name of the group; for people with Manage Server, like the bot's other settings
		data: { name: 'Name zuordnen', type: ApplicationCommandType.User, default_member_permissions: String(PermissionFlagsBits.ManageGuild) },
		buttonPrefix: 'whois:',
		async execute(interaction) {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const people = await knownPeople(),
				target = interaction.targetUser;
			if (!people.length)
				return interaction.editReply({
					...quiet,
					content: 'Die Namen der Gruppe ließen sich gerade nicht laden. Gleich nochmal versuchen.'
				});
			const now = whoIs(people, target, interaction.targetMember);
			return interaction.editReply({
				...quiet,
				content: `Wer ist ${target}?${now ? ` Gerade${savedPerson(target.id) === now ? '' : ' (am Namen erkannt, noch nicht gespeichert)'}: **${now}**.` : ''}`,
				components: buttons(
					people.slice(0, 25).map(p => button(`whois:${target.id}:${p}`, p, p === now ? ButtonStyle.Primary : ButtonStyle.Secondary))
				)
			});
		},
		async button(interaction) {
			const [, id, ...name] = interaction.customId.split(':');
			await interaction.deferUpdate();
			rememberPerson(id, name.join(':'));
			return interaction.editReply({
				...quiet,
				content: `✓ <@${id}> ist jetzt **${name.join(':')}**. Der Bot fragt bei Abwesenheiten und Schichtplänen nicht mehr nach.`,
				components: []
			});
		}
	}
];
