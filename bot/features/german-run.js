// Backup for the weekly German run on the owner's PC (tools/weekly-run.mjs) while that PC stays off, e.g. on a trip.
// LiveChart shows the streams for the visitor's country, and this host is in Germany too. Once a night the bot looks
// at the site's streams-de.json; only when it is more than STALE_DAYS old (the PC runs weekly) does it take
// tools/build-streams.mjs from the site, run it in a temporary folder (about 15 minutes, LiveChart asks for 5 seconds
// between requests) and send streams-de.json and seasons.json to the schedule's helper, signed like /delay. The helper
// saves them only while the PC's data is still over a week old, so the PC always wins.
//   on by default since v8.32 (it only acts when the PC's data is old); GERMAN_BACKUP=off in the .env turns it off.
//   It needs DELAYS_URL and DELAYS_KEY. A failed run switches it off for this bot version (german-run.json) and says so
//   in the restart-notice channel; the next bot version tries again
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { send } from './delay.js';
import { fetchSite, jsonStore } from '../data.js';

// build-streams.mjs and what it loads, and the data it starts from
const TOOLS = [
	'build-streams.mjs',
	'livechart-pages.mjs',
	'fallback-links.mjs',
	'season-window.mjs',
	'release-lag.mjs',
	'sheet-backup.mjs',
	'season-covers.mjs'
];
const DATA = ['streams-de.json', 'seasons.json', 'config.json', 'wrapped-profiles.json'];
// The PC's run goes ahead after 6 days and any evening it is on; two more days leave it room first
export const STALE_DAYS = 8;
const TIMEZONE = process.env.TIMEZONE || 'Europe/Berlin';
// 03:17 at night: before the PC's 05:00, and the host's network is quiet
const AT = { hour: 3, minute: 17 };

// offIn: the bot version in which a run failed; off until a newer version arrives
const store = jsonStore('german-run', { offIn: null, reason: '' });
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
export const isOn = (env = process.env, offIn = store.data.offIn, version = VERSION) =>
	!/^(off|false|no|0)$/i.test(String(env.GERMAN_BACKUP || '').trim()) && !(offIn && offIn === version);
export const isStale = (generated, now = Date.now()) => !(now - Date.parse(generated) < STALE_DAYS * 86400000);
export function isTime(now = new Date()) {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
			.formatToParts(now)
			.map(p => [p.type, Number(p.value)])
	);
	return parts.hour === AT.hour && parts.minute === AT.minute;
}

async function download(name) {
	const res = await fetchSite(`${name}?t=${Date.now()}`, 30000);
	if (!res.ok) throw new Error(`${name}: the site answered ${res.status}`);
	return res.text();
}

function build(dir) {
	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [join(dir, 'tools', 'build-streams.mjs'), '--no-fallback-links'], {
			cwd: dir,
			stdio: ['ignore', 'pipe', 'pipe']
		});
		let tail = '';
		const keep = chunk => {
			tail = (tail + chunk).slice(-2000);
		};
		child.stdout.on('data', keep);
		child.stderr.on('data', keep);
		const timer = setTimeout(() => child.kill(), 60 * 60000);
		child.on('error', reject);
		child.on('close', code => {
			clearTimeout(timer);
			code === 0 ? resolve() : reject(new Error(`build-streams stopped (exit ${code}): ${tail.trim().split('\n').slice(-3).join(' | ')}`));
		});
	});
}

export async function runIfStale() {
	const live = JSON.parse(await download('streams-de.json'));
	if (!isStale(live.generated)) return 'the PC ran this week';
	const dir = join(tmpdir(), 'anime-german-run');
	await mkdir(join(dir, 'tools'), { recursive: true });
	for (const name of TOOLS) await writeFile(join(dir, 'tools', name), await download('tools/' + name));
	for (const name of DATA) await writeFile(join(dir, name), await download(name));
	await build(dir);
	const files = {};
	for (const name of ['streams-de.json', 'seasons.json']) files[name] = JSON.parse(await readFile(join(dir, name), 'utf8'));
	const answer = await send({ germanData: files });
	return `saved ${(answer.saved || []).join(', ') || 'nothing'}`;
}

let running = false,
	lastRun = '';
// Called every minute (with /delay's clock); the run itself goes on in the background
export function germanRunTick(now = new Date(), client = null) {
	if (!isOn() || running || !isTime(now)) return;
	const day = now.toISOString().slice(0, 10);
	if (lastRun === day) return;
	lastRun = day;
	running = true;
	runIfStale()
		.then(result => console.log(`German backup run: ${result}`))
		.catch(async error => {
			console.error(`German backup run failed: ${error.message}`);
			store.data.offIn = VERSION;
			store.data.reason = error.message.slice(0, 300);
			store.save();
			// loaded here, not at the top: settings.js reaches this file through delay.js
			const text = `⚠️ German backup run failed and is now off (bot v${VERSION}): ${store.data.reason}. The next bot version tries again; GERMAN_BACKUP=off in .env keeps it off for good.`;
			if (client)
				await import('./settings.js')
					.then(({ postNotice }) => postNotice(client, text))
					.catch(e => console.error('German backup notice failed:', e.message));
		})
		.finally(() => {
			running = false;
		});
}
