// @ts-check
// Jeopardy: the game model, the host's scoreboard and its undo. No DOM here (tests run it in Node).
//
// game = { id, title, updated, categories: [{ name, clues: [clue] }], final: { category, q, a, qImg, aImg } | null }
// clue = { value, q, a, qImg, aImg, dd, crop }   (qImg/aImg: data: or AniList URLs or '', dd: Daily Double, crop: 1 to 5 shows
// only a blurred part of qImg, 5 the hardest)
// parts (only when set): the names to recognise, each worth its share of the points and only once
// hint, hintImg (only when set): shown when nobody knows it, everyone may try again, for half the points
// big (only when set): without the category's background, the picture as large as it gets
// funny (only when set): "Lustigste Antwort gewinnt", everyone writes one and all vote
// fake, fakeImg (only when set): a fake-out shown first, on the background like the other clues, before the real question
// Every category has the same number of clues (a full board); the editor keeps it that way.

export const DEFAULT_VALUES = [100, 200, 300, 400, 500];

export const emptyClue = value => ({ value, q: '', a: '', qImg: '', aImg: '', dd: false });

export function newGame(title = 'Neues Jeopardy', columns = 5, values = DEFAULT_VALUES) {
  return normalizeGame({
    id: newId(),
    title,
    updated: Date.now(),
    categories: Array.from({ length: columns }, (_, i) => ({
      name: `Kategorie ${i + 1}`,
      clues: values.map(emptyClue)
    })),
    final: null
  });
}

