// Small stand-in for KonkenBoten's custom commands, embeds and auto-reactions.
// Each entry in commands.json becomes a slash command that posts text and/or an embed,
// optionally with reactions and buttons that toggle roles. Everything can be configured
// from Discord with /customcommand and /autoreact. Edits to commands.json made by hand
// are picked up automatically too.
import './env.js'; // must stay first: loads .env before the other files read their settings
import { watch, writeFileSync } from 'node:fs';
import {
	Client,
	GatewayIntentBits,
	Partials,
	Options,
	MessageFlags,
	ApplicationCommandOptionType,
	PermissionFlagsBits,
	ChannelType
} from 'discord.js';
import {
	COMMANDS_FILE,
	MANAGE_COMMAND,
	AUTOREACT_COMMAND,
	readCommands,
	saveCommand,
	deleteCommand,
	validateName,
	validateCommand,
	parseEmojis,
	listAutoReact,
	getAutoReactRules,
	addAutoReactRule,
	removeAutoReactRules,
	parseWords,
	reactionsFor,
	reserveNames
} from './store.js';
import features from './features/index.js';
import { antiSpamOn, readPackageVersion } from './features/settings.js';
import { jsonStore } from './data.js';
import { postedMessages } from './features/posted.js';
import { replyBriefly, replyLong, removeLater } from './reply.js';
import { moderate } from './features/moderation.js';
import { selfRoleProblem, roleChangeError } from './roles.js';

reserveNames(features.map(f => f.data.name));

let commands = [];

function loadCommands() {
	try {
		const parsed = readCommands();
		if (!Array.isArray(parsed)) throw new Error('commands.json must be a list [ ... ]');
		// A broken entry (or one that clashes with a built-in command) is skipped with a warning,
		// so one bad command can't stop the whole bot from starting.
		const seen = new Set();
		commands = parsed.filter(c => {
			const problem =
				validateCommand(c) ??
				(seen.has(c.name) ? 'duplicate name' : null) ??
				(seen.size + features.length + 2 >= 100 ? 'Discord allows 100 slash commands total' : null);
			if (problem) console.warn(`Skipping custom command "${c?.name ?? '?'}": ${problem}`);
			else seen.add(c.name);
			return !problem;
		});
		console.log(`Loaded ${commands.length} command(s): ${commands.map(c => '/' + c.name).join(', ')}`);
		return true;
	} catch (e) {
		console.error('Could not load commands.json:', e.message);
		return false;
	}
}

const commandNameOption = description => ({
	name: 'name',
	description,
	type: ApplicationCommandOptionType.String,
	required: true,
	autocomplete: true
});

// The management commands are for members with Manage Server by default;
// admins can change that under Server Settings → Integrations.
const manageDefinition = {
	name: MANAGE_COMMAND,
	description: 'Custom commands',
	default_member_permissions: String(PermissionFlagsBits.ManageGuild),
	dm_permission: false,
	options: [
		{ name: 'add', description: 'New command', type: ApplicationCommandOptionType.Subcommand },
		// one form can't hold both (Discord: five fields), so `part` picks; by default the embed if there is one
		{
			name: 'edit',
			description: 'Edit command',
			type: ApplicationCommandOptionType.Subcommand,
			options: [
				commandNameOption('Command (a new name with part Embed creates one)'),
				{
					name: 'part',
					description: 'Which part (default: the embed if it has one)',
					type: ApplicationCommandOptionType.String,
					choices: [
						{ name: 'Embed (title, text, colour, images, footer)', value: 'embed' },
						{ name: 'Message, reactions, name', value: 'text' }
					]
				}
			]
		},
		{
			name: 'delete',
			description: 'Delete command',
			type: ApplicationCommandOptionType.Subcommand,
			options: [commandNameOption('Command')]
		}
	]
};

