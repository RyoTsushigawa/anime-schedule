import test from 'node:test';
import assert from 'node:assert/strict';
// /abwesend list shows the site's recurring absences ("Wiederkehrend") too, not just single days
const future = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
globalThis.fetch = async url => ({
	ok: true,
	status: 200,
	json: async () =>
		String(url).startsWith('https://api.github.com/')
			? {
					moves: [],
					absent: [{ day: future, people: ['Rei'] }],
					absentRules: [
						{ id: 'a', person: 'Marius', weekdays: [0, 2], start: '2026-11-20', end: '2099-09-13', until: '21:00' },
						{ id: 'b', person: 'Old', weekdays: [4], start: '2020-01-01', end: '2020-02-01' }
					]
				}
			: {}
});
const {
	default: [abwesend]
} = await import('../features/absent.js');
test('list: single days and the recurring ones, ended rules left out', async () => {
	let shown = '';
	await abwesend.execute({
		options: { getSubcommand: () => 'list' },
		deferReply: async () => {},
		deferred: true,
		editReply: async r => {
			shown = r.content;
		}
	});
	assert.match(shown, /\*\*Abwesend\*\*\n\*\*.+:\*\* Rei \(ganztägig\)/);
	assert.match(shown, /\*\*Wiederkehrend\*\*\n\*\*Marius:\*\* Mo, Mi · da ab 21:00 · bis 13\.09\.99/);
	assert.doesNotMatch(shown, /Old/);
});
