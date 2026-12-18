import test from 'node:test';
import assert from 'node:assert/strict';
import { postedMessages } from '../features/posted.js';

const build = c => (c.embed ? { embeds: [c.embed] } : { content: c.text });
const setup = () => {
	const store = {
			data: {},
			saves: 0,
			save() {
				this.saves++;
			}
		},
		edits = [],
		gone = new Set();
	const fetchMessage = async (ch, id) => {
		if (gone.has(id)) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
		return { edit: async m => edits.push([id, m]) };
	};
	return { store, edits, gone, posted: postedMessages(store, build, fetchMessage) };
};

test('posted: a changed command edits its posted message, an unchanged one does not', async () => {
	const { store, edits, posted } = setup();
	posted.remember({ name: 'regeln', embed: { title: 'Regeln' } }, { channelId: 'c1', id: 'm1' });
	await posted.update([{ name: 'regeln', embed: { title: 'Regeln' } }]);
	assert.equal(edits.length, 0);
	await posted.update([{ name: 'regeln', embed: { title: 'Neue Regeln' } }]);
	assert.deepEqual(edits, [['m1', { content: '', embeds: [{ title: 'Neue Regeln' }], components: [] }]]);
	await posted.update([{ name: 'regeln', embed: { title: 'Neue Regeln' } }]);
	assert.equal(edits.length, 1, 'only once per change');
	posted.rename('regeln', 'rules');
	assert.ok(store.data.rules && !store.data.regeln);
});

test('posted: a message deleted by hand is forgotten', async () => {
	const { store, gone, posted } = setup();
	posted.remember({ name: 'x', text: 'a' }, { channelId: 'c', id: 'm2' });
	gone.add('m2');
	await posted.update([{ name: 'x', text: 'b' }]);
	assert.deepEqual(store.data, { x: {} });
});

test("posted: a copy in another channel does not take the rules channel's copy away", async () => {
	const { edits, posted } = setup();
	posted.remember({ name: 'regeln', text: 'a' }, { channelId: 'rules', id: 'm1' });
	posted.remember({ name: 'regeln', text: 'a' }, { channelId: 'chat', id: 'm9' });
	await posted.update([{ name: 'regeln', text: 'b' }]);
	assert.deepEqual(edits.map(([id]) => id).sort(), ['m1', 'm9']);
});
