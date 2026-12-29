// Extra lines under the daily Discord post (tools/discord-daily.mjs). Pure functions, tested on their own.
// Only on the day of the Trailer watch (trailer-watch.json, set on the Season Preview): its time, or "Uhrzeit tba"
export function trailerWatchLine(tw, now = Date.now(), site = '') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tw?.day || '') || !tw.season || !/^(\d{2}:\d{2})?$/.test(tw.time || '')) return '';
  if (new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(now)) !== tw.day) return '';
  return `🎬 **Trailer watch ${tw.season}** heute${tw.time ? ' um ' + tw.time : ', Uhrzeit tba'} · Auswahl: Ja, Nein oder Vielleicht${site ? `\n<${site}season-preview.html>` : ''}`;
}

// Anlegion (Sparkasse anime on YouTube, from Jan 2027): a line in the first post after a new episode, i.e. one
// uploaded between yesterday 09:00 and today 09:00 (Berlin). `feed` is the channel's YouTube RSS (Atom) text.
export const ANLEGION_FEED = 'https://www.youtube.com/feeds/videos.xml?channel_id=UC69OqmGIFxOA_TLlz4iehPQ';
const NOT_EPISODE = /trailer|teaser|titelsong|opening|making[- ]of|behind|interview|shorts?\b/i;
export function anlegionLines(feed, now = Date.now()) {
  // today's 09:00 in Berlin: 08:00 UTC in winter, 07:00 in summer
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(now));
  const offset = /GMT\+(\d+)/.exec(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Berlin', timeZoneName: 'short' }).format(new Date(now)))?.[1] || 0;
  const end = Date.parse(`${day}T09:00:00Z`) - offset * 3600000, start = end - 86400000;
  const out = [];
  for (const [, entry] of String(feed || '').matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = /<yt:videoId>([\w-]{6,})<\/yt:videoId>/.exec(entry)?.[1];
    const title = (/<title>([^<]*)<\/title>/.exec(entry)?.[1] || '').replace(/&amp;/g, '&');
    const at = Date.parse(/<published>([^<]+)<\/published>/.exec(entry)?.[1]);
    if (!id || !/anlegion/i.test(title) || NOT_EPISODE.test(title) || !(at >= start && at < end)) continue;
    const ep = /(?:folge|episode|ep\.?|teil)\s*(\d+)/i.exec(title)?.[1];
    out.unshift(`🆕 **Der Schatten über Anlegion** · ${ep ? `Folge ${ep} ist` : 'Eine neue Folge ist'} neu auf YouTube\n<https://www.youtube.com/watch?v=${id}>`);
  }
  return out.join('\n');
}
