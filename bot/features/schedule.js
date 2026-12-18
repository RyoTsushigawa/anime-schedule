// /schedule: posts custom commands automatically on chosen weekdays and times.
// Everything can be paused at once (/schedule off) or entry by entry (/schedule toggle).
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, ChannelType, MessageFlags } from 'discord.js';
import { jsonStore } from '../data.js';
import { replyBriefly, replyLong } from '../reply.js';

// guilds: { "<guildId>": { enabled, nextId, entries: [{ id, command, day, time, channelId, enabled, reactions?, lastRun? }] } }
const store = jsonStore('schedule', { guilds: {} });
const { guilds } = store.data;

const TIMEZONE = process.env.TIMEZONE || 'Europe/Berlin';
// If the bot was offline at the scheduled time, it still posts if it comes back within this window.
const CATCH_UP_MINUTES = 60;

const DAYS = {
	mon: 'Montag',
	tue: 'Dienstag',
	wed: 'Mittwoch',
	thu: 'Donnerstag',
	fri: 'Freitag',
	sat: 'Samstag',
	sun: 'Sonntag',
	daily: 'Jeden Tag'
};

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const guildData = guildId => (guilds[guildId] ??= { enabled: true, nextId: 1, entries: [] });

const nowFmt = new Intl.DateTimeFormat('en-US', {
	timeZone: TIMEZONE,
	weekday: 'short',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

// Current weekday ("mon"), date ("2026-10-09") and minutes since midnight in TIMEZONE.
export function now(timestamp = Date.now()) {
	const parts = Object.fromEntries(nowFmt.formatToParts(new Date(timestamp)).map(p => [p.type, p.value]));
	return {
		day: parts.weekday.toLowerCase(),
		date: `${parts.year}-${parts.month}-${parts.day}`,
		minutes: Number(parts.hour) * 60 + Number(parts.minute)
	};
}

// "18:00", "18", "6.30" → "18:00" / "06:30"; null if it isn't a time.
export function parseTime(input) {
	const match = String(input)
		.trim()
		.match(/^(\d{1,2})(?:[:.](\d{2}))?(?:\s*uhr)?$/i);
	if (!match) return null;
	const [h, m] = [Number(match[1]), Number(match[2] ?? 0)];
	return h < 24 && m < 60 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : null;
}

const toMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

const describe = (e, data) =>
	`${e.enabled && data.enabled ? '✅' : '⏸️'} **#${e.id}** · /${e.command} · ${DAYS[e.day]} ${e.time} Uhr · <#${e.channelId}>` +
	(e.reactions?.length ? ` · ${e.reactions.join(' ')}` : '');

export async function runDue(context, timestamp = Date.now()) {
	const { client, postCustomCommand } = context;
	const current = now(timestamp);
	const yesterday = new Date(current.date + 'T12:00:00Z');
	yesterday.setUTCDate(yesterday.getUTCDate() - 1);
	const candidates = [
		current,
		{
			day: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][yesterday.getUTCDay()],
			date: yesterday.toISOString().slice(0, 10),
			minutes: current.minutes + 1440
		}
	];
	for (const [guildId, data] of Object.entries(guilds)) {
		if (!data.enabled || !client.guilds.cache.has(guildId)) continue;
		for (const entry of data.entries) {
			if (!entry.enabled) continue;
			const due = candidates.find(({ day, date, minutes }) => {
				const late = minutes - toMinutes(entry.time);
				return (
					entry.lastRun !== date &&
					(!entry.createdOn || date >= entry.createdOn) &&
					(entry.day === 'daily' || entry.day === day) &&
					late >= 0 &&
					late <= CATCH_UP_MINUTES
				);
			});
			if (!due) continue;

			try {
				const channel = await client.channels.fetch(entry.channelId);
				if (!channel) throw new Error('The scheduled channel no longer exists');
				// A failed lookup can retry; once posting starts, do not risk duplicate posts.
				if (entry.lastRun === due.date) continue;
				entry.lastRun = due.date;
				store.save();
				if (!(await postCustomCommand(channel, entry.command, entry.reactions)))
					console.warn(`Schedule #${entry.id}: /${entry.command} doesn't exist anymore, skipped.`);
			} catch (e) {
				console.error(`Schedule #${entry.id} (/${entry.command}) failed:`, e.message);
			}
		}
	}
}

const entryOption = { name: 'entry', description: 'Entry', type: Opt.Integer, required: true, autocomplete: true };

export default [
	{
		data: {
			name: 'schedule',
			description: 'Automatic posts',
			default_member_permissions: String(Perm.ManageGuild),
			options: [
				{
					name: 'add',
					description: 'New post',
					type: Opt.Subcommand,
					options: [
						{ name: 'command', description: 'Command', type: Opt.String, required: true, autocomplete: true },
						{
							name: 'day',
							description: 'Day',
							type: Opt.String,
							required: true,
							choices: Object.entries(DAYS).map(([value, name]) => ({ name, value }))
						},
						{ name: 'time', description: 'e.g. 18:00', type: Opt.String, required: true, max_length: 10 },
						{
							name: 'channel',
							description: 'Channel',
							type: Opt.Channel,
							required: true,
							channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement]
						},
						{ name: 'reactions', description: 'Reactions', type: Opt.String, max_length: 200 }
					]
				},
				{ name: 'remove', description: 'Delete entry', type: Opt.Subcommand, options: [entryOption] },
				{ name: 'toggle', description: 'Pause/resume entry', type: Opt.Subcommand, options: [entryOption] },
				{ name: 'on', description: 'Resume all', type: Opt.Subcommand },
				{ name: 'off', description: 'Pause all', type: Opt.Subcommand },
				{ name: 'list', description: 'Show entries', type: Opt.Subcommand }
			]
		},

		async execute(interaction, { checkEmojis, customCommands }) {
			const sub = interaction.options.getSubcommand();
			const data = guildData(interaction.guildId);

			if (sub === 'list') {
				const lines = data.entries.map(e => describe(e, data));
				return replyLong(
					interaction,
					(data.enabled ? '**Automatic posts are on.**' : '⏸️ **Automatic posts are paused.** Turn them back on with `/schedule on`.') +
						'\n\n' +
						(lines.length ? lines.join('\n') : 'No entries yet. Add one with `/schedule add`.')
				);
			}

			if (sub === 'on' || sub === 'off') {
				data.enabled = sub === 'on';
				store.save();
				return replyBriefly(
					interaction,
					data.enabled ? '✅ Automatic posts are on.' : '⏸️ Automatic posts are paused. Your entries are kept.'
				);
			}

			if (sub === 'add') {
				const command = interaction.options.getString('command').replace(/^\//, '').toLowerCase();
				if (!customCommands().some(c => c.name === command)) return interaction.reply(ephemeral(`There is no custom command /${command}.`));
				const time = parseTime(interaction.options.getString('time'));
				if (!time) return interaction.reply(ephemeral("I couldn't read that time. Use something like `18:00`."));

				let reactions;
				const reactionInput = interaction.options.getString('reactions');
				if (reactionInput) {
					const result = checkEmojis(reactionInput, interaction.guild);
					if (result.error) return interaction.reply(ephemeral(result.error));
					reactions = result.emojis;
				}

				const entry = {
					id: data.nextId++,
					command,
					day: interaction.options.getString('day'),
					time,
					channelId: interaction.options.getChannel('channel').id,
					enabled: true,
					reactions
				};
				// Don't post right away if today's time has already passed.
				const current = now();
				entry.createdOn = current.date;
				if ((entry.day === 'daily' || entry.day === current.day) && toMinutes(time) <= current.minutes) entry.lastRun = current.date;
				data.entries.push(entry);
				store.save();
				return replyBriefly(
					interaction,
					`Added: ${describe(entry, data)}` + (data.enabled ? '' : '\n(All automatic posts are currently paused.)')
				);
			}

			const entry = data.entries.find(e => e.id === interaction.options.getInteger('entry'));
			if (!entry) return interaction.reply(ephemeral("I couldn't find that entry. See `/schedule list`."));

			if (sub === 'remove') {
				data.entries.splice(data.entries.indexOf(entry), 1);
				store.save();
				return replyBriefly(interaction, `Deleted schedule entry #${entry.id} (/${entry.command}).`);
			}

			// toggle
			entry.enabled = !entry.enabled;
			store.save();
			return replyBriefly(interaction, `${entry.enabled ? '✅ Resumed' : '⏸️ Paused'}: ${describe(entry, data)}`);
		},

		async autocomplete(interaction, { customCommands }) {
			const focused = interaction.options.getFocused(true);
			const typed = String(focused.value).toLowerCase();
			if (focused.name === 'command') {
				return interaction.respond(
					customCommands()
						.filter(c => c.name.includes(typed))
						.slice(0, 25)
						.map(c => ({ name: '/' + c.name, value: c.name }))
				);
			}
			const data = guildData(interaction.guildId);
			await interaction.respond(
				data.entries
					.map(e => ({ name: `#${e.id} · /${e.command} · ${DAYS[e.day]} ${e.time}${e.enabled ? '' : ' (paused)'}`, value: e.id }))
					.filter(c => c.name.toLowerCase().includes(typed))
					.slice(0, 25)
			);
		},

		// Called by the bot's shared clock right after the start of every minute, so posts go out on time.
		everyMinute: runDue
	}
];
