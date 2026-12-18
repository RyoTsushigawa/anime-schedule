// Extra lines under the daily Discord post (tools/discord-daily.mjs). Pure functions, tested on their own.
// Only on the day of the Trailer watch (trailer-watch.json, set on the Season Preview): its time, or "Uhrzeit tba"
export function trailerWatchLine(tw, now = Date.now(), site = '') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tw?.day || '') || !tw.season || !/^(\d{2}:\d{2})?$/.test(tw.time || '')) return '';
  if (new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(now)) !== tw.day) return '';
  return `🎬 **Trailer watch ${tw.season}** heute${tw.time ? ' um ' + tw.time : ', Uhrzeit tba'} · Auswahl: Ja, Nein oder Vielleicht${site ? `\n<${site}season-preview.html>` : ''}`;
}
