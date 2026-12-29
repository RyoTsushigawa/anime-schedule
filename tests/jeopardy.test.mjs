import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { parsePptx, unzip, valueOf } from '../jeopardy-pptx.mjs';
import { newGame, normalizeGame, addCategory, removeCategory, moveCategory, addRow, removeRow, setRowValue, rowCount, fillState,
  newPlay, award, mark, undo, partsFound, partOwner, markPart, randomDoubles, withDoubles, resultFor, maxWager, clampWager, remaining, standings, everyone, isOf, saboteurs, credits, victory, solvers, whyOf, chooser, authorBonus } from '../jeopardy-core.mjs';
import { sampleDeck, tableDeck, pictureDeck, pptx, zip } from './jeopardy-fixture.mjs';

const { DOMParser } = new JSDOM('').window;

test('a typical Jeopardy deck becomes a board: categories, values, questions and their answers', async () => {
  const { games, slides, notes } = await parsePptx(sampleDeck(), { DOMParser });
  assert.equal(slides, 12);
  assert.equal(games.length, 1);
  const [g] = games;
  assert.equal(g.title, 'Anime Jeopardy Night');
  assert.deepEqual(g.categories.map(c => c.name), ['Openings', 'Studios']);
  assert.deepEqual(g.categories.map(c => c.clues.map(k => k.value)), [[100, 200], [100, 200]]);
  const [[a, b], [c, d]] = g.categories.map(cat => cat.clues);
  // answer on a linked slide; the header "Openings – 100", "Antwort:" and "Zurück" are left out
  assert.equal(a.q, 'Wer singt „Unravel“?'); assert.equal(a.a, 'TK from Ling tosite sigure'); assert.equal(a.dd, false);
  // answer appearing on click, with its picture
  assert.equal(b.q, 'Aus welchem Anime ist dieses Opening?'); assert.equal(b.a, 'Frieren');
  assert.ok(b.aImg?.parts.length === 1 && !b.qImg, 'the animated picture belongs to the answer');
  // Daily Double slide followed to the real question
  assert.equal(c.dd, true); assert.equal(c.q, 'Welches Studio animierte „Mob Psycho 100“?'); assert.equal(c.a, 'Bones');
  // answer on the next slide, picture with the question
  assert.equal(d.q, 'Welches Studio hat dieses Logo?'); assert.equal(d.a, 'Kyoto Animation'); assert.equal(d.qImg.parts[0].type, 'image/png'); assert.ok(d.qImg.parts[0].box); assert.equal(d.aImg, null);
  assert.deepEqual({ ...g.final, qImg: null, aImg: null }, { category: 'Seiyuu', q: 'Wer spricht Luffy im Original?', a: 'Mayumi Tanaka', qImg: null, aImg: null });
  assert.deepEqual(notes, []);
});

test('every picture of a slide comes along, however PowerPoint stored it; decorations and unreadable formats stay out', async () => {
  const { games, notes } = await parsePptx(pictureDeck(), { DOMParser });
  const [[two, alt], [bg, again]] = games[0].categories.map(c => c.clues);
  assert.equal(two.q, 'Zwei Bilder');
  assert.equal(two.qImg.parts.length, 2, 'both pictures, the logo on every slide left out');
  assert.deepEqual(two.qImg.parts.map(p => p.crop), [null, [0.1, 0, 0.1, 0]]);
  assert.ok(two.qImg.parts[0].box.x < two.qImg.parts[1].box.x, 'in their order on the slide');
  assert.equal(two.aImg.parts.length, 1, 'a shape filled with a picture');
  assert.equal(alt.qImg.parts.length, 1, 'AlternateContent read once, not twice');
  assert.equal(alt.aImg.parts[0].type, 'image/svg+xml');
  assert.equal(bg.qImg.parts.length, 1, 'a background picture when the slide has no other');
  assert.equal(bg.aImg, null);
  assert.equal(again.qImg.parts.length, 1);
  assert.equal(again.aImg, null, 'the question picture repeated on the answer slide is not shown twice; EMF is skipped');
  assert.ok(notes.some(n => /emf/.test(n)), notes.join(' | '));
});

