import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
// The update zip holds a fixed list of top-level files (bot-release.yml, update.sh) plus features/ and tests/.
// A new top-level module missing from that list crashed 8.9.0 on the host, so every local import is checked.
const dir = new URL('../', import.meta.url);
const zipLine = readFileSync(new URL('../../.github/workflows/bot-release.yml', import.meta.url), 'utf8').match(
	/zip -X -q [^\n]+\\\n[^\n]+/
)[0];
const shipped = new Set(zipLine.split(/\s+/).filter(w => /\.(js|json|sh|bat|md)$/.test(w) && !w.includes('*')));
test('every top-level module the bot imports is in the update zip', () => {
	const sources = [
		...readdirSync(dir)
			.filter(f => f.endsWith('.js'))
			.map(f => [f, '']),
		...readdirSync(new URL('features/', dir))
			.filter(f => f.endsWith('.js'))
			.map(f => [f, 'features/'])
	];
	for (const [file, folder] of sources) {
		for (const [, target] of readFileSync(new URL(folder + file, dir), 'utf8').matchAll(/(?:from |import\()'(\.\.?\/[^']+)'/g)) {
			const path = new URL(target, new URL(folder, dir)).pathname.slice(dir.pathname.length);
			if (path.startsWith('features/') || path.startsWith('node_modules/')) continue;
			assert.ok(shipped.has(path), `${folder}${file} imports ${path}, which the update zip leaves out`);
		}
	}
});
test('update.sh accepts every top-level file the zip ships', () => {
	const allowed = readFileSync(new URL('update.sh', dir), 'utf8').match(/allowed = \{([^}]+)\}/)[1];
	for (const file of shipped) assert.ok(allowed.includes(`'${file}'`), `${file} is in the zip, but update.sh would refuse it`);
});