const autoReactDefinition = {
	name: AUTOREACT_COMMAND,
	description: 'Auto reactions',
	default_member_permissions: String(PermissionFlagsBits.ManageGuild),
	dm_permission: false,
	options: [
		{
			name: 'add',
			description: 'Add a rule',
			type: ApplicationCommandOptionType.Subcommand,
			options: [
				{
					name: 'channel',
					description: 'Channel',
					type: ApplicationCommandOptionType.Channel,
					required: true,
					channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice]
				},
				{ name: 'emojis', description: 'Emojis', type: ApplicationCommandOptionType.String, required: true },
				{
					name: 'from',
					description: 'Whose messages',
					type: ApplicationCommandOptionType.String,
					choices: [
						{ name: 'Only people', value: 'humans' },
						{ name: 'Only bots', value: 'bots' },
						{ name: 'Everyone', value: 'everyone' }
					]
				},
				{ name: 'user', description: 'Only from', type: ApplicationCommandOptionType.User },
				{ name: 'words', description: 'Trigger words, comma-separated', type: ApplicationCommandOptionType.String, max_length: 500 }
			]
		},
		{
			name: 'remove',
			description: 'Remove rules',
			type: ApplicationCommandOptionType.Subcommand,
			options: [
				{ name: 'channel', description: 'Channel', type: ApplicationCommandOptionType.Channel, required: true },
				{ name: 'rule', description: 'Rule (empty = all)', type: ApplicationCommandOptionType.Integer, min_value: 1, autocomplete: true }
			]
		},
		{ name: 'list', description: 'Show rules', type: ApplicationCommandOptionType.Subcommand }
	]
};

const describeRule = rule => {
	const from = { everyone: 'everyone', humans: 'people', bots: 'bots' }[rule.from] ?? `<@${rule.from}>`;
	const words = rule.words?.length ? `containing ${rule.words.map(w => `"${w}"`).join(' or ')}` : 'any message';
	return `${rule.emojis.join(' ')}  ·  from ${from}  ·  ${words}`;
};

const slashDefinitions = () => [
	manageDefinition,
	autoReactDefinition,
	...features.map(f => ({ dm_permission: false, ...f.data })),
	// a custom command named like a built-in one (e.g. made before /woche or /hilfe existed) would make Discord refuse the whole list
	...commands
		.filter(c => !features.some(f => f.data.name === c.name))
		.map(c => ({
			name: c.name,
			description: c.description || c.name,
			options: [
				{
					name: 'private',
					type: ApplicationCommandOptionType.Boolean,
					description: 'Only for you',
					required: false
				}
			],
			dm_permission: false
		}))
];

// Discord rejects empty "value"s in modals, so only set them when there is something to prefill.
const textInput = (custom_id, label, style, max_length, placeholder, value) => ({
	type: 1,
	components: [{ type: 4, custom_id, label, style, max_length, required: custom_id === 'name', placeholder, ...(value ? { value } : {}) }]
});

// Pop-up with name, message and reactions, prefilled when editing.
// The original name rides along in the custom_id so a rename knows what to replace.
const editorModal = existing => ({
	custom_id: 'cc-modal:' + (existing?.name ?? ''),
	title: existing ? `Edit /${existing.name}` : 'New command',
	components: [
		textInput('name', 'Command name', 1, 32, 'rules', existing?.name),
		textInput('text', 'Message', 2, 2000, existing?.embed ? 'Optional: text above the embed' : 'What the bot should post', existing?.text),
		textInput('reactions', 'Reactions (optional)', 1, 200, 'e.g. ✅ ❌', existing?.reactions?.join(' ')),
		textInput('description', 'Description in the command list (optional)', 1, 100, 'Default: the command name', existing?.description)
	]
});

const embedModal = (name, embed) => ({
	custom_id: 'cc-embed:' + name,
	title: `Embed for /${name}`,
	components: [
		textInput('title', 'Title', 1, 256, 'Optional', embed?.title),
		textInput('description', 'Description', 2, 4000, 'Supports **bold**, links, mentions...', embed?.description),
		textInput('color', 'Colour (hex)', 1, 7, '#dbad11', embed?.color && '#' + embed.color),
		// two lines in one field (a modal holds only five): the big image, then the small one top right
		textInput(
			'image',
			'Images: big one, 2nd line small top right',
			2,
			1000,
			'https://... (a GIF needs its direct .gif link)\nhttps://... (optional, top right)',
			(embed?.image || embed?.thumbnail) && [embed.image || '', embed.thumbnail || ''].join('\n')
		),
		textInput('footer', 'Footer', 1, 1000, 'Small text at the bottom', embed?.footer?.text)
	]
});

// Puts text in a code block so it can be copied back, without breaking on ``` inside it.
const asCodeBlock = text => '```\n' + text.replaceAll('```', '`​``').slice(0, 1800) + '\n```';

