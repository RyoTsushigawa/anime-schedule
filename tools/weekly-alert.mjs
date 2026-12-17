// The end of the weekly run: when tools/last-run.log names a problem, one short message goes to the bot
// test channel, so it doesn't sit unseen in the log. Nothing is sent when all is fine.
// The channel's webhook address lives in tools/alert-webhook.txt on this PC only: never uploaded (the
// secret guard would stop it), never printed. Without that file, nothing is sent.
// Usage: node tools/weekly-alert.mjs          (reads tools/last-run.log)
//        node tools/weekly-alert.mjs --test   (one test line, to see that it arrives)
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path => fileURLToPath(new URL(path, import.meta.url));
const WEBHOOK = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/;
const MAX_LINES = 8;

// The lines of a run's log that need a look
export function problemsIn(log) {
  const lines = log.split(/\r?\n/);
  const found = lines.filter(l => /^\s*problem:/.test(l)).map(l => l.replace(/^\s*problem:\s*/, ''));
  for (const l of lines) {
    const stopped = l.match(/\] Stopped \(exit (\d+)\)/);
    if (stopped) found.push(`the weekly run stopped early (exit ${stopped[1]}); the upload may not have happened`);
    if (/couldn't run|did not answer|didn't list the repo/.test(l) && !/^\s*problem:/.test(l)) found.push(l.trim());
  }
  const titles = lines.filter(l => /^\s*check:/.test(l)).length;
  if (titles) found.push(`${titles} title(s) to look at (title check)`);
  return found;
}

// Each problem in plain words: how urgent (🔴 today, 🟡 this week, ⚪ only so you know), what happened, and
// what to do. Written for someone who never looks at code. Unknown lines fall through to the last rule.
const PASTE = (file, worker) => `On this PC, open the file \`${file}\`, copy everything in it, then on cloudflare.com open the Worker **${worker}**, paste it over all the old text and press **Deploy**.`;
const RULES = [
  [/looks like (a GitHub key|a Discord webhook address|a Discord bot token|a private key|the text of a key file)/, m => ['🔴', `A secret password (${m[1].replace(/^(a|the) /, '')}) may have ended up on the public website, where anyone can read it.`, 'Make a new one today and throw the old one away, because the old one is no longer secret. If you don\'t know how, ask someone who helped set it up.']],
  [/no longer accepts the publish key|can no longer change the site/, () => ['🔴', 'The PC can\'t put website updates online any more: its GitHub key stopped working.', 'Make a new key on github.com (the README, "Putting it online", step 2 explains each click) and put it into `tools/github-token.txt` instead of the old one.']],
  [/publish key .* runs out in (\d+) day\(s\), on ([\d-]+)/, m => ['🟡', `The key the PC uses to put the website online stops working in ${m[1]} days (on ${m[2]}).`, 'Before then, make a new key on github.com (README, "Putting it online", step 2) and put it into `tools/github-token.txt` instead of the old one.']],
  [/MAL helper on Cloudflare is version/, () => ['🟡', 'The little helper on Cloudflare that does MyAnimeList logins is an old copy.', PASTE('anime-schedule/mal-helper/worker.mjs', 'anime-schedule-mal')]],
  [/the helper on Cloudflare is version/, () => ['🟡', 'The little helper on Cloudflare that saves Verspätungen is an old copy.', PASTE('anime-schedule/tools/delays-worker.js', 'schedule-delays')]],
  [/MAL helper did not answer|MAL helper does not answer/, () => ['⚪', 'The MyAnimeList login helper didn\'t answer this time.', 'Usually Cloudflare just had a hiccup. Only if this comes back next week, check on cloudflare.com that the Worker **anime-schedule-mal** still exists.']],
  [/^the helper did not answer|^the helper does not answer/, () => ['⚪', 'The Verspätung helper didn\'t answer this time.', 'Usually Cloudflare just had a hiccup. Only if this comes back next week, check on cloudflare.com that the Worker **schedule-delays** still exists.']],
  [/another website got|a stranger with a wrong key got|without a login the helper answered|answered \d+ to an empty request/, () => ['🔴', 'One of the helpers on Cloudflare let in someone it should have turned away.', 'Paste both helpers again (`anime-schedule/mal-helper/worker.mjs` into **anime-schedule-mal**, `anime-schedule/tools/delays-worker.js` into **schedule-delays**, each with **Deploy**). If the message comes back, ask for help.']],
  [/GitHub Pages seems stuck|Pages seems stuck/, () => ['🟡', 'Your newest website changes are saved, but GitHub hasn\'t put them online yet.', 'Often it sorts itself out. If not: on github.com open the anime-schedule repository → **Actions** → the newest "pages build and deployment" → **Re-run all jobs**.']],
  [/GitHub Pages did not answer/, () => ['⚪', 'The website itself didn\'t answer this time.', 'Usually GitHub just had a hiccup. Open the schedule in your browser; if it loads, all is fine.']],
  [/delay\(s\) in moves\.json carry a link/, () => ['🟡', 'Someone wrote a link or a very long text into a Verspätung.', 'Open the schedule, find that Verspätung (Edit next to it) and remove it.']],
  [/moves\.json could not be read/, () => ['🟡', 'The file with moved shows and Verspätungen couldn\'t be read.', 'Open the schedule: if moved shows and Verspätungen look right, it was a hiccup. If not, ask for help.']],
  [/no security rules|scripts may come from|plugins \(object-src\)|base address \(base-uri\)|no referrer rule|loads scripts from|allows outside addresses/, () => ['🟡', 'One of the website\'s pages lost part of its safety settings. Visitors won\'t notice anything, but it should be fixed.', 'Ask for help and mention this message (the log says which page).']],
  [/in the repo, but nothing here uploads it/, () => ['🟡', 'There\'s a file on the website that doesn\'t belong there (the log says which).', 'If you don\'t know that file, ask for help before deleting anything.']],
  [/is not pinned to an exact version/, () => ['⚪', 'One of the daily GitHub jobs isn\'t locked to a fixed version.', 'Not urgent. Ask for help when it suits you.']],
  [/stopped early/, () => ['🟡', 'The weekly update didn\'t finish, so the website may be missing the newest streaming links.', 'It tries again on Monday evening by itself. Only if this message comes twice in a row, ask for help.']],
  [/couldn't run|did not answer|didn't list the repo|GitHub answered \d+/, () => ['⚪', 'One of the checks couldn\'t reach the internet this time.', 'Nothing to do; it checks again next week.']],
  [/title\(s\) to look at/, m => ['⚪', 'A few show titles from AniList look oddly written.', 'Not urgent. Ask for help when it suits you; nothing is broken.']],
];
const ORDER = { '🔴': 0, '🟡': 1, '⚪': 2 };
export function explain(problem) {
  for (const [pattern, say] of RULES) { const m = problem.match(pattern); if (m) { const [level, what, todo] = say(m); return { level, what, todo }; } }
  return { level: '🟡', what: `Something unusual: ${problem.length > 150 ? problem.slice(0, 147) + '…' : problem}`, todo: 'Ask for help and mention this message.' };
}

