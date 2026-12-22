// Tiny JSON-file storage for feature settings. Data lives in memory and is written
// to <name>.json next to the bot on every save().
import { readFileSync, writeFileSync, existsSync, renameSync, readdirSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';

// C19: the group's schedule site, and a request to it that gives up after `ms` (a hanging site must not hold a command)
export const SITE = 'https://ryotsushigawa.github.io/anime-schedule/';
export const fetchSite = (file, ms = 8000, options = {}) => fetch(SITE + file, { signal: AbortSignal.timeout(ms), ...options });

// Minutes after the evening's midnight. As on the site (NIGHT_UNTIL in common.js), a time before 06:00 is the night
// after: Sunday's 00:30 is 1470, behind Sunday's 23:30.
export const NIGHT_UNTIL = 6 * 60;
export const planMinutes = (hour, minute) => (hour * 60 + minute < NIGHT_UNTIL ? 1440 : 0) + hour * 60 + minute;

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
const dataFiles = dir => readdirSync(dir).filter(f => f.endsWith('.json') && !NOT_DATA.has(f));
export function backupData(day, dir = new URL('./', import.meta.url)) {
	const root = new URL('backups/', dir);
	if (existsSync(new URL(`${day}/`, root))) return false;
	mkdirSync(new URL(`${day}/`, root), { recursive: true });
	for (const name of dataFiles(dir)) copyFileSync(new URL(name, dir), new URL(`${day}/${name}`, root));
	for (const old of readdirSync(root).sort().slice(0, -7)) rmSync(new URL(`${old}/`, root), { recursive: true, force: true });
	return true;
}

// /settings backup: every data file in one object, { "<name>.json": its content }. A file that can't be read is
// kept as text, so one broken file doesn't cost the whole backup.
export function readData(dir = new URL('./', import.meta.url)) {
	const parse = text => {
		try {
			return JSON.parse(text);
		} catch {
			return text;
		}
	};
	return Object.fromEntries(dataFiles(dir).map(name => [name, parse(readFileSync(new URL(name, dir), 'utf8'))]));
}