// Checks typed emojis: returns { emojis } or { error }.
// Accepts ✅, :white_check_mark:, server emojis by :name: and <:name:id>.
// Server emojis only work if the bot is in the server they come from; this server's own come first.
function checkEmojis(input, guild) {
	const findServerEmoji = name =>
		(guild?.emojis.cache.find(e => e.name === name) ?? client.emojis.cache.find(e => e.name === name))?.toString() ?? null;
	const { emojis, invalid } = parseEmojis(input, findServerEmoji);
	if (invalid.length) return { error: `Not an emoji: ${invalid.join(' ')}` };
	const unusable = emojis.filter(e => /^<a?:\w+:(\d+)>$/.test(e) && !client.emojis.cache.has(e.match(/(\d+)>$/)[1]));
	if (unusable.length) return { error: `The bot can't use ${unusable.join(' ')} (it has to be from a server the bot is in)` };
	if (emojis.length > 20) return { error: 'Discord allows at most 20 reactions per message' };
	return { emojis };
}

async function reactAll(message, emojis) {
	for (const emoji of emojis) await message.react(emoji);
}

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral });

// Shows the saved command privately, the way it will look (without pinging anyone).
// Like the confirmation before it, the preview removes itself after a few seconds.
async function sendPreview(interaction, name) {
	const c = readCommands().find(c => c.name === name);
	if (!c) return;
	const preview = await interaction.followUp({
		...buildMessage(c),
		content:
			[c.text, c.reactions?.length && `-# Reactions: ${c.reactions.join(' ')}`].filter(Boolean).join('\n').slice(0, 2000) || undefined,
		allowedMentions: { parse: [] },
		flags: MessageFlags.Ephemeral
	});
	removeLater(interaction, preview);
}

async function handleManageCommand(interaction) {
	const sub = interaction.options.getSubcommand();
	if (sub === 'add') return interaction.showModal(editorModal(null));

	const name = interaction.options.getString('name').trim().toLowerCase();
	// Read the file itself, so the pop-up never shows an outdated version.
	const existing = readCommands().find(c => c.name === name);

	const part = sub === 'edit' && (interaction.options.getString('part') ?? (existing?.embed ? 'embed' : 'text'));
	if (part === 'embed') {
		const nameError = existing ? null : validateName(name);
		if (nameError) return interaction.reply(ephemeral(nameError));
		return interaction.showModal(embedModal(name, existing?.embed));
	}

	if (!existing) return interaction.reply(ephemeral(`There is no /${name}.`));
	if (sub === 'edit') return interaction.showModal(editorModal(existing));

	if (!deleteCommand(name)) return interaction.reply(ephemeral(`There is no /${name}.`));
	reloadNow();
	await replyBriefly(interaction, `Deleted /${name}.`);
}

async function handleEditorSubmit(interaction) {
	const original = interaction.customId.slice('cc-modal:'.length) || null;
	const name = interaction.fields.getTextInputValue('name').trim().toLowerCase();
	const text = interaction.fields.getTextInputValue('text');
	const keepText = text ? `\nHere's your text so you don't lose it:\n${asCodeBlock(text)}` : '';

	const reactions = checkEmojis(interaction.fields.getTextInputValue('reactions'), interaction.guild);
	if (reactions.error) return interaction.reply(ephemeral(`Couldn't save: ${reactions.error}` + keepText));

	const description = interaction.fields.getTextInputValue('description').trim();
	const error = saveCommand(original, { name, text, reactions: reactions.emojis, description });
	if (error) return interaction.reply(ephemeral(`Couldn't save: ${error}` + keepText));
	if (original) posted.rename(original, name);
	reloadNow();

	await replyBriefly(
		interaction,
		original
			? `Saved /${name}${original !== name ? ` (renamed from /${original})` : ''}. It updates in a few seconds. Preview:`
			: `Created /${name}. It shows up in a few seconds. Preview:`
	);
	await sendPreview(interaction, name);
}

