import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, moderate, mostPings, disguisedLink } from '../features/moderation.js';

const msg = (content, { at = 0, channelId = 'c1', pinged = ['1', '2', '3'], files = [], ...rest } = {}) => ({
	content,
	createdTimestamp: at,
	channelId,
	attachments: new Map(files.map((f, i) => [i, f])),
	mentions: { users: new Map(pinged.map(id => [id, {}])) },
	...rest
});
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

test('three pings of the same person in one message', () => {
	assert.equal(judge([msg('<@1> <@!1>\n<@1>')]).minutes, 5);
	assert.equal(judge([msg('<@1> <@1> und <@2> <@3>')]), null);
	assert.equal(mostPings(msg('`<@1><@1><@1>`', { pinged: [] })), 0, 'inside code nobody is pinged');
});

test('the same message: five in a row, or in three channels (those copies go)', () => {
	assert.equal(judge(times(4, i => msg('lol', { at: i * 5000 }))), null);
	assert.equal(judge(times(5, i => msg('LOL ', { at: i * 5000 }))).minutes, 5);
	const files = [{ name: 'a.png', size: 5 }];
	const spread = judge(times(3, i => msg('', { at: i * 9000, channelId: `c${i}`, files })));
	assert.equal(spread.minutes, 60);
	assert.equal(spread.remove.length, 3);
	assert.equal(judge(times(5, i => msg('', { at: i * 5000, channelId: `c${i}` }))), null, 'without readable text nothing is compared');
});

test('a flood of messages', () => {
	assert.equal(judge(times(8, i => msg(`m${i}`, { at: i * 1000 }))).minutes, 5);
	assert.equal(judge(times(8, i => msg(`m${i}`, { at: i * 2000 }))), null);
});

test('disguised links', () => {
	assert.ok(disguisedLink('[steamcommunity.com/gift/50](https://evil.example/x)'));
	assert.ok(disguisedLink('[https://discord.com](https://evil.example)'));
	for (const ok of [
		'[Re.Zero](https://www.crunchyroll.com/x)',
		'[www.anilist.co/anime/1](https://anilist.co/anime/1)',
		'[hier](https://a.example)',
		'https://a.example'
	])
		assert.ok(!disguisedLink(ok), ok);
});

test('moderate: timeout and a notice that pings nobody; bots are left alone; a refused timeout claims nothing', async () => {
	const run = async (over, timeout) => {
		const sent = [];
		await moderate(
			msg('<@1><@1><@1>', {
				guildId: 'g',
				author: { id: '9', username: 'x', bot: false },
				guild: { members: { fetch: async () => ({ timeout }) } },
				channel: { name: 'c', send: async m => sent.push(m) },
				...over
			})
		);
		return sent;
	};
	let ms;
	const sent = await run({}, async t => ((ms = t), {}));
	assert.equal(ms, 300_000);
	assert.match(sent[0].content, /5 Minuten Timeout/);
	assert.deepEqual(sent[0].allowedMentions, { parse: [] });
	assert.equal((await run({ author: { id: '8', bot: true } }, async () => assert.fail())).length, 0);
	assert.equal((await run({}, async () => Promise.reject(new Error('Missing Permissions')))).length, 0);
});