test('a board built as a table works too', async () => {
  const { games } = await parsePptx(tableDeck(), { DOMParser });
  assert.equal(games.length, 1);
  assert.deepEqual(games[0].categories.map(c => c.name), ['Isekai', 'Mecha']);
  assert.deepEqual(games[0].categories.map(c => c.clues.map(k => [k.value, k.q, k.a])), [[[100, 'Frage A', 'Antwort A'], [200, 'Frage D', 'Antwort D']], [[100, 'Frage B', 'Antwort B'], [200, 'Frage C', 'Antwort C']]]);
});

test('no board: slides in pairs as question and answer, and the reason is given; not a pptx: a clear error', async () => {
  const deck = pptx([{ shapes: [{ text: 'Quizabend' }] }, { shapes: [{ text: 'F1' }] }, { shapes: [{ text: 'A1' }] }, { shapes: [{ text: 'F2' }] }, { shapes: [{ text: 'A2' }] }]);
  const { games, notes } = await parsePptx(deck, { DOMParser });
  assert.match(notes[0], /Kein Spielbrett/);
  assert.equal(games[0].title, 'Quizabend');
  assert.deepEqual(games[0].categories[0].clues.map(k => [k.q, k.a]), [['F1', 'A1']]);
  assert.deepEqual(games[0].categories[1].clues.map(k => [k.q, k.a]), [['F2', 'A2']]);
  await assert.rejects(parsePptx(new Uint8Array([1, 2, 3, 4]), { DOMParser }), /keine PowerPoint/);
  await assert.rejects(parsePptx(zip({ 'word/document.xml': '<x/>' }), { DOMParser }), /keine PowerPoint/);
  const z = await unzip(zip({ 'a.txt': 'hallo' }));
  assert.equal(await z.text('a.txt'), 'hallo');
});

test('point values in the usual spellings', () => {
  for (const [t, v] of [['100', 100], ['$200', 200], ['300 €', 300], ['1.000', 1000], ['400 Punkte', 400], ['500 pts', 500], ['$1000*', 1000], ['$1000 *', 1000], ['*800', 800], ['300!', 300]]) assert.equal(valueOf(t), v, t);
  for (const t of ['Mob Psycho 100', 'Kategorie', '']) assert.equal(valueOf(t), null, t);
});

test('editing keeps the board rectangular; bad saved data is repaired', () => {
  const g = newGame('Test', 3);
  assert.equal(rowCount(g), 5);
  addCategory(g); addRow(g);
  assert.equal(g.categories.length, 4);
  assert.ok(g.categories.every(c => c.clues.length === 6));
  assert.equal(g.categories[3].clues[5].value, 600);
  g.categories[0].name = 'A'; moveCategory(g, 0, 1); assert.equal(g.categories[1].name, 'A');
  removeCategory(g, 1); removeRow(g, 0); setRowValue(g, 0, 250);
  assert.ok(g.categories.every(c => c.clues.length === 5 && c.clues[0].value === 250));
  g.categories[0].clues[0].q = 'q'; g.categories[0].clues[0].a = 'a';
  assert.deepEqual(fillState(g), { total: 15, filled: 1 });
  const fixed = normalizeGame({ title: '', categories: [{ name: 'X', clues: [{ value: 'abc', q: 5, qImg: 'javascript:alert(1)' }] }, { clues: [{}, {}] }], final: { q: 'F' } });
  assert.equal(fixed.title, 'Jeopardy');
  assert.ok(fixed.categories.every(c => c.clues.length === 2));
  assert.equal(fixed.categories[0].clues[0].value, 100); assert.equal(fixed.categories[0].clues[0].q, '5'); assert.equal(fixed.categories[0].clues[0].qImg, '');
  assert.equal(fixed.final.q, 'F');
});

