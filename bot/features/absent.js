// /abwesend add | remove | list: planned absences, the same ones as the calendar on the schedule site.
// Shows with at most one person left are skipped there (and in the 9:00 Discord post). Saved through
// the site's Cloudflare helper like /delay (DELAYS_URL and DELAYS_KEY); the helper posts each change
// in the channel. Everyone can use it, for anyone, like delays.
import { ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { replyLong } from '../reply.js';
import { send } from './delay.js';
import { allAbsent, allAbsentRules, loadDelays, setFile } from './site-delays.js';
import { parseDay, todayKey } from './status.js';
import { parseTime } from './schedule.js';
import { formatTrackedPlans } from './shift-plan.js';
import { fetchSite, jsonStore } from '../data.js';
import { absentEntriesFor, awayLabel as condition } from './today.js';
import { askMoveUp } from './free-slot.js';

const MAX_DAYS = 92;
const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

// The group's names: the visible columns of the current Guckplan (chronicle/<season>.json, also people
// without AniList like Matthias), the site's Wrapped profiles, plus anyone already entered.
const SEASONS = ['winter', 'spring', 'summer', 'fall'];
export function seasonKeys(day = todayKey()) {
	const [y, m] = day.split('-').map(Number),
		i = Math.floor((m - 1) / 3);
	return [`${SEASONS[i]}-${y}`, i ? `${SEASONS[i - 1]}-${y}` : `fall-${y - 1}`];
}
const getJson = async file => {
	try {
		const res = await fetchSite(file);
		return res.ok ? await res.json() : null;
	} catch {
		return null;
	}
};
let people = [],
	peopleAt = 0;
export async function knownPeople() {
	if (Date.now() - peopleAt > 3600_000) {
		peopleAt = Date.now();
		const profiles = await getJson('wrapped-profiles.json');
		let plan = null; // the new season's plan may not exist yet in its first days
		for (const key of seasonKeys()) if (!plan?.people) plan = (await getJson(`chronicle/${key}.json`))?.plan;
		const hidden = new Set(plan?.hiddenPeople || []);
		const found = [...Object.keys(profiles || {}), ...(plan?.people || []).filter(n => !hidden.has(n))].filter(
			n => typeof n === 'string' && n
		);
		if (found.length) people = found;
		else peopleAt = Date.now() - 3600_000 + 60_000; // site not reachable: again in a minute, not in an hour
	}
	return [...new Set([...people, ...allAbsent().flatMap(x => x.people)])].sort((a, b) => a.localeCompare(b));
}

const addDays = (key, n) => {
	const d = new Date(key + 'T12:00:00Z');
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
};
const label = key =>
	new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(
		new Date(key + 'T12:00:00Z')
	);
const SHORT_DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const weekdayOf = key => (new Date(key + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday
const sameKind = (a, b) => (a.from ?? null) === (b.from ?? null) && (a.until ?? null) === (b.until ?? null) && !!a.maybe === !!b.maybe;
const ruleCoversDate = (r, day) =>
	Array.isArray(r.weekdays) && r.weekdays.includes(weekdayOf(day)) && day >= r.start && (!r.end || day <= r.end);
export const ruleActiveOn = (r, day) => ruleCoversDate(r, day) && !(r.skip || []).includes(day);
const LINKISH = /https?:|www\.|discord\.gg|\]\(|[a-z0-9-]+\.(com|net|org|de|gg|io|ly|me|xyz|ru|co)\b|@(everyone|here)/i;

// The group's name for a Discord member: the same name (nickname, display or user name), else one inside
// the other ("Rei" in "Reidroc", "Ryo" in "MaRyo"). null when nothing fits or it isn't clear.
export function personFor(peopleList, names) {
	const wanted = [...new Set(names.filter(Boolean).map(n => n.toLowerCase().trim()))].filter(n => n.length >= 2);
	const exact = peopleList.find(p => wanted.includes(p.toLowerCase()));
	if (exact) return exact;
	const close = peopleList.filter(p => {
		const q = p.toLowerCase();
		return q.length >= 3 && wanted.some(n => n.includes(q) || q.includes(n));
	});
	return close.length === 1 ? close[0] : null;
}

// Discord account → the group's name, remembered when someone picks a name for an account once (the buttons
// "Wer bist du?" / "Wer ist …?", or right-click › Apps › Name zuordnen), so the bot doesn't ask again.
// people-ids.json on the bot's host only: the repository is public.
const ids = jsonStore('people-ids', {});
export function rememberPerson(userId, person) {
	if (!/^\d{5,25}$/.test(String(userId ?? '')) || !person || ids.data[userId] === person) return;
	ids.data[userId] = person;
	ids.save();
	clearTimeout(shareTimer);
	shareTimer = setTimeout(shareIds, 5000);
	shareTimer.unref?.();
}
// The same list for the site's Discord login: through the schedule's helper to the votes helper (it keeps only
// this list). Sent when the bot starts and a few seconds after a new pick; a failure waits for the next one.
let shareTimer;
export async function shareIds() {
	if (!process.env.DELAYS_URL || !process.env.DELAYS_KEY) return;
	try {
		await send({ discordPeople: ids.data });
	} catch (e) {
		console.warn('Discord names not passed to the site:', e.message);
	}
}
// The person for a Discord user: the remembered pick first, else the name match above
// for /settings check: which group names have a Discord account saved
export const linkedPeople = () => new Set(Object.values(ids.data));
// the name saved for this Discord account, or '' (then whoIs only guesses from the display name)
export const savedPerson = userId => ids.data[userId] || '';
export function whoIs(peopleList, user, member) {
	const saved = user?.id && ids.data[user.id];
	if (saved && peopleList.includes(saved)) return saved;
	return personFor(peopleList, [member?.displayName, user?.globalName, user?.username]);
}

export function cleanAbsenceReason(text) {
	if (text == null) return { value: '', error: null };
	const value = String(text).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
	if (!value) return { value: '', error: null };
	if (value.length > 60) return { value: '', error: 'Der Grund darf höchstens 60 Zeichen lang sein.' };
	if (LINKISH.test(value)) return { value: '', error: 'Im Grund sind keine Links oder @everyone/@here-Pings erlaubt.' };
	return { value, error: null };
}

function formatRuleSkip(skip, today) {
	const upcoming = (skip || []).filter(d => d >= today).sort();
	return upcoming.length ? ` · Ausnahme: ${upcoming.map(d => `${d.slice(8)}.${d.slice(5, 7)}.`).join(', ')}` : '';
}

// "day" (default heute) to "until_day": the list of days, or an error message.
function readDays(interaction) {
	const today = todayKey();
	const first = parseDay(interaction.options.getString('day') ?? 'heute', today);
	const lastInput = interaction.options.getString('until_day');
	const last = lastInput ? parseDay(lastInput, today) : first;
	if (!first || !last) return "I couldn't read that date. Try `heute`, `morgen` or `24.10.`";
	if (last < first) return 'The last day is before the first one.';
	const days = [];
	for (let d = first; d <= last; d = addDays(d, 1)) if (days.push(d) > MAX_DAYS) return `At most ${MAX_DAYS} days at once.`;
	return days;
}

async function readPerson(interaction) {
	const typed = interaction.options.getString('person')?.trim() ?? '';
	const known = await knownPeople();
	if (typed) {
		const match = known.find(p => p.toLowerCase() === typed.toLowerCase()) ?? (known.length ? null : typed);
		return match ? { person: match, error: null } : { person: null, error: "I don't know that name. Pick one from the list." };
	}
	const auto = whoIs(known, interaction.user, interaction.member);
	return auto
		? { person: auto, error: null }
		: { person: null, error: 'Ich konnte deinen Namen nicht automatisch zuordnen. Gib bitte `person` an.' };
}

const normalizeRule = r => {
	const skip = [...new Set(r.skip || [])].sort();
	const out = { ...r, weekdays: [...r.weekdays] };
	if (skip.length) out.skip = skip;
	else delete out.skip;
	return out;
};

// Sends the new absences of these days to the helper (also used by the Schichtplan, shift-plan.js).
// Only sends `rules` alongside `{ absent, days }` when recurring rules actually changed.
export async function save(days, change, rulesChange = null) {
	await loadDelays(true);
	let rulesPayload = null;
	if (rulesChange) {
		const baseRules = allAbsentRules().map(normalizeRule);
		const cloned = baseRules.map(r => ({ ...r, weekdays: [...r.weekdays], ...(r.skip ? { skip: [...r.skip] } : {}) }));
		const nextRules = rulesChange(cloned).map(normalizeRule);
		if (JSON.stringify(nextRules) !== JSON.stringify(baseRules)) rulesPayload = nextRules;
	}
	const entries = allAbsent()
		.filter(x => days.includes(x.day))
		.map(x => ({ ...x, people: [...x.people] }));
	const next = change(entries).filter(x => x.people.length);
	setFile(await send({ absent: next, days, ...(rulesPayload && { rules: rulesPayload }) }));
}

// What the ↩ Rückgängig buttons need, by the id in the button: absences (the button is answered in absent-message.js)
// and /verschieben (move.js). Kept on disk, so an update in between doesn't lose it. Two days are enough: Discord
// shows these private answers only until the app restarts.
export const undos = jsonStore('absent-undo', {});
export function keepUndo(entry) {
	for (const [id, u] of Object.entries(undos.data)) if (Date.now() - u.at > 2 * 86400000) delete undos.data[id];
	const id = Math.random().toString(36).slice(2, 10);
	undos.data[id] = { ...entry, at: Date.now() };
	undos.save();
	return id;
}
export const undoButton = customId => [{ type: 1, components: [{ type: 2, style: 2, label: '↩ Rückgängig', custom_id: customId }] }];
const withUndo = (content, entry, id = keepUndo(entry)) => ({
	content,
	components: undoButton(`absmsg:undo:${id}`),
	allowedMentions: { parse: [] }
});

// What one person has on a day: their dated entries, and which of their weekly rules are skipped that day
const dayState = (person, day) => ({
	entries: allAbsent()
		.filter(x => x.day === day && x.people.includes(person))
		.map(({ from, until, maybe, reason }) => ({
			...(from && { from }),
			...(until && { until }),
			...(maybe && { maybe }),
			...(reason && { reason })
		})),
	skipped: allAbsentRules()
		.filter(r => r.person === person && ruleCoversDate(r, day) && r.skip?.includes(day))
		.map(r => r.id)
});
function addEntry(entries, person, day, kind) {
	const same = entries.find(x => x.day === day && sameKind(x, kind) && (x.reason ?? '') === (kind.reason ?? ''));
	if (same) same.people.push(person);
	else entries.push({ day, people: [person], ...kind });
}

// Enters someone as away on these days (whole day, from/until a time, or spontan da); the new entry replaces
// whatever that person had on those days. Returns each day before and after, for undoAway. Also used by "Abwesend eintragen" on a message (absent-message.js).
export async function markAway(person, days, from = null, until = null, { maybe = false, reason = '' } = {}) {
	const targetKind = { from: from || null, until: until || null, maybe: !!maybe };
	const cleanReason = reason || '';
	const coveredDays = new Set();
	let before;
	await save(
		days,
		entries => {
			before = days.map(day => dayState(person, day)); // save() has just read the newest file
			for (const x of entries) x.people = x.people.filter(p => p !== person);
			for (const day of days) {
				if (coveredDays.has(day)) continue;
				addEntry(entries, person, day, {
					...(from && { from }),
					...(until && { until }),
					...(maybe && { maybe: true }),
					...(cleanReason && { reason: cleanReason })
				});
			}
			return entries;
		},
		rules => {
			for (const r of rules) {
				if (r.person !== person) continue;
				for (const day of days) {
					if (!ruleCoversDate(r, day)) continue;
					if (!cleanReason && sameKind(r, targetKind)) {
						r.skip = (r.skip || []).filter(d => d !== day);
						coveredDays.add(day);
					} else {
						r.skip = [...(r.skip || []), day];
					}
				}
			}
			return rules;
		}
	);
	return { before, after: days.map(day => dayState(person, day)) };
}

// Puts the days back to how they were before markAway or markBack (`change`: what that returned). False, and nothing
// saved, when someone has changed one of them since.
export async function undoAway(person, days, change) {
	const before = [change.before].flat(); // one day without a list: buttons from before 8.29
	await loadDelays(true);
	if (JSON.stringify(days.map(day => dayState(person, day))) !== JSON.stringify([change.after].flat())) return false;
	await save(
		days,
		entries => {
			for (const x of entries) x.people = x.people.filter(p => p !== person);
			days.forEach((day, i) => before[i].entries.forEach(kind => addEntry(entries, person, day, kind)));
			return entries;
		},
		rules => {
			for (const r of rules) {
				if (r.person !== person) continue;
				days.forEach((day, i) => {
					if (!ruleCoversDate(r, day)) return;
					const others = (r.skip || []).filter(d => d !== day);
					r.skip = before[i].skipped.includes(r.id) ? [...others, day] : others;
				});
			}
			return rules;
		}
	);
	return true;
}

// The same for one weekly rule: `before` and `after` are the rule, or null where there is none
export async function undoRule(id, { before, after }) {
	await loadDelays(true);
	if (JSON.stringify(ruleById(id)) !== JSON.stringify(after)) return false;
	await save(
		[],
		entries => entries,
		rules => (after ? rules.flatMap(r => (r.id !== id ? [r] : before ? [before] : [])) : [...rules, before])
	);
	return true;
}
const ruleById = id => allAbsentRules().find(r => r.id === id) ?? null;

export async function markBack(person, days) {
	let before;
	await save(
		days,
		entries => {
			before = days.map(day => dayState(person, day));
			return entries.map(x => ({ ...x, people: x.people.filter(p => p !== person) }));
		},
		rules => {
			for (const r of rules) {
				if (r.person !== person) continue;
				for (const day of days) {
					if (ruleActiveOn(r, day)) r.skip = [...(r.skip || []), day];
				}
			}
			return rules;
		}
	);
	return { before, after: days.map(day => dayState(person, day)) };
}

// B21: a month at a glance: a calendar with * on the days someone is away, then who on which day
const MONTH = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export function formatMonth(year, month, absentFor) {
	const first = new Date(Date.UTC(year, month - 1, 1));
	const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
	const key = d => `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
	const cells = Array((first.getUTCDay() + 6) % 7).fill('   ');
	const list = [];
	for (let d = 1; d <= length; d++) {
		const away = absentFor(key(d));
		cells.push(String(d).padStart(2) + (away.length ? '*' : ' '));
		if (away.length) list.push(`**${SHORT_DAYS[(cells.length - 1) % 7]} ${d}.** ${away.map(e => e.text).join(', ')}`);
	}
	const rows = [];
	for (let i = 0; i < cells.length; i += 7)
		rows.push(
			cells
				.slice(i, i + 7)
				.join(' ')
				.trimEnd()
		);
	const grid = ['Mo  Di  Mi  Do  Fr  Sa  So', ...rows].join('\n');
	return `**${MONTH.format(first)}**\n\`\`\`\n${grid}\n\`\`\`\n${list.length ? list.join('\n') : 'Niemand ist eingetragen.'}`;
}

// G7: weekly absences from Discord ("Wiederkehrend" on the site). "Mo, Mi", "Mo-Fr", "montags und freitags"
const DAY_PREFIX = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
export function parseWeekdays(text) {
	const out = new Set();
	for (const part of String(text || '')
		.toLowerCase()
		.replace(/\bund\b/g, ' ')
		.replace(/\s*(?:-|–|\bbis\b)\s*/g, '-')
		.split(/[\s,;/+&]+/)
		.filter(Boolean)) {
		const [a, b] = part.split('-').map(x => DAY_PREFIX.indexOf(x.trim().slice(0, 2)));
		if (a < 0 || (b !== undefined && b < 0)) return null;
		if (b === undefined) out.add(a);
		else for (let d = a; ; d = (d + 1) % 7) if ((out.add(d), d === b)) break;
	}
	return out.size ? [...out].sort() : null;
}
const ruleText = r =>
	`${r.person}: ${r.weekdays.map(d => SHORT_DAYS[d]).join(', ')} (${condition(r)})${r.end ? ` bis ${r.end.slice(8)}.${r.end.slice(5, 7)}.` : ''}`;
const newRuleId = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');

const handlers = {
	async kalender(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		await loadDelays();
		const [year, current] = todayKey().split('-').map(Number);
		const month = interaction.options.getInteger('monat') ?? current;
		await replyLong(interaction, formatMonth(month < current ? year + 1 : year, month, absentEntriesFor));
	},
	async add(interaction) {
		const days = readDays(interaction);
		if (typeof days === 'string') return interaction.reply(ephemeral(days));
		const maybe = interaction.options.getBoolean('spontan') ?? false;
		const fromInput = interaction.options.getString('from_time'),
			untilInput = interaction.options.getString('until_time');
		if (maybe && (fromInput || untilInput))
			return interaction.reply(ephemeral('`spontan` lässt sich nicht mit einer Uhrzeit kombinieren.'));
		if (fromInput && untilInput) return interaction.reply(ephemeral('Either a "from" or an "until" time, not both.'));
		const from = fromInput && parseTime(fromInput),
			until = untilInput && parseTime(untilInput);
		if ((fromInput && !from) || (untilInput && !until))
			return interaction.reply(ephemeral("I couldn't read that time. Use something like `21:00`."));
		const reasonCheck = cleanAbsenceReason(interaction.options.getString('grund'));
		if (reasonCheck.error) return interaction.reply(ephemeral(reasonCheck.error));
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const { person, error } = await readPerson(interaction);
		if (!person) return interaction.editReply({ content: error, allowedMentions: { parse: [] } });
		try {
			const change = await markAway(person, days, from, until, { maybe, reason: reasonCheck.value });
			const when = days.length > 1 ? `${label(days[0])} – ${label(days.at(-1))}` : label(days[0]);
			const reasonPart = reasonCheck.value ? ` (${reasonCheck.value})` : '';
			const msg = maybe
				? `🙋 ${person} spontan da: ${when}${reasonPart}.`
				: `🙋 ${person} abwesend: ${when}${from || until ? `, ${condition({ from, until })}` : ''}${reasonPart}.`;
			const id = keepUndo({ person, days, change });
			await interaction.editReply(await askMoveUp(withUndo(msg, null, id), id, person, days));
		} catch (e) {
			await interaction.editReply({ content: `Not saved: ${e.message}`, allowedMentions: { parse: [] } });
		}
	},
	async remove(interaction) {
		const days = readDays(interaction);
		if (typeof days === 'string') return interaction.reply(ephemeral(days));
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const { person, error } = await readPerson(interaction);
		if (!person) return interaction.editReply({ content: error, allowedMentions: { parse: [] } });
		await loadDelays(true);
		const hasSingle = allAbsent().some(x => days.includes(x.day) && x.people.includes(person));
		const hasRule = allAbsentRules().some(r => r.person === person && days.some(d => ruleActiveOn(r, d)));
		if (!hasSingle && !hasRule)
			return interaction.editReply({ content: `${person} isn't entered as away then.`, allowedMentions: { parse: [] } });
		try {
			const change = await markBack(person, days);
			const msg =
				hasRule && !hasSingle
					? `↩️ ${person} ist wieder da (Ausnahme für wiederkehrende Abwesenheit eingetragen).`
					: `↩️ ${person} ist wieder da.`;
			await interaction.editReply(withUndo(msg, { person, days, change }));
		} catch (e) {
			await interaction.editReply({ content: `Not removed: ${e.message}`, allowedMentions: { parse: [] } });
		}
	},
	async wiederkehrend(interaction) {
		const today = todayKey();
		const weekdays = parseWeekdays(interaction.options.getString('tage'));
		if (!weekdays) return interaction.reply(ephemeral('Die Tage konnte ich nicht lesen. Zum Beispiel `Mo, Mi` oder `Mo-Fr`.'));
		const start = parseDay(interaction.options.getString('ab') ?? 'heute', today);
		const endInput = interaction.options.getString('bis');
		const end = endInput ? parseDay(endInput, today) : null;
		if (!start || (endInput && !end))
			return interaction.reply(ephemeral('Das Datum konnte ich nicht lesen. Zum Beispiel `heute` oder `24.10.`'));
		if (end && end < start) return interaction.reply(ephemeral('Das Ende liegt vor dem Start.'));
		const maybe = interaction.options.getBoolean('spontan') ?? false;
		const fromInput = interaction.options.getString('from_time'),
			untilInput = interaction.options.getString('until_time');
		if ((maybe && (fromInput || untilInput)) || (fromInput && untilInput))
			return interaction.reply(ephemeral('Entweder `from_time`, `until_time` oder `spontan`, nicht mehrere.'));
		const from = fromInput && parseTime(fromInput),
			until = untilInput && parseTime(untilInput);
		if ((fromInput && !from) || (untilInput && !until))
			return interaction.reply(ephemeral('Die Uhrzeit konnte ich nicht lesen. Zum Beispiel `21:00`.'));
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const { person, error } = await readPerson(interaction);
		if (!person) return interaction.editReply({ content: error, allowedMentions: { parse: [] } });
		const rule = {
			id: newRuleId(),
			person,
			weekdays,
			start,
			...(end && { end }),
			...(from && { from }),
			...(until && { until }),
			...(maybe && { maybe: true })
		};
		try {
			await save(
				[],
				entries => entries,
				rules => [...rules, rule]
			);
			await interaction.editReply(
				withUndo(`🔁 ${ruleText(rule)}${start > today ? `, ab ${label(start)}` : ''}.`, {
					rule: rule.id,
					change: { before: null, after: ruleById(rule.id) }
				})
			);
		} catch (e) {
			await interaction.editReply({ content: `Nicht gespeichert: ${e.message}`, allowedMentions: { parse: [] } });
		}
	},
	async 'wiederkehrend-ende'(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		await loadDelays(true);
		const today = todayKey();
		const rule = allAbsentRules().find(r => r.id === interaction.options.getString('regel'));
		if (!rule) return interaction.editReply({ content: 'Diese Wiederholung gibt es nicht mehr.', allowedMentions: { parse: [] } });
		// not started yet: gone; else it ends yesterday, so today's evening is free again
		const yesterday = addDays(today, -1);
		try {
			await save(
				[],
				entries => entries,
				rules =>
					rule.start > yesterday ? rules.filter(r => r.id !== rule.id) : rules.map(r => (r.id === rule.id ? { ...r, end: yesterday } : r))
			);
			await interaction.editReply(
				withUndo(`↩️ Beendet: ${ruleText(rule)}.`, { rule: rule.id, change: { before: rule, after: ruleById(rule.id) } })
			);
		} catch (e) {
			await interaction.editReply({ content: `Nicht gespeichert: ${e.message}`, allowedMentions: { parse: [] } });
		}
	},
	async list(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		await loadDelays(true);
		const today = todayKey();
		const lines = allAbsent()
			.filter(x => x.day >= today)
			.sort((a, b) => a.day.localeCompare(b.day))
			.map(x => `**${label(x.day)}:** ${x.people.join(', ')} (${condition(x)}${x.reason ? ` · ${x.reason}` : ''})`);
		// recurring ones from the site ("Wiederkehrend"), e.g. "Marius: Mo, Mi · bis 21:00 · bis 13.09.27"
		const rules = allAbsentRules()
			.filter(r => !r.end || r.end >= today)
			.map(
				r =>
					`**${r.person}:** ${r.weekdays
						.map(d => SHORT_DAYS[d])
						.filter(Boolean)
						.join(
							', '
						)} · ${condition(r)}${r.end ? ` · bis ${r.end.slice(8)}.${r.end.slice(5, 7)}.${r.end.slice(2, 4)}` : ''}${formatRuleSkip(r.skip, today)}`
			);
		const text = [lines.length && `**Abwesend**\n${lines.join('\n')}`, rules.length && `**Wiederkehrend**\n${rules.join('\n')}`]
			.filter(Boolean)
			.join('\n\n');
		await replyLong(interaction, text || 'Nobody is entered as away.');
	},
	async schichtplan(interaction, context) {
		await interaction.reply({
			...formatTrackedPlans(interaction.guildId, context?.hasMessageContent ?? false),
			flags: MessageFlags.Ephemeral
		});
	}
};

const dayOptions = [
	{ name: 'day', description: 'heute, morgen or e.g. 24.10. (default: today)', type: Opt.String, max_length: 12, autocomplete: true },
	{ name: 'until_day', description: 'Last day, for several days', type: Opt.String, max_length: 12, autocomplete: true }
];
// The next seven days to pick from; typing a date by hand still works.
export function nextDays(today, typed = '') {
	const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
	const name = (key, i) => `${label(key)}${i === 0 ? ' (heute)' : i === 1 ? ' (morgen)' : ''}`;
	const value = key => `${key.slice(8)}.${key.slice(5, 7)}.${key.slice(0, 4)}`;
	const t = typed.trim().toLowerCase();
	return days
		.map((key, i) => ({ name: name(key, i), value: value(key) }))
		.filter(o => o.name.toLowerCase().includes(t) || o.value.startsWith(t));
}
const personOption = {
	name: 'person',
	description: 'Wer (leer = du selbst)',
	type: Opt.String,
	required: false,
	autocomplete: true,
	max_length: 40
};

export default [
	{
		init: () => {
			shareIds();
		},
		data: {
			name: 'abwesend',
			description: 'Planned absences on the schedule site',
			options: [
				{
					name: 'add',
					description: 'Someone is away (or spontan da)',
					type: Opt.Subcommand,
					options: [
						personOption,
						...dayOptions,
						{ name: 'from_time', description: 'Only from this time on, e.g. 21:00', type: Opt.String, max_length: 10 },
						{ name: 'until_time', description: 'Only until this time, e.g. 20:00', type: Opt.String, max_length: 10 },
						{ name: 'spontan', description: 'Spontan da (vielleicht, kein fester Ausfall)', type: Opt.Boolean },
						{ name: 'grund', description: 'Kurzer Grund (optional, max. 60 Zeichen)', type: Opt.String, max_length: 60 }
					]
				},
				{
					name: 'remove',
					description: 'Someone is there after all (also skips a recurring rule day)',
					type: Opt.Subcommand,
					options: [personOption, ...dayOptions]
				},
				{ name: 'list', description: 'Who is away when', type: Opt.Subcommand },
				{
					name: 'wiederkehrend',
					description: 'Jede Woche an diesen Tagen weg (wie „Wiederkehrend“ auf der Seite)',
					type: Opt.Subcommand,
					options: [
						{ name: 'tage', description: 'Wochentage, z. B. Mo, Mi oder Mo-Fr', type: Opt.String, required: true, max_length: 40 },
						personOption,
						{ name: 'ab', description: 'Erster Tag (Standard: heute)', type: Opt.String, max_length: 12, autocomplete: true },
						{ name: 'bis', description: 'Letzter Tag (leer = bis auf Weiteres)', type: Opt.String, max_length: 12 },
						{ name: 'from_time', description: 'Nur ab dieser Uhrzeit weg, z. B. 21:00', type: Opt.String, max_length: 10 },
						{ name: 'until_time', description: 'Erst ab dieser Uhrzeit da, z. B. 20:00', type: Opt.String, max_length: 10 },
						{ name: 'spontan', description: 'Spontan da (vielleicht)', type: Opt.Boolean }
					]
				},
				{
					name: 'wiederkehrend-ende',
					description: 'Eine wöchentliche Abwesenheit ab heute beenden',
					type: Opt.Subcommand,
					options: [{ name: 'regel', description: 'Welche', type: Opt.String, required: true, autocomplete: true, max_length: 20 }]
				},
				{
					name: 'kalender',
					description: 'Monatsübersicht: wer wann weg ist (nur für dich)',
					type: Opt.Subcommand,
					options: [{ name: 'monat', description: 'Monat 1-12 (Standard: dieser)', type: Opt.Integer, min_value: 1, max_value: 12 }]
				},
				{ name: 'schichtplan', description: 'Verfolgte Schichtpläne anzeigen oder neu einlesen', type: Opt.Subcommand }
			]
		},
		execute: (interaction, context) => handlers[interaction.options.getSubcommand()](interaction, context),
		async autocomplete(interaction) {
			const focused = interaction.options.getFocused(true);
			if (focused.name === 'regel') {
				await loadDelays();
				const typed = String(focused.value ?? '').toLowerCase();
				const today = todayKey();
				return interaction.respond(
					allAbsentRules()
						.filter(r => (!r.end || r.end >= today) && /^[a-z0-9]{4,12}$/.test(r.id || ''))
						.map(r => ({ name: ruleText(r).slice(0, 100), value: r.id }))
						.filter(o => o.name.toLowerCase().includes(typed))
						.slice(0, 25)
				);
			}
			if (focused.name !== 'person') return interaction.respond(nextDays(todayKey(), String(focused.value ?? '')));
			const typed = String(focused.value ?? '').toLowerCase();
			const names = (await knownPeople()).filter(n => n.toLowerCase().includes(typed));
			return interaction.respond(names.slice(0, 25).map(n => ({ name: n, value: n })));
		}
	}
];
