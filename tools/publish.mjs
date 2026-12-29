// Uploads this PC's DATA to the GitHub repo that hosts the site (GitHub Pages), through GitHub's API,
// so no git install is needed. Only files that changed are uploaded.
//
// Since 10 Nov 2026 the page itself (index.html, app.js, style.css, sw.js, the tools GitHub runs,
// README …) is changed on GitHub, so GitHub's copy is the current one. This script therefore
//   - uploads only the data this PC produces: the German streams, the season list, the tab list, config.json
//   - first fetches the build tools from GitHub, so the next stream build here uses the current ones
//   - never uploads the page's code, which could put an older version back over a newer one.
// `node tools/publish.mjs --code` is the old behaviour (tests, then page and data). Only use it when this
// PC's page files are known to be newer than GitHub's: it overwrites GitHub's.
//
// Needs a GitHub token in tools/github-token.txt (see README). That file is never uploaded.
// The optional read-only Google Sheets API key in tools/sheets-key.txt goes into config.json for the
// page (to tell rows hidden by hand from filtered ones); it's public by nature, restricted by referrer.
// Usage: node tools/publish.mjs            data only
//        node tools/publish.mjs --code     page and data, as before (add --skip-tests to skip the tests)
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { slim, SLIMMED } from './slim.mjs';
import { writeTabList } from './tab-list.mjs';
import { scanFiles } from './secret-scan.mjs';
import { keepProviders } from './season-window.mjs';

const REPO = 'RyoTsushigawa/anime-schedule';
const BRANCH = 'main';
const CODE_FILES = ['wrapped-profiles.json', 'wrapped.html', 'wrapped.css', 'wrapped-data.js', 'wrapped.js', 'index.html', 'frame-guard.js', 'style.css', 'early.js', 'common.js', 'mal.js', 'app.js', 'drag-moves.js', 'planner.html', 'planner-core.js', 'planner.js', 'xlsx.js', 'README.md',
  'manifest.webmanifest', 'sw.js', 'services/crunchyroll.svg', 'services/netflix.svg', 'services/prime-video.svg', 'services/disney.svg', 'services/adn.svg', 'services/youtube.svg', 'services/akiba.svg', 'services/hidive.svg', 'services/aniworld.png', 'services/subsplease.png', 'services/nyaa.png', 'services/0neko.ico', 'icon-72.png', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'ranker/index.html', 'ranker/ranker.js', 'ranker/sample-pool.json',
  // the daily GitHub run (status only; the German streams still come from home)
  'tools/check-sources.mjs', '.github/workflows/source-health.yml', 'tools/build-streams.mjs', 'tools/livechart-pages.mjs', 'tools/fallback-links.mjs', '.github/workflows/daily-status.yml'];

// The data files. Where GitHub's copy is newer it is taken over first (below), so nothing older goes up.
const DATA_FILES = ['streams-de.json', 'seasons.json', 'fallback-links.json'];
// GitHub's copy is the current one for these; fetched before every publish so the stream build here stays current.
const TOOLS_FROM_GITHUB = ['tools/build-streams.mjs', 'tools/livechart-pages.mjs', 'tools/fallback-links.mjs', 'tools/check-sources.mjs'];
const withCode = process.argv.includes('--code');
const FILES = withCode ? [...CODE_FILES, ...DATA_FILES] : [...DATA_FILES];
if (withCode) console.log('--code: this PC\'s page files will be uploaded over GitHub\'s.');

const here = path => fileURLToPath(new URL(path, import.meta.url));

// The tests in tests/ (the page clicked through in a simulated browser) go first: if one fails,
// nothing is uploaded. Needs `npm install` in tests/ once; --skip-tests skips them.
if (withCode && !process.argv.includes('--skip-tests')) {
  const { existsSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  if (!existsSync(here('../tests/node_modules'))) {
    console.log('Tests not set up (run "npm install" in tests/), so nothing was uploaded. --skip-tests uploads without them.');
    process.exit(1);
  }
  const run = spawnSync(process.execPath, ['--test', '--test-timeout=60000'], { cwd: here('../tests'), stdio: 'inherit' });
  if (run.status !== 0) { console.log('A test failed, so nothing was uploaded.'); process.exit(1); }
  // Again on the page as it's published (without comments, tools/slim.mjs)
  const slimRun = spawnSync(process.execPath, ['--test', '--test-timeout=60000', '--test-reporter=dot'], { cwd: here('../tests'), stdio: 'inherit', env: { ...process.env, SLIM: '1' } });
  if (slimRun.status !== 0) { console.log('A test failed on the published (slimmed) code, so nothing was uploaded.'); process.exit(1); }
}

// tabs.json: the Guckplan's tab list for first visits (no people or votes); the last copy if Google is away
await writeTabList();
FILES.push('tabs.json');

// config.json: the Sheets key, and the address of the delay helper (workers/schedule-delays/) once
// it runs, from tools/delays-url.txt, and the Discord feedback channel (⚙ → Feedback) from
// tools/feedback-url.txt. All are public by nature.
{
  const read = async name => { try { return (await readFile(here(name), 'utf8')).trim(); } catch { return ''; } };
  const sheetsKey = await read('sheets-key.txt'), delaysUrl = await read('delays-url.txt'), feedbackUrl = await read('feedback-url.txt');
  if (sheetsKey || delaysUrl || feedbackUrl) {
    await writeFile(here('../config.json'), JSON.stringify({ ...(sheetsKey && { sheetsKey }), ...(delaysUrl && { delaysUrl }), ...(feedbackUrl && { feedbackUrl }) }) + '\n');
    FILES.push('config.json');
  }
}

let token;
try {
  token = (await readFile(here('github-token.txt'), 'utf8')).trim();
} catch {
  console.log('No tools/github-token.txt, so nothing was uploaded (see README).');
  process.exit(0);
}

const api = async (path, options = {}) => {
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'anime-schedule-publish',
    },
  });
  if (res.status === 404 && !options.method) return null;
  if (!res.ok) throw new Error(`GitHub ${options.method || 'GET'} ${path}: ${res.status} ${await res.text()}`);
  return res.json();
};