async function handleEmbedSubmit(interaction) {
	const name = interaction.customId.slice('cc-embed:'.length);
	const existing = readCommands().find(c => c.name === name);
	const get = id => interaction.fields.getTextInputValue(id).trim();
	const [title, description, color, footer] = ['title', 'description', 'color', 'footer'].map(get);
	const [image = '', thumbnail = ''] = interaction.fields
		.getTextInputValue('image')
		.split('\n')
		.map(l => l.trim());

	if (color && !/^#?[0-9a-f]{6}$/i.test(color))
		return interaction.reply(ephemeral(`"${color}" isn't a colour. Use a hex code like #dbad11.`));
	if ([image, thumbnail].some(l => l && !/^https?:\/\/\S+$/.test(l)))
		return interaction.reply(ephemeral('Each image has to be a link starting with https://, one per line.'));

	// All fields empty removes the embed. Author and footer icon (only settable in commands.json) are kept.
	const embed = [title, description, image, thumbnail, footer].some(Boolean)
		? {
				...existing?.embed,
				title: title || undefined,
				description: description || undefined,
				color: color ? color.replace('#', '').toLowerCase() : undefined,
				image: image || undefined,
				thumbnail: thumbnail || undefined,
				footer: footer ? { ...existing?.embed?.footer, text: footer } : undefined
			}
		: null;

	const error = saveCommand(existing ? name : null, existing ? { embed } : { name, embed });
	if (error)
		return interaction.reply(
			ephemeral(`Couldn't save: ${error}` + (description ? `\nHere's your description:\n${asCodeBlock(description)}` : ''))
		);
	reloadNow();

	await replyBriefly(
		interaction,
		embed
			? `${existing ? 'Saved the embed of' : 'Created'} /${name}. It updates in a few seconds. Preview:`
			: `Removed the embed from /${name}. Preview:`
	);
	await sendPreview(interaction, name);
}

async function handleAutoReactCommand(interaction) {
	const sub = interaction.options.getSubcommand();

	if (sub === 'list') {
		const blocks = listAutoReact()
			.filter(([channelId]) => interaction.guild.channels.cache.has(channelId))
			.map(([channelId, rules]) => `<#${channelId}>\n` + rules.map((r, i) => `**${i + 1}.** ${describeRule(r)}`).join('\n'));
		const text = blocks.length ? blocks.join('\n\n') : 'No auto-react rules yet. Use `/autoreact add`.';
		return replyLong(interaction, text);
	}

	const channel = interaction.options.getChannel('channel');
	if (sub === 'remove') {
		const number = interaction.options.getInteger('rule');
		const removed = removeAutoReactRules(channel.id, number);
		if (!removed)
			return interaction.reply(
				ephemeral(number ? `${channel} has no rule ${number}. See \`/autoreact list\`.` : `There are no auto-react rules in ${channel}.`)
			);
		return replyBriefly(
			interaction,
			number ? `Removed rule ${number} from ${channel}.` : `Removed all ${removed} rule${removed === 1 ? '' : 's'} from ${channel}.`
		);
	}

	const { emojis, error } = checkEmojis(interaction.options.getString('emojis'), interaction.guild);
	if (error || !emojis.length) return interaction.reply(ephemeral(error || 'Please enter at least one emoji.'));

	const user = interaction.options.getUser('user');
	const rule = {
		emojis,
		from: user?.id ?? interaction.options.getString('from') ?? 'humans',
		words: parseWords(interaction.options.getString('words'))
	};
	const number = addAutoReactRule(channel.id, rule);

	const missing =
		channel
			.permissionsFor(interaction.guild.members.me)
			?.missing([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.AddReactions, PermissionFlagsBits.ReadMessageHistory]) ?? [];
	const warnings = [
		missing.length && `⚠️ The bot is missing these permissions in that channel: ${missing.join(', ')}`,
		rule.words.length &&
			!hasMessageContent &&
			"⚠️ The bot can't read message text yet, so word filters won't match. Turn on **Message Content Intent** for the bot in the Discord Developer Portal, then restart the bot."
	].filter(Boolean);
	const summary = `Added rule ${number} in ${channel}: ${describeRule(rule)}`;
	// Warnings need reading, so only a clean confirmation removes itself.
	if (!warnings.length) return replyBriefly(interaction, summary);
	await interaction.reply({ ...ephemeral(summary + '\n' + warnings.join('\n')), allowedMentions: { parse: [] } });
}

// Optional safety lock for test bots: ONLY_GUILD=<server id> in .env makes the bot
// ignore every other server.
const allowedGuild = guildId => !process.env.ONLY_GUILD || guildId === process.env.ONLY_GUILD;

// Loads commands.json again and re-registers right away. Called after every change the bot makes
// itself, so it never depends on the file watcher (which some servers don't report reliably).
// The watcher sees those changes too a moment later; an unchanged list isn't sent to Discord again.
let loadedList = null;
function reloadNow() {
	if (!loadCommands()) return;
	posted.update(commands);
	const list = JSON.stringify(commands);
	if (list === loadedList) return;
	loadedList = list;
	if (client.isReady()) registerAll();
}

// Sends the command list to Discord for every server, one update at a time. If another change
// comes in meanwhile, one more round runs afterwards with the newest list, so an older list can
// never arrive after a newer one and undo it.
let registering = null,
	registerAgain = false;
function registerAll() {
	if (registering) {
		registerAgain = true;
		return registering;
	}
	registering = (async () => {
		do {
			registerAgain = false;
			for (const guild of client.guilds.cache.values()) await registerCommands(guild);
		} while (registerAgain);
		registering = null;
	})();
	return registering;
}

async function registerCommands(guild) {
	if (!allowedGuild(guild.id)) return console.warn(`Ignoring ${guild.name}: ONLY_GUILD is set to another server`);
	try {
		await guild.commands.set(slashDefinitions());
		console.log(`Registered commands in ${guild.name}`);
	} catch (e) {
		console.error(`Failed to register commands in ${guild.name}:`, e.message);
	}
}

// Drops empty fields, since Discord rejects empty strings/urls in embeds.
function buildEmbed(e) {
	const embed = {
		title: e.title || undefined,
		description: e.description || undefined,
		color: parseInt(e.color || 'dbad11', 16)
	};
	if (e.author?.name) embed.author = { name: e.author.name, icon_url: e.author.icon || undefined };
	if (e.footer?.text) embed.footer = { text: e.footer.text, icon_url: e.footer.icon || undefined };
	if (e.thumbnail) embed.thumbnail = { url: e.thumbnail };
	if (e.image) embed.image = { url: e.image };
	return embed;
}

function buildMessage(c) {
	const message = c.embed ? { embeds: [buildEmbed(c.embed)] } : { content: c.text };
	if (c.embed && c.text) message.content = c.text;

	if (c.roleButtons?.length) {
		const buttons = [...c.roleButtons],
			rows = [];
		while (buttons.length) rows.push(buttons.splice(0, 5));
		message.components = rows.slice(0, 5).map(row => ({
			type: 1,
			components: row.map(b => ({ type: 2, style: 2, label: b.label, custom_id: 'toggle-role-' + b.roleId }))
		}));
	}
	return message;
}

if (!process.env.TOKEN) {
	console.error('No TOKEN found. Copy .env.example to .env and paste your bot token into it.');
	process.exit(1);
}

// Reading message text needs the privileged Message Content intent. Asking for it when it isn't
// switched on in the Developer Portal makes Discord refuse the login, so check first.
const MESSAGE_CONTENT_FLAGS = (1 << 18) | (1 << 19);
// Discord rejects requests without a "DiscordBot" user agent.
// After a reboot the network is often not up yet: wait for it (up to 5 minutes) instead of logging in
// without Message Content or failing the login, which would make pm2 restart the bot over and over.
let appFlags = null;
for (let attempt = 1; ; attempt++) {
	const res = await fetch('https://discord.com/api/v10/applications/@me', {
		headers: { Authorization: `Bot ${process.env.TOKEN}`, 'User-Agent': 'DiscordBot (https://discord.js.org, 14)' },
		signal: AbortSignal.timeout(8000),
		redirect: 'error'
	}).catch(e => e);
	if (res instanceof Response) {
		if (res.ok)
			appFlags = await res
				.json()
				.then(app => app.flags ?? 0)
				.catch(() => null);
		if (appFlags === null) console.warn(`Couldn't check the bot's intents (HTTP ${res.status}), assuming Message Content is off.`);
		break;
	}
	if (attempt === 20) {
		console.warn(`Couldn't reach Discord (${res.message}), assuming Message Content is off.`);
		break;
	}
	if (attempt === 1) console.warn(`Discord isn't reachable yet (${res.message}). Trying again every 15 seconds.`);
	await new Promise(resolve => setTimeout(resolve, 15_000));
}
const hasMessageContent = ((appFlags ?? 0) & MESSAGE_CONTENT_FLAGS) !== 0;
if (appFlags !== null && !hasMessageContent)
	console.warn(
		'Message Content Intent is off: auto-react word filters and most anti-spam rules will not work. Turn it on in the Developer Portal (Bot page) to use them.'
	);

// GuildExpressions keeps the server emoji list up to date when emojis are added or renamed.
// Partial messages let features hear about deletions of messages sent before the bot started.
const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		GatewayIntentBits.GuildMessages,
		GatewayIntentBits.GuildExpressions,
		GatewayIntentBits.GuildModeration, // the audit log for /fallakte; not a privileged intent
		...(hasMessageContent ? [GatewayIntentBits.MessageContent] : [])
	],
	partials: [Partials.Message],
	// The bot reads messages through the API when it needs them, so it doesn't have to keep
	// many in memory. Disabling unused caches and sweeping old entries keeps RAM usage minimal.
	makeCache: Options.cacheWithLimits({
		...Options.DefaultMakeCacheSettings,
		AutoModerationRuleManager: 0,
		GuildBanManager: 0,
		GuildInviteManager: 0,
		GuildMemberManager: { maxSize: 100, keepOverLimit: member => member.id === member.client.user.id },
		GuildScheduledEventManager: 0,
		GuildStickerManager: 0,
		MessageManager: 10,
		PresenceManager: 0,
		ReactionManager: 0,
		ReactionUserManager: 0,
		StageInstanceManager: 0,
		ThreadMemberManager: 0,
		VoiceStateManager: 0
	}),
	sweepers: {
		...Options.DefaultSweeperSettings,
		messages: { interval: 900, lifetime: 600 },
		users: { interval: 3600, filter: () => user => user.id !== user.client.user.id }
	}
});

