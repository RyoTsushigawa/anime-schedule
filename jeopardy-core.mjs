// @ts-check
// Jeopardy: the game model, the host's scoreboard and its undo. No DOM here (tests run it in Node).
//
// game = { id, title, updated, categories: [{ name, clues: [clue] }], final: { category, q, a, qImg, aImg } | null }
// clue = { value, q, a, qImg, aImg, dd }   (qImg/aImg: data: URLs or '', dd: Daily Double)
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

const str = v => (typeof v === 'string' ? v : v == null ? '' : String(v));
const img = v => (typeof v === 'string' && /^data:image\/[\w.+-]+;base64,/.test(v) ? v : '');
const num = (v, fallback) => (Number.isFinite(Number(v)) && String(v).trim() !== '' ? Math.round(Number(v)) : fallback);

// Anything read back (storage, an imported file) goes through here: missing fields filled, rows evened out.
export function normalizeGame(raw) {
  const g = raw && typeof raw === 'object' ? raw : {};
  const cats = (Array.isArray(g.categories) ? g.categories : []).filter(c => c && typeof c === 'object').slice(0, 12);
  const rows = Math.min(10, Math.max(1, ...cats.map(c => (Array.isArray(c.clues) ? c.clues.length : 0))));
  const categories = cats.map((c, ci) => ({
    name: str(c.name),
    clues: Array.from({ length: rows }, (_, r) => {
      const k = Array.isArray(c.clues) && c.clues[r] && typeof c.clues[r] === 'object' ? c.clues[r] : {};
      return {
        value: num(k.value, (r + 1) * 100),
        q: str(k.q),
        a: str(k.a),
        qImg: img(k.qImg),
        aImg: img(k.aImg),
        dd: !!k.dd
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
        ? { category: str(f.category), q: str(f.q), a: str(f.a), qImg: img(f.qImg), aImg: img(f.aImg) }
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

// ---- Playing: the host's view. state = { gameId, players: [{ name, score }], used: { key: true }, log: [entry], final: {...} }
// entry = { key, player, delta }: one change to one score, so undo is exact.

export function newPlay(game, names) {
  return {
    gameId: game.id,
    players: names.map(name => ({ name, score: 0 })),
    used: {},
    log: [],
    negative: true,
    final: null
  };
}

// result: 1 right, -1 wrong (a wrong answer can cost 0 points and is still recorded), 0 a manual change
export function award(state, key, player, delta, result = Math.sign(delta)) {
  if (!state.players[player] || !Number.isFinite(delta) || (!delta && !result)) return state;
  state.players[player].score += delta;
  state.log.push({ key, player, delta, result });
  return state;
}

// Right / wrong for one person on one clue, as a toggle: the same again takes it back, the other one switches.
export function mark(state, key, player, sign, amount, negative = true) {
  const before = resultFor(state, key, player);
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i];
    if (e.key === key && e.player === player) {
      state.players[player].score -= e.delta;
      state.log.splice(i, 1);
    }
  }
  if (sign !== before) award(state, key, player, sign > 0 ? amount : negative ? -amount : 0, sign);
  return state;
}

export function undo(state) {
  const last = state.log.pop();
  if (last && state.players[last.player]) state.players[last.player].score -= last.delta;
  return last || null;
}

// What a player already got for this clue (so ✓ and ✗ can't be pressed twice for the same person)
export function resultFor(state, key, player) {
  const mine = state.log.filter(e => e.key === key && e.player === player);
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
// what the winner's certificate says (certificate.mjs); null while nobody has points
export function victory(game, state) {
  const list = standings(state),
    best = list[0]?.score;
  if (!(best > 0)) return null;
  const first = list.filter(p => p.score === best).map(p => p.name);
  return {
    season: `Jeopardy: ${game.title}`,
    title: first.length > 1 ? 'Geteilter Jeopardy-Sieg' : 'Jeopardy-Champion',
    person: first.join(' und '),
    reason: `Mit ${best.toLocaleString('de-DE')} Punkten auf Platz 1${list.length > 1 ? ` von ${list.length}` : ''}`
  };
}