test('scores: right/wrong as a toggle, no minus points when switched off, undo, wagers', () => {
  const g = newGame('T', 2, [100, 200]);
  const s = newPlay(g, ['Rei', 'Terra']);
  mark(s, '0-0', 0, -1, 100); assert.equal(s.players[0].score, -100);
  mark(s, '0-0', 1, 1, 100); assert.equal(s.players[1].score, 100);
  mark(s, '0-0', 0, 1, 100); assert.equal(s.players[0].score, 100, 'switching wrong → right');
  mark(s, '0-0', 0, 1, 100); assert.equal(s.players[0].score, 0, 'the same again takes it back');
  assert.equal(resultFor(s, '0-0', 0), 0);
  mark(s, '1-0', 0, -1, 100, false); assert.equal(s.players[0].score, 0); assert.equal(resultFor(s, '1-0', 0), -1, 'a free wrong answer still shows');
  mark(s, '1-0', 0, -1, 100, false); assert.equal(resultFor(s, '1-0', 0), 0);
  award(s, 'manual', 1, 50, 0); assert.equal(s.players[1].score, 150);
  undo(s); assert.equal(s.players[1].score, 100);
  s.used['0-0'] = true; assert.equal(remaining(g, s), 3);
  assert.deepEqual(standings(s).map(p => p.name), ['Terra', 'Rei']);
  assert.equal(maxWager(-300, g), 200); assert.equal(maxWager(900, g), 900); assert.equal(maxWager(-300, g, true), 0);
  assert.equal(clampWager('5000', 900), 900); assert.equal(clampWager('-4', 900), 0); assert.equal(clampWager('abc', 900), 0);
});

test('a point field with a mark next to it ("$1000*") is still a row of the board', async () => {
  const deck = pptx([
    { shapes: [
      { text: 'Geo Guesser', x: 2, y: 0, w: 10, h: 3 }, { text: 'Anime IRL', x: 14, y: 0, w: 10, h: 3 },
      { text: '$100', x: 2, y: 4, w: 10, h: 3, link: 2 }, { text: '$100', x: 14, y: 4, w: 10, h: 3, link: 4 },
      { text: '$1000*', x: 2, y: 8, w: 10, h: 3, link: 6 }, { text: '$1000*', x: 14, y: 8, w: 10, h: 3, link: 8 },
      { text: ': $0', x: 2, y: 16, w: 10, h: 3 },
    ] },
    { shapes: [{ text: 'Frage A', x: 2, y: 4 }] }, { shapes: [{ text: 'Antwort A', x: 2, y: 4 }] },
    { shapes: [{ text: 'Frage B', x: 2, y: 4 }] }, { shapes: [{ text: 'Antwort B', x: 2, y: 4 }] },
    { shapes: [{ text: 'Frage C', x: 2, y: 4 }] }, { shapes: [{ text: 'Antwort C', x: 2, y: 4 }] },
    { shapes: [{ text: 'Frage D', x: 2, y: 4 }] }, { shapes: [{ text: 'Antwort D', x: 2, y: 4 }] },
  ]);
  const { games } = await parsePptx(deck, { DOMParser });
  assert.deepEqual(games[0].categories.map(c => c.clues.map(k => k.value)), [[100, 1000], [100, 1000]]);
  assert.deepEqual(games[0].categories.map(c => c.clues[1].q), ['Frage C', 'Frage D']);
});