// Handed to every feature handler as its second argument.
// /post's newest copy of each command is edited when the command changes (features/posted.js)
const posted = postedMessages(
	jsonStore('posted', {}),
	c => buildMessage(c),
	async (channelId, messageId) => (await client.channels.fetch(channelId)).messages.fetch(messageId)
);
const rememberPost = (name, message) =>
	posted.remember(
		commands.find(c => c.name === name),
		message
	);

// Posts a custom command into a channel, like a member using it would, then adds reactions
// (the given ones, or the command's own). Returns false if the command doesn't exist.
async function postCustomCommand(channel, name, reactions) {
	const c = commands.find(c => c.name === name);
	if (!c) return false;
	const sent = await channel.send(buildMessage(c));
	await reactAll(sent, reactions ?? c.reactions ?? []);
	return sent;
}

// One shared clock for everything that runs on time (schedule, status): it wakes up
// right after the start of every minute and runs each feature's everyMinute in turn.
// G14: proof of life for auto-update.sh: this version is logged in to Discord and its clock runs (written each
// minute; the update's health check reads it instead of only asking pm2 whether the process exists)
function writeAlive() {
	try {
		writeFileSync(
			new URL('.alive', import.meta.url),
			JSON.stringify({ version: readPackageVersion(), at: new Date().toISOString(), ready: client.isReady(), ping: client.ws.ping })
		);
	} catch {}
}
function startClock() {
	const tick = async () => {
		writeAlive();
		for (const f of features) {
			if (!f.everyMinute) continue;
			try {
				await f.everyMinute(featureContext);
			} catch (e) {
				console.error(`${f.data.name} (every minute) failed:`, e.message);
			}
		}
		setTimeout(tick, 60_000 - (Date.now() % 60_000) + 1000);
	};
	tick();
}

