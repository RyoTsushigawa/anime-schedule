// v8.23 /quiz: one question about the group's own Guckplan (this season and the four before), everyone guesses by button,
// 30 seconds later the answer is shown. Off until /settings quiz on:True.
// The data is the site's chronicle-lite.json, read the way jeopardy-year.mjs reads it (the update zip can't hold that file).
import { MessageFlags, escapeMarkdown } from 'discord.js';
import { fetchSite } from '../data.js';
import { replyBriefly } from '../reply.js';
import { quizOn } from './settings.js';
import { todayKey } from './status.js';

const SECONDS = 30;
const SEASONS = 5;
const YES = ['yes', 'alone'];
const NO = ['no', 'default', 'blank'];
const DAYS = { mo: 'Montag', di: 'Dienstag', mi: 'Mittwoch', do: 'Donnerstag', fr: 'Freitag', sa: 'Samstag', so: 'Sonntag' };

function shuffle(list) {
	const out = [...list];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

// Only shows where it is clear for everyone who had them ("Vielleicht" and notes leave a show out), and whose title is
// there once and fits on a button (80 characters)
export function seasonsOf(chronicle, today) {
	return chronicle.seasons
		.filter(s => s.plan?.source === 'plan' && s.start <= today)
		.sort((a, b) => a.start.localeCompare(b.start))
		.slice(-SEASONS)
		.map(({ name, plan }) => {
			const names = plan.who?.length ? plan.who : plan.people;
			const hidden = plan.people.map(p => (plan.hiddenPeople ?? []).includes(p));
			const all = plan.shows.map(x => ({ ...x, title: String(x.alt || x.title || '').trim() }));
			const shows = all
				.filter(
					x =>
						x.title &&
						x.title.length <= 80 &&
						!x.dropped &&
						x.m?.length &&
						all.filter(y => y.title === x.title).length === 1 &&
						x.m.every((m, i) => (hidden[i] ? !YES.includes(m) : YES.includes(m) || NO.includes(m)))
				)
				.map(x => ({ title: x.title, day: DAYS[x.weekday], people: names.filter((_, i) => YES.includes(x.m[i])) }));
			return { name, people: names.filter((_, i) => !hidden[i]), shows };
		});
}

const titles = shows => shows.map(x => x.title);
const watched = x => `Auf dem Plan bei: ${x.people.join(', ')}.`;
// Each kind: (show, season) → [question, answer, wrong answers, explanation], or nothing when the show doesn't fit
const KINDS = {
	watcher: (x, s) => [
		`Wer von euch hatte „${x.title}“ auf dem Plan?`,
		shuffle(x.people)[0],
		s.people.filter(p => !x.people.includes(p)),
		watched(x)
	],
	missing: (x, s) => [
		`Wer von euch hatte „${x.title}“ nicht auf dem Plan?`,
		shuffle(s.people.filter(p => !x.people.includes(p)))[0],
		x.people,
		watched(x)
	],
	both: (x, s) => {
		const [a, b] = shuffle(x.people);
		return (
			b && [
				`Welche Serie hatten ${a} und ${b} beide auf dem Plan?`,
				x.title,
				titles(s.shows.filter(y => !(y.people.includes(a) && y.people.includes(b)))),
				watched(x)
			]
		);
	},
	crowd: (x, s) => [
		'Welche dieser Serien stand bei den meisten von euch auf dem Plan?',
		x.title,
		titles(s.shows.filter(y => y.people.length && y.people.length < x.people.length)),
		watched(x)
	],
	day: x => [`An welchem Wochentag stand „${x.title}“ auf eurem Plan?`, x.day, Object.values(DAYS).filter(d => d !== x.day), '']
};

// → { kind, season, prompt, answer, options, explain }, or null when the plan gives no question
export function makeQuestion(seasons, kinds = shuffle(Object.keys(KINDS))) {
	for (const kind of kinds)
		for (const season of shuffle(seasons))
			for (const show of shuffle(season.shows)) {
				const [prompt, answer, wrong, explain] = KINDS[kind](show, season) || [];
				if (!answer || wrong.length < 3) continue;
				return { kind, season: season.name, prompt, answer, options: shuffle([answer, ...shuffle(wrong).slice(0, 3)]), explain };
			}
	return null;
}

const head = q => `🧩 **Quizfrage** · ${q.season}\n${escapeMarkdown(q.prompt)}`;
const buttons = (q, id, done) => [
	{
		type: 1,
		components: q.options.map((label, i) => ({
			type: 2,
			style: done && label === q.answer ? 3 : 2,
			label,
			custom_id: `quiz:${id}:${i}`,
			disabled: done
		}))
	}
];

export function resultText(q, guesses) {
	const who = right => [...guesses].filter(([, i]) => (q.options[i] === q.answer) === right).map(([id]) => `<@${id}>`);
	const line = (label, ids) => (ids.length ? [`${label}: ${ids.join(', ')}`] : []);
	return [
		head(q),
		`✅ **${escapeMarkdown(q.answer)}**${q.explain ? ` · ${escapeMarkdown(q.explain)}` : ''}`,
		...line('Richtig', who(true)),
		...line('Daneben', who(false)),
		...(guesses.size ? [] : ['Niemand hat geraten.'])
	].join('\n');
}

// One question per channel: channel id → { id, q, guesses: Map(user id → option) }.
// shortcut: kept in memory only, a restart within the 30 seconds loses the round; save it if rounds get longer
const rounds = new Map();
const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

export default [
	{
		data: { name: 'quiz', description: `Eine Frage aus eurem Guckplan, alle raten per Knopf (${SECONDS} Sekunden)` },
		buttonPrefix: 'quiz:',
		async execute(interaction) {
			if (!quizOn(interaction.guildId))
				return interaction.reply(
					ephemeral('Das Quiz ist aus. Jemand mit „Server verwalten“ schaltet es mit `/settings quiz on:True` ein.')
				);
			const { channelId, id } = interaction;
			if (rounds.has(channelId)) return interaction.reply(ephemeral('Hier läuft schon eine Frage.'));
			const round = { id, q: null, guesses: new Map() };
			rounds.set(channelId, round);
			try {
				await interaction.deferReply();
				const chronicle = await fetchSite('chronicle-lite.json')
					.then(res => (res.ok ? res.json() : null))
					.catch(() => null);
				round.q = chronicle && makeQuestion(seasonsOf(chronicle, todayKey()));
				if (!round.q) {
					rounds.delete(channelId);
					return await interaction.editReply('Der Guckplan ist gerade nicht erreichbar. Versuch es gleich noch einmal.');
				}
				await interaction.editReply({
					content: `${head(round.q)}\n-# Auflösung <t:${Math.floor(Date.now() / 1000) + SECONDS}:R>`,
					components: buttons(round.q, id, false),
					allowedMentions: { parse: [] }
				});
			} catch (e) {
				rounds.delete(channelId);
				throw e;
			}
			setTimeout(() => {
				rounds.delete(channelId);
				interaction
					.editReply({
						content: resultText(round.q, round.guesses),
						components: buttons(round.q, id, true),
						allowedMentions: { parse: [] }
					})
					.catch(e => console.error('Quiz result failed:', e.message));
			}, SECONDS * 1000);
		},
		async button(interaction) {
			const [, id, option] = interaction.customId.split(':');
			const round = rounds.get(interaction.channelId);
			if (round?.id !== id) return interaction.reply(ephemeral('Diese Frage ist schon vorbei.'));
			round.guesses.set(interaction.user.id, Number(option));
			await replyBriefly(
				interaction,
				`Dein Tipp: **${escapeMarkdown(round.q.options[option])}**. Bis zur Auflösung kannst du noch wechseln.`
			);
		}
	}
];
