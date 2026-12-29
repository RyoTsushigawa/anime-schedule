// Updates as soon as one is published: the bot release workflow posts a line as "bot-update" through the
// site's signal webhook (SIGNAL_CHANNEL, see site-signal.js); the bot then runs auto-update.sh right away
// instead of waiting for its next timer run (which stays as the fallback). Linux hosts with auto-update.sh only.
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const UPDATE_SENDER = 'bot-update';
// The webhook's name is set per message and visible without the Message Content Intent
export const isUpdateSignal = (message, channelId) =>
	!!channelId && message.channelId === channelId && !!message.webhookId && message.author?.username === UPDATE_SENDER;

const dir = fileURLToPath(new URL('..', import.meta.url));
// the restart notice says when an update came this way (settings.js): proof that the signal arrives
export const SIGNAL_MARK = dir + '.update-signal';

// Called where the signal channel is set up (status.js)
export function listenForUpdates(client, channelId) {
	if (process.platform === 'win32' || !existsSync(dir + 'auto-update.sh')) return;
	client.on('messageCreate', message => {
		if (!isUpdateSignal(message, channelId)) return;
		try {
			writeFileSync(SIGNAL_MARK, new Date().toISOString());
		} catch {}
		// nohup in the background: update.sh restarts the bot with pm2, which would also stop a direct child
		spawn('bash', ['-c', 'nohup bash auto-update.sh > /dev/null 2>&1 &'], { cwd: dir, detached: true, stdio: 'ignore' }).unref();
		console.log('Update signal: checking for the new version now');
	});
}
