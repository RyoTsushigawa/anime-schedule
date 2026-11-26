// /settings restart-notice
// The restart notice posts in a chosen channel whenever the bot starts, saying whether it was
// updated, restarted normally, or came back after an unexpected stop.
import { ApplicationCommandOptionType as Opt, PermissionFlagsBits as Perm, ChannelType, MessageFlags } from 'discord.js';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { jsonStore } from '../data.js';
import { replyBriefly } from '../reply.js';
import { group } from './group.js';
import settingsCheck from './settings-check.js';

// guilds: { "<guildId>": { noticeChannelId, enabled } } – the channel is kept while notices are off
// running: true while the bot runs; still true at startup means it didn't shut down cleanly.
// version: fingerprint of the code, to notice updates.
const store = jsonStore('settings', { guilds: {}, running: false, version: null });
const { guilds } = store.data;

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

// A fingerprint of the bot's code files; it changes whenever an update changes the code.
function codeVersion() {
	const root = new URL('../', import.meta.url);
	const files = ['bot.js', 'env.js', 'store.js', 'data.js', 'reply.js', 'roles.js', 'web.js', ...readdirSync(new URL('features/', root)).map(f => 'features/' + f)].sort();
	const hash = createHash('sha1');
	for (const file of files) { try { hash.update(file).update(readFileSync(new URL(file, root))); } catch {} }
	return hash.digest('hex').slice(0, 12);
}

const restartNotice = {
	data: {
		name: 'restart-notice', description: 'Restart notices',
		options: [
			{ name: 'on', description: 'On/off', type: Opt.Boolean },
			{ name: 'channel', description: 'Channel', type: Opt.Channel, channel_types: [ChannelType.GuildText] }
		]
	},
	async execute(interaction) {
		const settings = (guilds[interaction.guildId] ??= {});
		const on = interaction.options.getBoolean('on');
		const channel = interaction.options.getChannel('channel');
		const status = () => settings.enabled === false || !settings.noticeChannelId
			? 'Restart notices are off.' : `Restart notices are on, in <#${settings.noticeChannelId}>.`;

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

export default [{
	...settingsCommand,

	// Posts the restart notice once the bot is ready.
	async init({ client }) {
		const version = codeVersion();
		const firstStart = store.data.version === null;
		const message =
			firstStart ? '✅ **Bot started**'
			: store.data.version !== version ? '🆕 **Bot updated** and restarted'
			: store.data.running ? '⚠️ **Bot restarted after an unexpected stop** (crash, power loss or the process was killed)'
			: '🔄 **Bot restarted**';
		store.data.version = version;
		store.data.running = true;
		store.save();

		for (const [guildId, settings] of Object.entries(guilds)) {
			if (settings.enabled === false || !settings.noticeChannelId || !client.guilds.cache.has(guildId)) continue;
			const channel = await client.channels.fetch(settings.noticeChannelId).catch(() => null);
			await channel?.send({ content: `${message} · <t:${Math.floor(Date.now() / 1000)}:f>`, allowedMentions: { parse: [] } })
				.catch(e => console.error('Restart notice failed:', e.message));
		}
	},

	// Called on a clean shutdown, so the next start isn't reported as unexpected.
	onShutdown() {
		store.data.running = false;
		store.save();
	}
}];
