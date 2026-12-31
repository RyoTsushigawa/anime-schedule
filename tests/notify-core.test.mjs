import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const N = createRequire(import.meta.url)('../notify-core.js');
const at = s => Date.parse(s);
// the draft's round 1 locks at Berlin midnight before Tue 8 Dec: its day is Mon 7 Dec, the day before Sun 6 Dec
const lock = at('2026-12-07T23:00:00Z');
test('deadlines: "1 Tag vorher", "am Tag" or both; nothing once passed', () => {
  assert.equal(N.due(lock, 'before', at('2026-12-06T10:00:00Z')), 'before');
  assert.equal(N.due(lock, 'before', at('2026-12-07T10:00:00Z')), null);
  assert.equal(N.due(lock, 'day', at('2026-12-07T21:00:00Z')), 'day');
  assert.equal(N.due(lock, 'both', at('2026-12-06T10:00:00Z')), 'before');
  assert.equal(N.due(lock, 'both', at('2026-12-07T10:00:00Z')), 'day');
  assert.equal(N.due(lock, 'both', at('2026-12-05T10:00:00Z')), null);
  assert.equal(N.due(lock, 'both', at('2026-12-08T10:00:00Z')), null);
});
test('deadlines are opt-in, one by one; announcements and features on by default', () => {
  const draft = { open: true, round: 1, locks: [lock], mine: null };
  const off = N.personal(N.merge(null), { person: 'Ryo', draft }, at('2026-12-06T10:00:00Z'));
  assert.deepEqual(off, []);
  const prefs = N.merge({ on: { 'dl.draft': true } });
  const on = N.personal(prefs, { person: 'Ryo', draft }, at('2026-12-06T10:00:00Z'));
  assert.equal(on.length, 1);
  assert.match(on[0].title, /Runde 1 schließt/);
  assert.match(on[0].text, /^Morgen, bis Mo\., 7\. Dez\. 23:59\. Du hast noch keine Liste/);
  const items = [{ id: 'a', kind: 'news', audience: 'all' }, { id: 'b', kind: 'feature', audience: 'all' }, { id: 'c', kind: 'news', audience: 'editors' }];
  assert.deepEqual(N.curated(N.merge(null), items, false).map(a => a.id), ['a', 'b']);
  assert.deepEqual(N.curated(N.merge({ on: { feature: false } }), items, true).map(a => a.id), ['a', 'c']);
});
test('Guckplan gaps: empty cells of your column, from the season start (or 3 days early), again each day', () => {
  const plan = { columns: [{ name: 'MaRyo' }, { name: 'Rei' }], shows: [
    { romaji: 'A', votes: { MaRyo: 'Ja', Rei: '' } }, { romaji: 'B', english: 'Bee', votes: { MaRyo: '', Rei: 'Nein' } }, { romaji: 'C', hidden: true, votes: { MaRyo: '' } }] };
  assert.deepEqual(N.gaps(plan, 'MaRyo'), ['Bee']);
  assert.deepEqual(N.gaps(plan, 'Terra'), [], 'no column, nothing to ask');
  const g = { season: 'Winter 2027', start: at('2026-12-31T23:00:00Z'), missing: ['Bee'] };
  assert.equal(N.gapItem(N.merge(null), g, at('2026-12-30T10:00:00Z')), null, 'not before the start');
  assert.match(N.gapItem(N.merge({ on: { gapsEarly: true } }), g, at('2026-12-30T10:00:00Z')).title, /1 Serie ohne Antwort/);
  const a = N.gapItem(N.merge(null), g, at('2027-01-02T10:00:00Z')), b = N.gapItem(N.merge(null), g, at('2027-01-03T10:00:00Z'));
  assert.notEqual(a.id, b.id, 'a reminder each day');
  assert.equal(N.gapItem(N.merge({ on: { gaps: false } }), g, at('2027-01-02T10:00:00Z')), null);
});
test('results only when switched on: draft pick, settled bets, others\' Pinnwand notes', () => {
  const now = at('2026-12-08T09:00:00Z');
  const d = { person: 'Ryo', next: 'Winter 2027', title: id => ({ 11: 'Witch' })[id],
    draft: { open: true, round: 2, locks: [lock, lock + 7 * 864e5], rounds: [{ round: 1, lockedAt: lock, picks: [{ person: 'Ryo', id: 11 }] }] },
    stocks: { account: { bets: [{ id: 'b1', type: 'score', status: 'won', payout: 95, settledDay: '2026-12-07', legs: [{ title: 'Witch' }] }] } },
    board: [{ id: 'n1', person: 'Rei', text: 'Heute später', at: '2026-12-08T08:00:00Z' }, { id: 'n2', person: 'Ryo', text: 'mine', at: '2026-12-08T08:00:00Z' }] };
  assert.deepEqual(N.personal(N.merge(null), d, now), []);
  const all = N.personal(N.merge({ on: { draftResult: true, 'boerse.bets': true, board: true } }), d, now);
  assert.deepEqual(all.map(x => x.title), ['Draft Runde 1 ist ausgelost', 'Season-Wette gewonnen', 'Pinnwand: Rei']);
  assert.equal(all[0].text, 'Dein Pick: Witch.');
});

test('a gift from the Taler-Shop shows for two weeks, unless switched off', () => {
  const gifts = [{ item: 'buzzer', from: 'Marvin', text: 'Frohe Weihnachten', at: '2026-12-24T10:00:00.000Z' }], d = { person: 'Ryo', gifts };
  const seen = (prefs, day) => N.personal(N.merge(prefs), d, Date.parse(day)).map(x => [x.title, x.text]);
  assert.deepEqual(seen(null, '2026-12-25T10:00:00Z'), [['Geschenk von Marvin', '„Frohe Weihnachten“']]);
  assert.deepEqual(seen(null, '2027-01-10T10:00:00Z'), []);
  assert.deepEqual(seen({ on: { gift: false } }, '2026-12-25T10:00:00Z'), []);
});

test('a letter rings for its recipient, an objection for those who may judge, a verdict for both sides', () => {
  const now = Date.parse('2027-01-02T10:00:00Z');
  const seen = (person, l) => N.personal(N.merge(null), { person, letters: [{ id: 'a', to: 'Ryo', by: 'Marvin', at: '2027-01-01T10:00:00.000Z', ...l }] }, now).map(x => x.title);
  assert.deepEqual([seen('Ryo', { status: 'sent' }), seen('Marvin', { status: 'sent' })], [['Post vom Amt'], []]);
  assert.deepEqual([seen('Terra', { status: 'appeal' }), seen('Ryo', { status: 'appeal' })], [['Ein Fall wartet auf ein Urteil'], []]);
  const lifted = { status: 'lifted', judge: 'Terra' };
  assert.deepEqual([seen('Ryo', lifted), seen('Marvin', lifted), seen('Terra', lifted)], [['Urteil: Bescheid aufgehoben'], ['Urteil: Bescheid aufgehoben'], []]);
});
