import test from 'node:test';
import assert from 'node:assert/strict';
import { commandFromMessage } from '../features/copy-post.js';
import { validateCommand } from '../store.js';

test('copy-post: a webhook rules embed becomes a valid custom command', () => {
	const c = commandFromMessage({
		content: '',
		embeds: [
			{
				title: 'Animeguckregelungen',
				description: '**Regel 1**\nHolt euch eure Rollen [hier](https://discord.com/channels/1/2) ab!',
				color: 0xff0000,
				fields: [{ name: 'Regel 2', value: 'Shadowtaggen ist verboten' }],
				thumbnail: { url: 'https://media.tenor.com/x.gif' },
				image: { url: 'https://i.imgur.com/y.png' },
				footer: { text: 'Alles blaue sind Links - die kann man ANKLICKEN', iconURL: null },
				author: null
			}
		]
	});
	assert.deepEqual(c, {
		text: undefined,
		embed: {
			title: 'Animeguckregelungen',
			description:
				'**Regel 1**\nHolt euch eure Rollen [hier](https://discord.com/channels/1/2) ab!\n\n**Regel 2**\nShadowtaggen ist verboten',
			color: 'ff0000',
			footer: { text: 'Alles blaue sind Links - die kann man ANKLICKEN' },
			thumbnail: 'https://media.tenor.com/x.gif',
			image: 'https://i.imgur.com/y.png'
		}
	});
	assert.equal(validateCommand({ name: 'regeln', ...c }), null);
	assert.equal(commandFromMessage({ content: 'nur Text', embeds: [] }).text, 'nur Text');
	assert.equal(commandFromMessage({ content: '', embeds: [{ color: 0x00ff00, description: 'x' }] }).embed.color, '00ff00');
});
