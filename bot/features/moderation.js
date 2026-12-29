// v8.19 Anti-spam: a few fixed rules for every new message of a person (never bots or webhooks).
// Discord doesn't let bots time out the owner, admins or anyone whose role is above the bot's.
const MIN = 60_000;
const recent = new Map(); // "guild:author" -> that person's messages of the last minute

// The same text and the same files count as the same message; '' = nothing to compare (or no Message Content Intent)
const signature = m =>
	[m.content.trim().toLowerCase(), ...[...m.attachments.values()].map(a => `${a.name}:${a.size}`)].filter(Boolean).join('\n');

// Discord lists each mentioned person once, so the pings are counted in the text
export function mostPings(message) {
	const counts = {};
	for (const [, id] of message.content.matchAll(/<@!?(\d+)>/g)) if (message.mentions.users.has(id)) counts[id] = (counts[id] ?? 0) + 1;
	return Math.max(0, ...Object.values(counts));
}

// [steamcommunity.com/gift](https://other.site): the text shows one address, the link opens another.
// Only texts with https:// or a path count: "Re.Zero" is a title, not an address.
export function disguisedLink(text) {
	for (const [, label, url] of text.matchAll(/\[([^\]]+)\]\(<?(https?:\/\/[^\s)>]+)/gi)) {
		const shown = label.trim().match(/^(?:https?:\/\/(?:www\.)?([\w.-]+\.[a-z]{2,})|(?:www\.)?([\w.-]+\.[a-z]{2,})\/)/i);
		if (!shown || !URL.canParse(url)) continue;
		const a = (shown[1] ?? shown[2]).toLowerCase();
		const b = new URL(url).hostname.replace(/^www\./, '');
		if (a !== b && !a.endsWith(`.${b}`) && !b.endsWith(`.${a}`)) return true;
	}
	return false;
}

// What to do about the newest message in `list` (one person's last minute, oldest first), or null
export function judge(list) {
	const message = list.at(-1);
	const now = message.createdTimestamp;
	const within = ms => list.filter(m => now - m.createdTimestamp <= ms);
	if (mostPings(message) >= 3) return { minutes: 5, reason: 'dieselbe Person dreimal oder öfter in einer Nachricht gepingt' };
	const sig = signature(message);
	const same = sig ? within(MIN).filter(m => signature(m) === sig) : [];
	// The usual pattern of a hacked account: the same text or picture in every channel
	if (new Set(same.map(m => m.channelId)).size >= 3) return { minutes: 60, reason: 'dieselbe Nachricht in mehreren Kanälen', remove: same };
	if (disguisedLink(message.content)) return { reason: 'Link, der eine andere Adresse anzeigt, als er öffnet', remove: [message] };
	if (same.filter(m => now - m.createdTimestamp <= MIN / 2).length >= 5)
		return { minutes: 5, reason: 'dieselbe Nachricht fünfmal hintereinander' };
	if (within(8000).length >= 8) return { minutes: 5, reason: 'zu viele Nachrichten auf einmal' };
	return null;
}

export async function moderate(message) {
	if (message.author.bot || message.webhookId) return;
	const key = `${message.guildId}:${message.author.id}`;
	const list = [...(recent.get(key) ?? []).filter(m => message.createdTimestamp - m.createdTimestamp <= MIN), message];
	recent.set(key, list);
	const verdict = judge(list);
	if (!verdict) return;
	if (verdict.minutes) recent.delete(key); // counted from scratch, so messages still on their way don't trigger it again
	const { minutes, reason, remove = [] } = verdict;
	const who = `${message.author.username} in #${message.channel.name}`;
	const failed = what => e => console.warn(`Anti-spam: ${what} (${who}, ${reason}) failed:`, e.message);
	const done = [];
	if (minutes) {
		const timedOut = await message.guild.members
			.fetch(message.author.id)
			.then(member => member.timeout(minutes * MIN, `Anti-Spam: ${reason}`))
			.catch(failed('timeout'));
		if (timedOut) done.push(`${minutes} Minuten Timeout`);
	}
	const removed = (await Promise.all(remove.map(m => m.delete().catch(failed('delete'))))).filter(Boolean).length;
	if (removed) done.push(removed === 1 ? 'Nachricht gelöscht' : `${removed} Nachrichten gelöscht`);
	if (!done.length) return;
	console.log(`Anti-spam: ${who}: ${done.join(', ')} (${reason})`);
	await message.channel
		.send({ content: `<@${message.author.id}>: ${done.join(', ')}. Grund: ${reason}.`, allowedMentions: { parse: [] } })
		.catch(failed('notice'));
}