export function message(problems) {
  const items = problems.map(explain).sort((a, b) => ORDER[a.level] - ORDER[b.level])
    .filter((x, i, all) => all.findIndex(y => y.what === x.what) === i); // the same thing twice is said once
  const shown = items.slice(0, MAX_LINES).map(x => `${x.level} ${x.what}\n   → ${x.todo}`);
  const more = items.length > MAX_LINES ? `\n…and ${items.length - MAX_LINES} more in the log` : '';
  const head = items[0].level === '🔴' ? 'Something needs fixing today.' : items[0].level === '🟡' ? 'Something needs a look this week.' : 'Nothing urgent, just so you know.';
  return `**Weekly website check:** ${head}\n\n${shown.join('\n\n')}${more}\n\n🔴 today · 🟡 this week · ⚪ just so you know. The website keeps working meanwhile.\n(For whoever helps: details are in \`anime-schedule/tools/last-run.log\`)`;
}

export async function sendAlert({ text, webhook, fetcher = fetch, log = console.log }) {
  if (webhook === undefined) try { webhook = readFileSync(here('alert-webhook.txt'), 'utf8').trim(); } catch { webhook = ''; }
  if (!webhook) { log('Alert: no tools/alert-webhook.txt, nothing sent'); return 'no webhook'; }
  if (!WEBHOOK.test(webhook)) { log('Alert: tools/alert-webhook.txt is not a Discord webhook address, nothing sent'); return 'not a webhook'; }
  try {
    const res = await fetcher(webhook, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text.slice(0, 1900), username: 'Simulcast-Plan', allowed_mentions: { parse: [] } }) });
    log(res.ok ? 'Alert: sent to the Discord test channel' : `Alert: Discord answered ${res.status}, nothing sent`);
    return res.ok ? 'sent' : `Discord ${res.status}`;
  } catch (e) {
    log(`Alert: Discord not reachable (${e.message})`);
    return 'not reachable';
  }
}

export const ALL_CLEAR = '✅ **Weekly website check:** everything is fine again. Whatever was wrong last time is fixed (or fixed itself). Nothing to do.';

// One weekly decision. A good week after a week that sent a problem says "all clear" once, so a fix is
// confirmed; other good weeks stay quiet. `flagged` remembers (in tools/alert-sent.txt, this PC only) that
// a problem went out. A week that only skipped (the log says Skipped) changes nothing.
export async function weekly({ log, send = sendAlert, flagged }) {
  if (!/\] (Done|Stopped)/.test(log)) return 'no finished run';
  const problems = problemsIn(log);
  if (problems.length) {
    if (await send({ text: message(problems) }) === 'sent') flagged.set(true);
    return 'problems';
  }
  if (!flagged.get()) { console.log('Alert: nothing to report'); return 'quiet'; }
  if (await send({ text: ALL_CLEAR }) === 'sent') flagged.set(false);
  return 'all clear';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--test')) await sendAlert({ text: 'Test: the weekly website check can post here. When everything is fine, it stays quiet.' });
  else {
    let log = '';
    try { log = readFileSync(here('last-run.log'), 'utf8'); } catch {}
    const file = here('alert-sent.txt');
    await weekly({ log, flagged: {
      get: () => existsSync(file),
      set: on => on ? writeFileSync(file, `A problem message went out on ${new Date().toISOString()}; the next good week says all clear.\n`) : rmSync(file, { force: true }),
    } });
  }
}
