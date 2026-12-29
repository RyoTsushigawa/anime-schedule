// All built-in commands. Each entry has:
//   data            the slash command definition (or a message command: type Message, no description)
//   execute         handles the command
//   autocomplete    (optional) answers autocomplete options
//   modalPrefix     (optional) custom_id prefix of pop-ups this command opens
//   modal           (optional) handles those pop-ups
//   buttonPrefix    (optional) custom_id prefix of buttons it posts
//   button          (optional) handles those buttons (and select menus with that prefix)
//   init            (optional) runs once when the bot is ready
//   everyMinute     (optional) runs right after the start of every minute (one shared clock)
//   onShutdown      (optional) runs when the bot is stopped cleanly
//   onMessageDelete / onChannelDelete (optional) cleanup hooks
//   onAuditEntry    (optional) gets every new entry of a server's audit log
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
import planHistory from './plan-history.js';
import move from './move.js';
import spruch from './spruch.js';
import cases from './cases.js';
import quiz from './quiz.js';
import strichliste from './strichliste.js';
import { ApplicationCommandType, ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';
import { replyLong } from '../reply.js';

// B14 /hilfe: every command of this server (the built-in ones and your own) with its one-line description, only for you.
// G11: grouped by what it is for, with an example for the ones people use most
const HELP_GROUPS = [
	[
		'Plan',
		[
			'heute',
			'woche',
			'abgleich',
			'planänderungen',
			'verschieben',
			'anime',
			'tagesbefehle',
			'montag',
			'dienstag',
			'mittwoch',
			'donnerstag',
			'freitag',
			'samstag',
			'sonntag'
		]
	],
	['Abwesend und Verspätung', ['abwesend', 'delay', 'Abwesend eintragen', 'Als Schichtplan merken', 'Name zuordnen']],
	[
		'Server',
		['info', 'server', 'post', 'schedule', 'rolebuttons', 'tickets', 'ticket', 'wheel', 'spruch', 'tools', 'Als Befehl übernehmen']
	],
	['Spaß', ['quiz', 'strich', 'strichliste']],
	['Moderation', ['fallakte', 'befristet']],
	['Einstellungen', ['settings', 'status', 'hilfe']]
];
const HELP_EXAMPLES = {
	heute: '/heute',
	woche: '/woche',
	'abwesend add': '/abwesend add day:morgen from_time:21:00',
	'abwesend wiederkehrend': '/abwesend wiederkehrend tage:Mo, Mi from_time:21:00',
	'delay add': '/delay add minutes:15 reason:Essen',
	anime: '/anime titel:Frieren',
	strich: '/strich was:Kumiko sagt GEH',
	'befristet rolle': '/befristet rolle person:@Gast rolle:@Besuch dauer:7 Tage'
};
export function formatHelp(commands) {
	const groups = new Map([...HELP_GROUPS.map(([g]) => [g, []]), ['Eigene Befehle', []]]);
	const groupOf = name => HELP_GROUPS.find(([, names]) => names.includes(name))?.[0] || 'Eigene Befehle';
	for (const c of commands) {
		const list = groups.get(groupOf(c.name));
		if (c.type === ApplicationCommandType.User || c.type === ApplicationCommandType.Message) {
			list.push(`**${c.name}** (Rechtsklick › Apps)`);
			continue;
		}
		const subs = (c.options ?? []).flatMap(o =>
			o.type === Opt.SubcommandGroup
				? (o.options ?? []).map(s => [`${o.name} ${s.name}`, s.description])
				: o.type === Opt.Subcommand
					? [[o.name, o.description]]
					: []
		);
		const line = (name, d) => {
			const key = name ? `${c.name} ${name}` : c.name;
			return `\`/${key}\` ${d}${HELP_EXAMPLES[key] && HELP_EXAMPLES[key] !== '/' + key ? `\n  z. B. \`${HELP_EXAMPLES[key]}\`` : ''}`;
		};
		if (subs.length) list.push(...subs.map(([name, d]) => line(name, d)));
		else list.push(line('', c.description));
	}
	return [...groups]
		.filter(([, lines]) => lines.length)
		.map(([g, lines]) => [`**${g}**`, ...lines.sort((a, b) => a.localeCompare(b, 'de'))].join('\n'))
		.join('\n\n');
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
	...planHistory,
	...move,
	...spruch,
	...cases,
	...quiz,
	...strichliste,
	help
];
