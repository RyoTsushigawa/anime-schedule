import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { yearBoard, coverCategory, boardChoices, boardYear, showsOf } from '../jeopardy-year.mjs';
import {
  normalizeGame,
  fillState,
  newPlay,
  victory,
  mark,
  undo,
  resultFor,
  remaining,
  secondRound,
  startSecond
} from '../jeopardy-core.mjs';
import { QUIZ_FAKES, BOARD_FAKES } from '../fake-titles.mjs';
import { questionsFor, norm } from '../trivia-core.mjs';
import { samples } from '../game-sounds.mjs';
import { verdict } from '../result-verdicts.mjs';
import { scoreAnswers } from '../cover-core.mjs';
import { remark } from '../score-duel-core.mjs';

// A year of invented plans: 4 seasons of 2026 with 16 shows, one season of 2025
const people = ['MaRyo', 'Belly', 'Rei', 'Terra', 'Blue', 'Quecks'];
let n = 0;
const word = () => {
  let x = ++n * 7919,
    out = '';
  for (let i = 0; i < 9; i++) {
    out += 'bcdfghklmnprstvz'[x % 16] + 'aeiou'[x % 5];
    x = Math.floor(x / 3) + 17 * i;
  }
  return out;
};
const show = i => ({
  title: (i % 4 ? word() : word() + ' ' + word() + ' ' + word()) + i,
  weekday: 'mo',
  m: people.map((_, p) => (p < (i % 5) + 2 ? 'yes' : 'no'))
});
const season = (key, name) => ({
  key,
  name,
  plan: { source: 'plan', people, who: people, hiddenPeople: [], shows: Array.from({ length: 48 }, (_, i) => show(i)) }
});
const chronicle = {
  seasons: [
    season('fall-2025', 'Herbst 2025'),
    season('winter-2026', 'Winter 2026'),
    season('spring-2026', 'Frühling 2026'),
    season('summer-2026', 'Sommer 2026'),
    season('fall-2026', 'Herbst 2026')
  ]
};

