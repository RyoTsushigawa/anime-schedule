import test from 'node:test';
import assert from 'node:assert/strict';
// "Abwesend eintragen" on a message: the writer is entered as away for today, through the site's helper
process.env.DELAYS_URL = 'https://helper.test/';
process.env.DELAYS_KEY = 'test-key-that-is-long-enough-123';
const saved = [];
let file = { moves: [], absent: [{ day: '2000-01-01', people: ['Old'] }] };
globalThis.fetch = async (url, options = {}) => {
	const u = String(url),
		reply = data => ({ ok: true, status: 200, json: async () => data });
	if (u.endsWith('wrapped-profiles.json')) return reply({ MaRyo: [], Rei: [], Terra: [], Belly: [] });
	if (u.includes('/chronicle/'))
		return u.includes(seasonKeys()[0])
			? { ok: false, status: 404 }
			: reply({ plan: { people: ['MaRyo', 'Matthias', 'Sophie'], hiddenPeople: ['Sophie'] } });
	if (u.endsWith('week-post.json')) return { ok: false, status: 404 };
	if (u.startsWith('https://api.github.com/')) return reply(file);
	if (u === 'https://helper.test/') {
		const op = JSON.parse(options.body);
		saved.push(op);
		file = { ...file, absent: [...file.absent.filter(x => !op.days.includes(x.day)), ...op.absent] };
		return reply(file);
	}
	throw new Error('unexpected ' + u);
};
const { seasonKeys, knownPeople } = await import('../features/absent.js');
const {
	personFor,
	timeChoices,
	default: [feature]
} = await import('../features/absent-message.js');
const { todayKey } = await import('../features/status.js');
const { rmSync } = await import('node:fs');
test.after(() => rmSync(new URL('../people-ids.json', import.meta.url), { force: true }));