// Logs out cleanly when pm2 or Ctrl+C stops the bot.
function shutdown() {
	for (const f of features) {
		try {
			f.onShutdown?.();
		} catch {}
	}
	client.destroy().finally(() => process.exit(0));
}

const featureContext = {
	client,
	checkEmojis,
	hasMessageContent,
	postCustomCommand,
	rememberPost,
	reloadCommands: () => reloadNow(),
	customCommands: () => commands,
	// The message a custom command posts, without sending it (null if it doesn't exist).
	customMessage: name => {
		const c = commands.find(c => c.name === name);
		return c ? buildMessage(c) : null;
	}
};

client.once('clientReady', async () => {
	console.log(`Logged in as ${client.user.tag}`);
	// Not awaited: if Discord makes the bot wait before accepting the command list, scheduled
	// posts and the status still start on time.
	registerAll();
	for (const f of features) await f.init?.(featureContext);
	startClock();
});

client.on('guildCreate', registerCommands);

// Discord drops the connection now and then; discord.js reconnects by itself. Logged so pm2 logs show gaps.
client.on('shardReconnecting', () => console.log('Connection to Discord lost, reconnecting...'));
client.on('shardResume', (id, replayed) => console.log(`Reconnected to Discord (${replayed} missed events replayed)`));
client.on('shardError', error => console.warn('Discord connection error:', error.message));
// Discord only ends the connection for good when the token or the intents are no longer accepted.
// discord.js then stays offline without exiting, so pm2 would see a healthy bot: restart instead,
// which also checks the intents again.
client.on('shardDisconnect', event => {
	console.error(`Discord closed the connection for good (code ${event.code}). Restarting.`);
	process.exit(1);
});

