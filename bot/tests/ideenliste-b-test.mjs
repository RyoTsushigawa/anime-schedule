import test from 'node:test';
import assert from 'node:assert/strict';
import { ApplicationCommandOptionType as Opt, ApplicationCommandType } from 'discord.js';
import { formatWeek } from '../features/week.js';
import { formatMonth, parseWeekdays } from '../features/absent.js';
import { formatHelp } from '../features/index.js';
import { morningProblems } from '../features/watchdog.js';

test('/woche: shows per day, nothing planned, absences filtered by person', () => {
	const days = { '2026-12-15': 'Am Dienstag stehen an:\n\n19:00 A\n19:30 B\n\nPasst?', '2026-12-14': 'Am Montag steht nichts an.' };
	const away = key =>
		key === '2026-12-15'
			? [
					{ person: 'Rei', text: 'Rei (ab 21:00)' },
					{ person: 'Blue', text: 'Blue' }
				]
			: [];
	const all = formatWeek(days, away);
	assert.match(
		all,
		/\*\*Mo\., 14\. Dez\.\*\* · nichts geplant\n\n\*\*Di\., 15\. Dez\.\*\*\n19:00 A\n19:30 B\n-# Abwesend: Rei \(ab 21:00\), Blue/
	);
	assert.doesNotMatch(all, /Passt/);
	assert.match(formatWeek(days, away, 'blue'), /-# Abwesend: Blue$/);
});

test('/abwesend kalender: grid starts on the right weekday and lists the days', () => {
	const text = formatMonth(2026, 12, key => (key === '2026-12-18' ? [{ person: 'Blue', text: 'Blue' }] : []));
	assert.match(text, /^\*\*Dezember 2026\*\*/);
	assert.match(text, /Mo {2}Di {2}Mi {2}Do {2}Fr {2}Sa {2}So\n {5}1 {3}2/); // 1 Dec 2026 is a Tuesday
	assert.match(text, /18\*/);
	assert.match(text, /\*\*Fr 18\.\*\* Blue$/);
	assert.match(
		formatMonth(2026, 11, () => []),
		/Niemand ist eingetragen\.$/
	);
});

test('/hilfe: commands, subcommands and apps, grouped with examples', () => {
	const text = formatHelp([
		{ name: 'woche', description: 'Plan', type: ApplicationCommandType.ChatInput, options: [] },
		{
			name: 'abwesend',
			description: 'x',
			type: ApplicationCommandType.ChatInput,
			options: [{ name: 'add', description: 'Weg', type: Opt.Subcommand }]
		},
		{ name: 'Abwesend eintragen', type: ApplicationCommandType.Message },
		{ name: 'gif', description: 'Eigener', type: ApplicationCommandType.ChatInput }
	]);
	assert.equal(
		text,
		'**Plan**\n`/woche` Plan\n\n**Abwesend und Verspätung**\n**Abwesend eintragen** (Rechtsklick › Apps)\n`/abwesend add` Weg\n  z. B. `/abwesend add day:morgen from_time:21:00`\n\n**Eigene Befehle**\n`/gif` Eigener'
	);
});

test('morning check: quiet when all is well, names what is wrong', () => {
	assert.deepEqual(morningProblems('2026-12-18', { date: '2026-12-18' }, { ok: true }), []);
	const p = morningProblems('2026-12-18', { date: '2026-12-17' }, { ok: false, status: 'HTTP 500' });
	assert.equal(p.length, 2);
	assert.match(p[0], /vom 2026-12-17/);
	assert.match(p[1], /HTTP 500/);
});

test('G7: weekdays for /abwesend wiederkehrend', () => {
	assert.deepEqual(parseWeekdays('Mo, Mi'), [0, 2]);
	assert.deepEqual(parseWeekdays('Mo-Fr'), [0, 1, 2, 3, 4]);
	assert.deepEqual(parseWeekdays('montags und freitags'), [0, 4]);
	assert.deepEqual(parseWeekdays('Sa bis Mo'), [0, 5, 6]);
	assert.equal(parseWeekdays('irgendwann'), null);
	assert.equal(parseWeekdays(''), null);
});
