// @ts-check
// Score-Duell: which of two anime has the higher AniList score. Pure and deterministic: the same pairs for everyone on a day.
import { hashSeed, shuffle } from './cover-core.mjs';
export { berlinDay } from './cover-core.mjs';
export const ROUNDS = 10;
// The shows: all of AniList, from 4 pages of 50 out of its 2,000 most popular anime (deeper ones nobody knows)
export const PAGES = 40;
export const dayPages = (day, count = 4) =>
  shuffle(
    Array.from({ length: PAGES }, (_, i) => i + 1),
    hashSeed(day + ':pages')
  ).slice(0, count);
const MIN_GAP = 3; // AniList scores are whole numbers out of 100: closer pairs feel like coin flips

// items: AniList media with id, title, coverImage, averageScore. Rounds get closer: big gaps first, small ones last.
export function buildPairs(items, day, count = ROUNDS) {
  const unique = new Map();
  for (const m of items) {
    const name = (m.title?.english || m.title?.romaji || '').trim(),
      image = m.coverImage?.extraLarge || m.coverImage?.large;
    if (
      Number.isInteger(m.id) &&
      Number.isInteger(m.averageScore) &&
      name &&
      /^https:\/\//.test(image || '') &&
      !unique.has(m.id)
    )
      unique.set(m.id, { id: m.id, name, image, score: m.averageScore });
  }
  const pool = shuffle(
    [...unique.values()].sort((a, b) => a.id - b.id),
    hashSeed(day + ':duel')
  );
  const pairs = [],
    used = new Set();
  for (const a of pool) {
    if (used.has(a.id)) continue;
    const b = pool.find(x => !used.has(x.id) && x.id !== a.id && Math.abs(x.score - a.score) >= MIN_GAP);
    if (!b) continue;
    used.add(a.id);
    used.add(b.id);
    pairs.push(hashSeed(day + ':side:' + pairs.length) % 2 ? [a, b] : [b, a]);
    if (pairs.length === count) break;
  }
  return pairs.sort((p, q) => Math.abs(q[1].score - q[0].score) - Math.abs(p[1].score - p[0].score));
}
// picks: per round the id chosen
export const isRight = (pair, id) =>
  (pair.find(x => x.id === id)?.score ?? -1) === Math.max(pair[0].score, pair[1].score);
// a word on how close it was: ahead by a hair, or far off
export function remark(pair, id) {
  const gap = Math.abs(pair[0].score - pair[1].score),
    right = isRight(pair, id);
  if (gap <= 4)
    return right
      ? `Richtig! Bei nur ${gap} % Unterschied, stark.`
      : `Knapp daneben, nur ${gap} % Unterschied. Tut weh.`;
  if (gap >= 20)
    return right ? 'Richtig! Das war aber auch eindeutig.' : `Daneben, und zwar um ${gap} %. Mutiger Geschmack.`;
  return right ? `Richtig! ${gap} % Unterschied.` : `Leider nicht, ${gap} % daneben.`;
}
export const shareText = (pairs, picks, day) =>
  `Score-Duell ${day.split('-').reverse().join('.')}: ${pairs.filter((p, i) => isRight(p, picks[i])).length}/${pairs.length}\n` +
  pairs.map((p, i) => (isRight(p, picks[i]) ? '🟩' : '🟥')).join('');
