// All built-in commands. Each entry has:
//   data            the slash command definition (or a message command: type Message, no description)
//   execute         handles the command
//   autocomplete    (optional) answers autocomplete options
//   modalPrefix     (optional) custom_id prefix of pop-ups this command opens
//   modal           (optional) handles those pop-ups
//   buttonPrefix    (optional) custom_id prefix of buttons it posts
//   button          (optional) handles those buttons
//   init            (optional) runs once when the bot is ready
//   everyMinute     (optional) runs right after the start of every minute (one shared clock)
//   onShutdown      (optional) runs when the bot is stopped cleanly
//   onMessageDelete / onChannelDelete (optional) cleanup hooks
// Handlers get (interaction, { client, checkEmojis, hasMessageContent, postCustomCommand, rememberPost, reloadCommands, customCommands, customMessage }).
import info from './info.js';
import utility from './utility.js';
import rolebuttons from './rolebuttons.js';
import tickets from './tickets.js';
import wheel from './wheel.js';
import post from './post.js';
import schedule from './schedule.js';
import status from './status.js';
import today from './today.js';
import anime from './anime.js';
import delay from './delay.js';
import absent from './absent.js';
import absentMessage from './absent-message.js';
import shiftPlan from './shift-plan.js';
import settings from './settings.js';
import weekCommands from './week-commands.js';
import copyPost from './copy-post.js';
import week from './week.js';
import planCheck from './plan-check.js';
import { ApplicationCommandType, ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { replyLong } from '../reply.js';

// B14 /hilfe: every command of this server (the built-in ones and your own) with its one-line description, only for you
export function formatHelp(commands) {
	const lines = [];
	for (const c of commands) {
		if (c.type === ApplicationCommandType.User || c.type === ApplicationCommandType.Message) {
			lines.push(`**${c.name}** (Rechtsklick › Apps)`);
			continue;
		}
		const subs = (c.options ?? []).flatMap(o =>
			o.type === Opt.SubcommandGroup
				? (o.options ?? []).map(s => [`${o.name} ${s.name}`, s.description])
				: o.type === Opt.Subcommand
					? [[o.name, o.description]]
					: []
		);
		if (subs.length) lines.push(...subs.map(([name, d]) => `\`/${c.name} ${name}\` ${d}`));
		else lines.push(`\`/${c.name}\` ${c.description}`);
	}
	return ['**Befehle**', ...lines.sort((a, b) => a.localeCompare(b, 'de'))].join('\n');
}

const help = {
	data: { name: 'hilfe', description: 'Alle Befehle kurz erklärt (nur für dich)' },
	async execute(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const commands = await interaction.guild.commands.fetch();
		await replyLong(interaction, formatHelp([...commands.values()]));
	}
};

export default [
	...info,
	...utility,
	...rolebuttons,
	...tickets,
	...wheel,
	...post,
	...schedule,
	...status,
	...today,
	...anime,
	...delay,
	...absent,
	...absentMessage,
	...shiftPlan,
	...settings,
	...weekCommands,
	...copyPost,
	...week,
	...planCheck,
	help
];
