import test from 'node:test';
import assert from 'node:assert/strict';
import { knownPeople } from '../features/absent.js';

test('site not reachable when the names are first read: asked again after a minute, not after an hour', async t => {
	t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T08:00:00Z') });
	let up = false;
	t.mock.method(globalThis, 'fetch', async url =>
		up && String(url).endsWith('wrapped-profiles.json') ? new Response('{"Rei":[]}') : new Response('', { status: 503 })
	);
	assert.deepEqual(await knownPeople(), []);
	up = true;
	assert.deepEqual(await knownPeople(), []);
	t.mock.timers.tick(61_000);
	assert.deepEqual(await knownPeople(), ['Rei']);
});
