import test from 'node:test';
import assert from 'node:assert/strict';
import { groupRatings, ratedByGroup } from '../tools/quiz-scores.mjs';
import { questionsFor, scoreOf, isRight, norm } from '../trivia-core.mjs';
// The daily Anime-Quiz: the same five questions for everyone on a day, never a wrong answer that is right.
const media = [
  { id: 1, title: 'Frieren', genres: ['Adventure', 'Drama', 'Fantasy'], studios: ['Madhouse'], episodes: 28, characters: ['Frieren', 'Fern'] },
  { id: 2, title: 'Dandadan', genres: ['Action', 'Comedy', 'Supernatural'], studios: ['Science SARU'], episodes: 12, characters: ['Momo Ayase', 'Okarun'] },
  { id: 3, title: 'Gachiakuta', genres: ['Action', 'Fantasy'], studios: ['Bones'], episodes: 24, characters: ['Rudo'] },
  { id: 4, title: 'Kusuriya', alt: 'Kusuriya no Hitorigoto', genres: ['Drama', 'Mystery', 'Romance'], studios: ['OLM', 'TOHO animation STUDIO'], episodes: 24, characters: ['Maomao', 'Jinshi'] },
  { id: 5, title: 'Sakamoto Days', genres: ['Action', 'Comedy'], studios: ['TMS Entertainment'], episodes: 11, characters: ['Taro Sakamoto'] },
  { id: 6, title: 'Spy x Family', genres: ['Action', 'Comedy', 'Slice of Life'], studios: ['WIT STUDIO', 'CloverWorks'], episodes: 13, characters: ['Anya Forger', 'Loid Forger'] },
];
const plan = { people: ['MaRyo', 'Belly', 'Rei', 'Sophie', 'Terra'], watchers: new Map([[norm('Frieren'), ['MaRyo', 'Rei']], [norm('Kusuriya no Hitorigoto'), ['Belly']]]) };

test('five questions about five different shows, the same for everyone on a day', () => {
  const a = questionsFor(media, '2026-11-13', plan), b = questionsFor([...media].reverse(), '2026-11-13', plan);
  assert.equal(a.length, 5);
  assert.deepEqual(a, b);
  assert.equal(new Set(a.map(q => q.show)).size, 5);
  assert.ok(new Set(a.map(q => q.kind)).size >= 3, 'mixed kinds');
  // the group question gets in even when only two shows have one
  for (const d of ['2026-11-13', '2026-11-14', '2026-11-15']) assert.ok(questionsFor(media, d, plan).some(q => q.kind === 'watcher'), d);
  assert.notDeepEqual(questionsFor(media, '2026-11-14', plan).map(q => q.prompt), a.map(q => q.prompt));
});

test('every wrong option is really wrong, and the answer is among four options', () => {
  for (const d of ['2026-11-13', '2026-11-14', '2026-11-15', '2026-12-01', '2027-01-07']) for (const q of questionsFor(media, d, plan)) {
    assert.equal(q.options.length, 4); assert.ok(q.options.includes(q.answer));
    const m = media.find(x => x.id === q.show), wrong = q.options.filter(o => o !== q.answer);
    if (q.kind === 'genre') { assert.ok(m.genres.includes(q.answer)); for (const o of wrong) assert.ok(!m.genres.includes(o)); }
    if (q.kind === 'studio') for (const o of wrong) assert.ok(!m.studios.includes(o));
    if (q.kind === 'character') for (const o of wrong) assert.ok(!media.find(x => x.title === o).characters.includes(q.prompt.match(/stammt (.+)\?$/)[1]));
    if (q.kind === 'episodes') { assert.equal(q.answer, String(m.episodes)); for (const o of wrong) assert.notEqual(o, String(m.episodes)); }
    if (q.kind === 'watcher') { const w = plan.watchers.get(norm(m.title)) || plan.watchers.get(norm(m.alt)); assert.ok(w.includes(q.answer)); for (const o of wrong) assert.ok(!w.includes(o)); }
  }
});

