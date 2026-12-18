// Tiny JSON-file storage for feature settings. Data lives in memory and is written
// to <name>.json next to the bot on every save().
import { readFileSync, writeFileSync, existsSync, renameSync, readdirSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';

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

// D1: once a day a copy of every data file in backups/<day>/; the newest seven days stay.
const NOT_DATA = new Set(['package.json', 'package-lock.json']);
export function backupData(day, dir = new URL('./', import.meta.url)) {
	const root = new URL('backups/', dir);
	if (existsSync(new URL(`${day}/`, root))) return false;
	mkdirSync(new URL(`${day}/`, root), { recursive: true });
	for (const name of readdirSync(dir).filter(f => f.endsWith('.json') && !NOT_DATA.has(f)))
		copyFileSync(new URL(name, dir), new URL(`${day}/${name}`, root));
	for (const old of readdirSync(root).sort().slice(0, -7)) rmSync(new URL(`${old}/`, root), { recursive: true, force: true });
	return true;
}