// The daily GitHub run (.github/workflows/daily-status.yml) updates the shows' status in
// streams-de.json and seasons.json there. Where its copy is newer, take it over into this PC's
// files first, so publishing never puts older data back; the German streams stay this PC's.
async function remoteJson(file) {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${file}?ref=${BRANCH}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json', 'User-Agent': 'anime-schedule-publish' },
    });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}
async function remoteText(file) {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${file}?ref=${BRANCH}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json', 'User-Agent': 'anime-schedule-publish' },
    });
    return res.ok ? await res.text() : null;
  } catch { return null; }
}
// The build tools: GitHub's copy replaces this PC's when it differs (the old one is kept as *.bak once).
if (!withCode) for (const file of TOOLS_FROM_GITHUB) {
  const remote = await remoteText(file);
  if (remote == null) { console.log(`${file}: not fetched from GitHub, kept this PC's copy`); continue; }
  let local = null;
  try { local = await readFile(here('../' + file), 'utf8'); } catch {}
  if (local === remote) continue;
  if (local != null) await writeFile(here('../' + file + '.bak'), local);
  await writeFile(here('../' + file), remote);
  console.log(`${file}: updated from GitHub${local != null ? ' (previous copy saved as .bak)' : ''}`);
}
const time = s => Date.parse(s || 0) || 0;
{
  const local = JSON.parse(await readFile(here('../streams-de.json'), 'utf8')), remote = await remoteJson('streams-de.json');
  if (remote?.status && time(remote.statusUpdated || remote.generated) > time(local.statusUpdated || local.generated)) {
    local.status = remote.status; local.statusUpdated = remote.statusUpdated;
    await writeFile(here('../streams-de.json'), JSON.stringify(local, null, 1) + '\n');
    console.log('streams-de.json: kept the newer show status from GitHub');
  }
  const seasons = await remoteJson('seasons.json'), mySeasons = JSON.parse(await readFile(here('../seasons.json'), 'utf8'));
  if (seasons && time(seasons.generated) > time(mySeasons.generated)) {
    await writeFile(here('../seasons.json'), JSON.stringify(keepProviders(seasons, mySeasons)) + '\n');
    console.log('seasons.json: kept the newer copy from GitHub, with the German services read here');
  }
  const fallback = await remoteJson('fallback-links.json');
  if (fallback && time(fallback.generated) > time(JSON.parse(await readFile(here('../fallback-links.json'), 'utf8')).generated)) {
    await writeFile(here('../fallback-links.json'), JSON.stringify(fallback, null, 1) + '\n');
    console.log('fallback-links.json: kept the newer copy from GitHub');
  }
}

// The secret guard (tools/secret-scan.mjs): every file as it would go up is read for keys first.
// One hit and nothing is uploaded, also not the files that are fine.
const outgoing = new Map();
for (const file of FILES) {
  const raw = await readFile(here('../' + file));
  outgoing.set(file, SLIMMED.includes(file) ? Buffer.from(slim(file, raw.toString('utf8'))) : raw);
}
{
  const problems = scanFiles([...outgoing].map(([name, data]) => ({ name, text: data.toString('utf8') })), [token]);
  if (problems.length) {
    for (const p of problems) console.log(p);
    console.log('The secret guard found what looks like a key, so nothing was uploaded. Take it out of that file and publish again.');
    process.exit(1);
  }
}

for (const file of FILES) {
  const content = outgoing.get(file).toString('base64');
  const current = await api(`${file}?ref=${BRANCH}`);
  if (current?.content?.replace(/\n/g, '') === content) {
    console.log(`${file}: unchanged`);
    continue;
  }
  await api(file, {
    method: 'PUT',
    body: JSON.stringify({ message: `Update ${file}`, content, branch: BRANCH, ...(current && { sha: current.sha }) }),
  });
  console.log(`${file}: uploaded`);
}
