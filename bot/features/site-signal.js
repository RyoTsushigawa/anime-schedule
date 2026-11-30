// A nudge from the schedule site instead of asking it again and again: whenever the plan changes on GitHub
// (moves, delays, absences, nicknames), the site's "Bot signal" workflow posts one short line through a
// webhook into a hidden channel. The bot already has its Discord connection open, sees the message there
// (no message text needed) and reloads the plan at once; the regular check then only runs hourly, as a
// fallback. Set up with SIGNAL_CHANNEL in the .env (the channel's ID); without it nothing changes.
//
// The site itself is served by GitHub Pages, which takes about a minute to publish a change: so the files
// read from there (streams, nicknames) are read again a little later than moves.json (read from GitHub).
export const LATER_MS = 2 * 60_000;

// → the handler for messageCreate. Several signals close together count once (`wait` ms).
export function signalListener({ channelId, now, later, wait = 5000, laterMs = LATER_MS }) {
	let timer = null;
	let laterTimer = null;
	return message => {
		if (!channelId || message.channelId !== channelId || !message.webhookId) return false;
		message.delete?.().catch?.(() => {}); // keeps the channel empty when the bot may delete there
		clearTimeout(timer);
		clearTimeout(laterTimer);
		timer = setTimeout(() => {
			now();
			clearTimeout(laterTimer);
			laterTimer = setTimeout(later, laterMs);
		}, wait);
		return true;
	};
}
