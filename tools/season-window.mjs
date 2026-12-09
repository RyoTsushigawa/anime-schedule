// Which seasons the LiveChart runs look at: the current one, and the next one only in the current season's
// last month (about four weeks before its end, when the group starts planning it). Never more than two.
// The previous season's list stays in seasons.json as it was (Awards, Wrapped and the Season Club still read it),
// but is no longer asked for again.
const NAMES = ['winter', 'spring', 'summer', 'fall'];
export function seasonWindow(now = new Date()) {
  const i = Math.floor(now.getUTCMonth() / 3), year = now.getUTCFullYear();
  const current = `${NAMES[i]}-${year}`;
  const prev = i === 0 ? `fall-${year - 1}` : `${NAMES[i - 1]}-${year}`;
  const next = i === 3 ? `winter-${year + 1}` : `${NAMES[i + 1]}-${year}`;
  const nextActive = now.getUTCMonth() % 3 === 2;
  return { current, prev, next, nextActive, active: nextActive ? [current, next] : [current], kept: [prev, current, next] };
}
