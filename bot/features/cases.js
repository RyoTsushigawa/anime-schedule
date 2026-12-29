// v8.22 /fallakte (warnings, timeouts, kicks and bans per person) and /befristet (roles and bans that end by themselves).
// Off until /settings moderation on:True. What happens in Discord itself comes from the server's audit log, live.
// Running times always end, also after switching it off.
import { ApplicationCommandOptionType as Opt, AuditLogEvent, MessageFlags, PermissionFlagsBits as Perm } from 'discord.js';
import { jsonStore } from '../data.js';
import { replyLong } from '../reply.js';
import { casesOn, noticeChannelId } from './settings.js';
import { tell } from './watchdog.js';

// guilds: { "<guildId>": { next, cases: [{ id, user, type, at, by, reason, until }],
//   timed: [{ id, type: 'role' | 'ban', user, name, role, until, by, reason, retryAt, error }] } }
const store = jsonStore('cases', { guilds: {} });
export const _guilds = store.data.guilds;
const of = guildId => (_guilds[guildId] ??= { next: 1, cases: [], timed: [] });

const MIN = 60_000;
const DAY = 1440 * MIN;
const UNITS = [
	[/^(m|min|minuten?)$/, MIN],
	[/^(h|std|stunden?)$/, 60 * MIN],
	[/^(d|t|tage?)$/, DAY],
	[/^(w|wochen?)$/, 7 * DAY]
];
// "30m", "2 Stunden", "7 Tage", "2w" in milliseconds; null = not understood, or not between 1 minute and 1 year
export function parseDuration(text) {
	const [, n, unit] =
		String(text)
			.trim()
			.toLowerCase()
			.match(/^(\d{1,6})\s*([a-z]+)$/) ?? [];
	const ms = n * UNITS.find(([re]) => re.test(unit))?.[1];
	return ms >= MIN && ms <= 365 * DAY ? ms : null;
}

const ephemeral = content => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const time = (ms, style = 'f') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const OFF = 'Die Moderation ist aus. Jemand mit „Server verwalten“ schaltet sie mit `/settings moderation on:True` ein.';
const BAD_DURATION =
	'Die Dauer habe ich nicht verstanden. Möglich sind 1 Minute bis 365 Tage, z. B. `30m`, `2h`, `7 Tage` oder `2 Wochen`.';

function addCase(guildId, { user, type, by, reason, until }) {
	const g = of(guildId);
	const entry = { id: g.next++, user, type, at: Date.now(), by, reason: reason || undefined, until };
	g.cases.push(entry);
	store.save();
	return entry;
}

const caseLine = c =>
	`**#${c.id}** ${time(c.at)} · **${c.type}**${c.until ? ` bis ${time(c.until)}` : ''} · von <@${c.by}>${c.reason ? `\n> ${c.reason.replace(/\s+/g, ' ')}` : ''}`;
const timedLine = t =>
	`${t.type === 'ban' ? `🔨 **Bann** für ${t.name} (<@${t.user}>)` : `🏷️ <@&${t.role}> für <@${t.user}>`} · endet ${time(t.until)} (${time(t.until, 'R')})${t.reason ? `\n> ${t.reason.replace(/\s+/g, ' ')}` : ''}${t.error ? `\n⚠️ Beenden klappt nicht: ${t.error}` : ''}`;

const sameTimed = (a, b) => a.type === b.type && a.user === b.user && a.role === b.role;
function dropTimed(guildId, match) {
	const g = _guilds[guildId];
	const left = g?.timed.filter(t => !match(t));
	if (!left || left.length === g.timed.length) return;
	g.timed = left;
	store.save();
}

// Saved before Discord is asked: a crash in between must not leave a ban or role that never ends.
async function startTimed(guildId, entry, act) {
	const g = of(guildId);
	const before = g.timed.find(t => sameTimed(t, entry));
	entry.id = g.next++;
	g.timed = [...g.timed.filter(t => t !== before), entry];
	store.save();
	try {
		await act();
	} catch (e) {
		g.timed = [...g.timed.filter(t => t !== entry), ...(before ? [before] : [])];
		store.save();
		throw e;
	}
}

// Whoever may do it in Discord may do it here: only roles and people below one's own highest role
const above = (interaction, role) =>
	interaction.user.id === interaction.guild.ownerId || interaction.member.roles.highest.comparePositionTo(role) > 0;

