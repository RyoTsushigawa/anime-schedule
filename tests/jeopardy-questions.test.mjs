import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import { bindLedger } from './wallet-ledger-stub.mjs';
import { groupCategories, authorBonus, newPlay, mark, undo, resultFor, numberOf, judgeGuesses, judgeVotes, award, saboteurs, credits, startSecond } from '../jeopardy-core.mjs';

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
  return { records, call, env };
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

test('the owner adds questions someone sent him, without seeing or replacing what they have', async () => {
  const { call } = helper(), one = { q: 'Erste?', a: '6', guess: true };
  const add = (questions, name = 'Marvin') => call('', { person: 'Ryo', for: name, questions }, RYO);
  assert.ok((await call('?person=Ryo', null, RYO)).people.includes('Marvin'));
  await call('', { person: 'Marvin', questions: [{ q: 'Meine?', a: 'Ja' }] }, MARVIN);
  assert.equal((await add([one, one])).status, 409, 'two at most');
  assert.equal((await add([one])).saved, 1);
  const seen = await call('?person=Marvin', null, MARVIN);
  assert.deepEqual([seen.mine, seen.people], [[{ q: 'Meine?', a: 'Ja' }, one], undefined]);
  assert.equal((await add([one], 'Niemand')).status, 400);
  assert.equal((await add([])).status, 400);
  assert.equal((await call('', { person: 'Marvin', for: 'Ryo', questions: [one] }, MARVIN)).status, 403, 'only the owner');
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
  assert.deepEqual(one[0].clues.map(k => k.value), [300, 300, 300], 'all worth the same');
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

test('estimation questions: only with a number; older questions stay as they are', async () => {
  const { records, call } = helper();
  records.set('jeoq:Matthias', JSON.stringify([{ id: 'old', q: 'Wo?', a: 'Hier' }]));
  const save = (a, guess) => call('', { person: 'Marvin', questions: [{ q: 'Wie viele?', a, guess }] }, MARVIN);
  assert.equal((await save('viele', true)).status, 400);
  assert.equal((await save('1.200', true)).saved, 1);
  assert.deepEqual((await call('?person=Marvin', null, MARVIN)).mine, [{ q: 'Wie viele?', a: '1.200', guess: true }]);
  const { questions } = await call('/board', null, RYO);
  assert.deepEqual(questions.map(x => [x.by, x.guess]).sort(), [['Marvin', true], ['Matthias', undefined]]);
  assert.deepEqual(groupCategories(questions, [100, 200], 1)[0].clues.map(k => !!k.guess).sort(), [false, true]);
});

test('the closest estimate wins; the author is suggested from 15 % or 2 years on', () => {
  assert.deepEqual(['1.200', '1200', '3,5', '1.5', '-2', '12 Folgen', ''].map(numberOf), [1200, 1200, 3.5, 1.5, -2, null, null]);
  const judge = (a, ...texts) => { const r = judgeGuesses(a, texts.map((text, i) => ({ i, text }))); return [r.winners, r.close]; };
  assert.deepEqual(judge('100', '120', '85', 'x', '115'), [[1, 3], true], 'a tie: everyone closest');
  assert.deepEqual(judge('100', '84', '900'), [[0], false]);
  assert.deepEqual(judge('2010', '2012', '1990'), [[0], true]);
  assert.deepEqual(judge('2010', '2007'), [[0], false], 'years: 2, not 15 %');
  assert.deepEqual(judge('100', ''), [[], false]);
});

test('the funniest answer wins: may come without an answer; ties and the author\'s half', async () => {
  const { call } = helper();
  const save = x => call('', { person: 'Marvin', questions: [{ q: 'Wer?', a: '', ...x }] }, MARVIN);
  assert.equal((await save({})).status, 400);
  assert.equal((await save({ funny: true })).saved, 1);
  assert.deepEqual((await call('?person=Marvin', null, MARVIN)).mine, [{ q: 'Wer?', a: '', funny: true }]);
  assert.equal(groupCategories((await call('/board', null, RYO)).questions, [100], 1)[0].clues[0].funny, true);
  const judge = (...votes) => { const { tied, half } = judgeVotes(votes); return [tied, tied.length === 1 && half(tied[0])]; };
  assert.deepEqual(judge(1, 2, 1), [[1], true]);
  assert.deepEqual(judge(2, 1, 1, 1), [[0], false]);
  assert.deepEqual(judge(1, 1), [[0, 1], false]);
  assert.deepEqual(judge(0), [[0], false], 'nobody voted');
  assert.deepEqual(judge(), [[], false]);
});

test('the cup: only the owner gives it, the same game once, and it can be taken back', async () => {
  const { env } = helper();
  const send = async (path, body, who) => (await worker.fetch(new Request('https://votes.test' + path, { method: body ? 'POST' : 'GET', headers: { Origin: origin, ...who }, ...(body && { body: JSON.stringify(body) }) }), env)).json();
  const give = (id, names, who = RYO) => send('/jeopardy/cup', { id, names, points: 900, title: 'Jahr' }, who);
  assert.ok((await give('a', ['Marvin'], MARVIN)).error);
  assert.ok((await give('a', [''])).error);
  await give('a', ['Marvin']); await give('b', ['Terra', 'Rei']); await give('b', ['Terra']);
  const names = async () => (await send('/profiles', null, MARVIN)).cups.map(c => c.names.join());
  assert.deepEqual(await names(), ['Marvin', 'Terra']);
  await give('b', []);
  assert.deepEqual(await names(), ['Marvin']);
});

test('sabotage: whoever is last, once, from three players on', () => {
  const s = newPlay({ id: 'g' }, ['A', 'B', 'C']);
  assert.deepEqual(saboteurs(s), [], 'all level');
  award(s, 'k', 0, 300);
  assert.deepEqual(saboteurs(s), ['B', 'C']);
  s.sabotaged = ['B'];
  assert.deepEqual(saboteurs(s), ['C']);
  s.sabotage = { key: '0-0' }; startSecond(s);
  assert.equal(s.sabotage, null, 'the same field of round 2 is another question');
  const two = newPlay({ id: 'g' }, ['A', 'B']); award(two, 'k', 0, 300);
  assert.deepEqual(saboteurs(two), []);
});

test('credits: titles from what happened, none without a reason', () => {
  const s = newPlay({ id: 'g' }, ['A', 'B', 'C']);
  assert.deepEqual(credits(s), []);
  award(s, 'x', 0, 1000); award(s, 'y', 0, -700); award(s, 'x', 1, -200); award(s, 'z', 1, 600); award(s, 'manual', 2, 100, 0);
  s.buzzes = { 1: [{ name: 'A', ms: 900 }, { name: 'C', ms: 950 }], 2: [{ name: 'B', ms: 310 }] };
  s.estimates = { k: { name: 'C', text: '900', answer: '100', off: 8 }, l: { name: 'A', text: '5', answer: '4', off: 0.25 } };
  s.votes = { B: 2 };
  const got = Object.fromEntries(credits(s).map(c => [c.title, `${c.who}: ${c.text}`]));
  assert.deepEqual(got, {
    'Schnellster Finger': 'B: nach 0,31 s gedrückt', 'Ewig Platz zwei': 'C: 1-mal knapp zu spät gedrückt',
    'Wandelndes Lexikon': 'A und B: 1-mal richtig', 'Mut zur Lücke': 'A und B: 1-mal daneben',
    'Größter Absturz': 'A: von 1.000 auf 300', 'Comeback des Abends': 'B: von -200 auf 400',
    'Am meisten daneben geschätzt': 'C: 900 statt 100', 'Lustigste Antworten': 'B: 2 Stimmen' });
});
