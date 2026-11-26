// Tiny JSON-file storage for feature settings. Data lives in memory and is written
// to <name>.json next to the bot on every save().
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';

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