export function roleProblem(interaction, role) {
	const me = interaction.guild.members.me;
	if (!interaction.memberPermissions.has(Perm.ManageRoles)) return 'Dafür brauchst du das Recht „Rollen verwalten“.';
	if (role.id === interaction.guildId || role.managed) return 'Diese Rolle kann man nicht vergeben.';
	if (!above(interaction, role)) return 'Du kannst nur Rollen vergeben, die unter deiner höchsten Rolle stehen.';
	if (!me.permissions.has(Perm.ManageRoles) || me.roles.highest.comparePositionTo(role) <= 0)
		return 'Bocchi braucht „Rollen verwalten“, und seine höchste Rolle muss über dieser stehen.';
	return null;
}

// member: null when the person isn't on the server (a ban works then too)
export function banProblem(interaction, user, member) {
	if (!interaction.memberPermissions.has(Perm.BanMembers)) return 'Dafür brauchst du das Recht „Mitglieder bannen“.';
	if (user.id === interaction.user.id) return 'Dich selbst kannst du nicht bannen.';
	if (!interaction.guild.members.me.permissions.has(Perm.BanMembers)) return 'Bocchi braucht das Recht „Mitglieder bannen“.';
	if (!member) return null;
	if (!above(interaction, member.roles.highest)) return 'Du kannst nur Leute bannen, die unter deiner höchsten Rolle stehen.';
	if (!member.bannable) return 'Bocchi darf diese Person nicht bannen: Sie ist Server-Inhaber oder steht über Bocchi.';
	return null;
}

const caseHandlers = {
	zeigen(interaction) {
		const user = interaction.options.getUser('person');
		const list = (_guilds[interaction.guildId]?.cases ?? []).filter(c => c.user === user.id);
		const running = (_guilds[interaction.guildId]?.timed ?? []).filter(t => t.user === user.id);
		return replyLong(
			interaction,
			[
				`📁 **Fallakte von ${user}**`,
				...(list.length ? list.reverse().map(caseLine) : ['Keine Einträge.']),
				...(running.length ? ['\n⏳ **Läuft gerade**', ...running.map(timedLine)] : []),
				...(casesOn(interaction.guildId) ? [] : [`-# ${OFF}`])
			].join('\n')
		);
	},
	async verwarnen(interaction) {
		if (!casesOn(interaction.guildId)) return interaction.reply(ephemeral(OFF));
		const user = interaction.options.getUser('person');
		const reason = interaction.options.getString('grund');
		const c = addCase(interaction.guildId, { user: user.id, type: 'Verwarnung', by: interaction.user.id, reason });
		if (interaction.options.getBoolean('öffentlich'))
			return interaction.reply({ content: `⚠️ ${user}, du wurdest verwarnt: ${reason}`, allowedMentions: { users: [user.id] } });
		return interaction.reply(
			ephemeral(
				`📁 Notiert als #${c.id}: Verwarnung für ${user}.\n-# ${user} erfährt davon nichts. Mit \`öffentlich:True\` steht es hier im Kanal.`
			)
		);
	},
	löschen(interaction) {
		const id = interaction.options.getInteger('nummer');
		const g = of(interaction.guildId);
		const c = g.cases.find(c => c.id === id);
		if (!c) return interaction.reply(ephemeral(`Den Eintrag #${id} gibt es nicht.`));
		g.cases.splice(g.cases.indexOf(c), 1);
		store.save();
		return replyLong(interaction, `🗑️ Gelöscht (<@${c.user}>):\n${caseLine(c)}`);
	}
};

// The entries someone may see and change: roles with Manage Roles, bans with Ban Members
const mayTouch = (interaction, t) => interaction.memberPermissions.has(t.type === 'ban' ? Perm.BanMembers : Perm.ManageRoles);

