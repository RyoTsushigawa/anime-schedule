import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { yearBoard, coverCategory, boardChoices, boardYear, showsOf, readJokes } from '../jeopardy-year.mjs';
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

// A year of invented plans: 4 seasons of 2026 with 48 shows each, one season of 2025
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
  title: `${word()} ${word()} ${word()}`.slice(0, 80),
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
// four written categories a season, about shows of that season; scores with one person far above the others
const pack = list => Buffer.from(JSON.stringify(list)).toString('base64');
const jokes = {
  seasons: Object.fromEntries(
    chronicle.seasons.slice(1).map(s => [
      s.key,
      pack(
        [0, 1, 2, 3].map(c => ({
          name: `${s.key} ${c}`,
          clues: s.plan.shows.slice(c * 6, c * 6 + 6).map(x => [x.title, 'Ein Witz: ä 🍞'])
        }))
      )
    ])
  )
};
const rated = Array.from({ length: 40 }, (_, i) => ({
  title: `${word()} ${word()}`,
  scores: Object.fromEntries(people.map((p, k) => [p, k === i % 6 ? 95 : 60 + k]))
}));
const more = { jokes, rated };
const SILLY = /^(Knapp daneben|Das hat keiner bestellt|Sommerloch|Wrong Answers Only)$/;

