// /post remembers the newest message it posted per custom command and channel; when the command changes
// (slash editor, web editor or commands.json by hand), the bot edits those messages, so e.g. a rules post
// stays editable. Per channel, so someone posting it elsewhere doesn't take the rules channel's copy away.
// store: { data, save } (jsonStore), build: command → message, fetchMessage: (channelId, messageId) → message.
export function postedMessages(store, build, fetchMessage) {
	const posts = store.data; // name → channel id → { message, built }
	return {
		remember(command, message) {
			(posts[command.name] ??= {})[message.channelId] = { message: message.id, built: JSON.stringify(build(command)) };
			store.save();
		},
		rename(from, to) {
			if (from === to || !posts[from]) return;
			posts[to] = posts[from];
			delete posts[from];
			store.save();
		},
		async update(commands) {
			for (const [name, channels] of Object.entries(posts)) {
				const command = commands.find(c => c.name === name);
				if (!command) continue;
				const m = build(command),
					built = JSON.stringify(m);
				for (const [channel, post] of Object.entries(channels)) {
					if (built === post.built) continue;
					post.built = built;
					store.save();
					try {
						// the whole message, so a removed text, embed or button row goes too
						await (
							await fetchMessage(channel, post.message)
						).edit({ content: m.content ?? '', embeds: m.embeds ?? [], components: m.components ?? [] });
					} catch (e) {
						// deleted by hand or no access any more: nothing left to keep up to date
						if (e.code === 10008 || e.code === 10003 || e.code === 50001) {
							delete channels[channel];
							store.save();
						} else console.error(`Updating the posted /${name} failed:`, e.message);
					}
				}
			}
		}
	};
}