test('Jeopardy from the year: a full board whose answers are in the plan, another one per seed', () => {
  const shows = showsOf(chronicle);
  for (const seed of ['a', 'b', 'c']) {
    const game = normalizeGame(yearBoard(chronicle, 2026, seed));
    assert.equal(game.title, 'Euer 2026');
    const { total, filled } = fillState(game);
    assert.equal(total, 25);
    assert.equal(filled, 25);
    assert.equal(game.categories.flatMap(c => c.clues).filter(k => k.dd).length, 2);
    const [who, truth, salad, when, back] = game.categories.map(c => c.clues);
    const find = q => shows.find(x => q.includes(`„${x.title}“`));
    for (const k of who) for (const p of people) assert.equal(k.a.includes(p), find(k.q).people.includes(p));
    for (const k of truth) assert.equal(k.a === 'Erfunden!', !find(k.q));
    assert.equal(truth.filter(k => k.a === 'Erfunden!').length, 2);
    for (const k of salad) assert.doesNotMatch(k.q, /[AEIOU]/);
    for (const k of when) assert.equal(k.a, find(k.q).season);
    for (const k of back) assert.equal(k.a, '2025 (Herbst 2025)');
    assert.ok(game.final.a);
  }
  assert.notDeepEqual(yearBoard(chronicle, 2026, 'a'), yearBoard(chronicle, 2026, 'b'));
  assert.equal(yearBoard(chronicle, 2030, 'a'), null);
});
test('Jeopardy from the year: covers only of the shows themselves, else no such category', async () => {
  const { covers } = yearBoard(chronicle, 2026, 'a');
  const cover = i => `https://s4.anilist.co/${i}.jpg`;
  const ask = wrong => async (query, vars) =>
    Object.fromEntries(
      covers.map((x, i) => [
        'c' + i,
        { media: [{ title: { romaji: 'Something else' }, coverImage: { extraLarge: cover('no') } }, { title: { romaji: vars['s' + i] + (i < wrong ? ' 2' : '!') }, coverImage: { extraLarge: cover(i) } }] }
      ])
    );
  const loads = async () => true;
  const { name, clues } = normalizeGame({ categories: [await coverCategory(covers, ask(5), loads)] }).categories[0];
  assert.equal(name, 'Cover-Ausschnitt');
  assert.deepEqual(clues.map(k => k.crop), [1, 2, 3, 4, 5]);
  for (const k of clues) assert.equal(k.qImg, cover(covers.findIndex(x => x.title === k.a)));
  assert.equal(await coverCategory(covers, ask(6), loads), null);
  assert.equal(await coverCategory(covers, ask(0), async () => false), null);
  assert.equal(normalizeGame({ categories: [{ clues: [{ qImg: 'https://example.com/x.jpg' }] }] }).categories[0].clues[0].qImg, '');
});
test('Jeopardy from one season: only its shows, with the weekday instead of the season', () => {
  const only = 'fall-2026',
    shows = showsOf(chronicle).filter(x => x.seasonKey === only);
  for (const seed of ['a', 'b', 'c']) {
    const game = normalizeGame(yearBoard(chronicle, 2025, seed, only));
    assert.equal(game.title, 'Euer Herbst 2026');
    assert.equal(fillState(game).filled, 25);
    const [who, truth, salad, day, back] = game.categories.map(c => c.clues);
    const find = q => shows.find(x => q.includes(`„${x.title}“`));
    for (const k of who) for (const p of people) assert.equal(k.a.includes(p), find(k.q).people.includes(p));
    for (const k of truth) assert.equal(k.a === 'Erfunden!', !find(k.q));
    for (const k of salad) assert.ok(shows.some(x => x.title === k.a));
    for (const k of day) assert.equal(k.a, find(k.q).day);
    for (const k of back) assert.equal(k.a, '2025 (Herbst 2025)');
    assert.match(game.final.q, /Herbst 2026/);
  }
  assert.equal(yearBoard(chronicle, 2026, 'a', 'winter-2027'), null);
});
test('the boards on offer: the year and the last four seasons', () => {
  const labels = date => boardChoices(date).map(c => c.label);
  assert.deepEqual(labels(new Date(2026, 11, 23)), [
    'Euer Jahr 2026',
    'Herbst 2026',
    'Sommer 2026',
    'Frühling 2026',
    'Winter 2026'
  ]);
  assert.deepEqual(labels(new Date(2027, 0, 5)), [
    'Euer Jahr 2026',
    'Winter 2027',
    'Herbst 2026',
    'Sommer 2026',
    'Frühling 2026'
  ]);
  assert.equal(boardChoices(new Date(2027, 0, 5))[1].value, 'winter-2027');
});
test('a show with an unclear entry is no "who" question; one that came back is no "when" question', () => {
  const c = structuredClone(chronicle);
  for (const s of c.seasons) for (const x of s.plan.shows) x.m[5] = 'maybe';
  assert.equal(yearBoard(c, 2026, 'a'), null);
  const again = structuredClone(chronicle),
    title = again.seasons[1].plan.shows[4].title;
  again.seasons[2].plan.shows.push({ ...again.seasons[1].plan.shows[4], title: title + ' Season 2' });
  for (let i = 0; i < 30; i++)
    assert.ok(!yearBoard(again, 2026, 's' + i).categories[3].clues.some(k => k.q.includes(title)));
});
test('the year is the one that just ended until March', () => {
  assert.equal(boardYear(new Date(2026, 11, 31)), 2026);
  assert.equal(boardYear(new Date(2027, 0, 2)), 2026);
  assert.equal(boardYear(new Date(2027, 3, 1)), 2027);
});
test('no invented title gives another place away', () => {
  const wrapped = readFileSync(new URL('../wrapped.js', import.meta.url), 'utf8');
  const all = [...QUIZ_FAKES, ...BOARD_FAKES];
  assert.equal(new Set(all).size, all.length);
  for (const t of all) assert.ok(!wrapped.includes(t));
});