test('Jeopardy from the year: a full board, one written category of each season, another one per seed', () => {
  for (const seed of ['a', 'b', 'c']) {
    const game = normalizeGame(yearBoard(chronicle, 2026, seed, '', undefined, more));
    assert.equal(game.title, 'Euer 2026');
    assert.deepEqual(fillState(game), { total: 30, filled: 30 });
    const written = game.categories.filter(c => /-2026 \d$/.test(c.name));
    assert.equal(new Set(written.map(c => c.name.split(' ')[0])).size, 4);
    assert.equal(written[0].clues[0].q, 'Ein Witz: ä 🍞');
    // the round everyone writes in stays one after normalizeGame, and is never a Daily Double
    const silly = game.categories.filter(c => SILLY.test(c.name));
    assert.equal(silly.length, 1);
    assert.ok(silly[0].clues.every(k => k.funny && !k.dd));
    // every field another task
    assert.equal(new Set(silly[0].clues.map(k => k.q.replace(/„.*“/, ''))).size, 6);
    // the last field is the dearest, and estimates, names to tick and jokes are never Daily Doubles
    assert.deepEqual(game.categories[0].clues.map(k => k.value), [100, 200, 300, 400, 500, 1000]);
    // the seasons take turns in the round and in the photos, together equally often
    const shows = showsOf(chronicle).filter(x => x.year === 2026),
      turns = { winter: 0, spring: 0, summer: 0, fall: 0 };
    const asked = [
      ...silly[0].clues.map(k => shows.filter(x => k.q.includes(x.title)).sort((x, y) => y.title.length - x.title.length)[0].title),
      ...yearBoard(chronicle, 2026, seed, '', undefined, more).covers.slice(0, 6).map(x => x.title)
    ];
    for (const t of asked) turns[shows.find(x => x.title === t).seasonKey.split('-')[0]]++;
    assert.deepEqual(Object.values(turns), [3, 3, 3, 3]);
    const doubles = game.categories.flatMap(c => c.clues).filter(k => k.dd);
    assert.equal(doubles.length, 2);
    assert.ok(doubles.every(k => !k.parts && !k.guess && !k.funny));
    assert.match(game.final.a, /^[\d.]+\n/);
  }
  const board = seed => yearBoard(chronicle, 2026, seed, '', undefined, more);
  assert.notDeepEqual(board('a'), board('b'));
  assert.equal(yearBoard(chronicle, 2030, 'a', '', undefined, more), null);
});
test('Jeopardy from one season: its own mix, and still a full board without anything written', () => {
  const extra = {
    'winter-2026': 'Schrottwichteln',
    'spring-2026': 'Kuddelmuddel',
    'summer-2026': 'Wundertüte',
    'fall-2026': 'Süßes oder Saures'
  };
  const silly = new Set();
  for (const [only, name] of Object.entries(extra)) {
    const game = normalizeGame(yearBoard(chronicle, 2025, 'a', only, undefined, more)),
      names = game.categories.map(c => c.name);
    assert.equal(names.filter(x => x.startsWith(only)).length, 3);
    // every field another puzzle, from two titles to choose from to three titles at once
    const mixed = game.categories[names.indexOf(name)].clues;
    assert.equal(new Set(mixed.map(k => k.q.split(/[„\d\n]/)[0])).size, 6);
    assert.ok(mixed.filter(k => k.guess).every(k => /^\d+$/.test(k.a)) && mixed.some(k => k.guess));
    assert.equal(mixed[5].parts.length, 3);
    silly.add(names.find(x => SILLY.test(x)));
  }
  assert.equal(silly.size, 4);
  for (const only of Object.keys(extra)) for (const seed of ['a', 'b', 'c']) {
    const game = normalizeGame(yearBoard(chronicle, 2026, seed, only, undefined, { rated }));
    assert.equal(fillState(game).filled, 30);
  }
  assert.equal(yearBoard(chronicle, 2026, 'a', 'winter-2027', undefined, more), null);
});
test('Jeopardy from the plan: one right answer for the categories made from data', () => {
  const shows = showsOf(chronicle),
    titles = new Set(shows.map(x => x.title));
  for (const seed of 'abcdefgh') {
    const known = [];
    const { categories } = yearBoard(chronicle, 2026, seed, '', [100, 200, 300, 400, 500], { rated });
    for (const { name, clues } of categories) {
      if (name === 'Titel-Unfall')
        for (const k of clues) {
          assert.equal(new Set(k.parts).size, 2);
          const [a, b] = k.parts;
          assert.ok(titles.has(a) && titles.has(b));
          assert.ok(k.q.includes(`„${a.split(' ')[0]} `) && k.q.endsWith(` ${b.split(' ')[2]}“`));
          // the best known shows are worth least
          known.push(shows.find(x => x.title === a).people.length);
        }
      if (name.startsWith('Alles mit')) for (const k of clues) assert.ok(titles.has(k.a) && !k.q.includes(k.a));
      if (name === 'Fanclub mit einem Mitglied') {
        const who = clues.map(k => k.a.split('\n')[0]);
        assert.ok(who.every(p => who.filter(x => x === p).length <= 2));
        for (const [i, k] of clues.entries()) {
          const { scores } = rated.find(m => k.q.includes(`„${m.title}“`)),
            far = Math.max(...Object.values(scores));
          assert.equal(scores[who[i]], far);
          // two suspects, three, four, everyone, no names; the right one is always among them
          const list = k.q.split('\n').at(-1).split(' · ');
          if (i < 4) assert.ok(list.length === [2, 3, 4, 6][i] && list.includes(who[i]));
          else assert.equal(list.length, 1);
        }
      }
    }
    assert.deepEqual(known, [...known].sort((a, b) => b - a));
  }
});
test('round 2 from the plan brings no show and no written category of round 1 again', () => {
  for (const seed of 'abcdef') {
    const before = normalizeGame(yearBoard(chronicle, 2026, seed, '', undefined, more)),
      second = yearBoard(chronicle, 2026, seed + '2', 'fall-2026', undefined, { ...more, before });
    const text = JSON.stringify(before.categories);
    for (const c of second.categories) {
      assert.ok(!before.categories.some(x => x.name === c.name && /-2026/.test(x.name)));
      for (const k of c.clues) for (const x of k.parts || [k.a.split('\n')[0]]) if (x.includes(' ') && !k.funny && !BOARD_FAKES.includes(x)) assert.ok(!text.includes(x));
    }
  }
});
test('the written categories: seven clues each, the last one for 1000, about shows of that season', () => {
  const read = file => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
  const chronicle = read('chronicle-lite.json'),
    shows = showsOf(chronicle),
    jokes = read('jeopardy-jokes.json'),
    texts = [],
    kinds = {};
  for (const [key, text] of Object.entries(jokes.seasons)) {
    const list = readJokes(text);
    assert.ok(list.length >= 3 && list.every(c => c.kind && c.clues.length >= 7 && c.clues.every(([, q]) => q)), key);
    // a category that comes back has new clues; a show may stand in two categories, a board takes only one of them
    assert.equal(new Set(list.map(c => c.name)).size, list.length, key);
    // the category in one sentence, and for the answer why each clue fits: words of the question itself, no title
    for (const c of list) {
      assert.ok(c.how, `${key} ${c.name}`);
      for (const [, q, more] of c.clues)
        assert.ok(more?.why?.length && more.why.every(([words, text]) => q.includes(words) && text), `${key} ${c.name}`);
    }
    texts.push(...list.flatMap(c => c.clues.map(([, q]) => q)));
    for (const c of list) {
      assert.equal((kinds[c.name] ||= c.kind), c.kind, c.name);
      const titles = c.clues.map(([title]) => title);
      assert.equal(new Set(titles).size, titles.length, c.name);
      // a show renamed in the sheet later is no reason to fail: most of them, so a wrong season or list is noticed
      const known = titles.filter(t => shows.some(x => x.seasonKey === key && x.title === t));
      assert.ok(known.length > titles.length * 0.6, `${key} ${c.name}`);
    }
    // never two of the same kind next to each other, as long as the season has enough kinds
    const year = Number(key.split('-')[1]);
    if (new Set(list.map(c => c.kind)).size > 2)
      for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
        const names = yearBoard(chronicle, year, seed, key, undefined, { jokes }).categories.map(c => c.name);
        const own = names.filter(x => list.some(c => c.name === x)).map(x => kinds[x]);
        assert.deepEqual([own.length, new Set(own).size], [3, 3], `${key} ${names}`);
      }
  }
  assert.equal(new Set(texts).size, texts.length);
  // the finished boards: only for reading aloud, one right answer each
  for (const text of Object.values(jokes.boards)) {
    const clues = normalizeGame(readJokes(text)).categories.flatMap(c => c.clues);
    assert.ok(clues.length === 36 && clues.every(k => k.q && k.a && k.ask && !k.funny && !k.qImg && !k.aImg));
    assert.equal(new Set(clues.map(k => k.a)).size, clues.length);
  }
  // a line-by-line question and the readers' voices reach the board
  const spring = ['a', 'b', 'c', 'd', 'e', 'f'].flatMap(x => normalizeGame(yearBoard(chronicle, 2026, x, 'spring-2026', undefined, { jokes })).categories),
    winter = ['a', 'b', 'c', 'd', 'e', 'f'].flatMap(x => yearBoard(chronicle, 2026, x, 'winter-2026', undefined, { jokes }).categories);
  assert.ok(spring.filter(c => c.name === 'Google-Suchverlauf').every(c => c.clues.every(k => k.steps && k.q.split('\n').length > 3)));
  assert.ok(spring.every(c => c.how && (!kinds[c.name] || c.clues.every(k => k.why.length))));
  // every written clue says what is looked for
  assert.ok(winter.filter(c => kinds[c.name]).every(c => c.clues.every(k => k.ask === 'Gesucht: ein Anime aus eurem Winter 2026')));
  assert.ok(winter.every(c => c.clues.every(k => !k.q.includes('{r}'))));
});
test('Jeopardy from the year: covers only of the shows themselves, else no such category', async () => {
  const { covers } = yearBoard(chronicle, 2026, 'a', '', undefined, more);
  const cover = i => `https://s4.anilist.co/${i}.jpg`;
  const ask = wrong => async (query, vars) =>
    Object.fromEntries(
      covers.map((x, i) => [
        'c' + i,
        { media: [{ title: { romaji: 'Something else' }, coverImage: { extraLarge: cover('no') } }, { title: { romaji: vars['s' + i] + (i < wrong ? ' 2' : '!') }, coverImage: { extraLarge: cover(i) } }] }
      ])
    );
  const loads = async () => true;
  const drawn = [];
  const draw = async (kind, src, row) => (drawn.push(kind), row ? 'data:image/jpeg;base64,x' : ''); // the first can't be drawn
  const { clues } = normalizeGame({ categories: [await coverCategory(covers, ask(5), loads, undefined, undefined, draw)] }).categories[0];
  // every field another kind of photo; what can't be drawn is a part of the cover
  assert.equal(new Set(drawn).size, 6);
  assert.deepEqual(clues.map(k => !!k.crop), [true, false, false, false, false, false]);
  assert.equal(clues[0].qImg, clues[0].aImg);
  for (const k of clues) assert.equal(k.aImg, cover(covers.findIndex(x => x.title === k.a)));
  // one fake-out, with the cover of a show that isn't asked
  const fakes = clues.filter(k => k.fake);
  assert.equal(fakes.length, 1);
  assert.ok(!clues.some(k => k.aImg === fakes[0].fakeImg));
  assert.equal(await coverCategory(covers, ask(7), loads), null);
  assert.equal(await coverCategory(covers, ask(0), async () => false), null);
  assert.equal(normalizeGame({ categories: [{ clues: [{ qImg: 'https://example.com/x.jpg' }] }] }).categories[0].clues[0].qImg, '');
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
  for (const name of ['buzz', 'roll', 'hit', 'applause', 'longroll', 'points', 'twelve', 'fanfare', 'womp']) {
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
    const board = yearBoard(chronicle, 2026, 'a', only, values, more);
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
