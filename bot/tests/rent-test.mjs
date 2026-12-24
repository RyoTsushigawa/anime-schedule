import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
// A day of the status rented in the Taler-Shop: the votes helper's list, read once an hour
let answer = () => Response.json({ days: [{ day: '2026-12-26', text: 'Heute wird nicht geskippt' }] });
let asked = 0;
globalThis.fetch = async (url, init) => {
	if (!String(url).endsWith('/shop/bocchi')) throw Error('offline');
	asked++;
	assert.equal(init.headers.Origin, 'https://ryotsushigawa.github.io');
	return answer();
};
mock.method(console, 'error', () => {});
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-26T10:00:00+01:00') });
const { default: features, _data } = await import('../features/status.js');
const { setFile } = await import('../features/site-delays.js');
_data.enabled = true;
_data.overrides = { '2026-12-26': '19:30 Frieren' };
_data.idle = [];
delete _data.rent;
const shown = [];
const feature = features[0];
feature.init({ client: { on() {}, user: { setPresence: p => shown.push(p.activities[0]?.state) } }, customCommands: () => [] });
const at = async iso => {
	mock.timers.setTime(Date.parse(iso));
	feature.everyMinute();
	await new Promise(setImmediate);
	return shown.at(-1);
};

test('the rented saying stands before the show, only on its day', async () => {
	setFile({ moves: [], delays: [] });
	assert.equal(await at('2026-12-26T10:01:00+01:00'), 'Heute wird nicht geskippt · 19:30 Frieren');
	assert.equal(await at('2026-12-26T22:00:00+01:00'), 'Heute wird nicht geskippt', 'nothing coming up: the saying alone');
	_data.rent = false;
	assert.equal(await at('2026-12-26T18:00:00+01:00'), '19:30 Frieren', 'switched off');
	delete _data.rent;
	assert.equal(await at('2026-12-27T10:00:00+01:00'), 'Arbeitszeitbetrug');
});
test('asked once an hour; the days read before stay when the helper fails', async () => {
	await at('2026-12-28T10:00:00+01:00');
	const before = asked;
	await at('2026-12-28T10:30:00+01:00');
	assert.equal(asked, before);
	answer = () => new Response('', { status: 500 });
	assert.equal(await at('2026-12-26T18:00:00+01:00'), 'Heute wird nicht geskippt');
	assert.equal(await at('2026-12-28T11:01:00+01:00'), 'Arbeitszeitbetrug');
	assert.equal(asked, before + 1);
	assert.equal(await at('2026-12-26T18:00:00+01:00'), 'Heute wird nicht geskippt');
});
