// /settings restart-notice
// The restart notice posts in a chosen channel whenever the bot starts, saying whether it was
// updated, restarted normally, or came back after an unexpected stop.
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, ChannelType, MessageFlags, AttachmentBuilder } from 'discord.js';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { backupData, jsonStore, readData } from '../data.js';
import { replyBriefly, replyLong } from '../reply.js';
import { group } from './group.js';
import settingsCheck, { currentMenus, goneFrom, missingNotice } from './settings-check.js';
import { saveStructure, serverStructure } from './server-safety.js';
import { SIGNAL_MARK } from './self-update.js';
import { morningCheck } from './watchdog.js';
import { now } from './status.js';

// guilds: { "<guildId>": { noticeChannelId, enabled, antiSpam, moderation, quiz, strichliste, gone, hidden } } – the channel is kept while notices are off;
// antiSpam: false = switched off; moderation: true = switched on (cases.js); quiz: true = switched on (quiz.js); strichliste: true = switched on (strichliste.js); gone: missing channels and roles already told;
// hidden: notices of /settings check that are meant to be that way (noticeKey)
// running: true while the bot runs; still true at startup means it didn't shut down cleanly.
// version: fingerprint of the code, to notice updates. pkgVersion: package.json semver string.
const store = jsonStore('settings', { guilds: {}, running: false, version: null, pkgVersion: null });
const { guilds } = store.data;

// B17: the channels restart notices go to, for other messages meant for the admins (watchdog.js)
const noticeChannelIds = client =>
	Object.entries(guilds)
		.filter(([guildId, s]) => s.enabled !== false && s.noticeChannelId && client.guilds.cache.has(guildId))
		.map(([, s]) => s.noticeChannelId);

// The same for one server; undefined while its notices are off
export const noticeChannelId = guildId => (guilds[guildId]?.enabled === false ? undefined : guilds[guildId]?.noticeChannelId);

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

// Posts in every restart-notice channel (also used by the German backup run to say it switched itself off)
export async function postNotice(client, message) {
	for (const [guildId, settings] of Object.entries(guilds)) {
		if (settings.enabled === false || !settings.noticeChannelId || !client.guilds.cache.has(guildId)) continue;
		const channel = await client.channels.fetch(settings.noticeChannelId).catch(() => null);
		await channel
			?.send({ content: `${message} · <t:${Math.floor(Date.now() / 1000)}:f>`, allowedMentions: { parse: [] } })
			.catch(e => console.error('Restart notice failed:', e.message));
	}
}

export function readPackageVersion() {
	try {
		const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
		return typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : null;
	} catch {
		return null;
	}
}

export function compareVersions(a, b) {
	if (!a || !b || !/^\d+\.\d+\.\d+$/.test(a) || !/^\d+\.\d+\.\d+$/.test(b)) return 0;
	const pa = a.split('.').map(Number),
		pb = b.split('.').map(Number);
	for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
	return 0;
}

export function formatRestartNotice({ firstStart, codeChanged, unexpectedStop, prevPkg, nextPkg, bySignal }) {
	const tag = nextPkg ? ` (\`v${nextPkg}\`)` : '';
	if (firstStart) return `✅ **Bot started**${tag}`;
	if (codeChanged) {
		if (prevPkg && nextPkg && prevPkg !== nextPkg) {
			return compareVersions(nextPkg, prevPkg) < 0
				? `⏪ **Bot rolled back** (\`v${prevPkg}\` → \`v${nextPkg}\`) and restarted`
				: `🆕 **Bot updated** (\`v${prevPkg}\` → \`v${nextPkg}\`) and restarted${bySignal ? ' right after the release' : ''}`;
		}
		return `🆕 **Bot updated**${tag} and restarted`;
	}
	if (unexpectedStop) return `⚠️ **Bot restarted after an unexpected stop**${tag} (crash, power loss or the process was killed)`;
	return `🔄 **Bot restarted**${tag}`;
}

// A fingerprint of the bot's code files; it changes whenever an update changes the code.
function codeVersion() {
	const root = new URL('../', import.meta.url);
	const files = [
		'bot.js',
		'env.js',
		'store.js',
		'data.js',
		'reply.js',
		'roles.js',
		'web.js',
		...readdirSync(new URL('features/', root)).map(f => 'features/' + f)
	].sort();
	const hash = createHash('sha1');
	for (const file of files) {
		try {
			hash.update(file).update(readFileSync(new URL(file, root)));
		} catch {}
	}
	return hash.digest('hex').slice(0, 12);
}

