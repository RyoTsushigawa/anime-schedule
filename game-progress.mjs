// Only the seven daily slots. No device settings, credentials or arbitrary storage keys.
export function dailyKeys(day) {
  const keys = { cover: 'animeCoverQuizV2', quiz: 'animeQuizV1', synopsis: 'synopsisPuzzleV1', duel: 'scoreDuel:' + day };
  for (const level of ['normal', 'hard', 'extreme'])
    keys[level] = ['titleGame', 'v2', level, 'daily', level, 'daily', day].join(':');
  return keys;
}

const list = (value, max, check) => Array.isArray(value) && value.length <= max && value.every(check);
const text = s => typeof s === 'string' && s.length <= 2048;
const number = Number.isSafeInteger;
const image = s => text(s) && /^https:\/\/(?:[a-z0-9-]+\.)*anilist\.co\//i.test(s);
const show = item => number(item?.id) && text(item.name) && image(item.image);
const question = q => text(q?.prompt) && text(q.answer) && list(q.options, 12, text) &&
  (!q.also || list(q.also, 20, text)) && (!q.cover || image(q.cover));

export function validProgress(slot, day, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (slot === 'duel')
    return list(value.pairs, 10, p => list(p, 2, x => show(x) && number(x.score)) && p.length === 2) &&
      value.pairs.length >= 5 && list(value.picks, value.pairs.length, number);
  if (['normal', 'hard', 'extreme'].includes(slot))
    return value.id === slot + ':daily:' + day && typeof value.word === 'string' && /^[A-Z]{1,60}$/.test(value.word) &&
      list(value.guesses, 6, g => typeof g === 'string' && /^[A-Z]+$/.test(g) && g.length === value.word.length) &&
      (value.title === undefined || text(value.title));
  if (value.day !== day) return false;
  if (slot === 'synopsis')
    return list(value.tries, 2, number) && (!value.puzzle ||
      (number(value.puzzle.target) && list(value.puzzle.options, 8, number)));
  if (value.total !== 5 || !number(value.score)) return false;
  if (slot === 'cover')
    return list(value.answers, 5, number) && list(value.helps, 5, n => n === null || [0,1,2].includes(n)) &&
      (!value.rounds || (list(value.rounds, 5, r => show(r?.target) && list(r.options, 4, show)) && value.rounds.length === 5));
  return slot === 'quiz' && list(value.answers, 5, text) &&
    (!value.questions || (list(value.questions, 5, question) && value.questions.length === 5));
}

export function complete(slot, v) {
  if (slot === 'duel') return v.picks.length === v.pairs.length;
  if (slot === 'cover' || slot === 'quiz') return v.answers.length === v.total;
  return !!v.done;
}

// The existing ordered storage handles one request at a time. Never replace a
// newer run with a stale browser's snapshot, even after an offline retry.
export async function dailyProgress(store, person, day, body) {
  const key = 'daily-progress:v1:' + encodeURIComponent(person);
  const old = JSON.parse(await store.get(key) || 'null');
  const games = old?.day === day ? old.games : {};
  if (body.day !== day) return { status: 409, error: 'Neuer Spieltag. Bitte neu laden.' };
  if (body.slot === undefined) return { person, day, games };
  const { slot, value, revision } = body;
  if (!Object.hasOwn(dailyKeys(day), slot) || !validProgress(slot, day, value) || !number(revision))
    return { status: 400, error: 'Ungültiger Spielstand.' };
  const current = games[slot];
  if (current && JSON.stringify(current.value) === JSON.stringify(value))
    return { person, day, revision: current.revision };
  if ((current?.revision || 0) !== revision || (current && complete(slot, current.value)))
    return { status: 409, error: 'Anderer Spielstand im Konto. Bitte neu laden.' };
  games[slot] = { revision: revision + 1, value };
  await store.put(key, JSON.stringify({ day, games }), { expirationTtl: 2 * 86400 });
  return { person, day, revision: revision + 1 };
}
