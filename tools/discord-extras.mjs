// Extra lines under the daily Discord post (tools/discord-daily.mjs): in the two weeks before a new season,
// who still has open votes in the Season Preview. Pure functions, tested on their own.
import { seasonStart } from '../boerse-core.mjs';

const RESERVED = new Set(['Anime Titel', 'Eng Anime Titel', 'Wo', 'Tag', 'Uhrzeit', 'Startdatum', 'Sort', 'Slot', 'Genre', 'Studio', 'Staffel', 'Episode', 'Folgen']);
// open Season Preview votes per voter column (empty or "Default"), from the season tab's rows (as the CSV export gives them)
export function openVotes(rows) {
  const h = rows.findIndex(r => r.some(c => String(c).trim() === 'Anime Titel'));
  if (h < 0) return [];
  const cols = rows[h].map(c => String(c).trim()), title = cols.indexOf('Anime Titel'), first = cols.indexOf('Uhrzeit') + 1;
  if (first <= 0) return [];
  const voters = cols.map((name, i) => ({ name, i })).filter(x => x.i >= first && x.name && !RESERVED.has(x.name));
  const end = rows.findIndex((r, i) => i > h && !String(r[title] || '').trim());
  const shows = rows.slice(h + 1, end < 0 ? undefined : end);
  return voters.map(({ name, i }) => ({ name, open: shows.filter(r => { const v = String(r[i] || '').trim().replace(/,$/, ''); return !v || v === 'Default'; }).length }))
    .filter(v => v.open > 0);
}
// "🗳️ Season Preview Winter 2027 startet in 9 Tagen · noch offen: Rei (12), Terra (3)" in the 14 days before the start
export function previewLine(season, rows, now = Date.now(), site = '') {
  const start = seasonStart(season);
  if (start === null) return '';
  const days = Math.ceil((start - now) / 86400000);
  if (days < 1 || days > 14) return '';
  const open = openVotes(rows);
  if (!open.length) return '';
  const when = days === 1 ? 'morgen' : `in ${days} Tagen`;
  return `🗳️ **Season Preview ${season}** startet ${when} · noch offen: ${open.map(v => `${v.name} (${v.open})`).join(', ')}${site ? `\n<${site}season-preview.html>` : ''}`;
}
// Only on the day of the Trailer watch (trailer-watch.json, set on the Season Preview): its time, or "Uhrzeit tba"
export function trailerWatchLine(tw, now = Date.now(), site = '') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tw?.day || '') || !tw.season || !/^(\d{2}:\d{2})?$/.test(tw.time || '')) return '';
  if (new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(now)) !== tw.day) return '';
  return `🎬 **Trailer watch ${tw.season}** heute${tw.time ? ' um ' + tw.time : ', Uhrzeit tba'} · Auswahl: Ja, Nein oder Vielleicht${site ? `\n<${site}season-preview.html>` : ''}`;
}
