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
  if (!res.ok) throw Object.assign(new Error('GitHub antwortet ' + res.status), { busy: res.status === 429 || res.status >= 500 });
  return (await res.json()).workflow_runs || [];
}
// → [result, why]: "reach": any answer counts; "health": it must say ok
let pcRun = null, ledgerCheck = null; // the votes helper's /health carries the PC run's last report and the restore rehearsal (V64)
async function helper(h) {
  try {
    const res = await fetch(h.url, { headers: { Origin: ORIGIN }, signal: AbortSignal.timeout(15000) });
    if (h.how !== 'health') return ['ok'];
    const body = await res.json().catch(() => ({}));
    if (h.id === 'helper:votes') { pcRun = body.pcRun || null; ledgerCheck = body.ledgerCheck || null; }
    return res.ok && body.ok ? ['ok'] : ['error', 'antwortet mit Fehler ' + res.status];
  } catch (e) { return ['error', e?.name === 'TimeoutError' ? 'Zeitüberschreitung nach 15 s' : 'keine Verbindung']; }
}
// The free Cloudflare plan's daily KV limits (account-wide, reset 00:00 UTC): yesterday's use, from Cloudflare's
// analytics with the deploy key. Only here: the site has no key. A key without analytics access: not checked.
const KV_LIMITS = { write: 1000, list: 1000, delete: 1000, read: 100000 };
const KV_NAMES = { write: 'Schreiben', list: 'Listen', delete: 'Löschen', read: 'Lesen' };
export async function kvUsage(get = fetch, env = process.env, now = Date.now()) {
  const base = { group: 'helpers', name: 'Cloudflare-Gratis-Limits (gestern)', what: 'Workers KV: 1.000 Schreib-, Lösch- und Listenzugriffe am Tag' };
  if (!env.CLOUDFLARE_API_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID) return { ...base, level: 'ok', text: 'nicht geprüft (kein Cloudflare-Schlüssel)', unchecked: true };
  const day = new Date(now - 86400000).toISOString().slice(0, 10);
  try {
    const res = await get('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'query($a:String!,$d:Date!){viewer{accounts(filter:{accountTag:$a}){kvOperationsAdaptiveGroups(limit:100,filter:{date:$d}){sum{requests} dimensions{actionType}}}}}',
        variables: { a: env.CLOUDFLARE_ACCOUNT_ID, d: day } }) });
    const body = await res.json().catch(() => ({}));
    const groups = body?.data?.viewer?.accounts?.[0]?.kvOperationsAdaptiveGroups;
    if (!res.ok || body.errors?.length || !Array.isArray(groups)) return { ...base, level: 'ok', text: 'nicht geprüft (der Schlüssel darf die Nutzung nicht lesen)', unchecked: true };
    const used = {};
    for (const g of groups) used[g.dimensions.actionType] = (used[g.dimensions.actionType] || 0) + g.sum.requests;
    const share = Math.max(...Object.entries(KV_LIMITS).map(([k, max]) => (used[k] || 0) / max));
    const level = share >= 1 ? 'error' : share >= 0.8 ? 'warn' : 'ok';
    const text = Object.entries(KV_LIMITS).map(([k, max]) => `${KV_NAMES[k]} ${used[k] || 0}/${max.toLocaleString('de-DE')}`).join(' · ');
    return { ...base, level, text, ...(level !== 'ok' && { why: 'Über dem Limit lehnt Cloudflare weitere Zugriffe bis 1 Uhr nachts ab: Stimmen, Börse und Verspätungen speichern dann nicht.',
      fix: 'Im Cloudflare-Dashboard (Workers KV, Metriken) nachsehen, welcher Helfer so viel schreibt; meist fragt eine Seite zu oft.' }) };
  } catch (e) { return { ...base, level: 'ok', text: 'nicht geprüft: ' + (e?.name === 'TimeoutError' ? 'Zeitüberschreitung' : 'keine Verbindung'), unchecked: true }; }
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
  } catch (e) { return { ...base, level: 'ok', unchecked: true, text: 'nicht geprüft: ' + (e?.name === 'TimeoutError' ? 'Zeitüberschreitung' : 'keine Verbindung') }; }
}
// The helpers' answers, not only that they answer: the shape the site reads, the login and Origin guards, the
// Speicher-Helfer's deployed version. Reads only (no KV writes); a few requests a day
export async function helperShapes(get = fetch, local = readFileSync(new URL('workers/schedule-delays/index.js', ROOT), 'utf8')) {
  const votes = HealthCore.HELPERS.find(h => h.id === 'helper:votes').url.replace(/health$/, '');
  const delays = HealthCore.HELPERS.find(h => h.id === 'helper:delays').url;
  const base = { group: 'helpers', name: 'Helfer-Antworten' };
  const ask = (url, origin = ORIGIN) => get(url, { headers: { Origin: origin }, signal: AbortSignal.timeout(15000) })
    .then(async r => ({ status: r.status, version: r.headers.get('X-Helper-Version'), body: await r.json().catch(() => null) }));
  const want = local.match(/HELPER_VERSION = '([^']+)'/)?.[1];
  try {
    const [health, source, drop, guest, stranger, store] = await Promise.all([ask(votes + 'health'), ask(votes + 'source-health'),
      ask(votes + 'plan/drop/status'), ask(votes + 'board'), ask(votes + 'board', 'https://example.com'), ask(delays)]);
    const wrong = [
      !(health.body?.ok === true && 'pcRun' in health.body) && '/health ohne ok und pcRun',
      typeof source.body?.checked !== 'string' && '/source-health ohne Prüfzeit',
      typeof drop.body?.enabled !== 'boolean' && '/plan/drop/status ohne enabled',
      !(guest.status === 401 && typeof guest.body?.error === 'string') && 'Pinnwand ohne Anmeldung offen (' + guest.status + ')',
      stranger.status !== 403 && 'lässt fremde Seiten zu (' + stranger.status + ')',
      want && store.version !== want && `Speicher-Helfer läuft in Version ${store.version || '?'} statt ${want}`].filter(Boolean);
    return wrong.length ? { ...base, level: 'error', text: wrong.join(' · ') } : { ...base, level: 'ok', text: 'Antworten wie erwartet, Anmeldung nötig, Speicher-Helfer Version ' + want };
  } catch (e) { return { ...base, level: 'ok', unchecked: true, text: 'nicht geprüft: ' + (e?.name === 'TimeoutError' ? 'Zeitüberschreitung' : 'keine Verbindung') }; }
}
const json = file => { try { return JSON.parse(readFileSync(new URL(file, ROOT), 'utf8')); } catch { return null; } };

