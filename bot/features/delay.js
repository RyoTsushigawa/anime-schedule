// /delay add | remove: today's "Verspätung" from Discord, the same one the schedule site shows.
// It's saved through the site's Cloudflare helper (the one the site uses), which also posts it in
// the channel. The bot knows today's shows from the weekday command (/montag, …) or /status edit,
// so a delay is stored by its time ("@20:00"): from that show on, everything comes later.
//   DELAYS_URL  the helper's address, e.g. https://schedule-delays.<name>.workers.dev/
//   DELAYS_KEY  the password the helper has as BOT_KEY (at least 16 characters); it signs each
//               request and is never sent itself
// Without them /delay says it isn't set up; nothing else changes.
import { createHmac } from 'node:crypto';
import { ApplicationCommandOptionType as Opt, ButtonStyle, ComponentType, MessageFlags } from 'discord.js';
import { editReplyBriefly } from '../reply.js';
import { evening, todaysShows, rememberDelayReason } from './status.js';
import { allDelaysOn, loadDelays, randomReason, setFile } from './site-delays.js';
import { germanRunTick } from './german-run.js';

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

// Sends one change to the helper. Returns moves.json as it is now, or throws with its reason.
export async function send(op, { url = process.env.DELAYS_URL, key = process.env.DELAYS_KEY } = {}) {
	if (!url || !key) throw new Error("/delay isn't set up yet (DELAYS_URL and DELAYS_KEY in the bot's .env)");
	// The key only ever travels encrypted, and only to that exact address (no redirects)
	if (!/^https:\/\//i.test(url)) throw new Error('DELAYS_URL in the .env must start with https://');
	// The key itself is never sent: the request is signed with it (HMAC-SHA256 of "<time>.<body>"),
	// and the helper takes each signature once, for 5 minutes
	const body = JSON.stringify(op),
		time = String(Date.now());
	const signature = createHmac('sha256', key).update(`${time}.${body}`).digest('hex');
	let res;
	try {
		res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'X-Bot-Time': time, 'X-Bot-Signature': signature },
			body,
			redirect: 'error',
			signal: AbortSignal.timeout(15000)
		});
	} catch {
		throw new Error("the schedule's helper didn't answer. Try again in a moment");
	}
	const answer = await res.json().catch(() => ({}));
	if (res.status === 403)
		throw new Error("the schedule's helper doesn't accept the bot's key: DELAYS_KEY in the .env must be exactly the helper's BOT_KEY");
	if (!res.ok)
		throw new Error(answer.error ? `the schedule's helper says: ${answer.error}` : `the schedule's helper answered ${res.status}`);
	return answer;
}

// Whether the helper takes the bot's key, without changing anything: an empty request with the
// right key gets "nothing to do", with a wrong one it's refused. Returns null when all is well.
export async function keyProblem(options) {
	try {
		await send({}, options);
		return 'the helper saved an empty request?';
	} catch (error) {
		return /nichts zu tun/.test(error.message) ? null : error.message;
	}
}

// The new delay for a show of today's plan ("20:00 Frieren").
export function newDelay(day, show, minutes, reason) {
	return {
		id: Math.random().toString(36).slice(2, 10).padEnd(8, '0'),
		day,
		show: `@${show.time}`,
		at: show.time,
		title: show.name,
		minutes,
		reason
	};
}

const PREFIX = 'delay:';
const undoRow = id => [
	{
		type: ComponentType.ActionRow,
		components: [{ type: ComponentType.Button, custom_id: `${PREFIX}undo:${id}`, label: '↩ Rückgängig', style: ButtonStyle.Secondary }]
	}
];