export const newId = () => `j${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// "Vollständiges Bild – halbe Punkte": a step in between, not the answer
export const isHint = text => /\bhalbe[rsn]?\s+(der\s+)?punkt|\bhalf\s+(the\s+)?points\b/i.test(text);

const str = v => (typeof v === 'string' ? v : v == null ? '' : String(v));
// for the answer: [words of the question (or none), why they fit], empty ones left out; quotation marks come with the view
export function whyOf(item) {
  const why = (Array.isArray(item?.why) ? item.why : [])
    .filter(Array.isArray)
    .map(([words, text]) => [
      str(words)
        .trim()
        .replace(/^[„“"»](.*)[“”"«]$/s, '$1'),
      str(text).trim()
    ])
    .filter(([words, text]) => words || text);
  return why.length ? { why } : {};
}
// pictures are part of the board; only the covers of the year's board come from AniList
const img = v =>
  typeof v === 'string' && /^(data:image\/[\w.+-]+;base64,|https:\/\/[a-z0-9]+\.anilist\.co\/)/.test(v) ? v : '';
const num = (v, fallback) => (Number.isFinite(Number(v)) && String(v).trim() !== '' ? Math.round(Number(v)) : fallback);

// Anything read back (storage, an imported file) goes through here: missing fields filled, rows evened out.
export function normalizeGame(raw) {
  const g = raw && typeof raw === 'object' ? raw : {};
  const cats = (Array.isArray(g.categories) ? g.categories : []).filter(c => c && typeof c === 'object').slice(0, 12);
  const rows = Math.min(10, Math.max(1, ...cats.map(c => (Array.isArray(c.clues) ? c.clues.length : 0))));
  const categories = cats.map((c, ci) => ({
    name: str(c.name),
    ...(c.how && { how: str(c.how) }), // one sentence: how this category is played
    ...(img(c.bg) && { bg: img(c.bg) }), // the picture behind every clue of this category
    clues: Array.from({ length: rows }, (_, r) => {
      const k = Array.isArray(c.clues) && c.clues[r] && typeof c.clues[r] === 'object' ? c.clues[r] : {};
      return {
        value: num(k.value, (r + 1) * 100),
        q: str(k.q),
        a: str(k.a),
        qImg: img(k.qImg),
        aImg: img(k.aImg),
        dd: !!k.dd,
        ...((k.hint || img(k.hintImg)) && { hint: str(k.hint), hintImg: img(k.hintImg) }),
        ...((k.fake || img(k.fakeImg)) && { fake: str(k.fake), fakeImg: img(k.fakeImg) }),
        ...(k.big && { big: true }),
        ...(k.funny && { funny: true }),
        ...(k.steps && { steps: true }),
        ...(k.ask && { ask: str(k.ask) }),
        ...whyOf(k),
        ...(k.guess && numberOf(k.a) != null && { guess: true }),
        ...(partNames(k.parts).length > 1 && { parts: partNames(k.parts) }),
        ...(k.crop && { crop: Math.min(5, Math.max(1, num(k.crop, 1))) })
      };
    })
  }));
  const f = g.final && typeof g.final === 'object' ? g.final : null;
  return {
    id: typeof g.id === 'string' && g.id ? g.id : newId(),
    title: str(g.title).trim() || 'Jeopardy',
    updated: num(g.updated, Date.now()),
    categories,
    final:
      f && (f.q || f.a || f.category || f.qImg)
        ? { category: str(f.category), q: str(f.q), a: str(f.a), qImg: img(f.qImg), aImg: img(f.aImg), ...whyOf(f) }
        : null
  };
}

export const rowCount = game => game.categories[0]?.clues.length || 0;
export const clueKey = (c, r) => `${c}-${r}`;

// Board edits, all returning the same game object (changed in place) for the editor.
export function addCategory(game) {
  const values = game.categories[0]?.clues.map(k => k.value) || DEFAULT_VALUES;
  game.categories.push({ name: `Kategorie ${game.categories.length + 1}`, clues: values.map(emptyClue) });
  return game;
}
export function removeCategory(game, c) {
  if (game.categories.length > 1) game.categories.splice(c, 1);
  return game;
}
export function moveCategory(game, c, by) {
  const to = c + by;
  if (to < 0 || to >= game.categories.length) return game;
  const [cat] = game.categories.splice(c, 1);
  game.categories.splice(to, 0, cat);
  return game;
}
export function addRow(game) {
  const rows = rowCount(game),
    last = game.categories[0]?.clues[rows - 1]?.value ?? 0;
  const step = rows >= 2 ? last - game.categories[0].clues[rows - 2].value : 100;
  for (const cat of game.categories) cat.clues.push(emptyClue(last + (step || 100)));
  return game;
}
export function removeRow(game, r) {
  if (rowCount(game) > 1) for (const cat of game.categories) cat.clues.splice(r, 1);
  return game;
}
export function setRowValue(game, r, value) {
  for (const cat of game.categories) cat.clues[r].value = value;
  return game;
}

// How much of the board is filled in, for the game list and the "noch leer" hint.
export function fillState(game) {
  let total = 0,
    filled = 0;
  for (const cat of game.categories)
    for (const k of cat.clues) {
      total++;
      if ((k.q || k.qImg) && (k.a || k.aImg)) filled++;
    }
  return { total, filled };
}

// "Fragen von euch": the group's own questions as extra categories for one game (kept with the game state, never in the
// board, so the host doesn't come across them in the editor). Equally many from
// everyone, all worth the same (Ryo, 23 Dec); which ones is drawn. The rest stays with the helper.
const ASKED_VALUE = 300;
export function groupCategories(questions, values, maxCols, random = Math.random) {
  const people = [...new Set(questions.map(x => x.by))],
    mine = by =>
      shuffle(
        questions.filter(x => x.by === by),
        random
      ),
    room = maxCols * values.length;
  const each = Math.min(Math.floor(room / people.length) || 1, ...people.map(by => mine(by).length));
  const list = shuffle(
    people.flatMap(by => mine(by).slice(0, each)),
    random
  ).slice(0, room);
  const cats = [];
  for (let i = 0; i < list.length; i += values.length)
    cats.push({
      name: 'Fragen von euch' + (i ? ` ${cats.length + 1}` : ''),
      how: 'Eure eigenen Fragen. Wer eine gestellt hat, setzt bei ihr aus.',
      clues: values.map((_, r) => {
        const { id, by, q, a, guess, funny } = list[i + r] || {};
        return {
          ...emptyClue(ASKED_VALUE),
          ...(q && { id, by, q, a, ...(guess && { guess }), ...(funny && { funny }) })
        };
      })
    });
  return cats;
}
function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---- Playing: the host's view. state = { gameId, players: [{ name, score }], used: { key: true }, log: [entry], final: {...} }
// entry = { key, player, delta }: one change to one score, so undo is exact.

// b: also the author of a question, which only "Fragen von euch" have
export const sameName = (a, b = '') => a.trim().toLowerCase() === b.trim().toLowerCase();
// Teams: a player with members. The points are the team's, everyone keeps their own buzzer. Playing alone: the player
// is the one person.
export const peopleOf = p => p.members || [p.name];
export const isOf = (p, name) => peopleOf(p).some(n => sameName(n, name));
export const everyone = state => state.players.flatMap((p, i) => peopleOf(p).map(name => ({ name, i })));
export const withMembers = p => (p.members ? `${p.name} (${p.members.join(', ')})` : p.name);
// names: of the players, or teams as { name, members }
export function newPlay(game, names) {
  return {
    gameId: game.id,
    players: names.map(p => ({ ...(typeof p === 'string' ? { name: p } : p), score: 0 })),
    used: {},
    log: [],
    negative: true,
    final: null
  };
}

// Round 2: another board, everything worth double, the scores go on. The final comes after it: the second board's own,
// otherwise the first one's.
export const secondRound = (first, second) => ({
  ...first,
  categories: second.categories.map(cat => ({ ...cat, clues: cat.clues.map(k => ({ ...k, value: k.value * 2 })) })),
  final: second.final || first.final
});
// the fields of round 2 have the same keys as those of round 1; undo still reaches back into round 1
export function startSecond(state) {
  Object.assign(state, { round: 2, used: {}, guesses: {}, hints: {}, extra: null });
  if (state.sabotage?.key) state.sabotage = null; // used up in round 1
  for (const e of state.log) e.key = '1:' + e.key;
  return state;
}

// Daily Doubles by chance: never the cheapest row, an empty field, an estimate or names to tick (one person alone
// answers a Daily Double), and one per category as long as there are enough
export function randomDoubles(game, count, random = Math.random) {
  const picked = [];
  let open = game.categories
    .flatMap((cat, c) => cat.clues.map((k, r) => ({ k, c, r })))
    .filter(({ k, r }) => r > 0 && (k.q || k.qImg) && (k.a || k.aImg) && !k.parts && !k.guess && !k.funny);
  while (picked.length < count && open.length) {
    const fresh = open.filter(x => !picked.some(p => p.c === x.c)),
      from = fresh.length ? fresh : open,
      hit = from[Math.floor(random() * from.length)];
    picked.push(hit);
    open = open.filter(x => x !== hit);
  }
  return picked.map(({ c, r }) => clueKey(c, r));
}
export const withDoubles = (game, keys) => ({
  ...game,
  categories: game.categories.map((cat, c) => ({
    ...cat,
    clues: cat.clues.map((k, r) => ({ ...k, dd: keys.includes(clueKey(c, r)) }))
  }))
});

// result: 1 right, -1 wrong (a wrong answer can cost 0 points and is still recorded), 0 a manual change
export function award(state, key, player, delta, result = Math.sign(delta)) {
  if (!state.players[player] || !Number.isFinite(delta) || (!delta && !result)) return state;
  state.players[player].score += delta;
  state.log.push({ key, player, delta, result });
  return state;
}

// A list of names; a bare number (boards from 23.12.2026) becomes that many without a name
export const partNames = parts =>
  (Array.isArray(parts)
    ? parts
    : Array.from({ length: +parts > 1 ? Math.min(20, +parts) : 0 }, (_, i) => `Charakter ${i + 1}`)
  )
    .map(p => String(p ?? '').trim())
    .filter(Boolean)
    .slice(0, 20);
// Ticks a name for somebody, or takes the tick back when it has one: a name never counts twice
const partAt = (state, key, part) =>
  state.log.findIndex(e => (e.key === key || e.key === key + 'h') && e.part === part && e.result > 0);
export const partOwner = (state, key, part) => state.log[partAt(state, key, part)]?.player ?? null;
export function markPart(state, key, part, player, amount, hinted = false) {
  const i = partAt(state, key, part);
  if (i >= 0) {
    const [e] = state.log.splice(i, 1);
    if (state.players[e.player]) state.players[e.player].score -= e.delta;
  } else if (state.players[player]) {
    award(state, key + (hinted ? 'h' : ''), player, amount, 1);
    state.log[state.log.length - 1].part = part;
  }
  return state;
}
// A clue with parts: how many are found so far, by one person or by everyone (before and after the hint)
export const partsFound = (state, key, player) =>
  state.log.filter(
    e => (e.key === key || e.key === key + 'h') && e.result > 0 && !e.bonus && (player == null || e.player === player)
  ).length;

// Who had a field right (places in the list of players), before or after its hint
export const solvers = (state, key) => [
  ...new Set(
    state.log.filter(e => (e.key === key || e.key === key + 'h') && e.result > 0 && !e.bonus).map(e => e.player)
  )
];
// Whose turn it is to pick a field: the last one who was right; null before that
export const chooser = state =>
  state.log.findLast(e => e.result > 0 && !e.bonus && !/^(1:)?(manual|final)$/.test(e.key))?.player ?? null;

// Right / wrong for one person on one clue, as a toggle: the same again takes it back, the other one switches.
export function mark(state, key, player, sign, amount, negative = true) {
  const before = resultFor(state, key, player);
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i];
    if (e.key === key && e.player === player && !e.bonus) {
      state.players[player].score -= e.delta;
      state.log.splice(i, 1);
    }
  }
  if (sign !== before) award(state, key, player, sign > 0 ? amount : negative ? -amount : 0, sign);
  return state;
}

export function undo(state) {
  const i = state.log.findLastIndex(e => !e.bonus);
  if (i < 0) return null;
  const [last] = state.log.splice(i, 1);
  if (state.players[last.player]) state.players[last.player].score -= last.delta;
  const bonus = state.log.find(e => e.bonus && e.key === last.key);
  if (bonus) authorBonus(state, last.key, bonus.player, bonus.delta);
  return last;
}

// "Fragen von euch": whoever sent the question can't answer it, but gets this once somebody has it right, so a question
// is worth sending when the others can solve it. Call after every change to the clue; it also takes the bonus back.
export function authorBonus(
  state,
  key,
  author,
  amount,
  solved = state.log.some(e => e.key === key && !e.bonus && e.result > 0)
) {
  const i = state.log.findIndex(e => e.key === key && e.bonus);
  if (!state.players[author] || solved === i >= 0) return state;
  if (solved) state.log.push({ key, player: author, delta: amount, result: 0, bonus: true });
  else state.log.splice(i, 1);
  state.players[author].score += solved ? amount : -amount;
  return state;
}

// Estimation questions. "1.200", "1200" and "3,5" are numbers, anything else is null.
export function numberOf(text) {
  const t = String(text ?? '').trim();
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
  return /^-?\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : null;
}
// "Lustigste Antwort gewinnt": the votes per answer → { tied: every index with the most (one: the winner), half(i):
// whether the author of the question gets the half points: that answer has at least half of all votes }
export function judgeVotes(votes) {
  const top = Math.max(...votes),
    total = votes.reduce((sum, n) => sum + n, 0);
  return { tied: votes.flatMap((n, i) => (n === top ? [i] : [])), half: i => votes[i] > 0 && votes[i] * 2 >= total };
}
// guesses: [{ i, text }]. → { list: closest first, with off; winners: the i of everyone closest; close: whether the
// author's half points are suggested: someone within 15 %, for years (whole numbers from 1900 to 2100) within 2 years }
export function judgeGuesses(answer, guesses) {
  const right = numberOf(answer),
    year = Number.isInteger(right) && right >= 1900 && right <= 2100;
  const list = guesses
    .filter(g => numberOf(g.text) != null)
    .map(g => ({ ...g, off: Math.abs(numberOf(g.text) - right) }))
    .sort((a, b) => a.off - b.off);
  const best = list[0]?.off;
  return {
    list,
    year,
    winners: list.filter(g => g.off === best).map(g => g.i),
    close: list.length > 0 && best <= (year ? 2 : Math.abs(right) * 0.15) + 1e-9
  };
}

// What a player already got for this clue (so ✓ and ✗ can't be pressed twice for the same person)
export function resultFor(state, key, player) {
  const mine = state.log.filter(e => e.key === key && e.player === player && !e.bonus);
  return mine.length ? (mine[mine.length - 1].result ?? Math.sign(mine[mine.length - 1].delta)) : 0;
}

// Daily Double / Final Jeopardy: you may bet everything you have, and at least as much as the board's top value
// (classic rule), never less than 0.
export function maxWager(score, game, isFinal = false) {
  const top = Math.max(0, ...game.categories.flatMap(c => c.clues.map(k => k.value)));
  return isFinal ? Math.max(0, score) : Math.max(score, top);
}
export const clampWager = (bet, max) => Math.min(max, Math.max(0, Math.round(Number(bet) || 0)));

export const remaining = (game, state) =>
  game.categories.reduce((n, cat, c) => n + cat.clues.filter((_, r) => !state.used[clueKey(c, r)]).length, 0);

export function standings(state) {
  return state.players.map((p, i) => ({ ...p, index: i })).sort((a, b) => b.score - a.score);
}
// Buzzer-Sabotage: whoever is last may once a game lock someone else out of one question. Nobody while all are level,
// and not when only one other person is there: the question would be nobody's. A team locks out one person of another.
export function saboteurs(state) {
  const scores = state.players.map(p => p.score),
    last = Math.min(...scores);
  if (last === Math.max(...scores)) return [];
  const all = everyone(state).length;
  return state.players
    .filter(p => p.score === last && all - peopleOf(p).length > 1 && !state.sabotaged?.includes(p.name))
    .map(p => p.name);
}
// The credits: small titles from what happened, [{ title, who, text }]. Three or more level: nobody stands out.
// state.buzzes { round: [{ name, ms }] } (the first two), estimates { key: { name, text, answer, off } }, votes { name: n }
export function credits(state) {
  const out = [],
    points = n => n.toLocaleString('de-DE'),
    most = (title, list, text) => {
      const best = Math.max(...list.map(x => x.n)),
        first = list.filter(x => x.n === best);
      if (best > 0 && first.length < 3)
        out.push({ title, who: first.map(x => x.name).join(' und '), text: text(first[0], first.length > 1) });
    },
    count = (has, list = state.players) => list.map((p, i) => ({ name: p.name, n: has(p, i) })),
    people = everyone(state); // who pressed or was funny is a person, also in a team
  const buzzes = Object.values(state.buzzes || {}),
    presses = buzzes.map(([first]) => ({ ...first, n: 1 / (first.ms + 1) }));
  if (presses.length)
    most(
      'Schnellster Finger',
      presses.sort((a, b) => a.ms - b.ms).slice(0, 1),
      x => `nach ${points(x.ms / 1000)} s gedrückt`
    );
  most(
    'Ewig Platz zwei',
    count(p => buzzes.filter(([, second]) => second?.name === p.name).length, people),
    x => `${x.n}-mal knapp zu spät gedrückt`
  );
  const marks = state.log.filter(e => !e.bonus && !/^(1:)?manual$/.test(e.key));
  const marked = sign => count((_, i) => marks.filter(e => e.player === i && Math.sign(e.result) === sign).length);
  most('Wandelndes Lexikon', marked(1), x => `${x.n}-mal richtig`);
  most('Mut zur Lücke', marked(-1), x => `${x.n}-mal daneben`);
  const runs = state.players.map(({ name }, i) => {
    let now = 0,
      peak = 0,
      low = 0,
      drop = { n: 0 };
    for (const e of state.log)
      if (e.player === i) {
        now += e.delta;
        peak = Math.max(peak, now);
        low = Math.min(low, now);
        if (peak - now > drop.n) drop = { n: peak - now, from: peak, to: now };
      }
    return { name, drop: { name, ...drop }, climb: { name, n: low < 0 ? now - low : 0, from: low, to: now } };
  });
  const span = (x, several) => (several ? `${points(x.n)} Punkte` : `von ${points(x.from)} auf ${points(x.to)}`);
  most(
    'Größter Absturz',
    runs.map(r => r.drop),
    span
  );
  most(
    'Comeback des Abends',
    runs.map(r => r.climb),
    span
  );
  const estimates = Object.values(state.estimates || {});
  if (estimates.length)
    most(
      'Am meisten daneben geschätzt',
      estimates.map(e => ({ ...e, n: e.off })),
      (x, several) => (several ? '' : `${x.text} statt ${x.answer}`)
    );
  most(
    'Lustigste Antworten',
    count(p => state.votes?.[p.name] || 0, people),
    x => `${x.n} ${x.n === 1 ? 'Stimme' : 'Stimmen'}`
  );
  return out;
}
// what the winner's certificate says (certificate.mjs); null while nobody has points
export function victory(game, state) {
  const list = standings(state),
    best = list[0]?.score;
  if (!(best > 0)) return null;
  const first = list.filter(p => p.score === best).map(withMembers);
  return {
    season: `Jeopardy: ${game.title}`,
    title: first.length > 1 ? 'Geteilter Jeopardy-Sieg' : 'Jeopardy-Champion',
    person: first.join(' und '),
    reason: `Mit ${best.toLocaleString('de-DE')} Punkten auf Platz 1${list.length > 1 ? ` von ${list.length}` : ''}`
  };
}
