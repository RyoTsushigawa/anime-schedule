// LiveChart sometimes lists only a later release (YouTube weeks behind Japan) with its own episode
// numbers, while AniList keeps the Japanese ones: LiveChart's next episode 8 on Thursday and AniList's
// next episode 12 on Friday mean the service is 4 episodes behind, 17 hours before the Japanese time.
// Each counts down to its own next episode, so between the two releases one is a week ahead: line them
// up on the same week first. Up to 12 weeks behind; the times at least an hour apart (the same time is a
// numbering difference, e.g. a second cour counted from 1) and less than three days.
const WEEK = 7 * 86400;
export function derivedLag(liveChartNext, aniListNext) {
  if (!liveChartNext || !aniListNext) return null;
  const weeks = Math.round((liveChartNext.at - aniListNext.airingAt) / WEEK);
  const lag = aniListNext.episode + weeks - liveChartNext.episode, offset = liveChartNext.at - aniListNext.airingAt - weeks * WEEK;
  return lag >= 1 && lag <= 12 && Math.abs(offset) >= 3600 && Math.abs(offset) < 3 * 86400 ? { lag, offset } : null;
}
