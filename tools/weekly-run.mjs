// The weekly LiveChart run from home (Windows task "Anime Schedule - German streams", every day at 05:00,
// started later when the PC was off then): German streams + seasons.json (build-streams.mjs), the checks, then the
// upload (publish.mjs, which runs the tests first). It only does the work when the site's stream data is
// older than FRESH_DAYS, or from mid-month when the next season's services were last read that long ago,
// so it stays weekly and any day the PC is on makes up a missed week.
// --force runs regardless. The output goes to tools/last-run.log.
// Before the build it takes the GitHub-maintained tools (and this file, for the next run) from GitHub,
// so a change there works from the next run on. A tool GitHub doesn't answer for keeps the PC's copy.
import { spawnSync } from 'node:child_process';
import { appendFileSync, openSync, closeSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path => fileURLToPath(new URL(path, import.meta.url));
const LOG = here('last-run.log');
const SITE = 'https://ryotsushigawa.github.io/anime-schedule/streams-de.json';
const RAW = 'https://raw.githubusercontent.com/RyoTsushigawa/anime-schedule/main/';
// build-streams.mjs and everything it loads, the checks and the upload; weekly-run.mjs itself takes effect on the next run
const FROM_GITHUB = ['build-streams.mjs', 'livechart-pages.mjs', 'fallback-links.mjs', 'check-sources.mjs', 'season-window.mjs',
  'release-lag.mjs', 'sheet-backup.mjs', 'season-covers.mjs', 'title-check.mjs', 'key-check.mjs', 'publish.mjs', 'secret-scan.mjs',
  'slim.mjs', 'tab-list.mjs', 'weekly-alert.mjs', 'weekly-run.mjs'];
// 6, not 7: a run that starts a little earlier than last week's still counts the week as due
const FRESH_DAYS = 6;
const stamp = () => new Date().toISOString();
// each run tells the votes helper how it went, for Mehr › Wartung (with the site's GitHub key; without one: nothing)
const VOTES = 'https://anime-season-preview-votes.shigeruhagano.workers.dev/pc-run';
async function report(status, note = '') {
  try {
    const key = readFileSync(here('github-token.txt'), 'utf8').trim();
    await fetch(VOTES, { method: 'POST', signal: AbortSignal.timeout(15000), body: JSON.stringify({ status, note }),
      headers: { 'Content-Type': 'application/json', Origin: 'https://ryotsushigawa.github.io', 'X-Owner-Key': key } });
  } catch {}
}

if (!process.argv.includes('--force')) {
  try {
    const live = await (await fetch(`${SITE}?t=${Date.now()}`, { cache: 'no-store' })).json();
    const days = (Date.now() - Date.parse(live.generated)) / 86400000;
    // from mid-month the next season's services are due weekly on their own (an older season-window.mjs: no)
    let providers = false;
    try {
      const { providersDue } = await import('./season-window.mjs');
      providers = providersDue(await (await fetch(`${SITE.replace('streams-de', 'seasons')}?t=${Date.now()}`, { cache: 'no-store' })).json(), FRESH_DAYS);
    } catch {}
    if (days < FRESH_DAYS && !providers) {
      // Kept short and appended, so the log of the run that did the work stays readable
      appendFileSync(LOG, `[${stamp()}] Skipped: the site's stream data is ${days.toFixed(1)} days old.\n`);
      await report('skipped', `Daten ${days.toFixed(1).replace('.', ',')} Tage alt`);
      process.exit(0);
    }
  } catch (e) {
    // Can't tell how old it is (site not answering): better run once too often
  }
}

writeFileSync(LOG, `[${stamp()}] Weekly run\n`);
const updated = [];
for (const name of FROM_GITHUB) {
  try {
    const res = await fetch(RAW + 'tools/' + name + '?t=' + Date.now(), { signal: AbortSignal.timeout(20000) });
    const text = res.ok ? await res.text() : '';
    // a whole file only: an error page or a cut-off download must not replace a working tool
    if (text.length > 200 && /\n$/.test(text)) { writeFileSync(here(name), text); updated.push(name); }
    else appendFileSync(LOG, `Kept the PC's ${name} (GitHub answered ${res.status}).\n`);
  } catch (e) {
    appendFileSync(LOG, `Kept the PC's ${name} (${e.message}).\n`);
  }
}
appendFileSync(LOG, `From GitHub: ${updated.join(', ') || 'nothing'}\n`);

const out = openSync(LOG, 'a');
// these two only read and print: a crash there is reported, but the new data is still uploaded
const CHECKS = new Set(['title-check.mjs', 'key-check.mjs']);
// 0xC0000142: Windows could not start the process at all (e.g. while signing out or waking up); one more try
const LAUNCH_FAILED = 3221225794;
const run = script => spawnSync(process.execPath, [here(script)], { cwd: here('..'), stdio: ['ignore', out, out] }).status ?? 1;
let status = 0, failed = '';
const checkNotes = [];
for (const script of ['build-streams.mjs', 'title-check.mjs', 'key-check.mjs', 'publish.mjs']) {
  // a retired check that was deleted from the PC is skipped, not a reason to stop before the upload
  if (!existsSync(here(script))) continue;
  let code = run(script);
  if (code === LAUNCH_FAILED) { appendFileSync(LOG, `Windows could not start ${script}; trying once more.\n`); code = run(script); }
  if (code === 0) continue;
  if (CHECKS.has(script)) { checkNotes.push(`${script} brach ab (exit ${code})`); continue; }
  status = code; failed = script; break;
}
appendFileSync(LOG, `[${stamp()}] ${status === 0 ? 'Done' : `Stopped (exit ${status})`}${checkNotes.length ? ` · ${checkNotes.join(', ')}` : ''}\n`);
await report(status === 0 ? 'done' : 'stopped', status === 0
  ? (checkNotes.length ? `${checkNotes.join(', ')}, siehe tools/last-run.log` : '')
  : `${failed} brach ab (exit ${status}), siehe tools/last-run.log`);
// Anything above that needs a look goes to the bot test channel (tools/weekly-alert.mjs); all fine sends nothing
if (existsSync(here('weekly-alert.mjs'))) spawnSync(process.execPath, [here('weekly-alert.mjs')], { cwd: here('..'), stdio: ['ignore', out, out] });
closeSync(out);
process.exit(status);
