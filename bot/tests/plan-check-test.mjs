import test from 'node:test';
import assert from 'node:assert/strict';
import { checkToday, comparePlans, differenceNotice, formatCheck, planLines, todaysSources } from '../features/plan-check.js';
import { loadDailyPost, setDailyPost } from '../features/site-daily.js';
import { loadDelays } from '../features/site-delays.js';
import status, { now } from '../features/status.js';
import { weekdayOf } from '../features/week-commands.js';
import { formatWeek } from '../features/week.js';

// G12 /abgleich, H1 watchdog: today's plan on the site against the Daily Post, the status and the weekday command
const KEY = '2026-12-22';
const SITE = 'Am Dienstag stehen an:\n\n19:00 Cold Sato (Finale)\n20:00 Chojo (Finale) / Magician\n\nPasst?\n\nAbwesend: Rei';
const days = { [KEY]: SITE };
const post = { date: KEY, text: '<@&1>\n\nHeute stehen an:\n\n19:00 Cold Sato (Finale)\n20:00 Chojo (Finale) / Magician\n\nPasst?' };
const live = {
	source: 'daily-post',
	shows: [
		{ time: '19:00', name: 'Cold Sato' },
		{ time: '20:00', name: 'Chojo / Magician' }
	]
};
const commands = [{ name: 'dienstag', text: SITE + '\n---\nEigener Text 21:00 bleibt' }];

test('planLines: one line per slot, notes and pings left out, a parallel slot stays one line', () => {
	assert.deepEqual(planLines(SITE), ['19:00 Cold Sato', '20:00 Chojo / Magician']);
});

test('all four agree: everything ok; the own text under --- in the command is not compared', () => {
	const t = todaysSources(KEY, days, post, live, commands, true);
	const results = comparePlans(t.site, t.sources);
	assert.deepEqual(
		results.map(r => r.ok),
		[true, true, true]
	);
	assert.match(formatCheck(KEY, t.site, results), /✅ Daily Post in Discord/);
});

test('a Daily Post not edited after a change and a delay the status has: named precisely', () => {
	const stale = { ...post, text: post.text.replace('20:00 Chojo', '20:30 Chojo') };
	const late = { ...live, shows: [live.shows[0], { time: '20:15', name: 'Chojo / Magician' }] };
	const t = todaysSources(KEY, days, stale, late, commands, false);
	const results = comparePlans(t.site, t.sources);
	assert.deepEqual(
		results.map(r => r.ok),
		[false, false, null]
	);
	assert.deepEqual(results[0].missing, ['20:00 Chojo / Magician']);
	assert.deepEqual(results[1].extra, ['20:15 Chojo / Magician']);
	const text = formatCheck(KEY, t.site, results);
	assert.match(text, /⚠️ Daily Post in Discord: fehlt 20:00 Chojo \/ Magician · anders: 20:30 Chojo \/ Magician/);
	assert.match(text, /➖ \/dienstag: von Hand gepflegt/);
});

test("before 09:00 yesterday's post is not compared; no text for today: nothing to compare", () => {
	const t = todaysSources(KEY, days, { ...post, date: '2026-12-21' }, live, [], true);
	assert.equal(comparePlans(t.site, t.sources)[0].ok, null);
	assert.equal(todaysSources('2026-12-23', days, post, live, commands, true), null);
});

test('H1: a difference is told once, only after 30 minutes; a new one starts again, ok clears it', () => {
	const t = todaysSources(KEY, days, { ...post, text: '19:00 Cold Sato' }, live, commands, true);
	const check = { key: KEY, site: t.site, results: comparePlans(t.site, t.sources) };
	const state = {};
	assert.equal(differenceNotice(state, check, 0), null);
	assert.equal(differenceNotice(state, check, 29 * 60000), null);
	assert.match(differenceNotice(state, check, 31 * 60000), /Plan-Abgleich/);
	assert.equal(differenceNotice(state, check, 60 * 60000), null, 'only once');
	const fine = { key: KEY, site: t.site, results: [{ ok: true }] };
	assert.equal(differenceNotice(state, fine, 61 * 60000), null);
	assert.equal(state.sig, null);
});

test('G2: /woche takes today from the same place as /heute, other days from the site', () => {
	const week = { [KEY]: SITE, '2026-12-23': 'Am Mittwoch stehen an:\n\n19:00 Witch' };
	const text = formatWeek(week, () => [], '', { key: KEY, lines: ['19:00 Cold Sato', '20:15 Chojo / Magician'] });
	assert.match(text, /20:15 Chojo \/ Magician/);
	assert.doesNotMatch(text, /20:00 Chojo/);
	assert.match(text, /19:00 Witch/);
});

test('right after 09:00: read fresh, the status follows the new Daily Post; the last read alone would still differ', async t => {
	const key = now().key;
	const days = { [key]: 'Heute stehen an:\n\n19:00 Witch (Finale)' };
	const fresh = { date: key, text: days[key], shows: [{ time: '19:00', planned: '19:00', name: 'Witch' }] };
	t.mock.method(globalThis, 'fetch', async url => {
		const body = String(url).includes('week-post') ? { days } : String(url).includes('daily-post') ? fresh : { moves: [], delays: [] };
		return new Response(JSON.stringify(body));
	});
	const command = { name: weekdayOf(key), text: '20:00 Old show' };
	status.find(f => f.init).init({ client: { on() {}, user: null }, customCommands: () => [command] });
	await Promise.all([loadDailyPost(), loadDelays()]);
	setDailyPost({ date: '2026-01-01', text: '' });
	const live = check => check.results.find(r => r.label === 'Bot-Status und /heute').ok;
	assert.equal(live(await checkToday()), false);
	assert.equal(live(await checkToday({ force: true })), true);
});