const timedHandlers = {
	async rolle(interaction) {
		if (!casesOn(interaction.guildId)) return interaction.reply(ephemeral(OFF));
		const user = interaction.options.getUser('person');
		const role = interaction.options.getRole('rolle');
		const ms = parseDuration(interaction.options.getString('dauer'));
		const problem =
			(!ms && BAD_DURATION) ||
			(!interaction.options.getMember('person') && 'Diese Person ist nicht auf dem Server.') ||
			roleProblem(interaction, role);
		if (problem) return interaction.reply(ephemeral(problem));
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const reason = interaction.options.getString('grund') ?? undefined;
		const entry = {
			type: 'role',
			user: user.id,
			name: user.username,
			role: role.id,
			until: Date.now() + ms,
			by: interaction.user.id,
			reason
		};
		await startTimed(interaction.guildId, entry, () =>
			interaction.guild.members.addRole({
				user: user.id,
				role: role.id,
				reason: `Befristet von ${interaction.user.username}${reason ? `: ${reason}` : ''}`
			})
		);
		await replyLong(interaction, `✅ ${timedLine(entry)}`);
	},
	async bann(interaction) {
		if (!casesOn(interaction.guildId)) return interaction.reply(ephemeral(OFF));
		const user = interaction.options.getUser('person');
		const ms = parseDuration(interaction.options.getString('dauer'));
		const problem = (!ms && BAD_DURATION) || banProblem(interaction, user, interaction.options.getMember('person'));
		if (problem) return interaction.reply(ephemeral(problem));
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const reason = interaction.options.getString('grund');
		const entry = { type: 'ban', user: user.id, name: user.username, until: Date.now() + ms, by: interaction.user.id, reason };
		await startTimed(interaction.guildId, entry, () =>
			interaction.guild.bans.create(user.id, { reason: `Befristet von ${interaction.user.username}: ${reason}` })
		);
		addCase(interaction.guildId, { user: user.id, type: 'Bann', by: interaction.user.id, reason, until: entry.until });
		await replyLong(interaction, `✅ ${timedLine(entry)}\n-# Danach braucht ${user.username} eine neue Einladung.`);
	},
	liste(interaction) {
		const list = (_guilds[interaction.guildId]?.timed ?? []).filter(t => mayTouch(interaction, t)).sort((a, b) => a.until - b.until);
		return replyLong(interaction, ['⏳ **Befristet**', ...(list.length ? list.map(timedLine) : ['Gerade nichts.'])].join('\n'));
	},
	behalten(interaction) {
		const id = Number(interaction.options.getString('eintrag'));
		const t = _guilds[interaction.guildId]?.timed.find(t => t.id === id);
		if (!t || !mayTouch(interaction, t))
			return interaction.reply(ephemeral('Diesen Eintrag gibt es nicht (mehr). Wähle einen aus der Liste.'));
		if (t.type === 'role') {
			const role = interaction.guild.roles.cache.get(t.role);
			const problem = role && roleProblem(interaction, role);
			if (problem) return interaction.reply(ephemeral(problem));
		}
		dropTimed(interaction.guildId, x => x === t);
		return interaction.reply(
			ephemeral(`♾️ ${t.type === 'ban' ? `Der Bann von ${t.name}` : `<@&${t.role}> für <@${t.user}>`} endet jetzt nicht mehr von selbst.`)
		);
	}
};

// Codes that mean there is nothing left to end: unknown member, role or ban
const GONE = [10007, 10011, 10026];
export async function endDue(client, at = Date.now()) {
	for (const [guildId, g] of Object.entries(_guilds)) {
		const guild = client.guilds.cache.get(guildId);
		if (!guild) continue;
		for (const t of g.timed.filter(t => t.until <= at && (t.retryAt ?? 0) <= at)) {
			try {
				if (t.type === 'ban') await guild.bans.remove(t.user, 'Befristeter Bann abgelaufen');
				else await guild.members.removeRole({ user: t.user, role: t.role, reason: 'Befristete Rolle abgelaufen' });
				if (t.type === 'ban' && casesOn(guildId))
					addCase(guildId, { user: t.user, type: 'Entbannt', by: client.user.id, reason: 'Befristeter Bann abgelaufen' });
			} catch (e) {
				if (!GONE.includes(e.code)) {
					console.error(`Ending a temporary ${t.type} failed:`, e.message);
					const first = !t.error;
					Object.assign(t, { error: e.message, retryAt: at + 10 * MIN });
					store.save();
					const channel = noticeChannelId(guildId);
					if (first && channel)
						await tell(
							client,
							[channel],
							`⚠️ **Befristet**\n${timedLine(t)}\nBocchi versucht es alle 10 Minuten weiter.`,
							'Temporary role/ban'
						);
					continue;
				}
			}
			dropTimed(guildId, x => x === t);
		}
	}
}