const handlers = {
	async add(interaction) {
		const time = interaction.options.getString('from').trim().slice(0, 5);
		const minutes = interaction.options.getInteger('minutes');
		const show = todaysShows(evening()).find(s => s.time === time);
		if (!CLOCK.test(time) || !show) return interaction.reply(ephemeral("That isn't one of today's shows. Pick one from the list."));
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		await loadDelays();
		const customReason = interaction.options.getString('reason')?.trim() || '';
		const remember = interaction.options.getBoolean('merken') ?? false;
		let reason = customReason || randomReason();
		let rememberedNote = '';
		if (remember) {
			if (!customReason) {
				rememberedNote = '\n-# Hinweis: „merken“ funktioniert nur mit einem eigenen Grund.';
			} else {
				const savedReason = rememberDelayReason(customReason);
				if (!savedReason.ok)
					return interaction.editReply({ content: `Nicht gespeichert: ${savedReason.error}`, allowedMentions: { parse: [] } });
				reason = savedReason.reason;
				rememberedNote = savedReason.added ? '\n-# 💾 Grund für den Zufalls-Pool gemerkt.' : '\n-# 💾 Grund war schon im Zufalls-Pool.';
			}
		}
		const entry = newDelay(evening().key, show, minutes, reason);
		try {
			setFile(await send({ add: entry }));
			// no "ab 20:30": it read like the new start time
			await interaction.editReply({
				content: `⏰ Verspätung gespeichert: **${minutes} Minuten** ab ${show.name} · *${reason}*${rememberedNote}`,
				components: undoRow(entry.id),
				allowedMentions: { parse: [] }
			});
		} catch (e) {
			await interaction.editReply({ content: `Not saved: ${e.message}`, allowedMentions: { parse: [] } });
		}
	},
	async remove(interaction) {
		const id = interaction.options.getString('delay');
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const delay =
			allDelaysOn(evening().key).find(d => d.id === id) ?? (await loadDelays(true), allDelaysOn(evening().key).find(d => d.id === id));
		if (!delay)
			return interaction.editReply({
				content: "That delay isn't there (anymore). Pick one from the list.",
				allowedMentions: { parse: [] }
			});
		try {
			setFile(await send({ remove: delay.id }));
			await editReplyBriefly(interaction, `Delay removed: ${delay.title}.`);
		} catch (e) {
			await interaction.editReply({ content: `Not removed: ${e.message}`, allowedMentions: { parse: [] } });
		}
	},
	async list(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		await loadDelays(true);
		const list = allDelaysOn(evening().key);
		if (!list.length)
			return interaction.editReply({ content: 'Heute sind keine Verspätungen eingetragen.', allowedMentions: { parse: [] } });
		const total = list.reduce((sum, d) => sum + (d.minutes || 0), 0);
		const lines = list.map(
			d => `• **+${d.minutes} Min.** ab ${d.title}${d.at ? ` (Slot ${d.at})` : ''}${d.reason ? ` · *${d.reason}*` : ''}`
		);
		await interaction.editReply({
			content: `⏰ **Heutige Verspätungen** (gesamt max. +${total} Min.)\n${lines.join('\n')}`,
			allowedMentions: { parse: [] }
		});
	}
};

const label = d => `${d.at ? `from ${d.at} ` : ''}${d.title} +${d.minutes} · ${d.reason}`.slice(0, 100);

export default [
	{
		// the backup German run for the site (german-run.js, on unless GERMAN_BACKUP=off) uses this command's clock
		everyMinute: ({ client }) => germanRunTick(new Date(), client),
		data: {
			name: 'delay',
			description: "Today's delay on the schedule site (Verspätung)",
			options: [
				{
					name: 'add',
					description: 'Everything from one show on comes later',
					type: Opt.Subcommand,
					options: [
						{
							name: 'from',
							description: 'The first show that comes later',
							type: Opt.String,
							required: true,
							autocomplete: true,
							max_length: 100
						},
						{ name: 'minutes', description: 'How many minutes later', type: Opt.Integer, required: true, min_value: 1, max_value: 600 },
						{ name: 'reason', description: "Why (empty = one of the group's saved reasons)", type: Opt.String, max_length: 80 },
						{ name: 'merken', description: 'Save this custom reason into the random pool', type: Opt.Boolean }
					]
				},
				{
					name: 'remove',
					description: "Take back one of today's delays",
					type: Opt.Subcommand,
					options: [{ name: 'delay', description: 'Which one', type: Opt.String, required: true, autocomplete: true, max_length: 20 }]
				},
				{ name: 'list', description: "Show today's active delays", type: Opt.Subcommand }
			]
		},
		buttonPrefix: PREFIX,
		execute: interaction => handlers[interaction.options.getSubcommand()](interaction),
		async button(interaction) {
			const [, action, id] = interaction.customId.split(':');
			if (action !== 'undo' || !id) return;
			await interaction.deferUpdate();
			try {
				setFile(await send({ remove: id }));
				await interaction.editReply({ content: '↩️ Verspätung zurückgenommen.', components: [], allowedMentions: { parse: [] } });
			} catch (e) {
				await interaction.editReply({
					content: `Konnte nicht zurückgenommen werden: ${e.message}`,
					components: [],
					allowedMentions: { parse: [] }
				});
			}
		},
		// Once at start, when /delay is set up: one empty request tells the host's log whether the key works
		init() {
			if (!process.env.DELAYS_URL || !process.env.DELAYS_KEY) return;
			keyProblem().then(problem =>
				problem ? console.error(`/delay: ${problem}`) : console.log("/delay: the schedule helper accepts the bot's key")
			);
		},
		async autocomplete(interaction) {
			const typed = String(interaction.options.getFocused() ?? '').toLowerCase();
			if (interaction.options.getSubcommand() === 'add') {
				const shows = todaysShows(evening()).filter(s => `${s.displayTime ?? s.time} ${s.time} ${s.name}`.toLowerCase().includes(typed));
				return interaction.respond(
					shows.slice(0, 25).map(s => ({
						name: `${s.displayTime ?? s.time} ${s.name}`.slice(0, 100),
						value: s.time
					}))
				);
			}
			await loadDelays();
			const delays = allDelaysOn(evening().key).filter(d => label(d).toLowerCase().includes(typed));
			return interaction.respond(delays.slice(0, 25).map(d => ({ name: label(d), value: d.id })));
		}
	}
];
