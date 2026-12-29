// /post: posts several custom commands in one go, e.g. "montag dienstag".
// Each one is its own message, with its own reactions and buttons, in the order given. The newest
// copy of each is remembered: editing the command later edits that message (bot.js).
import { ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { editReplyBriefly, replyLong } from '../reply.js';

const MAX_AT_ONCE = 10;
const SEPARATORS = /[\s,+;&]+/;

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

// "montag, /Dienstag + montag" → ["montag", "dienstag"]
export const splitNames = input => [
	...new Set(
		String(input)
			.toLowerCase()
			.split(SEPARATORS)
			.map(n => n.replace(/^\//, ''))
			.filter(Boolean)
	)
];

export default [
	{
		data: {
			name: 'post',
			description: 'Post several custom commands',
			options: [
				{ name: 'commands', description: 'e.g. montag dienstag', type: Opt.String, required: true, autocomplete: true, max_length: 400 },
				{ name: 'private', description: 'Only for you', type: Opt.Boolean }
			]
		},

		async execute(interaction, { customCommands, postCustomCommand, customMessage, rememberPost }) {
			const names = splitNames(interaction.options.getString('commands'));
			const known = customCommands().map(c => c.name);
			const unknown = names.filter(n => !known.includes(n));
			if (!names.length) return interaction.reply(ephemeral('Name at least one command, e.g. `montag dienstag`.'));
			if (unknown.length)
				return interaction.reply(
					ephemeral(
						`${unknown.map(n => `/${n}`).join(', ')} ${unknown.length === 1 ? "isn't a custom command" : "aren't custom commands"}. Nothing was posted.`
					)
				);
			if (names.length > MAX_AT_ONCE) return interaction.reply(ephemeral(`At most ${MAX_AT_ONCE} at once.`));

			if (interaction.options.getBoolean('private')) {
				const [first, ...rest] = names.map(customMessage);
				await interaction.reply({ ...first, flags: MessageFlags.Ephemeral });
				for (const message of rest) await interaction.followUp({ ...message, flags: MessageFlags.Ephemeral });
				return;
			}

			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const failed = [];
			for (const name of names) {
				try {
					// the newest copy stays editable: changing the command later edits it
					rememberPost(name, await postCustomCommand(interaction.channel, name));
				} catch (e) {
					failed.push(`/${name} (${e.message})`);
				}
			}
			if (failed.length)
				return replyLong(interaction, `Posted ${names.length - failed.length} of ${names.length}. These failed: ${failed.join(', ')}`);
			await editReplyBriefly(interaction, `Posted ${names.map(n => `/${n}`).join(', ')}.`);
		},

		// Completes the name being typed: after "montag, die" it suggests "montag, dienstag".
		async autocomplete(interaction, { customCommands }) {
			const typed = interaction.options.getFocused();
			const cut = typed.search(/[^\s,+;&]*$/);
			const before = typed.slice(0, cut);
			const partial = typed.slice(cut).toLowerCase().replace(/^\//, '');
			const chosen = splitNames(before);
			const options = customCommands()
				.map(c => c.name)
				.filter(n => !chosen.includes(n) && n.includes(partial))
				.sort((a, b) => b.startsWith(partial) - a.startsWith(partial) || a.localeCompare(b));
			const prefix = before && !/[\s,+;&]$/.test(before) ? before + ' ' : before;
			// Discord allows at most 100 characters per suggestion.
			await interaction.respond(
				options
					.slice(0, 25)
					.map(n => prefix + n)
					.filter(text => text.length <= 100)
					.map(text => ({ name: text, value: text }))
			);
		}
	}
];