test('a heading like "Picasso - $100" in front of the question or answer is left out', async () => {
  const deck = pptx([
    { shapes: [
      { text: 'Picasso (danke Ceddl)', x: 2, y: 0, w: 10, h: 3 }, { text: 'Who‘s that Kirito?', x: 14, y: 0, w: 10, h: 3 },
      { text: '$100', x: 2, y: 4, w: 10, h: 3, link: 2 }, { text: '$100', x: 14, y: 4, w: 10, h: 3, link: 4 },
      { text: '$200', x: 2, y: 8, w: 10, h: 3, link: 6 }, { text: '$200', x: 14, y: 8, w: 10, h: 3, link: 8 },
    ] },
    // heading in its own box
    { shapes: [{ text: 'Picasso - $100', x: 2, y: 1, w: 30, h: 2 }, { text: 'Welcher Anime ists?', x: 2, y: 6, w: 40, h: 6 }] },
    { shapes: [{ text: 'Picasso - $100', x: 2, y: 1, w: 30, h: 2 }, { text: 'Death Note', x: 2, y: 6, w: 40, h: 6 }] },
    // heading on the first line of the same box
    { shapes: [{ text: 'WHOS THAT KIRITO? - $100\nWhat’s his name', x: 2, y: 1, w: 40, h: 6 }] },
    { shapes: [{ text: 'WHOS THAT KIRITO? - $100\nKirito', x: 2, y: 1, w: 40, h: 6 }] },
    // a number in the question itself stays
    { shapes: [{ text: 'Wer singt 100 Lieder?', x: 2, y: 4 }] }, { shapes: [{ text: 'Niemand', x: 2, y: 4 }] },
    { shapes: [{ text: 'Folge 3 - 200 Punkte?', x: 2, y: 4 }] }, { shapes: [{ text: 'Ja', x: 2, y: 4 }] },
  ]);
  const { games } = await parsePptx(deck, { DOMParser });
  const [[pic1, pic2], [kir1, kir2]] = games[0].categories.map(c => c.clues);
  assert.deepEqual([pic1.q, pic1.a], ['Welcher Anime ists?', 'Death Note']);
  assert.deepEqual([kir1.q, kir1.a], ['What’s his name', 'Kirito']);
  assert.equal(pic2.q, 'Wer singt 100 Lieder?');
  assert.equal(kir2.q, 'Folge 3 - 200 Punkte?');
});

test('an answer slide that repeats the question keeps only the answer', async () => {
  const deck = pptx([
    { shapes: [
      { text: 'Kirito', x: 2, y: 0, w: 10, h: 3 }, { text: 'Andere', x: 14, y: 0, w: 10, h: 3 },
      { text: '$100', x: 2, y: 4, w: 10, h: 3, link: 2 }, { text: '$100', x: 14, y: 4, w: 10, h: 3, link: 4 },
      { text: '$200', x: 2, y: 8, w: 10, h: 3, link: 6 }, { text: '$200', x: 14, y: 8, w: 10, h: 3, link: 8 },
    ] },
    { shapes: [{ text: 'WHOS THAT KIRITO? - $100\nWhat’s his name', x: 2, y: 1, w: 40, h: 6 }] },
    { shapes: [{ text: 'WHOS THAT KIRITO? - $100\nWhat’s his name', x: 2, y: 1, w: 40, h: 6 }, { text: 'Bond Forger', x: 2, y: 10, w: 40, h: 4 }] },
    // a question over two lines, repeated with the answer in the same box
    { shapes: [{ text: 'How many frames does this\ndog’s tackle last?', x: 2, y: 4 }] },
    { shapes: [{ text: 'How many frames does this dog’s tackle last?\n12 Frames', x: 2, y: 4 }] },
    // an answer that only starts like the question stays whole
    { shapes: [{ text: 'Name', x: 2, y: 4 }] }, { shapes: [{ text: 'Names of the dogs', x: 2, y: 4 }] },
    // the answer is only the question again: nothing to take away
    { shapes: [{ text: 'Wo sind wir?', x: 2, y: 4 }] }, { shapes: [{ text: 'Wo sind wir?', x: 2, y: 4 }] },
  ]);
  const { games } = await parsePptx(deck, { DOMParser });
  const [[a, b], [c, d]] = games[0].categories.map(cat => cat.clues);
  assert.deepEqual([a.q, a.a], ['What’s his name', 'Bond Forger']);
  assert.equal(b.a, 'Names of the dogs');
  assert.equal(c.a, '12 Frames');
  assert.equal(d.a, 'Wo sind wir?');
});