client.on('messageDelete', message => {
	if (!message.guildId || !allowedGuild(message.guildId)) return;
	for (const f of features) f.onMessageDelete?.(message, featureContext);
});

client.on('messageUpdate', (oldMessage, newMessage) => {
	if (!newMessage.guildId || !allowedGuild(newMessage.guildId)) return;
	for (const f of features) f.onMessageUpdate?.(oldMessage, newMessage, featureContext);
});

client.on('channelDelete', channel => {
	if (!channel.guildId || !allowedGuild(channel.guildId)) return;
	for (const f of features) f.onChannelDelete?.(channel, featureContext);
});

client.on('guildAuditLogEntryCreate', (entry, guild) => {
	if (!allowedGuild(guild.id)) return;
	for (const f of features) f.onAuditEntry?.(entry, guild);
});

client.on('messageCreate', async message => {
	if (!message.inGuild() || message.system || !allowedGuild(message.guildId)) return;
	if (antiSpamOn(message.guildId)) moderate(message).catch(e => console.error('Anti-spam failed:', e.message));
	if (!getAutoReactRules(message.channelId).length) return;

	// Bot messages often put their text in embeds, so those count too.
	const embedText = message.embeds.flatMap(e => [
		e.title,
		e.description,
		e.author?.name,
		e.footer?.text,
		...e.fields.flatMap(f => [f.name, f.value])
	]);
	const emojis = reactionsFor(message.channelId, {
		authorId: message.author.id,
		isBot: message.author.bot,
		text: [message.content, ...embedText].filter(Boolean).join('\n')
	});
	if (emojis.length) await reactAll(message, emojis).catch(e => console.error(`Auto-react in #${message.channel.name} failed:`, e.message));
});

