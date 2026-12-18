// Tiny JSON-file storage for feature settings. Data lives in memory and is written
// to <name>.json next to the bot on every save().
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';

// C19: the group's schedule site, and a request to it that gives up after `ms` (a hanging site must not hold a command)
export const SITE = 'https://ryotsushigawa.github.io/anime-schedule/';
export const fetchSite = (file, ms = 8000, options = {}) => fetch(SITE + file, { signal: AbortSignal.timeout(ms), ...options });

export function jsonStore(name, fallback) {
	const file = new URL(`./${name}.json`, import.meta.url);
	const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : structuredClone(fallback);
	return {
		data,
		// Write to a temp file first so a crash mid-write can't leave a half-written file.
		save() {
			const temp = new URL(`./${name}.json.tmp`, import.meta.url);
			writeFileSync(temp, JSON.stringify(data, null, 2) + '\n');
			renameSync(temp, file);
		}
	};
}
