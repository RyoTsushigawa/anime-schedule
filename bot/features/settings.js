// /settings restart-notice
// The restart notice posts in a chosen channel whenever the bot starts, saying whether it was
// updated, restarted normally, or came back after an unexpected stop.
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, ChannelType, MessageFlags } from 'discord.js';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { backupData, jsonStore } from '../data.js';
import { replyBriefly } from '../reply.js';
import { group } from './group.js';
import settingsCheck from './settings-check.js';
import { SIGNAL_MARK } from './self-update.js';
import { morningCheck } from './watchdog.js';
import { now } from './status.js';

// guilds: { "<guildId>": { noticeChannelId, enabled } } – the channel is kept while notices are off
// running: true while the bot runs; still true at startup means it didn't shut down cleanly.
// version: fingerprint of the code, to notice updates. pkgVersion: package.json semver string.
const store = jsonStore('settings', { guilds: {}, running: false, version: null, pkgVersion: null });
const { guilds } = store.data;

// B17: the channels restart notices go to, for other messages meant for the admins (watchdog.js)
const noticeChannelIds = client =>
	Object.entries(guilds)
		.filter(([guildId, s]) => s.enabled !== false && s.noticeChannelId && client.guilds.cache.has(guildId))
		.map(([, s]) => s.noticeChannelId);

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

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

const settingsCommand = group({ name: 'settings', description: 'Settings', permission: Perm.ManageGuild }, [restartNotice, settingsCheck]);

export default [
	{
		...settingsCommand,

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

			for (const [guildId, settings] of Object.entries(guilds)) {
				if (settings.enabled === false || !settings.noticeChannelId || !client.guilds.cache.has(guildId)) continue;
				const channel = await client.channels.fetch(settings.noticeChannelId).catch(() => null);
				await channel
					?.send({ content: `${message} · <t:${Math.floor(Date.now() / 1000)}:f>`, allowedMentions: { parse: [] } })
					.catch(e => console.error('Restart notice failed:', e.message));
			}
		},

		// B17: the morning check (Daily Post out, votes helper healthy) writes here only when something is wrong;
		// D1: the daily copy of the data files
		everyMinute: ({ client }) => {
			try {
				backupData(now().key);
			} catch (e) {
				console.error('Data backup failed:', e.message);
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