client.on('interactionCreate', async interaction => {
	if (!interaction.inGuild() || !allowedGuild(interaction.guildId)) return;

	if (interaction.isAutocomplete() && interaction.commandName === AUTOREACT_COMMAND) {
		const rules = getAutoReactRules(interaction.options.get('channel')?.value);
		return interaction
			.respond(
				rules.slice(0, 25).map((rule, i) => ({
					name: `${i + 1}. ${describeRule(rule)}`.slice(0, 100),
					value: i + 1
				}))
			)
			.catch(() => {});
	}

	if (interaction.isAutocomplete() && interaction.commandName === MANAGE_COMMAND) {
		const typed = interaction.options.getFocused().toLowerCase();
		return interaction
			.respond(
				commands
					.filter(c => c.name.includes(typed))
					.slice(0, 25)
					.map(c => ({ name: '/' + c.name, value: c.name }))
			)
			.catch(() => {});
	}

	if (interaction.isModalSubmit() && interaction.customId.startsWith('cc-modal:'))
		return handleEditorSubmit(interaction).catch(e => console.error('Saving command failed:', e.message));

	if (interaction.isModalSubmit() && interaction.customId.startsWith('cc-embed:'))
		return handleEmbedSubmit(interaction).catch(e => console.error('Saving embed failed:', e.message));

	if (interaction.isChatInputCommand() && interaction.commandName === MANAGE_COMMAND)
		return handleManageCommand(interaction).catch(e => console.error(`/${MANAGE_COMMAND} failed:`, e.message));

	if (interaction.isChatInputCommand() && interaction.commandName === AUTOREACT_COMMAND)
		return handleAutoReactCommand(interaction).catch(e => console.error(`/${AUTOREACT_COMMAND} failed:`, e.message));

	// Built-in features: find the one this interaction belongs to and the matching handler.
	const [feature, handler] = interaction.isChatInputCommand()
		? [features.find(f => f.data.name === interaction.commandName), 'execute']
		: interaction.isContextMenuCommand()
			? [features.find(f => f.data.name === interaction.commandName), 'execute']
			: interaction.isAutocomplete()
				? [features.find(f => f.data.name === interaction.commandName && f.autocomplete), 'autocomplete']
				: interaction.isModalSubmit()
					? [features.find(f => f.modalPrefix && interaction.customId.startsWith(f.modalPrefix)), 'modal']
					: interaction.isButton() || interaction.isStringSelectMenu()
						? [features.find(f => f.buttonPrefix && interaction.customId.startsWith(f.buttonPrefix)), 'button']
						: [];
	if (feature) {
		const run = feature[handler].bind(feature);
		if (handler === 'autocomplete') return run(interaction, featureContext).catch(() => {});
		return run(interaction, featureContext).catch(async e => {
			console.error(`${feature.data.name} (${handler}) failed:`, e.message);
			const message = ephemeral(
				e.code === 50013 ? "The bot doesn't have the permissions it needs for that here." : `Something went wrong: ${e.message}`
			);
			await (
				interaction.replied
					? interaction.followUp(message)
					: interaction.deferred
						? interaction.editReply(message.content)
						: interaction.reply(message)
			).catch(() => {});
		});
	}

	if (interaction.isChatInputCommand()) {
		const c = commands.find(c => c.name === interaction.commandName);
		if (!c) return interaction.reply(ephemeral('Command not found.'));

		const message = buildMessage(c);
		try {
			if (interaction.options.getBoolean('private')) {
				await interaction.reply({ ...message, flags: MessageFlags.Ephemeral });
			} else {
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				const sent = await interaction.channel.send(message);
				await replyBriefly(interaction, 'Successfully sent');
				if (c.reactions?.length)
					await reactAll(sent, c.reactions).catch(e =>
						interaction.followUp(
							ephemeral(
								`Sent, but couldn't add the reactions (${e.message}). The bot needs **Add Reactions** and **Read Message History** here.`
							)
						)
					);
			}
		} catch (e) {
			console.error(`/${c.name} failed:`, e.message);
			if (!interaction.replied) await replyLong(interaction, `Failed: ${e.message}`).catch(() => {});
		}
		return;
	}

	if (interaction.isButton() && interaction.customId.startsWith('toggle-role-')) {
		const roleId = interaction.customId.slice('toggle-role-'.length);
		// Only roles listed in commands.json can be toggled.
		if (!commands.some(c => c.roleButtons?.some(b => b.roleId === roleId)))
			return interaction.reply(ephemeral('This button is no longer active.'));

		try {
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });
			const member = await interaction.guild.members.fetch(interaction.user.id);
			const hasRole = member.roles.cache.has(roleId);
			if (!hasRole) {
				const problem = selfRoleProblem(interaction.guild, await interaction.guild.roles.fetch(roleId, { force: true }));
				if (problem) return replyLong(interaction, problem);
			}
			await (hasRole ? member.roles.remove(roleId) : member.roles.add(roleId));
			await replyBriefly(interaction, `Role <@&${roleId}> ${hasRole ? 'removed' : 'added'}`);
		} catch (e) {
			await replyLong(interaction, roleChangeError(e)).catch(() => {});
		}
	}
});

// Re-register when commands.json changes (debounced, editors often write twice).
// The folder is watched, not the file: many editors (and the bot itself) replace the file
// with a new one, and on Linux a watch on the old file would then stop seeing changes.
let reloadTimer;
watch(new URL('./', COMMANDS_FILE), (event, file) => {
	if (file !== 'commands.json') return;
	clearTimeout(reloadTimer);
	reloadTimer = setTimeout(reloadNow, 500);
});

// A single failed request (e.g. a deleted channel) shouldn't take the whole bot down.
process.on('unhandledRejection', error => console.error('Unhandled error:', error?.message ?? error));

// Log out cleanly when pm2 or Ctrl+C stops the bot.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);

if (!loadCommands()) process.exit(1);
// The web editor is only useful on the machine you sit at, so it's off (and not loaded) unless switched on.
if (process.env.WEB_EDITOR === 'true') (await import('./web.js')).startWebUI(Number(process.env.PORT) || 3000, reloadNow);
// Without a working login there's nothing to do, so stop with a clear message.
client.login(process.env.TOKEN).catch(e => {
	console.error('Login failed:', e.message);
	process.exit(1);
});