test('a slide in between ("halbe Punkte") is the hint; the answer is on the slide after it', async () => {
  const tile = (value, link, x, y) => ({ text: String(value), link, x, y, w: 8, h: 3 });
  const deck = pptx([
    { shapes: [{ text: 'Geo Guesser', x: 1, y: 1, w: 8, h: 2 }, { text: 'Zwei', x: 11, y: 1, w: 8, h: 2 }, tile(100, 2, 1, 5), tile(200, 5, 1, 9), tile(100, 7, 11, 5), tile(200, 9, 11, 9)] },
    { shapes: [{ text: 'Wo sind wir?' }, { pic: 'teil.png' }] },
    { shapes: [{ text: 'Vollständiges Bild – halbe Punkte' }, { pic: 'ganz.png' }] },
    { shapes: [{ text: 'Antwort: Beispielstadt' }, { pic: 'ganz.png' }] },
    { shapes: [{ text: 'Und hier?' }] }, { shapes: [{ text: 'Halbe Punkte: im Norden' }] },
    { shapes: [{ text: 'F3' }] }, { shapes: [{ text: 'A3' }] },
    { shapes: [{ text: 'F4' }] }, { shapes: [{ text: 'A4' }] }
  ]);
  const { games } = await parsePptx(deck, { DOMParser });
  const [[a, b], [c]] = games[0].categories.map(x => x.clues);
  assert.deepEqual([a.q, a.hint, a.a], ['Wo sind wir?', 'Vollständiges Bild – halbe Punkte', 'Beispielstadt']);
  assert.ok(a.qImg && a.hintImg);
  assert.deepEqual([b.hint, b.a], ['Halbe Punkte: im Norden', ''], 'no slide for the answer: it stays empty, so the editor shows it');
  assert.deepEqual([c.a, 'hint' in c], ['A3', false]);
  const clue = k => normalizeGame({ categories: [{ clues: [k] }] }).categories[0].clues[0];
  assert.equal(clue({ q: 'q', hint: 'h' }).hint, 'h');
  assert.ok(!('hint' in clue({ q: 'q', a: 'halbe Punkte' })), 'a saved board is not changed by itself');
});

test('choices that come in on click belong to the question; the answer slide marks the right one', async () => {
  const tile = (value, link, x, y) => ({ text: String(value), link, x, y, w: 8, h: 3 });
  const deck = pptx([
    { shapes: [{ text: 'Eins', x: 1, y: 1, w: 8, h: 2 }, { text: 'Zwei', x: 11, y: 1, w: 8, h: 2 }, tile(100, 2, 1, 5), tile(200, 4, 1, 9), tile(100, 6, 11, 5), tile(200, 8, 11, 9)] },
    { shapes: [{ text: 'Was ist erfunden?', y: 2 }, { text: 'A. eins', y: 6, animated: true }, { text: 'B. zwei', y: 9, animated: true }] },
    { shapes: [{ text: 'Was ist erfunden?', y: 2 }, { text: 'A. eins', y: 6 }, { text: 'B. zwei', y: 9, color: 'FFFF00' }] },
    { shapes: [{ text: 'Welche Farben?' }, { pic: 'a.png' }] }, { shapes: [{ text: 'Welche Farben?' }, { pic: 'b.png' }] },
    { shapes: [{ text: 'F3' }] }, { shapes: [{ text: 'A3' }] },
    { shapes: [{ text: 'F4' }] }, { shapes: [{ text: 'A4' }] }
  ]);
  const { games } = await parsePptx(deck, { DOMParser });
  const [[a, b]] = games[0].categories.map(x => x.clues);
  assert.deepEqual([a.q, a.a], ['Was ist erfunden?\nA. eins\nB. zwei', 'B. zwei']);
  assert.equal(b.a, '', 'only the picture is new');
  assert.ok(b.aImg);
});

