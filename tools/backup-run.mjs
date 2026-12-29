// The German stream run on a small Linux server in Germany (e.g. Oracle's free tier in Frankfurt), as a backup for
// the PC at home (tools/weekly-run.mjs): LiveChart shows the streams for the visitor's country, so it needs a German
// address. Started by cron every night (docs/SETUP.md "Backup server"); it only does the work when the site's stream data is
// more than STALE_DAYS old, so the PC goes first whenever it runs. Then build-streams.mjs, and streams-de.json and
// seasons.json are pushed to main with the server's own GitHub key (git's stored credentials).
// --force runs regardless. STALE_DAYS=6 in the environment makes the server the main runner instead.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://ryotsushigawa.github.io/anime-schedule/streams-de.json';
const STALE_DAYS = Number(process.env.STALE_DAYS) || 8;
const FILES = ['streams-de.json', 'seasons.json'];
const log = text => console.log(`[${new Date().toISOString()}] ${text}`);
const git = (...args) => {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`git ${args[0]}: ${(run.stderr || run.stdout).trim()}`);
  return run.stdout.trim();
};

if (!process.argv.includes('--force')) {
  try {
    const live = await (await fetch(`${SITE}?t=${Date.now()}`, { signal: AbortSignal.timeout(30000) })).json();
    const days = (Date.now() - Date.parse(live.generated)) / 86400000;
    if (days < STALE_DAYS) { log(`Skipped: the site's stream data is ${days.toFixed(1)} days old.`); process.exit(0); }
  } catch {
    // can't tell how old it is: better run once too often
  }
}

// start from main as it is now (this folder is only for this run: nothing of its own to keep)
git('fetch', '-q', '--depth', '1', 'origin', 'main');
git('reset', '-q', '--hard', 'FETCH_HEAD');
log('German run');
// the SubsPlease/AniWorld links stay with the daily GitHub run
const build = spawnSync(process.execPath, ['tools/build-streams.mjs', '--no-fallback-links'], { cwd: root, stdio: 'inherit' });
if (build.status !== 0) { log(`Stopped: build-streams.mjs exit ${build.status}`); process.exit(1); }

const made = Object.fromEntries(FILES.map(f => [f, readFileSync(root + f, 'utf8')]));
// The daily GitHub run may have pushed in the meantime: take main again and put this run's two files on top
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    git('fetch', '-q', '--depth', '1', 'origin', 'main');
    git('reset', '-q', '--hard', 'FETCH_HEAD');
    for (const f of FILES) writeFileSync(root + f, made[f]);
    git('add', ...FILES);
    if (!git('status', '--porcelain', '--', ...FILES)) { log('Nothing changed.'); process.exit(0); }
    git('commit', '-q', '-m', 'German streams (backup server)');
    git('push', '-q', 'origin', 'HEAD:main');
    log('Pushed streams-de.json and seasons.json.');
    process.exit(0);
  } catch (error) {
    log(`Attempt ${attempt}: ${error.message}`);
  }
}
process.exit(1);
