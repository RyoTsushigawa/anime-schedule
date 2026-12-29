// Read-only checks of this server's saved configuration and site integrations. Never exposes .env secrets.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PermissionFlagsBits as Perm, ChannelType, ComponentType, MessageFlags } from 'discord.js';
import { replyLong, splitReply } from '../reply.js';
import { selfRoleProblem } from '../roles.js';
import { scheduleSyncHealth } from './site-delays.js';
import { dailySyncHealth, dailyPost } from './site-daily.js';
import { syncTrouble } from './week-commands.js';
import { checkToday } from './plan-check.js';
import { todayKey } from './status.js';
import { metadataSyncHealth } from './status-sync.js';
import { knownPeople, linkedPeople } from './absent.js';
import { adminRoles, auditPermissions } from './server-safety.js';

const syncSummary = ({ lastSuccess, lastError }) => {
	if (!lastSuccess) return lastError ? `❌ ${lastError}` : '⏳ waiting';
	const min = Math.max(0, Math.floor((Date.now() - lastSuccess) / 60000));
	const age = min < 60 ? `${min} min ago` : `${Math.floor(min / 60)}h ${min % 60}m ago`;
	return lastError ? `⚠️ ${age} (last attempt failed: ${lastError})` : `✅ ${age}`;
};

const botVersion = () => {
	try {
		return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || 'unknown';
	} catch {
		return 'unknown';
	}
};

