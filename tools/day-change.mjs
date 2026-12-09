// After the daily post: is a change to today's plan worth pinging the weekday role for? Only the big ones:
// the whole evening moved earlier or later, or two or more shows dropped. Smaller changes only edit the post.
// before/after: the post's shows ([{ name, at: "HH:MM" }], at = the start including delays); now: "HH:MM" in Germany.
// Times before 06:00 belong to the night after the evening.
const minutes = hm => { const [h, m] = hm.split(':').map(Number); return (h < 6 ? h + 24 : h) * 60 + m; };

export function bigChange(before, after, now) {
  if (!Array.isArray(before) || !Array.isArray(after)) return null;
  const upcoming = s => s.at && minutes(s.at) > minutes(now);
  const after_ = new Map(after.map(s => [s.name, s]));
  const dropped = before.filter(s => !after_.has(s.name) && upcoming(s)).map(s => s.name);
  if (dropped.length >= 2) return `Heute fallen aus: ${dropped.join(', ')}`;
  // only shows still ahead count: a show already watched can't move any more
  const kept = before.filter(s => after_.has(s.name) && s.at && after_.get(s.name).at && upcoming(s));
  const shifts = kept.map(s => minutes(after_.get(s.name).at) - minutes(s.at));
  if (!kept.length || shifts.some(d => d === 0) || !(shifts.every(d => d > 0) || shifts.every(d => d < 0))) return null;
  // every show still ahead moved the same way
  const first = after_.get(kept[0].name).at;
  const same = shifts.every(d => d === shifts[0]);
  const how = shifts[0] > 0 ? 'später' : 'früher';
  return same ? `Heute geht alles ${Math.abs(shifts[0])} Min. ${how} los: ab ${first}` : `Heute geht alles ${how} los: ab ${first}`;
}