export async function check() {
  const jobs = await Promise.all(HealthCore.JOBS.map(job => runs(job.file).then(r => HealthCore.jobState(job, r, now),
    // GitHub busy for a moment: tomorrow's check looks again. Any other refusal (a renamed job, a missing right) stays
    e => ({ group: 'jobs', name: job.name, level: e.busy === false ? 'warn' : 'ok', unchecked: true, text: 'nicht geprüft: ' + e.message }))));
  // the whole file where the check needs more than one stamp (the next season's providers, the PC run's details)
  const data = HealthCore.DATA.map(d => HealthCore.dataState(d, HealthCore.dataInput(d, json(d.file), d.also && json(d.also)), now));
  const helpers = await Promise.all(HealthCore.HELPERS.map(h => helper(h).then(([result, why]) => HealthCore.helperState(h, result, why))));
  const plan = HealthCore.planState(json(`chronicle/${HealthCore.nextSeasonKey(now)}.json`), now, json('trailer-watch.json'));
  const release = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/bot-latest`, { headers, signal: AbortSignal.timeout(20000) }).then(r => r.ok ? r.json() : null).catch(() => null);
  return [...data, plan, HealthCore.pcRunState(pcRun, json('streams-de.json')?.generated, now), ...jobs, ...helpers, await malHelper(), await helperShapes(), await kvUsage(), HealthCore.ledgerCheckState(ledgerCheck, now), HealthCore.botState(release, now)];
}
// The website check that ran just before (tools/site-health.mjs) as one more item, so there is one message, not two.
// failed: its step failed; found: what it wrote to site-problems.txt (empty when it broke before it could)
export function siteItem(failed, found, url = '') {
  const list = found.split('\n').filter(Boolean), base = { group: 'helpers', name: 'Website-Check' };
  if (!failed) return { ...base, level: 'ok', text: 'Schutzregeln, Schlüssel und Stand in Ordnung' };
  return { ...base, level: 'error', url, text: list.join(' · ') || 'konnte nicht laufen',
    title: list.length === 1 ? 'Website-Check: ' + list[0] : list.length ? `Website-Check: ${list.length} Auffälligkeiten` : 'Website-Check konnte nicht laufen',
    why: list.length > 1 ? list.join('\n') : '', fix: 'Das Protokoll nennt die Stelle; die Seite läuft weiter.' };
}
// Only what needs Ryo, each with one step; '' when there is nothing to do
export function message(items) {
  const bad = items.filter(i => i.level !== 'ok');
  if (!bad.length) return '';
  return [...(bad.length > 1 ? [HealthCore.summary(items) + ':'] : []),
    ...bad.map(i => [`**${i.title || i.name + ': ' + i.text}**`, i.why, i.fix && '→ ' + i.fix, i.url && `[Protokoll](<${i.url}>)`].filter(Boolean).join('\n')),
    `[Wartung öffnen](<${ORIGIN}/anime-schedule/#wartung>)`].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const failed = process.env.SITE_CHECK === 'failure';
  let found = '';
  try { found = readFileSync('site-problems.txt', 'utf8'); } catch {}
  const items = [...(await check()), siteItem(failed, found, process.env.RUN_URL)];
  const text = message(items);
  writeFileSync('problems.txt', text);
  const lines = items.map(i => `${i.wait ? '○' : i.level === 'ok' ? '✓' : i.level === 'warn' ? '⚠' : '✕'} ${i.name} — ${i.text}`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Wartung\n\n' + lines.map(l => '- ' + l).join('\n') + '\n');
}
