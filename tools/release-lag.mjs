// LiveChart sometimes lists only a later release (YouTube weeks behind Japan) with its own episode
// numbers, while AniList keeps the Japanese ones: LiveChart's next episode 8 on Thursday and AniList's
// next episode 12 on Friday mean the service is 4 episodes behind, 17 hours before the Japanese time.
// Each counts down to its own next episode, so between the two releases one is a week ahead: line them
// up on the same week first. Up to 12 weeks behind; the times at least an hour apart (the same time is a
// numbering difference, e.g. a second cour counted from 1) and less than three days.
const WEEK = 7 * 86400;
// Do not infer the original/subtitled schedule from an explicitly dubbed
// countdown on the same streaming provider.
export function isDubOnly(schedule) {
  const title = String(schedule?.title || '');
  return /\b(?:dubbed|dub|synchronisiert|synchronfassung)\b/i.test(title) &&
    !/\b(?:subbed|subtitled|sub|untertitelt)\b/i.test(title);
}
export function derivedLag(liveChartNext, aniListNext) {
  if (!liveChartNext || !aniListNext) return null;
  const weeks = Math.round((liveChartNext.at - aniListNext.airingAt) / WEEK);
  const lag = aniListNext.episode + weeks - liveChartNext.episode, offset = liveChartNext.at - aniListNext.airingAt - weeks * WEEK;
  return lag >= 1 && lag <= 12 && Math.abs(offset) >= 3600 && Math.abs(offset) < 3 * 86400 ? { lag, offset } : null;
}

// Lulutto Lilly Part 2: the official multilingual YouTube playlist released
// overall episode 23 (Part 2 episode 11) on 18 Dec 2026, while Japan aired the
// Part 2 finale (12) on 20 Dec. LiveChart's remaining episode 12 is the local
// finale, not a reschedule of the Japanese finale. Preserve that distinction
// after AniList stops publishing a next-airing date and during later rebuilds.
// https://www.youtube.com/watch?v=V5ZH-aK-ucA
const LULUTTO_LILLY = {
  id: '209032', lag: 1, total: 12, finalJapanAt: 1797773400,
  offset: 0, service: 'YouTube',
};

// The international release schedule from Ankama: episode 8 on 17 Dec,
// new episodes each Thursday through the finale on 14 Jan. Keep the published
// dates even after the Japanese schedule has ended; a newer regional
// observation can correct its own date.
// https://www.awn.com/news/welsh-shedar-brings-japanese-animation-ankamas-krosmoz
const WELSH_SHEDAR = {id:'216895',lag:4,offset:-62700,service:'YouTube',episode8At:1797534000};
// German Crunchyroll subtitles are a simulcast, not the later dubbed release.
// https://www.anime2you.de/news/1056092/dragon-ball-super-beerus-simulcast/
// https://www.crunchyroll.com/news/seasonal-lineup/2026/12/15/winter-2027-anime-crunchyroll
const BEERUS = {id:'206814',offset:6300,service:'Crunchyroll'};

export function applyConfirmedReleaseLag(id, status, {local, japanNext, japaneseAirings = [], previousRelease, previousStatus, now = Date.now()} = {}) {
  if (!status) return null;
  if (String(id) === WELSH_SHEDAR.id) {
    const {lag,offset,service,episode8At} = WELSH_SHEDAR;
    const announced = Array.from({length:5}, (_,i)=>({episode:8+i+lag,at:episode8At+i*WEEK}));
    const prior = previousRelease?.lag === lag ? previousStatus?.airings || [] : [];
    const latest = local?.service?.toLowerCase() === 'youtube' && local.episode >= 8 && local.episode <= 12
      ? [{episode:local.episode+lag,at:local.at}] : [];
    status.airings = [...new Map([...announced,...prior,...latest].map(a=>[a.episode,a])).values()]
      .filter(a=>a.episode<=12+lag).sort((a,b)=>a.at-b.at);
    status.next = status.airings.find(a=>a.at*1000>=now) || null;
    return {lag,offset,service};
  }
  if (String(id) === BEERUS.id) {
    const {offset,service} = BEERUS;
    // Do not copy previously misnumbered dub observations. Use Japan's
    // canonical episode IDs plus the confirmed subtitled release offset.
    const known = [...japaneseAirings,...(japanNext?[japanNext]:[])].map(a=>({episode:a.episode,at:a.airingAt+offset}));
    const prior = previousRelease && !previousRelease.lag ? previousStatus?.airings || [] : [];
    status.airings = [...new Map([...prior,...known].filter(a=>Number.isSafeInteger(a.episode)&&Number.isFinite(a.at)).map(a=>[a.episode,a])).values()]
      .filter(a=>a.at*1000>now-42*86400000).sort((a,b)=>a.at-b.at);
    status.next = status.airings.find(a=>a.at*1000>=now) || null;
    return {offset,service};
  }
  const {id: confirmedId, lag, total, finalJapanAt, offset, service} = LULUTTO_LILLY;
  if (String(id) !== confirmedId || !status) return null;
  const normalized = airing => airing?.episode === total && airing.at > finalJapanAt + 3 * 86400
    ? {...airing, episode: total + lag}
    : airing;
  const next = normalized(status.next);
  const airings = [...(status.airings || []).map(normalized), ...(next ? [next] : []),
    {episode: total, at: finalJapanAt}];
  status.next = next ?? null;
  status.airings = [...new Map(airings.map(a => [a.episode, a])).values()].sort((a, b) => a.at - b.at);
  return {offset, service, lag};
}