// The update signal (self-update.js) came within the last 15 minutes: the update didn't wait for the timer.
// Read once at start and removed, so a later restart doesn't claim it.
function signalledLately() {
	try {
		const at = Date.parse(readFileSync(SIGNAL_MARK, 'utf8'));
		rmSync(SIGNAL_MARK, { force: true });
		return Date.now() - at < 15 * 60_000;
	} catch {
		return false;
	}
}

const restartNotice = {
	data: {
		name: 'restart-notice',
		description: 'Restart notices',
		options: [
			{ name: 'on', description: 'On/off', type: Opt.Boolean },
			{ name: 'channel', description: 'Channel', type: Opt.Channel, channel_types: [ChannelType.GuildText] }
		]
	},
	async execute(interaction) {
		const settings = (guilds[interaction.guildId] ??= {});
		const on = interaction.options.getBoolean('on');
		const channel = interaction.options.getChannel('channel');
		const status = () =>
			settings.enabled === false || !settings.noticeChannelId
				? 'Restart notices are off.'
				: `Restart notices are on, in <#${settings.noticeChannelId}>.`;

		// No options: just show the current state.
		if (on === null && !channel) return interaction.reply(ephemeral(status()));

		const updated = { ...settings };
		if (channel) updated.noticeChannelId = channel.id;
		if (on !== null) updated.enabled = on;
		else if (channel) updated.enabled = true; // picking a channel means you want them
		if (updated.enabled && !updated.noticeChannelId)
			return interaction.reply(ephemeral('Pick a channel too, e.g. `/settings restart-notice on:True channel:#admin`.'));
		Object.assign(settings, updated);
		store.save();
		await replyBriefly(interaction, status());
	}
};

export const antiSpamOn = guildId => guilds[guildId]?.antiSpam !== false;

const antiSpam = {
	data: {
		name: 'anti-spam',
		description: 'Anti-spam on or off',
		options: [{ name: 'on', description: 'On/off', type: Opt.Boolean }]
	},
	async execute(interaction) {
		const on = interaction.options.getBoolean('on');
		const status = () => `Anti-spam is ${antiSpamOn(interaction.guildId) ? 'on' : 'off'}.`;
		if (on === null) return interaction.reply(ephemeral(status()));
		(guilds[interaction.guildId] ??= {}).antiSpam = on;
		store.save();
		await replyBriefly(interaction, status());
	}
};

export const casesOn = guildId => guilds[guildId]?.moderation === true;

const moderation = {
	data: {
		name: 'moderation',
		description: 'Case history (/fallakte) and temporary roles and bans (/befristet) on or off',
		options: [{ name: 'on', description: 'On/off', type: Opt.Boolean }]
	},
	async execute(interaction) {
		const on = interaction.options.getBoolean('on');
		const status = () =>
			casesOn(interaction.guildId)
				? 'Moderation is on: `/fallakte` notes warnings, timeouts, kicks and bans, `/befristet` gives roles and bans for a time.'
				: 'Moderation is off. Nothing new is noted; temporary roles and bans that already run still end on time.';
		if (on !== null) {
			(guilds[interaction.guildId] ??= {}).moderation = on;
			store.save();
		}
		await interaction.reply(ephemeral(status()));
	}
};

export const quizOn = guildId => guilds[guildId]?.quiz === true;

const quiz = {
	data: {
		name: 'quiz',
		description: 'Quiz questions from the Guckplan (/quiz) on or off',
		options: [{ name: 'on', description: 'On/off', type: Opt.Boolean }]
	},
	async execute(interaction) {
		const on = interaction.options.getBoolean('on');
		const status = () => `The quiz (\`/quiz\`) is ${quizOn(interaction.guildId) ? 'on' : 'off'}.`;
		if (on === null) return interaction.reply(ephemeral(status()));
		(guilds[interaction.guildId] ??= {}).quiz = on;
		store.save();
		await replyBriefly(interaction, status());
	}
};

export const strichlisteOn = guildId => guilds[guildId]?.strichliste === true;

const strichliste = {
	data: {
		name: 'strichliste',
		description: 'Shared tally (/strich, /strichliste) on or off',
		options: [{ name: 'on', description: 'On/off', type: Opt.Boolean }]
	},
	async execute(interaction) {
		const on = interaction.options.getBoolean('on');
		const status = () => `The tally (\`/strich\`) is ${strichlisteOn(interaction.guildId) ? 'on' : 'off'}.`;
		if (on === null) return interaction.reply(ephemeral(status()));
		(guilds[interaction.guildId] ??= {}).strichliste = on;
		store.save();
		await replyBriefly(interaction, status());
	}
};

