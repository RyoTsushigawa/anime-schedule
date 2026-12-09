import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
// "Als Schichtplan merken": late days become "abwesend bis …" for that person; edits are followed;
// what someone entered by hand stays
process.env.DELAYS_URL = 'https://helper.test/';
process.env.DELAYS_KEY = 'test-key-that-is-long-enough-123';
let file = { moves: [], absent: [{ day: '2026-11-26', people: ['Marius'] }] }; // a whole day off, entered by hand
const sent = [];
globalThis.fetch = async (url, options = {}) => {
  const u = String(url), reply = data => ({ ok: true, status: 200, json: async () => data });
  if (u.startsWith('https://api.github.com/')) return reply(file);
  if (u === 'https://helper.test/') {
    const op = JSON.parse(options.body); sent.push(op);
    file = { ...file, absent: [...file.absent.filter(x => !op.days.includes(x.day)), ...op.absent] };
    return reply(file);
  }
  throw new Error('unexpected ' + u);
};
const { apply, due } = await import('../features/shift-plan.js');
test.after(() => rmSync(new URL('../shifts.json', import.meta.url), { force: true }));
const week = sat => `Woche 1: 16.11-21.11\nDienstag 22:00 Uhr, Mittwoch frei.\nWoche 2: 23.11-28.11\nDonnerstag und Samstag ${sat}, Montag und Mittwoch 17:30-20:45 Abendschule.`;
const marius = day => file.absent.filter(x => x.day === day && x.people.includes('Marius'));
test('first read: the late days are entered, the hand-entered whole day stays as it is', async () => {
  const plan = { person: 'Marius', applied: {}, text: '' };
  const entered = await apply(plan, week('22:00 Uhr'), '2026-11-16');
  assert.deepEqual(entered, { '2026-11-17': '22:00', '2026-11-28': '22:00' });
  assert.deepEqual(marius('2026-11-17'), [{ day: '2026-11-17', people: ['Marius'], until: '22:00', reason: 'Schichtplan' }]);
  assert.deepEqual(marius('2026-11-26'), [{ day: '2026-11-26', people: ['Marius'] }]);
  // an edit: Saturday is early now → the bot's own entry goes; nothing else is sent again
  sent.length = 0;
  const after = await apply(plan, week('15 Uhr'), '2026-11-16');
  assert.deepEqual(after, { '2026-11-17': '22:00' });
  assert.deepEqual(marius('2026-11-28'), []);
  assert.deepEqual(sent.map(op => op.days), [['2026-11-28']]);
  // reading the same text again changes nothing; past days are forgotten
  sent.length = 0;
  assert.deepEqual(await apply(plan, week('15 Uhr'), '2026-11-20'), {});
  assert.equal(sent.length, 0);
});
test('read again once a day from 08:30 on, not before, not twice', () => {
  const plans = [{ messageId: 'a', checked: '2026-11-19' }, { messageId: 'b', checked: '2026-11-20' }];
  assert.deepEqual(due(plans, 8 * 60 + 29, '2026-11-20'), []);
  assert.deepEqual(due(plans, 8 * 60 + 30, '2026-11-20').map(p => p.messageId), ['a']);
  assert.deepEqual(due(plans, 23 * 60, '2026-11-20').map(p => p.messageId), ['a']);
});
test('an entry without the reason "Schichtplan" (e.g. from the old GitHub job) is someone\'s own: it stays', async () => {
  file.absent.push({ day: '2026-11-25', people: ['Marius'], until: '22:00' });
  const plan = { person: 'Marius', applied: { '2026-11-25': '22:00' }, text: '' };
  sent.length = 0;
  await apply(plan, 'Woche 2: 23.11-28.11\nMittwoch frei.', '2026-11-23');
  assert.deepEqual(marius('2026-11-25'), [{ day: '2026-11-25', people: ['Marius'], until: '22:00' }]);
  assert.equal(sent.length, 0);
});
test('an entry the old website job made that matches the plan is taken over, listed and then followed', async () => {
  file.absent.push({ day: '2026-12-12', people: ['Marius'], until: '22:00' });
  const plan = { person: 'Marius', applied: {}, text: '' };
  const text = sat => `Woche 2: 7.12-12.12\nMontag 11 Uhr, Samstag ${sat}, Mittwoch frei.`;
  sent.length = 0;
  assert.deepEqual(await apply(plan, text('22 Uhr'), '2026-12-03'), { '2026-12-12': '22:00' });
  assert.deepEqual(sent.map(op => op.days), [['2026-12-12']]);
  assert.deepEqual(marius('2026-12-12'), [{ day: '2026-12-12', people: ['Marius'], until: '22:00', reason: 'Schichtplan' }]);
  assert.deepEqual(await apply(plan, text('15 Uhr'), '2026-12-03'), {});
  assert.deepEqual(marius('2026-12-12'), []);
});
