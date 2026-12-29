import test from 'node:test';
import assert from 'node:assert/strict';
import { signalListener } from '../features/site-signal.js';
// The site's nudge: a webhook line in the hidden channel → the plan is read again (once for a burst),
// the Pages files a bit later; other channels and people's messages don't count
const sleep = ms => new Promise(r => setTimeout(r, ms));
test('a webhook line in the signal channel reloads once, then the site files later; the line is removed', async () => {
	const calls = [],
		deleted = [];
	const listen = signalListener({ channelId: '42', now: () => calls.push('now'), later: () => calls.push('later'), wait: 20, laterMs: 30 });
	const msg = (channelId, webhookId) => ({
		channelId,
		webhookId,
		delete: async () => {
			deleted.push(channelId);
		}
	});
	assert.equal(listen(msg('42', 'w1')), true);
	assert.equal(listen(msg('42', 'w1')), true); // a second change right after: still one reload
	assert.equal(listen(msg('7', 'w1')), false); // another channel
	assert.equal(listen(msg('42', null)), false); // a person writing there
	await sleep(35);
	assert.deepEqual(calls, ['now']);
	await sleep(40);
	assert.deepEqual(calls, ['now', 'later']);
	assert.deepEqual(deleted, ['42', '42']);
});
test('without a channel set up, nothing is listened to', () => {
	const listen = signalListener({
		channelId: '',
		now: () => {
			throw Error('no');
		},
		later: () => {}
	});
	assert.equal(listen({ channelId: '42', webhookId: 'w' }), false);
});
test('a second signal arriving before laterMs cancels the first delayed metadata timer', async () => {
	const calls = [];
	const listen = signalListener({ channelId: '42', now: () => calls.push('now'), later: () => calls.push('later'), wait: 15, laterMs: 45 });
	const msg = { channelId: '42', webhookId: 'w1', delete: async () => {} };
	listen(msg);
	await sleep(25); // first now() has fired, later() scheduled for +45ms
	assert.deepEqual(calls, ['now']);
	listen(msg); // second signal resets both timers
	await sleep(30); // original later() would have fired by now if not cancelled
	assert.deepEqual(calls, ['now', 'now']);
	await sleep(40); // single rescheduled later() fires
	assert.deepEqual(calls, ['now', 'now', 'later']);
});
