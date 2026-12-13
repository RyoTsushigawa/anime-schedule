import test from 'node:test';
import assert from 'node:assert/strict';
import { isUpdateSignal } from '../features/self-update.js';

test('self-update: only the release workflow\'s webhook line in the signal channel starts an update', () => {
	const m = over => ({ channelId: 'sig', webhookId: 'w', author: { username: 'bot-update' }, ...over });
	assert.equal(isUpdateSignal(m(), 'sig'), true);
	assert.equal(isUpdateSignal(m({ author: { username: 'Simulcast' } }), 'sig'), false, 'a plan signal');
	assert.equal(isUpdateSignal(m({ webhookId: null }), 'sig'), false, 'a person or bot named bot-update');
	assert.equal(isUpdateSignal(m({ channelId: 'chat' }), 'sig'), false);
	assert.equal(isUpdateSignal(m(), ''), false);
});
