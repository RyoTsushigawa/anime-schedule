// Gegner-Scout: the match reports of the groups in scout-groups.json from nuLiga (HVBerlin), once a day
// (GitHub run scout-data.yml). Reads the whole schedule ("Spielplan gesamt", Vorrunde and Rückrunde), downloads
// every report that is new or whose result changed, and writes scout-data.json for scout.html.
// Not every game has a report: postponed ("Termin offen"), cancelled or forfeited games are kept in the schedule
// with what nuLiga shows (e.g. "WH" = scored for the home team); a forfeited game whose report exists still
// counts for players and the course of the game, marked as annulled.
//   node tools/scout-fetch.mjs            update scout-data.json
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readReport } from '../scout-core.mjs';

const BASE = 'https://hvberlin-handball.liga.nu/cgi-bin/WebObjects/';
const OUT = 'scout-data.json';
const decode = s => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/\s+/g, ' ').trim();

// the rows of nuLiga's schedule table; a blank day / date means the same as the row above
function scheduleRow(today, dateText, meeting, [time = '', , nr = '', home = '', away = '', result = ''] = []) {
  const iso = /(\d\d)\.(\d\d)\.(\d{4})/.exec(dateText);
  const date = iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : '';
  // before the game this cell holds the referee's short name, not a result
  if (!/^(\d+:\d+|W[HG])$/.test(result)) result = '';
  const status = !date ? 'offen' : /^W[HG]$/.test(result) ? 'gewertet' : result && result !== '0:0' ? 'gespielt'
    : date >= today ? 'geplant' : 'ausgefallen';
  return {
    nr, date, time: /(\d\d:\d\d)/.exec(time)?.[1] || '', home, away, result, status, meeting,
    note: /\sv$/.test(time) ? 'verlegt' : /\sx$/.test(time) ? 'geändert' : '',
  };
}

// the rows of nuLiga's schedule table; a blank date means the same as the row above
export function readSchedule(html, today = new Date().toISOString().slice(0, 10)) {
  const table = /<table class="result-set"[^]*?<\/table>/.exec(html)?.[0] || '';
  const out = [];
  let date = '';
  for (const tr of table.match(/<tr[^]*?<\/tr>/g) || []) {
    if (/<th/.test(tr)) continue;
    const cells = [...tr.matchAll(/<td[^>]*>([^]*?)<\/td>/g)].map(m => decode(m[1]));
    const meeting = /dokument=meetingReportHB&(?:amp;)?meeting=(\d+)/.exec(tr)?.[1] || '';
    // "Termin offen" takes the day and date cells together
    if (/Termin offen/.test(cells[0])) { out.push(scheduleRow(today, '', meeting, cells.slice(1))); continue; }
    if (cells[1]) date = cells[1];
    out.push(scheduleRow(today, date, meeting, cells.slice(2)));
  }
  return out.filter(r => r.nr);
}

async function get(url, binary = false) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; schedule-scout)' } });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return binary ? new Uint8Array(await res.arrayBuffer()) : await res.text();
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
}

export async function update(config, old, { fetchText = get, fetchPdf = url => get(url, true), log = console.log, includeMatch = () => true } = {}) {
  const known = new Map((old.matches || []).map(m => [m.meeting || m.id, m]));
  const groups = [], matches = [];
  const failed = [];
  for (const g of config) {
    const q = `championship=${encodeURIComponent(g.championship).replace(/%20/g, '+')}&group=${g.group}`;
    const schedule = [];
    for (const part of ['vorrunde', 'rueckrunde']) {
      const html = await fetchText(`${BASE}nuLigaHBDE.woa/wa/groupPage?displayTyp=${part}&displayDetail=meetings&${q}`);
      for (const r of readSchedule(html)) if (!schedule.some(x => x.nr === r.nr)) schedule.push(r);
    }
    const name = g.name || '';
    groups.push({ name, championship: g.championship, group: g.group, schedule });
    for (const r of schedule.filter(r => r.meeting && includeMatch(r, g))) {
      const have = known.get(r.meeting);
      if (have && have.result === r.result) { matches.push(have); continue; }
      try {
        const m = await readReport(await fetchPdf(`${BASE}nuLigaDokumentHBDE.woa/wa/nuDokument?dokument=meetingReportHB&meeting=${r.meeting}`));
        matches.push({ ...m, meeting: r.meeting, result: r.result, official: r.status === 'gewertet' ? r.result : '' });
        log(`ok    ${r.nr} ${r.home} – ${r.away} ${r.result}`);
      } catch (e) {
        failed.push(`${r.nr}: ${e.message}`);
        if (have) matches.push(have);
      }
    }
  }
  return { data: { updated: new Date().toISOString(), groups, matches }, failed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = JSON.parse(readFileSync('scout-groups.json', 'utf8'));
  const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
  const { data, failed } = await update(config, old);
  const same = old.matches && JSON.stringify({ ...old, updated: '' }) === JSON.stringify({ ...data, updated: '' });
  if (!same) writeFileSync(OUT, JSON.stringify(data) + '\n');
  console.log(`${data.matches.length} Berichte, ${data.groups.reduce((s, g) => s + g.schedule.length, 0)} Spiele im Plan${same ? ', nichts Neues' : ''}`);
  for (const f of failed) console.log('FAIL  ' + f);
  if (failed.length && !data.matches.length) process.exit(1);
}