test('points split by character: the rules slide says so, each one counts once', async () => {
  const tile = (value, link, x, y) => ({ text: String(value), link, x, y, w: 8, h: 3 });
  const deck = pptx([
    { shapes: [{ text: 'Fusion', x: 1, y: 1, w: 8, h: 2 }, { text: 'Zwei', x: 11, y: 1, w: 8, h: 2 }, tile(100, 3, 1, 5), tile(200, 5, 1, 9), tile(100, 7, 11, 5), tile(200, 9, 11, 9)] },
    { shapes: [{ text: 'Fusion - TUTORIAL' }, { text: 'Punkte sind Anteilig pro Charakter' }] },
    { shapes: [{ pic: 'f1.png' }] }, { shapes: [{ text: 'A\n(Eins)', y: 2 }, { text: 'B', y: 5 }, { pic: 'a.png' }, { pic: 'b.png' }] },
    { shapes: [{ pic: 'f2.png' }] }, { shapes: [{ text: 'C' }, { pic: 'c.png' }] },
    { shapes: [{ text: 'F3' }] }, { shapes: [{ text: 'A3' }, { pic: 'd.png' }, { pic: 'e.png' }] },
    { shapes: [{ text: 'F4' }] }, { shapes: [{ text: 'A4' }] }
  ]);
  const { games } = await parsePptx(deck, { DOMParser });
  const clean = parts => normalizeGame({ categories: [{ clues: [{ parts }] }] }).categories[0].clues[0].parts;
  assert.deepEqual(games[0].categories.map(c => c.clues.map(k => clean(k.parts))), [[['A (Eins)', 'B'], undefined], [undefined, undefined]]);
  assert.deepEqual([clean(2), clean(1), clean('x'), clean(['nur einer', ' '])], [['Charakter 1', 'Charakter 2'], undefined, undefined, undefined]);
  assert.equal(clean(99).length, 20);
  const s = newPlay(newGame(), ['A', 'B']);
  markPart(s, '0:0', 0, 0, 50); markPart(s, '0:0', 1, 1, 25, true); award(s, '0:0', 1, -50, -1);
  assert.deepEqual([partsFound(s, '0:0'), partOwner(s, '0:0', 0), partOwner(s, '0:0', 1), s.players[1].score], [2, 0, 1, -25]);
  markPart(s, '0:0', 0, 1, 50);
  assert.deepEqual([partOwner(s, '0:0', 0), s.players[0].score, partsFound(s, '0:0')], [null, 0, 1], 'ticked again: taken back, never counted twice');
});

test('Daily Doubles by chance: fair fields only, one per category while there are enough', () => {
  const k = (more = {}) => ({ value: 100, q: 'q', a: 'a', dd: true, ...more });
  const g = { categories: [{ clues: [k(), k(), k()] }, { clues: [k(), k({ q: '' }), k({ parts: ['A', 'B'] })] }, { clues: [k(), k(), k({ guess: true })] }] };
  for (let i = 0; i < 50; i++) {
    const two = randomDoubles(g, 2).sort();
    assert.ok(/^0-[12]$/.test(two[0]) && two[1] === '2-1', two.join(' '));
  }
  assert.equal(randomDoubles(g, 9).length, 3, 'no more than there are');
  assert.deepEqual(withDoubles(g, ['2-1']).categories.map(c => c.clues.map(x => x.dd)), [[false, false, false], [false, false, false], [false, true, false]]);
});

test('a category keeps its background picture, and only a real one', () => {
  const bg = 'data:image/png;base64,AA';
  const g = normalizeGame({ categories: [{ name: 'A', bg, clues: [{}] }, { name: 'B', bg: 'javascript:1', clues: [{}] }] });
  assert.deepEqual(g.categories.map(c => c.bg), [bg, undefined]);
  assert.equal(withDoubles(g, []).categories[0].bg, bg);
});

test('a fake-out and the large picture are kept, and only when set', () => {
  const g = normalizeGame({ categories: [{ name: 'A', clues: [{ fake: 'Who?', big: true }, {}] }] });
  const [one, two] = g.categories[0].clues;
  assert.deepEqual([one.fake, one.fakeImg, one.big], ['Who?', '', true]);
  assert.ok(!('fake' in two) && !('big' in two));
});

test('teams: the points are the team\'s, sabotage and small titles go by person, the names stand on the certificate', () => {
  const s = newPlay({ id: 'g', categories: [] }, [{ name: 'Rot', members: ['Marvin', 'Terra'] }, { name: 'Blau', members: ['Belly'] }]);
  assert.deepEqual(everyone(s), [{ name: 'Marvin', i: 0 }, { name: 'Terra', i: 0 }, { name: 'Belly', i: 1 }]);
  assert.ok(isOf(s.players[0], 'terra') && !isOf(s.players[0], 'Rot') && !isOf(s.players[0], undefined));
  mark(s, '0-0', 0, 1, 300);
  assert.deepEqual(saboteurs(s), ['Blau']);
  mark(s, '0-1', 1, 1, 500);
  assert.deepEqual(saboteurs(s), [], 'nobody would be left in the other team');
  s.votes = { Terra: 2 };
  assert.deepEqual(credits(s).find(c => c.title === 'Lustigste Antworten').who, 'Terra');
  assert.equal(victory({ title: 'T' }, s).person, 'Blau (Belly)');
  assert.deepEqual(newPlay({ id: 'g' }, ['A']).players, [{ name: 'A', score: 0 }]);
});