test('names: Guckplan columns without AniList too (last season while the new plan is missing), hidden ones left out', async () => {
	assert.deepEqual(seasonKeys('2026-12-03'), ['fall-2026', 'summer-2026']);
	assert.deepEqual(seasonKeys('2027-01-02'), ['winter-2027', 'fall-2026']);
	const names = await knownPeople();
	assert.ok(names.includes('Matthias') && names.includes('Terra'));
	assert.ok(!names.includes('Sophie'));
});
test("the writer's Discord name finds the group name; unclear or unknown gives null", () => {
	const people = ['MaRyo', 'Rei', 'Terra', 'Belly'];
	assert.equal(personFor(people, ['terra', 'Terramel']), 'Terra');
	assert.equal(personFor(people, ['Reidroc']), 'Rei');
	assert.equal(personFor(people, [null, 'RyoTsushigawa', 'ryo']), 'MaRyo');
	assert.equal(personFor(people, ['Stranger']), null);
	assert.equal(personFor(['Ann', 'Anna'], ['Anna']), 'Anna');
});
function interaction(message) {
	const replies = [];
	return {
		replies,
		targetMessage: message,
		deferReply: async () => {},
		deferUpdate: async () => {},
		editReply: async r => {
			replies.push(r);
		},
		customId: ''
	};
}
test("right-click on Terra's message: Terra away today, private answer with Rückgängig; undo removes it", async () => {
	const i = interaction({ author: { username: 'terramel', globalName: 'Terra' }, member: { displayName: 'Terra' } });
	await feature.execute(i);
	const day = todayKey();
	assert.deepEqual(saved.at(-1), { absent: [{ day, people: ['Terra'] }], days: [day] });
	assert.match(i.replies[0].content, /Terra\*\* ist abwesend: heute/);
	const undo = i.replies[0].components.flatMap(r => r.components).find(b => b.custom_id.startsWith('absmsg:undo:'));
	assert.equal(undo.label, '↩ Rückgängig');
	const u = interaction();
	u.customId = undo.custom_id;
	await feature.button(u);
	assert.deepEqual(saved.at(-1), { absent: [], days: [day] });
	assert.match(u.replies[0].content, /Terra ist doch da/);
});
test("unknown writer: the group's names to pick from, then saved for that person", async () => {
	const author = { id: '123456789012345678', username: 'newbie', toString: () => '<@1>' };
	const i = interaction({ author, member: { displayName: 'Newbie' } });
	await feature.execute(i);
	const picks = i.replies[0].components.flatMap(r => r.components);
	for (const name of ['Belly', 'MaRyo', 'Rei', 'Terra'])
		assert.ok(
			picks.some(b => b.label === name),
			name
		);
	const p = interaction();
	p.customId = picks.find(b => b.label === 'Rei').custom_id;
	await feature.button(p);
	assert.deepEqual(saved.at(-1), { absent: [{ day: todayKey(), people: ['Rei'] }], days: [todayKey()] });
	assert.match(p.replies[0].content, /Rei\*\* ist abwesend/);
	// the pick is remembered for that Discord account: next time no buttons, straight to Rei
	const again = interaction({ author, member: { displayName: 'Newbie' } });
	await feature.execute(again);
	assert.ok(!again.replies[0].components.flatMap(r => r.components).some(b => b.custom_id.startsWith('absmsg:who:')));
	assert.match(again.replies[0].content, /Rei\*\* ist abwesend/);
});
test('it is a message command (right-click › Apps), without description or options', () => {
	assert.deepEqual(feature.data, { name: 'Abwesend eintragen', type: 3 });
});
test('"Heute raus" under the daily post: whoever clicks is away today, answered only for them; an old post says so', async () => {
	const day = todayKey();
	let deferred = null,
		updated = false;
	const i = {
		...interaction(),
		customId: 'absmsg:daily:' + day,
		user: { username: 'bellyboy', globalName: 'Belly' },
		member: { displayName: 'Belly' },
		deferReply: async o => {
			deferred = o;
		},
		deferUpdate: async () => {
			updated = true;
		}
	};
	await feature.button(i);
	assert.equal(deferred?.flags, 64, 'a private answer');
	assert.equal(updated, false, 'the daily post itself stays as it is');
	assert.ok(
		saved.at(-1).absent.some(x => x.day === day && x.people.includes('Belly') && !x.from && !x.until && !x.maybe),
		'Belly away all day'
	);
	assert.match(i.replies[0].content, /Belly\*\* ist abwesend: heute/);
	const before = saved.length;
	const old = { ...interaction(), customId: 'absmsg:daily:2000-01-02', user: { username: 'bellyboy' }, member: { displayName: 'Belly' } };
	await feature.button(old);
	assert.equal(saved.length, before, "nothing saved from yesterday's post");
	assert.match(old.replies[0].content, /Tagesplan ist von/);
});
test('"Spontan da" under the daily post: replaces today\'s absence; an unknown clicker keeps "spontan da" through the name buttons', async () => {
	const day = todayKey();
	const mine = () => file.absent.filter(x => x.day === day && x.people.includes('Belly'));
	const click = async (action, who) => {
		const i = { ...interaction(), customId: `absmsg:${action}:${day}`, ...who };
		await feature.button(i);
		return i.replies.at(-1);
	};
	const belly = { user: { username: 'bellyboy', globalName: 'Belly' }, member: { displayName: 'Belly' } };
	await click('daily', belly);
	assert.match((await click('maybe', belly)).content, /Belly\*\* ist spontan da: heute/);
	assert.deepEqual(
		mine().map(x => !!x.maybe),
		[true],
		'only spontan da is left'
	);
	const asked = await click('maybe', { user: { id: '9', username: 'x' }, member: { displayName: 'Nobody' } });
	assert.match(asked.content, /als spontan da eintragen/);
	assert.ok(asked.components.flatMap(r => r.components).every(b => b.custom_id.startsWith(`absmsg:who:9:${day}:m:`)));
});
test('right-click a member › Name zuordnen: the picked name is bound to their Discord ID', async () => {
	const whois = (await import('../features/absent-message.js')).default.find(f => f.data.name === 'Name zuordnen');
	assert.equal(whois.data.type, 2);
	const target = { id: '223456789012345678', username: 'found_liszt', toString: () => '<@2>' };
	const i = { ...interaction(), targetUser: target, targetMember: { displayName: 'Found Liszt' } };
	await whois.execute(i);
	const pick = i.replies[0].components.flatMap(r => r.components).find(b => b.label === 'Belly');
	const b = interaction();
	b.customId = pick.custom_id;
	await whois.button(b);
	assert.match(b.replies[0].content, /ist jetzt \*\*Belly\*\*/);
	const msg = interaction({ author: target, member: { displayName: 'Found Liszt' } });
	await feature.execute(msg);
	assert.match(msg.replies[0].content, /Belly\*\* ist abwesend/);
});
test('Name zuordnen says when the name is only guessed from the display name', async () => {
	const whois = (await import('../features/absent-message.js')).default.find(f => f.data.name === 'Name zuordnen');
	const target = { id: '323456789012345678', username: 'pseudo', toString: () => '<@3>' };
	const i = { ...interaction(), targetUser: target, targetMember: { displayName: 'Pseudoghost | Terra' } };
	await whois.execute(i);
	assert.match(i.replies[0].content, /Gerade \(am Namen erkannt, noch nicht gespeichert\): \*\*Terra\*\*/);
});
test('/settings check names line: who has no Discord ID saved yet', async () => {
	const { namesLine } = await import('../features/settings-check.js');
	const { rememberPerson } = await import('../features/absent.js');
	rememberPerson('123456789012', 'Matthias');
	const line = await namesLine();
	assert.match(line, /linked to a Discord ID · not yet: .*Terra/);
	assert.doesNotMatch(line.split('not yet:')[1], /Matthias/);
});
test('"Später da" / "Früher weg": today\'s show times without the first, then whoever picks is entered', async () => {
	const shows = [{ time: '19:00' }, { time: '20:30' }, { time: '20:00' }, { time: '20:00' }];
	assert.deepEqual(timeChoices(shows, 'later'), [
		{ label: 'ab 20:00 da', tok: 'u2000' },
		{ label: 'ab 20:30 da', tok: 'u2030' }
	]);
	assert.deepEqual(
		timeChoices(shows, 'early').map(c => c.tok),
		['f2000', 'f2030']
	);
	assert.deepEqual(timeChoices([{ time: '19:00' }], 'later'), [], 'one show: nothing to pick, that\'s "Heute raus"');
	const day = todayKey();
	const i = {
		...interaction(),
		customId: `absmsg:at:${day}:u2030`,
		user: { username: 'bellyboy', globalName: 'Belly' },
		member: { displayName: 'Belly' }
	};
	await feature.button(i);
	assert.ok(
		saved.at(-1).absent.some(x => x.day === day && x.people.includes('Belly') && x.until === '20:30'),
		'Belly away until 20:30'
	);
	assert.match(i.replies.at(-1).content, /Belly\*\* ist abwesend: heute, .* da ab 20:30/);
	const stranger = {
		...interaction(),
		customId: `absmsg:at:${day}:f2100`,
		user: { id: '9', username: 'x' },
		member: { displayName: 'Nobody' }
	};
	await feature.button(stranger);
	assert.match(stranger.replies.at(-1).content, /Wer bist du\? Für heute ab 21:00 weg/);
});
test('the saved Discord names go to the site (Discord login) through the helper', async () => {
	const { rememberPerson, shareIds } = await import('../features/absent.js');
	rememberPerson('223456789012', 'Belly');
	await shareIds();
	assert.equal(saved.at(-1).discordPeople['223456789012'], 'Belly');
});
