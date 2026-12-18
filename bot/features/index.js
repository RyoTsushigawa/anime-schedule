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
	...copyPost
];
