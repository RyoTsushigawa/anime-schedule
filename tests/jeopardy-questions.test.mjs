import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import { bindLedger } from './wallet-ledger-stub.mjs';
import { groupCategories, authorBonus, newPlay, mark, undo, resultFor } from '../jeopardy-core.mjs';

const origin = 'https://ryotsushigawa.github.io';
function helper() {
  const env = { SITE_ORIGIN: origin, GROUP_ACCESS_CODE: 'group-code-1234567890', AWARDS: {
    get: async () => null, getWithMetadata: async () => ({ value: null }), put: async () => assert.fail('no KV write'), list: async () => ({ keys: [], list_complete: true }) } };
  const { records } = bindLedger(env);
  const call = async (path, body, who = {}) => {
    const res = await worker.fetch(new Request('https://votes.test/jeopardy/questions' + path, { method: body ? 'POST' : 'GET',
      headers: { Origin: origin, ...who }, ...(body && { body: JSON.stringify(body) }) }), env);
    return { status: res.status, ...(await res.json()) };
  };
  return { records, call };
}
const RYO = { 'X-AniList-Token': 'tok-RyoTsushigawa' }, MARVIN = { 'X-AniList-Token': 'tok-MilkyWay95' }, PIN = { 'X-Person': 'Matthias', 'X-Person-Pin': '1234' };

test('own questions stay secret until the owner starts a game; an opened one is used up', async () => {
  const { records, call } = helper();
  const two = [{ q: ' Wer? ', a: 'Frieren' }, { q: 'Was?', a: 'Brot' }];
  assert.equal((await call('', { person: 'Marvin', questions: two }, MARVIN)).saved, 2);
  assert.equal((await call('', { person: 'Matthias', questions: [{ q: 'Wo?', a: 'Hier' }] }, PIN)).saved, 1);
  const seen = await call('?person=Ryo', null, RYO);
  assert.deepEqual([seen.mine, seen.counts], [[], { Marvin: 2, Matthias: 1 }]);
  assert.ok(!JSON.stringify(seen).includes('Frieren'));
  assert.deepEqual((await call('?person=Marvin', null, MARVIN)).mine[0], { q: 'Wer?', a: 'Frieren' });
  assert.equal((await call('?person=Marvin', null, PIN)).status, 403, 'nobody reads someone else\'s');
  for (const who of [MARVIN, PIN, {}]) assert.ok((await call('/board', null, who)).status >= 401, 'only the owner loads them all');
  const { questions } = await call('/board', null, RYO);
  assert.deepEqual(questions.map(x => x.by).sort(), ['Marvin', 'Marvin', 'Matthias']);
  const id = questions.find(x => x.q === 'Wer?').id;
  assert.ok((await call('/done', { id }, MARVIN)).status >= 401);
  assert.equal((await call('/done', { id }, RYO)).ok, true);
  assert.equal((await call('/done', { id }, RYO)).ok, true, 'twice is fine');
  assert.deepEqual((await call('?person=Marvin', null, MARVIN)).mine, [{ q: 'Was?', a: 'Brot' }]);
  await call('', { person: 'Marvin', questions: [] }, MARVIN);
  assert.deepEqual([...records.keys()].filter(k => k.startsWith('jeoq:')), ['jeoq:Matthias']);
});

test('what does not fit is refused', async () => {
  const { call } = helper(), one = { q: 'q', a: 'a' };
  for (const questions of [[one, one, one], [{ q: 'q' }], [{ q: 'x'.repeat(301), a: 'a' }], 'q', [null]])
    assert.equal((await call('', { person: 'Marvin', questions }, MARVIN)).status, 400);
  assert.equal((await call('', { person: 'Ryo', questions: [one] }, MARVIN)).status, 403);
  assert.equal((await call('', { person: 'Marvin', questions: [one] })).status, 401);
});

test('they become categories: equally many from everyone', () => {
  const list = ['A', 'A', 'B', 'B', 'C', 'C'].map((by, i) => ({ id: 'i' + i, by, q: 'q' + i, a: 'a' + i }));
  const by = cats => cats.flatMap(c => c.clues.map(k => k.by || '-')).sort().join('');
  const one = groupCategories(list, [100, 200, 300], 1);
  assert.equal(by(one), 'ABC', 'room for one each');
  assert.deepEqual(one[0].clues.map(k => k.value), [100, 200, 300]);
  const two = groupCategories(list, [100, 200, 300, 400], 5);
  assert.equal(by(two), '--AABBCC');
  assert.deepEqual(two.map(c => c.name), ['Fragen von euch', 'Fragen von euch 2']);
  assert.deepEqual(two[1].clues.map(k => !!k.q), [true, true, false, false]);
  assert.equal(by(groupCategories(list.slice(1), [100, 200, 300], 5)), 'ABC', 'A sent only one: one each');
  assert.deepEqual(groupCategories([], [100], 5), []);
});

test('the author gets half once somebody else has it right, and only then', () => {
  const s = newPlay({ id: 'g' }, ['A', 'B', 'C']), points = () => s.players.map(p => p.score);
  const put = (i, sign) => { mark(s, 'k', i, sign, 300); authorBonus(s, 'k', 0, 150); };
  put(1, -1); assert.deepEqual(points(), [0, -300, 0]);
  put(2, 1); assert.deepEqual(points(), [150, -300, 300]);
  assert.equal(resultFor(s, 'k', 0), 0);
  undo(s); assert.deepEqual(points(), [0, -300, 0], 'undo takes both back');
  put(2, 1); put(1, 1); assert.deepEqual(points(), [150, 300, 300], 'once, however many');
  put(2, 1); assert.deepEqual(points(), [150, 300, 0]);
  put(1, 1); assert.deepEqual(points(), [0, 0, 0]);
  mark(s, 'k', 1, 1, 300); authorBonus(s, 'k', -1, 150); assert.deepEqual(points(), [0, 300, 0], 'the author is not playing');
});