test('without the Guckplan there are no "who watches" questions; the score counts right answers', () => {
  const qs = questionsFor(media, '2026-11-13', null);
  assert.ok(qs.every(q => q.kind !== 'watcher'));
  assert.equal(scoreOf(qs, [qs[0].answer, 'x', qs[2].answer]), 2);
  assert.deepEqual(questionsFor(media.slice(0, 2), '2026-11-13', plan).length < 5, true);
});

const rated = (id, scores) => ({ id, title: 'Rated ' + id, cover: 'https://s4.anilist.co/x.jpg', scores });
const askedOf = items => Array.from({ length: 40 }, (_, i) => questionsFor(media, `2027-01-${String(i % 28 + 1).padStart(2, '0')}${i > 27 ? 'b' : ''}`, plan, items)).flatMap(qs => {
  assert.equal(qs.length, 5);
  return qs.filter(q => q.kind === 'rated');
});
test('Wer hat das bewertet: whoever gave the score is right, both of two with the same one', () => {
  const asked = askedOf([rated(101, { Aki: 60, Cleo: 60, Ben: 90, Dana: 30 })]);
  assert.ok(asked.length > 5);
  for (const q of asked) {
    assert.deepEqual([...q.options].sort(), ['Aki', 'Ben', 'Cleo', 'Dana']);
    const right = q.options.filter(o => isRight(q, o)).sort();
    assert.deepEqual(right, q.prompt.includes('mit 6 von') ? ['Aki', 'Cleo'] : q.prompt.includes('mit 9 von') ? ['Ben'] : ['Dana']);
    assert.equal(scoreOf([q], [right.at(-1)]), 1);
  }
  assert.ok(asked.some(q => q.also.length), 'the tie comes up');
});
test('Wer hat das bewertet: no question from three scores, from equal ones, or on a day before it existed', () => {
  assert.equal(askedOf([rated(101, { Aki: 60, Ben: 70, Cleo: 80 }), rated(102, { Aki: 80, Ben: 80, Cleo: 80, Dana: 80 })]).length, 0);
  assert.ok(questionsFor(media, '2026-12-23', plan, [rated(101, { Aki: 60, Ben: 70, Cleo: 80, Dana: 90 })]).every(q => q.kind !== 'rated'));
});
test('quiz scores: anime four people scored, unscored and adult ones left out', () => {
  const entry = (id, score, extra) => ({ score, media: { id, title: { english: 'T' + id }, coverImage: { large: 'c' }, ...extra } });
  const lists = ['A', 'B', 'C', 'D'].map((person, i) => ({ person, entries: [entry(1, 50 + i), entry(2, i ? 70 : 0), entry(3, 70, { isAdult: true })] }));
  assert.deepEqual(ratedByGroup(lists), [{ id: 1, title: 'T1', cover: 'c', scores: { A: 50, B: 51, C: 52, D: 53 } }]);
});
test('group ratings for a tie in the Awards: this and the last years, a drop counts low, by the plan title too', () => {
  const entry = (id, year, score, status = 'COMPLETED') => ({ status, progress: 2, score, media: { id, episodes: 12, startDate: { year }, title: { english: 'T' + id, romaji: 'R' + id } } });
  const lists = [
    { person: 'A', entries: [entry(1, 2026, 80), entry(1, 2026, 80), entry(2, 2020, 90), entry(3, 2026, 0, 'PLANNING')] },
    { person: 'B', entries: [entry(1, 2026, 71), entry(4, 2025, 90), entry(5, 2026, 0, 'DROPPED')] }
  ];
  const match = (names, all) => all.find(m => m.names.includes(names[0]));
  const got = groupRatings(lists, [['R1', 'Plan name'], ['R3', 'Unrated'], ['R9', '']], 2025, match);
  assert.deepEqual({ ...got, T5: undefined }, { T1: 76, T4: 90, 'Plan name': 76, T5: undefined });
  assert.ok(got.T5 < 41);
});