// Every new line of the server's audit log (needs View Audit Log). Bocchi's own bans are already noted with who asked for them.
export function onAuditEntry(entry, guild) {
	const { action, targetId: user, executorId: by, reason, changes } = entry;
	const own = by === guild.client.user.id;
	// Ended by hand (or with a role button): the timer must not take it away again later
	if (action === AuditLogEvent.MemberBanRemove) dropTimed(guild.id, t => t.type === 'ban' && t.user === user);
	if (action === AuditLogEvent.MemberRoleUpdate) {
		const removed = changes.filter(c => c.key === '$remove').flatMap(c => c.new.map(r => r.id));
		dropTimed(guild.id, t => t.type === 'role' && t.user === user && removed.includes(t.role));
	}
	if (!casesOn(guild.id)) return;
	const note = (type, until) => addCase(guild.id, { user, type, by, reason, until });
	if (action === AuditLogEvent.MemberKick) note('Kick');
	if (action === AuditLogEvent.MemberBanAdd && !own) note('Bann');
	if (action === AuditLogEvent.MemberBanRemove && !own) note('Entbannt');
	const timeout = action === AuditLogEvent.MemberUpdate && changes.find(c => c.key === 'communication_disabled_until');
	if (timeout) timeout.new ? note('Timeout', Date.parse(timeout.new)) : note('Timeout aufgehoben');
}

const person = { name: 'person', description: 'Wer (oder eine Nutzer-ID)', type: Opt.User, required: true };
const dauer = { name: 'dauer', description: 'z. B. 30m, 2h, 7 Tage, 2 Wochen', type: Opt.String, required: true, max_length: 20 };
const grund = required => ({ name: 'grund', description: 'Warum', type: Opt.String, required, max_length: 300 });

export default [
	{
		data: {
			name: 'fallakte',
			description: 'Verwarnungen, Timeouts, Kicks und Banns pro Person',
			default_member_permissions: String(Perm.ModerateMembers),
			options: [
				{ name: 'zeigen', description: 'Alle Einträge einer Person (nur für dich)', type: Opt.Subcommand, options: [person] },
				{
					name: 'verwarnen',
					description: 'Eine Verwarnung notieren',
					type: Opt.Subcommand,
					options: [person, grund(true), { name: 'öffentlich', description: 'Die Person hier im Kanal anpingen', type: Opt.Boolean }]
				},
				{
					name: 'löschen',
					description: 'Einen Eintrag löschen',
					type: Opt.Subcommand,
					options: [{ name: 'nummer', description: 'Die Nummer aus /fallakte zeigen', type: Opt.Integer, required: true, min_value: 1 }]
				}
			]
		},
		execute: interaction => caseHandlers[interaction.options.getSubcommand()](interaction),
		onAuditEntry
	},
	{
		data: {
			name: 'befristet',
			description: 'Rollen und Banns, die von selbst enden',
			default_member_permissions: String(Perm.ManageRoles),
			options: [
				{
					name: 'rolle',
					description: 'Eine Rolle auf Zeit geben',
					type: Opt.Subcommand,
					options: [person, { name: 'rolle', description: 'Welche', type: Opt.Role, required: true }, dauer, grund(false)]
				},
				{ name: 'bann', description: 'Auf Zeit bannen', type: Opt.Subcommand, options: [person, dauer, grund(true)] },
				{ name: 'liste', description: 'Was gerade läuft und wann es endet (nur für dich)', type: Opt.Subcommand },
				{
					name: 'behalten',
					description: 'Eine Rolle oder einen Bann doch dauerhaft lassen',
					type: Opt.Subcommand,
					options: [{ name: 'eintrag', description: 'Welcher', type: Opt.String, required: true, autocomplete: true }]
				}
			]
		},
		execute: interaction => timedHandlers[interaction.options.getSubcommand()](interaction),
		autocomplete(interaction) {
			const typed = String(interaction.options.getFocused() ?? '').toLowerCase();
			return interaction.respond(
				(_guilds[interaction.guildId]?.timed ?? [])
					.filter(t => mayTouch(interaction, t))
					.map(t => ({
						name: `${t.type === 'ban' ? 'Bann' : (interaction.guild.roles.cache.get(t.role)?.name ?? 'Rolle')}: ${t.name}`.slice(0, 100),
						value: String(t.id)
					}))
					.filter(o => o.name.toLowerCase().includes(typed))
					.slice(0, 25)
			);
		},
		everyMinute: ({ client }) => endDue(client)
	}
];