// gone: collects the lines about channels and roles that no longer exist (missingNotice below)
export async function checkSettings(guild, configs, context, env = process.env, gone = []) {
	const issues = [];
	const add = text => issues.push(`⚠️ ${text}`);
	const addGone = text => {
		add(text);
		gone.push(text);
	};
	if (Number(process.versions.node.split('.')[0]) < 22)
		add(`Node.js ${process.version} is older than 22: automatic updates wait until Node 22 is installed (README: What you need).`);
	const [channels, roles, me] = await Promise.all([guild.channels.fetch(), guild.roles.fetch(), guild.members.fetchMe()]);
	const permissionNames = {
		ViewChannel: 'View Channel',
		SendMessages: 'Send Messages',
		EmbedLinks: 'Embed Links',
		ReadMessageHistory: 'Read Message History',
		AddReactions: 'Add Reactions',
		AttachFiles: 'Attach Files',
		ManageChannels: 'Manage Channels',
		ManageRoles: 'Manage Roles',
		ManageMessages: 'Manage Messages',
		ModerateMembers: 'Timeout Members',
		BanMembers: 'Ban Members',
		ViewAuditLog: 'View Audit Log'
	};
	function permissions(label, permissions, names) {
		const missing = names.filter(name => !permissions?.has(Perm[name]));
		if (missing.length) add(`${label}: allow the bot **${missing.map(n => permissionNames[n]).join(', ')}**.`);
	}
	function channel(id, label, names, type) {
		if (!id) return;
		const c = channels.get(id);
		if (!c) {
			addGone(`${label}: channel ${id} was deleted or is unavailable. Choose a new channel.`);
			return;
		}
		if (type !== undefined ? c.type !== type : !c.isTextBased() || c.isThread()) {
			add(`${label}: channel ${id} has an unsupported type. Choose a new channel.`);
			return;
		}
		permissions(`${label} (<#${id}>)`, c.permissionsFor(me), names);
	}
	function role(id, label, assignable = false, selfRole = false) {
		if (!id) return;
		const r = roles.get(id);
		if (!r) {
			addGone(`${label}: role ${id} was deleted. Choose a new role.`);
			return;
		}
		if (!assignable) return;
		if (selfRole) {
			const problem = selfRoleProblem(guild, r, me);
			if (problem) add(`${label}: ${problem}`);
		}
		permissions(label, me.permissions, ['ManageRoles']);
		if (r.id === guild.id || r.managed || me.roles.highest.comparePositionTo(r) <= 0)
			add(`${label}: the bot cannot assign <@&${id}>. Choose an ordinary role below the bot's highest role.`);
	}
	const antiSpam = configs.settings?.guilds?.[guild.id]?.antiSpam !== false;
	if (antiSpam) permissions('Anti-spam', me.permissions, ['ModerateMembers', 'ManageMessages']);
	if (antiSpam && !context.hasMessageContent)
		add('Anti-spam: **Message Content Intent** is off, so only a flood of messages is noticed, not pings, repeated messages or links.');
	if (configs.settings?.guilds?.[guild.id]?.moderation)
		permissions('Moderation (/fallakte, /befristet)', me.permissions, ['ViewAuditLog', 'BanMembers', 'ManageRoles']);
	const send = ['ViewChannel', 'SendMessages'];
	const notices = configs.settings?.guilds?.[guild.id];
	if (notices?.enabled !== false) channel(notices?.noticeChannelId, 'Restart notices — /settings restart-notice', send);
	const schedule = configs.schedule?.guilds?.[guild.id];
	for (const entry of schedule?.entries ?? []) {
		if (!schedule.enabled || !entry.enabled) continue;
		const label = `Schedule #${entry.id} — /schedule remove`;
		const command = context.customCommands().find(c => c.name === entry.command);
		if (!command) add(`${label}: /${entry.command} no longer exists. Remove and recreate this entry.`);
		channel(entry.channelId, label, [
			...send,
			...(command?.embed ? ['EmbedLinks'] : []),
			...((entry.reactions ?? command?.reactions)?.length ? ['AddReactions', 'ReadMessageHistory'] : [])
		]);
	}
	for (const [id, panel] of Object.entries(configs.rolebuttons ?? {})) {
		if (panel.guildId !== guild.id) continue;
		const label = `Role panel ${id} — /rolebuttons`;
		channel(panel.channelId, label, [...send, 'EmbedLinks', 'ReadMessageHistory']);
		for (const button of panel.buttons ?? []) role(button.roleId, label, true, true);
	}
	// Buttons embedded in custom commands can also assign roles.
	for (const command of context.customCommands())
		for (const button of command.roleButtons ?? []) role(button.roleId, `/${command.name} role button`, true, true);
	const tickets = configs.tickets?.guilds?.[guild.id];
	if (tickets) {
		permissions('Tickets — /tickets settings', me.permissions, ['ManageChannels', 'ManageRoles']);
		channel(
			tickets.categoryId,
			'Ticket category — /tickets settings',
			['ViewChannel', 'ManageChannels', 'ManageRoles'],
			ChannelType.GuildCategory
		);
		channel(tickets.logChannelId, 'Ticket log — /tickets settings', [...send, 'EmbedLinks', 'AttachFiles']);
		role(tickets.staffRoleId, 'Ticket staff — /tickets settings');
		if (!tickets.logChannelId) add('Tickets: no log channel is configured. Choose one with /tickets settings to save transcripts.');
		if (!context.hasMessageContent)
			add(
				'Ticket transcripts cannot include message text: the host needs to enable Message Content Intent in the Discord Developer Portal and restart the bot.'
			);
	}

	// Signal channel (SIGNAL_CHANNEL): verify visibility and optional cleanup permission if it belongs to this server.
	const signalId = env?.SIGNAL_CHANNEL?.trim();
	if (signalId) {
		const sig = channels.get(signalId);
		if (sig) {
			permissions(`Signal channel (<#${signalId}>)`, sig.permissionsFor(me), ['ViewChannel']);
			if (!sig.permissionsFor(me)?.has(Perm.ManageMessages)) {
				add(`Signal channel (<#${signalId}>): missing **Manage Messages** (signals work, but old webhook lines stay in the channel).`);
			}
		} else {
			add(`Signal channel (${signalId}): channel not found in this server or not visible to the bot.`);
		}
	}

	// Tracked Schichtpläne: warn if plans exist while Message Content Intent is disabled.
	const shiftPlans = configs.shifts?.plans ?? [];
	if (shiftPlans.length && !context.hasMessageContent) {
		add(
			`Schichtpläne (${shiftPlans.length} tracked): **Message Content Intent** is off, so live edits and morning checks cannot read updated messages.`
		);
	}
	for (const plan of shiftPlans) {
		if (plan.channelId && !channels.has(plan.channelId)) {
			addGone(`Schichtplan (${plan.person}): channel ${plan.channelId} is no longer accessible.`);
		}
	}

	// Delays / absences helper env check (never reveals URL or key).
	if (Boolean(env?.DELAYS_URL) !== Boolean(env?.DELAYS_KEY)) {
		add('Schedule helper: only one of `DELAYS_URL` / `DELAYS_KEY` is set in `.env`; both are needed for `/delay` and `/abwesend`.');
	}

	return [...new Set(issues)];
}