// A final Japanese airing is useful even after AniList stops returning a next
// episode. Only use it with a separately identified regional service release;
// a bare episode-number mismatch during a cour is not evidence of a delay.
export function lagAfterFinal(local, final, total) {
  if (!local || !final || !Number.isSafeInteger(total) || final.episode !== total ||
      !Number.isSafeInteger(local.episode) || local.episode < 1 || local.episode > total ||
      local.at <= final.airingAt) return null;
  const weeks = Math.round((local.at - final.airingAt) / WEEK);
  const lag = total + weeks - local.episode;
  const offset = local.at - final.airingAt - weeks * WEEK;
  return lag >= 1 && lag <= 12 && weeks >= 0 && Math.abs(offset) < 3 * 86400
    ? {lag, offset} : null;
}

// An episode that is out keeps its date. After the finale LiveChart counts on, to dubs or to the last episode once
// more a week later, under the same episode numbers: no reschedule of the aired episode. (A date moved by hours is a
// correction; "within a day": our release can still be hours away when LiveChart already counts on from Japan's.)
export function keepAiredDates(status, previousStatus, japaneseAirings = [], now = Date.now()) {
  const DAY = 86400, today = now / 1000;
  const old = new Map((previousStatus?.airings || []).filter(a => a.at <= today + DAY &&
    (status.airingStatus?.status === 'FINISHED' || japaneseAirings.some(j => j.episode >= a.episode && j.airingAt <= today)))
    .map(a => [a.episode, a]));
  status.airings = (status.airings || []).map(a => a.at - old.get(a.episode)?.at > DAY ? old.get(a.episode) : a)
    .sort((a, b) => a.at - b.at);
}

// Once a regional delay is confirmed, preserve its numbering across empty
// responses and after Japan's finale. Convert only a new, truly local
// observation; previous observations are ALREADY in the plan's numbering.
export function reconcileRegionalLag({status, previousStatus, previousRelease, local, reported, japanNext, japanFinal, now = Date.now()}) {
  const valid = value => Number.isSafeInteger(value?.lag) && value.lag >= 1 && value.lag <= 12;
  const found = valid(reported) ? reported : valid(previousRelease) ? previousRelease
    : local && (derivedLag(local, japanNext) || (!japanNext && lagAfterFinal(local, japanFinal, status.airingStatus?.episodes)));
  if (!valid(found)) return null;
  const release = {offset: found.offset || 0, service: found.service || local?.service, lag: found.lag};
  if (!release.service) return null;
  const total = status.airingStatus?.episodes;
  const usable = local && String(local.service).toLowerCase() === String(release.service).toLowerCase() && Number.isSafeInteger(local.episode) && local.episode > 0 &&
    (!total || local.episode <= total) && Number.isFinite(local.at);
  const next = usable ? {episode: local.episode + release.lag, at: local.at} : null;
  const history = previousRelease?.lag === release.lag
    ? [...(previousStatus?.airings || []), ...(previousStatus?.next ? [previousStatus.next] : [])]
    : [];
  if (next) history.push(next);
  status.next = next;
  status.airings = [...new Map(history
    .filter(a => Number.isSafeInteger(a.episode) && a.at > now / 1000 - 42 * 86400)
    .map(a => [a.episode, a])).values()].sort((a, b) => a.at - b.at).slice(-200);
  if (next) for (const field of ['recaps', 'broadcastBreaks', 'long']) {
    for (const mark of status[field] || []) {
      if (mark.episode === local.episode && mark.at === local.at) mark.episode = next.episode;
    }
  }
  return release;
}
