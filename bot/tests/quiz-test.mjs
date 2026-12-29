import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { PermissionFlagsBits as Perm, PermissionsBitField } from 'discord.js';
import features from '../features/index.js';
import settings from '../features/settings.js';
import { makeQuestion, resultText, seasonsOf } from '../features/quiz.js';

const file = new URL('../settings.json', import.meta.url);
const saved = existsSync(file) ? readFileSync(file) : null;
after(() => (saved ? writeFileSync(file, saved) : rmSync(file, { force: true })));

const chronicle = JSON.parse(readFileSync(new URL('../../chronicle-lite.json', import.meta.url), 'utf8'));
const seasons = seasonsOf(chronicle, '2026-12-23');
const quiz = features.find(f => f.data.name === 'quiz');

test('the running season and the four before, no hidden people', () => {
	assert.deepEqual(
		seasons.map(s => s.name),
		chronicle.seasons.filter(s => ['fall-2025', 'winter-2026', 'spring-2026', 'summer-2026', 'fall-2026'].includes(s.key)).map(s => s.name)
	);
	const hidden = chronicle.seasons.find(s => s.key === 'fall-2026').plan.hiddenPeople;
	assert.ok(!seasons.at(-1).people.some(p => hidden.includes(p)));
	assert.ok(seasons.every(s => s.shows.length > 10));
});

test('every question: four different options that fit a button, exactly one of them right', () => {
	for (const kind of ['watcher', 'missing', 'both', 'crowd', 'day'])
		for (let i = 0; i < 300; i++) {
			const q = makeQuestion(seasons, [kind]);
			assert.equal(new Set(q.options).size, 4);
			assert.ok(q.options.every(o => o.length <= 80));
			const { shows } = seasons.find(s => s.name === q.season);
			const show = shows.find(x => x.title === q.prompt.match(/„(.+)“/)?.[1]);
			const of = title => shows.find(x => x.title === title);
			const pair = q.prompt.match(/hatten (.+) und (.+) beide/)?.slice(1);
			const most = kind === 'crowd' && Math.max(...q.options.map(o => of(o).people.length));
			const right = {
				watcher: o => show.people.includes(o),
				missing: o => !show.people.includes(o),
				both: o => pair.every(p => of(o).people.includes(p)),
				crowd: o => of(o).people.length === most,
				day: o => show.day === o
			}[kind];
			assert.deepEqual(q.options.filter(right), [q.answer], q.prompt);
		}
	assert.equal(makeQuestion([]), null);
});

test('off by default; one question per channel; guesses can change; the answer comes after 30 seconds', async t => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(chronicle)));
	const said = [];
	const say = async m => void said.push(typeof m === 'string' ? { content: m } : m);
	const base = { guildId: 'g', channelId: 'c', reply: say, editReply: say, deferReply: async () => {}, deleteReply: async () => {} };
	const press = (user, customId) => quiz.button({ ...base, customId, user: { id: user } });

	await quiz.execute({ ...base, id: '1' });
	assert.match(said.pop().content, /settings quiz/);
	await settings[0].execute({
		...base,
		memberPermissions: new PermissionsBitField([Perm.ManageGuild]),
		options: { getSubcommand: () => 'quiz', getBoolean: () => true }
	});
	assert.match(said.pop().content, /on/);

	await quiz.execute({ ...base, id: '1' });
	const [{ components }] = said.pop().components;
	assert.ok(components.every(b => b.style === 2 && !b.disabled));
	await quiz.execute({ ...base, id: '2' });
	assert.match(said.pop().content, /läuft schon/);
	await press('u1', components[0].custom_id);
	await press('u1', components[1].custom_id);
	await press('u2', components[1].custom_id);
	said.length = 0;
	t.mock.timers.tick(30_000);
	const result = said.pop();
	assert.match(result.content, /(Richtig|Daneben): <@u1>, <@u2>$/);
	assert.equal(result.components[0].components.filter(b => b.style === 3).length, 1);
	await press('u3', components[0].custom_id);
	assert.match(said.pop().content, /schon vorbei/);

	fetch.mock.mockImplementation(async () => Promise.reject(new Error('offline')));
	for (const id of ['3', '4']) {
		await quiz.execute({ ...base, id });
		assert.match(said.pop().content, /nicht erreichbar/);
	}
});

test('nobody guessed', () => {
	assert.match(resultText(makeQuestion(seasons), new Map()), /Niemand hat geraten/);
});

// /spruch was imported in index.js but missing from its list, so Discord never got it
test('every command list in features/ is registered', async () => {
	for (const file of readdirSync(new URL('../features/', import.meta.url)).filter(f => f !== 'index.js')) {
		const { default: list } = await import(`../features/${file}`);
		if (Array.isArray(list)) for (const f of list) assert.ok(features.includes(f), `${file}: ${f.data.name}`);
	}
});