export function integrationSummary(configs, context, env = process.env) {
	const helperOn = Boolean(env?.DELAYS_URL && env?.DELAYS_KEY);
	const signalId = env?.SIGNAL_CHANNEL?.trim();
	const plans = configs.shifts?.plans ?? [];
	return [
		`**Version:** \`v${botVersion()}\` · Message Content Intent: ${context.hasMessageContent ? '✅ on' : '⚠️ off'}`,
		`**Helper (\`/delay\`, \`/abwesend\`):** ${helperOn ? '✅ configured' : '⏸️ not configured'}`,
		`**Signal channel:** ${signalId ? `✅ <#${signalId}>` : '⏸️ polling mode (every 10 min)'}`,
		`**Schichtpläne:** ${plans.length ? `${plans.length} tracked (${plans.map(p => p.person).join(', ')})` : 'none'}`,
		`**Sync:** moves ${syncSummary(scheduleSyncHealth())} · daily-post ${syncSummary(dailySyncHealth())} · streams/nicks ${syncSummary(metadataSyncHealth())}`
	].join('\n');
}

// G13: what is wrong with the site integrations right now, each with what to do about it
const failure = (what, error) =>
	/\b(403|429)\b/.test(String(error))
		? `${what}: GitHub-Limit erreicht (60 Abfragen pro Stunde ohne Anmeldung). Geht von selbst weiter; mit \`SIGNAL_CHANNEL\` fragt der Bot seltener.`
		: `${what}: ${error}. Prüfe die Internetverbindung des Bot-PCs; die Seite selbst zeigt unter Mehr › Wartung, ob GitHub erreichbar ist.`;
export function repairHints({ schedule, daily, post, today, clock, weekTrouble, plan }, at = Date.now()) {
	const hints = [];
	const stale = h => h.lastSuccess && at - h.lastSuccess > 45 * 60000;
	if (schedule.lastError) hints.push(failure('Verschiebungen und Abwesenheiten', schedule.lastError));
	else if (stale(schedule))
		hints.push('Verschiebungen und Abwesenheiten: seit über 45 Minuten nicht neu gelesen. Neustart des Bots hilft meist.');
	if (daily.lastError) hints.push(failure('Daily Post', daily.lastError));
	if (clock >= '09:15' && post?.date !== today)
		hints.push(
			`Daily Post: die Seite hat für heute keinen (${post?.date ? `nur vom ${post.date}` : 'nicht lesbar'}). Auf der Seite unter Mehr › Wartung „Daily Post“ neu starten.`
		);
	if (weekTrouble)
		hints.push(
			`Tagesbefehle: Abgleich klappt seit ${weekTrouble.since.slice(11, 16)} nicht (${weekTrouble.error}). \`/tagesbefehle jetzt\` versucht es sofort.`
		);
	const wrong = plan?.results?.filter(r => r.ok === false) || [];
	if (wrong.length)
		hints.push(`Plan heute: ${wrong.map(r => r.label).join(', ')} weicht von der Seite ab. \`/abgleich\` zeigt die Unterschiede.`);
	return hints;
}

// who the bot still asks "Wer bist du?" (no Discord ID saved; matching by display name may still work)
export async function namesLine() {
	const people = await knownPeople(),
		linked = linkedPeople(),
		open = people.filter(p => !linked.has(p));
	if (!people.length) return "**Names:** ⏳ the group's names could not be loaded";
	return `**Names:** ${people.length - open.length} of ${people.length} linked to a Discord ID${open.length ? ` · not yet: ${open.join(', ')} (right-click member › Apps › Name zuordnen)` : ' ✅'}`;
}

// The saved settings of the features that point to channels or roles
function readConfigs() {
	const configs = {},
		errors = [];
	for (const name of ['settings', 'schedule', 'rolebuttons', 'tickets', 'shifts']) {
		try {
			configs[name] = JSON.parse(readFileSync(new URL(`../${name}.json`, import.meta.url), 'utf8'));
		} catch (error) {
			if (error.code !== 'ENOENT') errors.push(`⚠️ Could not read ${name}.json. Ask the host to check this file.`);
		}
	}
	return { configs, errors };
}

// Channels and roles the settings need but that are gone
export async function goneFrom(guild, context) {
	const gone = [];
	await checkSettings(guild, readConfigs().configs, context, process.env, gone);
	return [...new Set(gone)];
}

// Each of them is told once; it counts as new again after it was fixed in between
export function missingNotice(gone, told = []) {
	const fresh = gone.filter(text => !told.includes(text));
	return fresh.length ? `⚠️ **Kanal oder Rolle fehlt**\n${fresh.map(t => `- ${t}`).join('\n')}` : null;
}

async function permissionFindings(guild, configs) {
	const [channels, roles] = await Promise.all([guild.channels.fetch(), guild.roles.fetch()]);
	const found = auditPermissions(guild, channels, roles, [
		{ id: configs.tickets?.guilds?.[guild.id]?.logChannelId, label: 'Ticket-Protokolle' },
		{ id: process.env.SIGNAL_CHANNEL?.trim(), label: 'Bot-Signale' }
	]);
	return { found: found.map(f => `⚠️ ${f}`), admins: adminRoles(roles) };
}