const media = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1,
  title: 'A Show With a Rather Long Title, Number ' + 'ABCDEFGHIJKL'[i],
  genres: [['Action', 'Drama', 'Comedy', 'Sports'][i % 4]],
  studios: ['Studio ' + (i % 5)],
  episodes: 10 + (i % 6),
  characters: ['Hero ' + i]
}));
const plan = { people, watchers: new Map(media.map((m, i) => [norm(m.title), people.slice(0, (i % 5) + 1)])) };
test('quiz: two questions about the group, invented titles now and then, one right answer each', () => {
  const kinds = new Set();
  for (let d = 1; d <= 28; d++) {
    const qs = questionsFor(media, `2027-02-${String(d).padStart(2, '0')}`, plan);
    assert.equal(qs.length, 5);
    assert.equal(new Set(qs.map(q => q.kind)).size, 5);
    assert.equal(qs.filter(q => ['watcher', 'missing', 'crowd', 'both'].includes(q.kind)).length, 2);
    for (const q of qs) {
      kinds.add(q.kind);
      assert.equal(new Set(q.options).size, 4);
      const of = t => plan.watchers.get(norm(t)),
        wrong = q.options.filter(o => o !== q.answer);
      if (q.kind === 'fake')
        assert.ok(QUIZ_FAKES.includes(q.answer) && wrong.every(t => media.some(m => m.title === t)));
      if (q.kind === 'crowd') for (const o of wrong) assert.ok(of(o).length < of(q.answer).length);
      if (q.kind === 'missing') {
        const t = q.prompt.match(/„(.+)“/)[1];
        assert.ok(!of(t).includes(q.answer) && wrong.every(p => of(t).includes(p)));
      }
      if (q.kind === 'both') {
        const pair = q.prompt.match(/schauen (.+) und (.+) beide/).slice(1);
        const both = t => pair.every(p => of(t).includes(p));
        assert.ok(both(q.answer) && !wrong.some(both));
      }
    }
  }
  for (const k of ['watcher', 'missing', 'crowd', 'both', 'fake']) assert.ok(kinds.has(k), k);
  // the day of the change keeps the questions people may have answered already
  assert.ok(questionsFor(media, '2026-12-23', plan).every(q => !['missing', 'crowd', 'both', 'fake'].includes(q.kind)));
});
test('sharper covers are worth less, right answers stay right', () => {
  const rounds = [1, 2, 3].map(id => ({ target: { id } }));
  assert.equal(scoreAnswers(rounds, [1, 2, 3], [0, 1, 2]), 210);
  assert.equal(scoreAnswers(rounds, [1, 9, 3], [0, 1, 2]), 140);
});
test('remarks and verdicts fit the result', () => {
  const pair = (a, b) => [
    { id: 1, score: a },
    { id: 2, score: b }
  ];
  assert.match(remark(pair(70, 73), 2), /^Richtig! .*3 %/);
  assert.match(remark(pair(70, 73), 1), /^Knapp daneben/);
  assert.match(remark(pair(50, 85), 1), /35 %/);
  assert.equal(verdict(0.6, 'x'), verdict(0.6, 'x'));
  const tiers = [0, 0.2, 0.6, 0.8, 1].map(s => verdict(s, 'x'));
  assert.equal(new Set(tiers).size, 5);
});

test('the winner on the Jeopardy certificate', () => {
  const game = { title: 'Euer 2026', categories: [] },
    play = newPlay(game, ['Rei', 'Belly', 'Terra']);
  assert.equal(victory(game, play), null);
  play.players[1].score = 1800;
  play.players[0].score = 400;
  const won = victory(game, play);
  assert.equal(won.person, 'Belly');
  assert.equal(won.reason, 'Mit 1.800 Punkten auf Platz 1 von 3');
  play.players[0].score = 1800;
  assert.equal(victory(game, play).person, 'Rei und Belly');
});
test('sounds: audible, never clipped, no click at the end', () => {
  for (const name of ['buzz', 'roll', 'hit', 'applause']) {
    const s = samples(name, 8000),
      peak = Math.max(...s.map(Math.abs));
    assert.ok(peak > 0.2 && peak <= 1, `${name} ${peak}`);
    assert.ok(Math.abs(s.at(-1)) < 0.05, name);
  }
});

test('Jeopardy round 2: worth double, the scores go on, its fields start fresh', () => {
  const board = (title, final) =>
    normalizeGame({ title, final, categories: [{ name: title, clues: [{ value: 100, q: 'q', a: 'a' }] }] });
  const one = board('Eins', { q: 'f1', a: 'a' }),
    two = board('Zwei');
  const play = mark(newPlay(one, ['A', 'B']), '0-0', 0, 1, 100);
  play.used['0-0'] = true;
  startSecond(play);
  const game = secondRound(one, two);
  assert.deepEqual([game.id, game.title, game.categories[0].name, game.final.q], [one.id, 'Eins', 'Zwei', 'f1']);
  assert.equal(game.categories[0].clues[0].value, 200);
  assert.equal(two.categories[0].clues[0].value, 100);
  assert.equal(secondRound(one, board('Drei', { q: 'f3', a: 'a' })).final.q, 'f3');
  assert.deepEqual([remaining(game, play), resultFor(play, '0-0', 0), play.players[0].score], [1, 0, 100]);
  mark(play, '0-0', 0, -1, 200);
  assert.equal(play.players[0].score, -100);
  undo(play);
  undo(play);
  assert.equal(play.players[0].score, 0);
});

test('Jeopardy from the year with six rows, for a second round next to a board that has six', async () => {
  const values = [100, 200, 300, 400, 500, 600];
  for (const only of ['', 'fall-2026']) {
    const board = yearBoard(chronicle, 2026, 'a', only, values);
    const covers = await coverCategory(
      board.covers,
      async (_, vars) =>
        Object.fromEntries(
          Object.entries(vars).map(([k, t]) => [
            'c' + k.slice(1),
            { media: [{ title: { romaji: t }, coverImage: { extraLarge: 'https://s4.anilist.co/x.jpg' } }] }
          ])
        ),
      async () => true,
      values
    );
    const game = normalizeGame({ ...board, categories: [...board.categories, covers] });
    assert.deepEqual([fillState(game).filled, game.categories.length], [36, 6]);
    for (const c of game.categories) assert.deepEqual(c.clues.map(k => k.value), values);
  }
});
