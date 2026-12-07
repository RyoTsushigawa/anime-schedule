import test from 'node:test';
import assert from 'node:assert/strict';
import { editedDays, mergeText, planUpdates, weekdayOf } from '../features/week-commands.js';
// /montag … /sonntag follow the site's plan; your own text below a line "---" stays.
test('the plan replaces the top, your own text below --- stays', () => {
  assert.equal(mergeText('alter Plan', 'Am Montag stehen an:\n\n19:00 Witch'), 'Am Montag stehen an:\n\n19:00 Witch');
  assert.equal(mergeText('alter Plan\n---\nBringt Snacks mit!', 'Neu'), 'Neu\n\n---\nBringt Snacks mit!');
  assert.equal(mergeText('x\n--- \n\nZeile 1\nZeile 2', 'Plan'), 'Plan\n\n---\nZeile 1\nZeile 2', 'a trailing space after --- counts');
  assert.equal(mergeText('x\n---\n' + 'a'.repeat(1999), 'Plan'), null, 'too long for Discord: left alone');
});
test('only existing weekday commands, only when something changed', () => {
  assert.equal(weekdayOf('2026-11-30'), 'montag');
  assert.equal(weekdayOf('2026-12-06'), 'sonntag');
  const commands = [{ name: 'montag', text: 'Am Montag stehen an:\n\n19:00 Witch\n\n---\nSnacks' }, { name: 'dienstag', text: 'alt' }, { name: 'help', text: 'x' }];
  const days = { '2026-11-30': 'Am Montag stehen an:\n\n19:00 Witch', '2026-12-01': 'Am Dienstag steht nichts an.', '2026-12-02': 'Am Mittwoch stehen an: …', 'bad': 'x' };
  assert.deepEqual(planUpdates(days, commands), { dienstag: 'Am Dienstag steht nichts an.' });
});
test('only a change to the shows of today pings', () => {
  const before = { '2026-12-02': '19:00 A', '2026-12-03': 'Am Donnerstag stehen an:\n\n19:00 A\n20:00 B\n\nPasst?', '2026-12-04': '19:00 C' };
  const absence = { ...before, '2026-12-03': before['2026-12-03'] + '\n\nAbwesend: Rei' };
  assert.deepEqual(editedDays(before, absence, '2026-12-03'), [], 'a new absence is not a plan change');
  assert.deepEqual(editedDays(before, { ...before, '2026-12-04': '19:00 D' }, '2026-12-03'), [], 'another day changed');
  assert.deepEqual(editedDays(before, { ...before, '2026-12-03': '19:00 A\n20:30 B' }, '2026-12-03'), ['donnerstag']);
  assert.deepEqual(editedDays({}, before, '2026-12-03'), [], 'first read: nothing to compare');
});
test('with SIGNAL_CHANNEL, the weekday commands listen for the signal; without it, nothing is added', async () => {
  const [feature] = (await import('../features/week-commands.js')).default;
  const listeners = [];
  const client = { on: (event, fn) => listeners.push([event, fn]) };
  delete process.env.SIGNAL_CHANNEL;
  feature.init({ client });
  assert.equal(listeners.length, 0);
  process.env.SIGNAL_CHANNEL = '123';
  feature.init({ client });
  delete process.env.SIGNAL_CHANNEL;
  assert.equal(listeners[0][0], 'messageCreate');
  assert.equal(listeners[0][1]({ channelId: '999', webhookId: 'w' }), false, 'another channel is ignored');
});