// v8.30: notices that are meant to be that way can be hidden, per server. Saved is a hash of the text (a menu value has
// at most 100 characters), so a notice whose content changes shows up again.
export const noticeKey = text => createHash('sha1').update(text).digest('hex').slice(0, 16);

export function noticeLines(found, hidden, none) {
	const shown = found.filter(text => !hidden.includes(noticeKey(text)));
	const count = found.length - shown.length;
	return [
		...(found.length ? shown : [none]),
		...(count ? [`${count} ${count === 1 ? 'gewollter Hinweis' : 'gewollte Hinweise'} ausgeblendet.`] : [])
	].join('\n');
}

// Menus don't render mentions, so channels and roles are named. Discord allows 25 entries; the next ones follow once these are hidden.
export function hideMenus(guild, found, hidden) {
	const plain = text =>
		text
			.replace(/^⚠️ /, '')
			.replace(/<#(\d+)>/g, (m, id) => `#${guild.channels.cache.get(id)?.name ?? id}`)
			.replace(/<@&(\d+)>/g, (m, id) => `@${guild.roles.cache.get(id)?.name ?? id}`)
			.replace(/\*\*|`/g, '');
	const menu = (custom_id, placeholder, texts) => {
		const options = texts.slice(0, 25).map(text => {
			const [label, description] = splitReply(plain(text), 100);
			return { value: noticeKey(text), label, description };
		});
		const select = { type: ComponentType.StringSelect, custom_id, placeholder, min_values: 1, max_values: options.length, options };
		return options.length ? [{ type: ComponentType.ActionRow, components: [select] }] : [];
	};
	const isHidden = text => hidden.includes(noticeKey(text));
	return [
		...menu(
			'check:hide',
			'Gewollte Hinweise ausblenden',
			found.filter(text => !isHidden(text))
		),
		...menu('check:show', 'Wieder einblenden', found.filter(isHidden))
	];
}

// The menus as they are now, after a choice in them was saved
export async function currentMenus(guild, context, hidden) {
	const { configs } = readConfigs();
	const found = [...(await checkSettings(guild, configs, context)), ...(await permissionFindings(guild, configs)).found];
	return hideMenus(guild, found, hidden);
}

export default {
	data: { name: 'check', description: 'Check saved channels, roles, permissions and site integrations' },
	async execute(interaction, context) {
		if (!interaction.memberPermissions.has(Perm.ManageGuild))
			return replyLong(interaction, 'You need Manage Server to check the bot settings.');
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const { configs, errors } = readConfigs();
		try {
			const issues = await checkSettings(interaction.guild, configs, context);
			const { found, admins } = await permissionFindings(interaction.guild, configs);
			const hidden = configs.settings?.guilds?.[interaction.guildId]?.hidden ?? [];
			const summary = integrationSummary(configs, context) + '\n' + (await namesLine());
			const today = todayKey();
			const hints = repairHints({
				schedule: scheduleSyncHealth(),
				plan: await checkToday({ force: true }).catch(() => null), // read fresh like /abgleich, and before the lines below
				daily: dailySyncHealth(),
				post: dailyPost(),
				today,
				clock: new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin' }).format(
					new Date()
				),
				weekTrouble: syncTrouble()
			});
			await replyLong(
				interaction,
				'**Settings check**\n' +
					summary +
					'\n\n' +
					errors.map(e => e + '\n').join('') +
					noticeLines(issues, hidden, '✅ No problems found in the configured channels, roles and permissions.') +
					'\n\n**Rechte**\n' +
					noticeLines(found, hidden, '✅ Keine auffälligen Rechte und keine offenen privaten Kanäle gefunden.') +
					(admins.length ? `\nAdministrator haben: ${admins.map(id => `<@&${id}>`).join(', ')}` : '') +
					(hints.length ? '\n\n**Seite und Abgleich**\n' + hints.map(h => `⚠️ ${h}`).join('\n') : '') +
					'\n\nThis checks saved settings; it does not send test posts or change anything.'
			);
			const components = hideMenus(interaction.guild, [...issues, ...found], hidden);
			if (components.length)
				await interaction.followUp({ content: 'Ist etwas davon bei euch so gewollt?', components, flags: MessageFlags.Ephemeral });
		} catch {
			await replyLong(
				interaction,
				'I could not check the server channels, roles or bot membership. Try again; if it persists, ask the host to check the bot connection and permissions.'
			);
		}
	}
};
