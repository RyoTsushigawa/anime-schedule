// Tells the logs channel in Discord what someone other than the owner pushed (.github/workflows/push-notice.yml):
// who, live or on a branch, the commit titles and the parts they touch. Everything from outside (commit texts,
// branch and file names) is shown as plain text: no mentions, no formatting, no links.
// Usage: node tools/push-notice.mjs [--dry]   (reads the push from GITHUB_EVENT_PATH; --dry only prints)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MAX_COMMITS = 20; // read from GitHub for one message
const cut = (s, max) => (s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s);
export const plain = (s, max = 120) =>
  cut(
    String(s)
      .replace(/[\p{C}\s]+/gu, ' ')
      .trim(),
    max
  ).replace(/:\/\/|[\\`*_~|<>[\]()#@]/g, '\\$&');

const AREAS = [
  [/^\.github\//, 'Automatische Abläufe'],
  [/^workers\//, 'Helfer auf Cloudflare'],
  [/^bot\//, 'Discord-Bot'],
  [/^tools\//, 'Werkzeuge'],
  [/^tests\//, 'Tests'],
  [/^docs\/|\.md$/, 'Doku'],
  [/\.json$/, 'Daten'],
  [/./, 'Website']
];

function areaLines(files) {
  const areas = new Map(AREAS.map(([, name]) => [name, []]));
  for (const file of new Set(files)) areas.get(AREAS.find(([re]) => re.test(file))[1]).push(file);
  return [...areas]
    .filter(([, list]) => list.length)
    .map(([name, list]) => {
      const more = list.length - 4;
      return `- ${name}: ${list
        .slice(0, 4)
        .map(f => plain(f.split('/').pop(), 40))
        .join(', ')}${more > 0 ? ` und ${more} weitere` : ''}`;
    });
}

// The commits this push brought: on main all of them, on a branch only those GitHub hadn't seen before
// (bringing a branch up to date with main would otherwise list everybody's work).
export const newCommits = event => event.commits.filter(c => event.ref === 'refs/heads/main' || c.distinct);

// details: sha -> { files, merge } from GitHub; a commit missing there is still listed. '' = nothing to tell.
export function message(event, details = {}) {
  const live = event.ref === 'refs/heads/main';
  const commits = newCommits(event).filter(c => !details[c.id]?.merge);
  if (event.deleted || (!commits.length && !event.forced && !live)) return '';
  const branch = plain(event.ref.replace('refs/heads/', ''), 80);
  const count = commits.length === 1 ? 'eine Änderung' : `${commits.length} Änderungen`;
  const lines = [
    `**${plain(event.sender.login)}** hat ${count} gepusht, ${live ? '**direkt auf die Live-Seite** (main)' : `auf den Branch **${branch}** (noch nicht live)`}.`
  ];
  if (event.forced) lines.push('Dabei wurde der bisherige Stand überschrieben (Force-Push).');
  let shown = 0;
  let room = 1100;
  for (const c of commits) {
    const [title, ...rest] = c.message.split('\n');
    const body = rest
      .filter(l => l.trim() && !/^(co-authored-by|signed-off-by|claude-session):|^-+$/i.test(l))
      .join(' ');
    const line = `- ${plain(title)}${body ? `\n  ${plain(body, 200)}` : ''}`;
    if (line.length > room) break;
    room -= line.length;
    shown++;
    lines.push(line);
  }
  if (shown < commits.length) lines.push(`- … und ${commits.length - shown} weitere`);
  const files = commits.flatMap(c => details[c.id]?.files || []);
  if (files.length) lines.push('Betroffen:', ...areaLines(files));
  const link = `[Auf GitHub ansehen](<${commits.length === 1 ? commits[0].url : event.compare}>)`;
  while ([...lines, link].join('\n').length > 2000) lines.pop(); // Discord's limit; the link always stays
  return [...lines, link].join('\n');
}

async function readDetails(event) {
  const details = {};
  for (const c of newCommits(event).slice(-MAX_COMMITS)) {
    try {
      const res = await fetch(`https://api.github.com/repos/${event.repository.full_name}/commits/${c.id}`, {
        headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) throw new Error(`GitHub ${res.status}`);
      const commit = await res.json();
      details[c.id] = { files: commit.files.map(f => f.filename), merge: commit.parents.length > 1 };
    } catch (e) {
      console.log(
        `::warning::Files of ${c.id.slice(0, 7)} not read (${e.message}); the message goes out without them.`
      );
    }
  }
  return details;
}

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const content = message(event, await readDetails(event));
  if (!content) return console.log('Nothing new in this push: no message.');
  if (process.argv.includes('--dry')) return console.log(content);
  const hook = process.env.DISCORD_WEBHOOK_LOGS;
  if (!hook) throw new Error('No DISCORD_WEBHOOK_LOGS secret');
  let problem;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(hook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, flags: 4, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(20000)
      });
      if (res.ok) return console.log('Message sent.');
      problem = `Discord ${res.status}`;
    } catch (e) {
      problem = e.name; // not the message: it could name the webhook's address
    }
    await new Promise(r => setTimeout(r, attempt * 5000));
  }
  throw new Error(`The message could not be sent (${problem})`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href)
  main().catch(e => {
    console.log(`::error::${e.message}`);
    process.exitCode = 1;
  });