test('the studio: who had a field right, and the last one who was right picks the next', () => {
  const s = newPlay({ id: 'g', categories: [] }, ['A', 'B', 'C']);
  assert.equal(chooser(s), null);
  mark(s, '0-0', 1, 1, 100);
  mark(s, '0-1', 0, -1, 200);
  assert.deepEqual([solvers(s, '0-0'), solvers(s, '0-1'), chooser(s)], [[1], [], 1], 'a wrong answer changes nothing');
  mark(s, '0-1h', 2, 1, 100);
  authorBonus(s, '0-1', 0, 100, true);
  assert.deepEqual([solvers(s, '0-1'), chooser(s)], [[2], 2], 'also after the hint; the half points for the question do not count');
  award(s, 'manual', 0, 100, 1);
  mark(s, 'final', 0, 1, 100);
  assert.equal(chooser(s), 2);
});

test('written categories: the text of a question comes apart into the lines of its document, and nothing of it gets lost', async () => {
  // the module only looks for its page's elements when it draws
  Object.assign(globalThis, {
    document: { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] },
    addEventListener() {},
    ResizeObserver: class {}
  });
  const { docParts, docLook } = await import('../jeopardy-view.mjs');
  assert.deepEqual(['Aus dem Gruppenchat', 'Bemerkungen im Zeugnis', 'Stellenanzeigen', 'Der Postillon', 'Etwas Neues'].map(docLook), ['chat', 'form', 'ad', 'news', 'note']);
  assert.deepEqual(docParts('Zwei lesen vor:\nER (leise): Hallo: du.\nSIE: Ja.', 'script'), { lead: 'Zwei lesen vor:', stars: '',
    lines: [{ who: 'ER', how: 'leise', text: 'Hallo: du.' }, { who: 'SIE', how: '', text: 'Ja.' }] });
  assert.deepEqual(docParts('★☆☆☆☆ „Naja.“', 'review'), { lead: '', stars: '★☆☆☆☆', lines: [{ text: '„Naja.“' }] });
  assert.deepEqual(docParts('„Hilfe: was tun?“\nHilfreichste Antwort: „Nichts.“', 'forum').lines, [{ text: '„Hilfe: was tun?“' }, { who: 'Hilfreichste Antwort', how: '', text: '„Nichts.“' }]);
  assert.deepEqual(docParts('Betreff: Ausflug', 'letter').lines, [{ text: 'Betreff: Ausflug' }], 'only chats, scripts and forums have speakers');
});

test('explanations for the answer: also in boards of one\'s own and in the final, empty rows left out, quotation marks only once', () => {
  assert.deepEqual(whyOf({ why: [['„mit Hut“', ' Der Hut. '], ['', ''], ['', 'Ohne Stelle.'], ['sagt „ja“', ''], 'x'] }),
    { why: [['mit Hut', 'Der Hut.'], ['', 'Ohne Stelle.'], ['sagt „ja“', '']] });
  assert.deepEqual([whyOf({ why: [['', ' ']] }), whyOf({ why: 'x' }), whyOf(null)], [{}, {}, {}]);
  const g = normalizeGame({ categories: [{ name: 'A', clues: [{ q: 'Q', a: 'A', why: [['Q', 'weil']] }, { q: 'P', a: 'B', why: [] }] }], final: { q: 'F', why: [['F', 'darum']] } });
  assert.deepEqual([g.categories[0].clues.map(k => k.why), g.final.why], [[[['Q', 'weil']], undefined], [['F', 'darum']]]);
});