const backup = {
	data: { name: 'backup', description: "Backup file: the bot's data and this server's channels, roles and permissions" },
	async execute(interaction, { client }) {
		// The file holds everyone's saved data, so this is checked even if the command's access was changed in Discord
		if (!interaction.memberPermissions.has(Perm.ManageGuild)) return replyLong(interaction, 'You need Manage Server to make a backup.');
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const at = new Date().toISOString();
		// The data files hold every server's settings: with more than one server only the structure is handed out
		const data = client.guilds.cache.size === 1 ? readData() : undefined;
		const content = { bot: readPackageVersion(), at, server: await serverStructure(interaction.guild), data };
		await interaction.editReply({
			content: `Backup of ${data ? "the bot's data and " : ''}this server's channels, roles and permissions. Keep the file private; it holds no chat messages and no bot token.`,
			files: [new AttachmentBuilder(Buffer.from(JSON.stringify(content, null, 2)), { name: `bocchi-backup-${at.slice(0, 10)}.json` })]
		});
	}
};

// Once a day: tells a server's notice channel which channels or roles its settings need but no longer exist
async function tellMissing(context) {
	for (const [guildId, settings] of Object.entries(guilds)) {
		const guild = context.client.guilds.cache.get(guildId);
		if (!guild || settings.enabled === false || !settings.noticeChannelId) continue;
		try {
			const gone = await goneFrom(guild, context);
			const notice = missingNotice(gone, settings.gone);
			if (notice) {
				const channel = await context.client.channels.fetch(settings.noticeChannelId);
				await channel.send({ content: notice.slice(0, 2000), allowedMentions: { parse: [] } });
			}
			settings.gone = gone;
			store.save();
		} catch (e) {
			console.error('Check for missing channels failed:', e.message);
		}
	}
}
let missingChecked = null;

const settingsCommand = group({ name: 'settings', description: 'Settings', permission: Perm.ManageGuild }, [
	restartNotice,
	antiSpam,
	moderation,
	quiz,
	strichliste,
	settingsCheck,
	backup
]);

export default [
	{
		...settingsCommand,

		// The menus under /settings check: hide notices or show them again
		buttonPrefix: 'check:',
		async button(interaction, context) {
			if (!interaction.memberPermissions.has(Perm.ManageGuild))
				return interaction.reply(ephemeral('You need Manage Server to check the bot settings.'));
			await interaction.deferUpdate();
			const settings = (guilds[interaction.guildId] ??= {});
			const others = (settings.hidden ?? []).filter(key => !interaction.values.includes(key));
			const hide = interaction.customId === 'check:hide';
			settings.hidden = hide ? [...others, ...interaction.values] : others;
			store.save();
			await interaction.editReply({
				content: `Gespeichert: ${interaction.values.length} ${hide ? 'ausgeblendet' : 'wieder eingeblendet'}. Gilt ab dem nächsten \`/settings check\`.`,
				components: await currentMenus(interaction.guild, context, settings.hidden)
			});
		},

		// Posts the restart notice once the bot is ready.
		async init({ client }) {
			const version = codeVersion();
			const pkgVersion = readPackageVersion();
			const firstStart = store.data.version === null;
			const message = formatRestartNotice({
				firstStart,
				codeChanged:
					!firstStart && (store.data.version !== version || (pkgVersion && store.data.pkgVersion && store.data.pkgVersion !== pkgVersion)),
				unexpectedStop: store.data.running,
				prevPkg: store.data.pkgVersion,
				nextPkg: pkgVersion,
				bySignal: signalledLately()
			});
			store.data.version = version;
			if (pkgVersion) store.data.pkgVersion = pkgVersion;
			store.data.running = true;
			store.save();

			await postNotice(client, message);
		},

		// B17: the morning check (Daily Post out, votes helper healthy) writes here only when something is wrong;
		// D1: the daily copy of the data files, with each server's channels, roles and permissions; from 09:10 on,
		// once a day (and after a restart), whether a channel or role the settings need is gone
		async everyMinute(context) {
			const { client } = context;
			const { key, minutes } = now();
			try {
				if (backupData(key)) for (const guild of client.guilds.cache.values()) await saveStructure(guild, key);
			} catch (e) {
				console.error('Data backup failed:', e.message);
			}
			if (minutes >= 9 * 60 + 10 && missingChecked !== key) {
				missingChecked = key;
				await tellMissing(context);
			}
			return morningCheck(client, noticeChannelIds(client));
		},

		// Called on a clean shutdown, so the next start isn't reported as unexpected.
		onShutdown() {
			store.data.running = false;
			store.save();
		}
	}
];
