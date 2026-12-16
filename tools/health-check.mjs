// The daily check (.github/workflows/health-check.yml): the same judging as Wartung › Zustand (health-core.js),
// without anyone opening the site. Reads only: GitHub's run list for the scheduled jobs, the data files in this
// checkout, the Cloudflare helpers' addresses. Writes the result to problems.txt (empty when all is fine) and the
// run's summary; the workflow sends it to the logs channel, never to the schedule channel or the daily post.
//   node tools/health-check.mjs             check and write problems.txt
//   GITHUB_TOKEN=… is used for the run list when set (it works without, with a lower limit)
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const HealthCore = createRequire(import.meta.url)('../health-core.js');
const ROOT = new URL('../', import.meta.url);
const REPO = process.env.GITHUB_REPOSITORY || 'RyoTsushigawa/anime-schedule';
const ORIGIN = 'https://ryotsushigawa.github.io';
const now = Date.now();
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'anime-schedule-health-check', ...(process.env.GITHUB_TOKEN && { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN }) };

async function runs(file) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${file}/runs?branch=main&per_page=8&exclude_pull_requests=true`, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('GitHub antwortet ' + res.status);
  return (await res.json()).workflow_runs || [];
}
// → [result, why]: "reach": any answer counts; "health": it must say ok
let pcRun = null; // the votes helper's /health carries the PC run's last report
async function helper(h) {
  try {
    const res = await fetch(h.url, { headers: { Origin: ORIGIN }, signal: AbortSignal.timeout(15000) });
    if (h.how !== 'health') return ['ok'];
    const body = await res.json().catch(() => ({}));
    if (h.id === 'helper:votes') pcRun = body.pcRun || null;
    return res.ok && body.ok ? ['ok'] : ['error', 'antwortet mit Fehler ' + res.status];
  } catch (e) { return ['error', e?.name === 'TimeoutError' ? 'Zeitüberschreitung nach 15 s' : 'keine Verbindung']; }
}
// What the PC's weekly mal-check did, now daily here: the MyAnimeList helper wants a login, turns other sites away
// and runs the version in workers/mal-helper (a deploy that didn't happen would leave an old copy answering)
export async function malHelper(get = fetch, local = readFileSync(new URL('workers/mal-helper/index.js', ROOT), 'utf8')) {
  const url = HealthCore.HELPERS.find(h => h.id === 'helper:mal').url + 'me';
  const base = { group: 'helpers', name: 'MyAnimeList-Helfer: Schutz und Version' };
  try {
    const own = await get(url, { headers: { Origin: ORIGIN }, signal: AbortSignal.timeout(15000) });
    const stranger = await get(url, { headers: { Origin: 'https://example.com' }, signal: AbortSignal.timeout(15000) });
    const want = local.match(/HELPER_VERSION = '([^']+)'/)?.[1], live = own.headers.get('X-Helper-Version');
    const wrong = [own.status !== 401 && 'fragt nicht nach einer Anmeldung (' + own.status + ')',
      stranger.status !== 403 && 'lässt fremde Seiten zu (' + stranger.status + ')',
      want && live !== want && `läuft in Version ${live || '?'} statt ${want}`].filter(Boolean);
    return wrong.length ? { ...base, level: 'error', text: wrong.join(' · ') } : { ...base, level: 'ok', text: 'Anmeldung nötig, fremde Seiten abgewiesen, Version ' + want };
  } catch (e) { return { ...base, level: 'warn', text: 'nicht geprüft: ' + (e?.name === 'TimeoutError' ? 'Zeitüberschreitung' : 'keine Verbindung') }; }
}
const json = file => { try { return JSON.parse(readFileSync(new URL(file, ROOT), 'utf8')); } catch { return null; } };

export async function check() {
  const jobs = await Promise.all(HealthCore.JOBS.map(job => runs(job.file).then(r => HealthCore.jobState(job, r, now),
    // here (unlike in a visitor's browser) not being able to look is worth saying
    e => ({ group: 'jobs', name: job.name, level: 'warn', text: 'nicht geprüft: ' + e.message }))));
  // the whole file where the check needs more than one stamp (the next season's providers, the PC run's details)
  const data = HealthCore.DATA.map(d => HealthCore.dataState(d, HealthCore.dataInput(d, json(d.file), d.also && json(d.also)), now));
  const helpers = await Promise.all(HealthCore.HELPERS.map(h => helper(h).then(([result, why]) => HealthCore.helperState(h, result, why))));
  const plan = HealthCore.planState(json(`chronicle/${HealthCore.nextSeasonKey(now)}.json`), now, json('trailer-watch.json'));
  const release = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/bot-latest`, { headers, signal: AbortSignal.timeout(20000) }).then(r => r.ok ? r.json() : null).catch(() => null);
  return [...data, plan, HealthCore.pcRunState(pcRun, json('streams-de.json')?.generated, now), ...jobs, ...helpers, await malHelper(), HealthCore.botState(release, now)];
}
export function message(items) {
  const bad = items.filter(i => i.level !== 'ok');
  if (!bad.length) return '';
  const icon = i => (i.level === 'error' ? '🔴' : '🟡');
  return [`Wartung: ${HealthCore.summary(items)}.`,
    ...bad.map(i => `${icon(i)} ${i.name}: ${i.text}${i.url ? ` (<${i.url}>)` : ''}${i.fix ? `\n   → ${i.fix}` : ''}`),
    'Details und „Nochmal starten“: Mehr › Wartung auf der Seite.'].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const items = await check();
  const text = message(items);
  writeFileSync('problems.txt', text);
  const error = items.some(i => i.level === 'error');
  writeFileSync('problems-level.txt', text ? (error ? 'error' : 'warn') : '');
  const lines = items.map(i => `${i.level === 'ok' ? '✓' : i.level === 'warn' ? '⚠' : '✕'} ${i.name} — ${i.text}`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Wartung\n\n' + lines.map(l => '- ' + l).join('\n') + '\n');
}
