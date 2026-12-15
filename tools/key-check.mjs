// Part of the weekly run: when does the GitHub key this PC publishes with (tools/github-token.txt) run out?
// GitHub names the end date in its answer; the key itself is never printed. Three weeks ahead it says so,
// because an expired key quietly stops every upload. Read-only, never stops the run.
// Usage: node tools/key-check.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path => fileURLToPath(new URL(path, import.meta.url));
const REPO = 'RyoTsushigawa/anime-schedule';
const WARN_DAYS = 21;
const DAY = 86400000;

// GitHub writes it like "2027-01-31 12:00:00 UTC" (or with "+0100")
export function parseExpiry(text) {
  if (!text) return null;
  const m = text.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*(UTC|[+-]\d{2}:?\d{2})?$/);
  if (!m) return null;
  const zone = !m[3] || m[3] === 'UTC' ? 'Z' : m[3].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2');
  const time = Date.parse(`${m[1]}T${m[2]}${zone}`);
  return Number.isNaN(time) ? null : time;
}

export async function keyCheck({ token, fetcher = fetch, log = console.log, now = Date.now() } = {}) {
  if (token === undefined) try { token = readFileSync(here('github-token.txt'), 'utf8').trim(); } catch { token = ''; }
  if (!token) { log('Key check: no tools/github-token.txt, nothing to check'); return []; }
  const problems = [];
  try {
    const res = await fetcher(`https://api.github.com/repos/${REPO}`, { headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'anime-schedule-key-check' }, signal: AbortSignal.timeout(15000) });
    if (res.status === 401) problems.push('GitHub no longer accepts the publish key (tools/github-token.txt): it ran out or was removed. Make a new one (README, "Putting it online", step 2)');
    else if (!res.ok) problems.push(`GitHub answered ${res.status} when checking the publish key`);
    else {
      const ends = parseExpiry(res.headers.get('github-authentication-token-expiration'));
      const push = (await res.json()).permissions?.push;
      if (!push) problems.push('the publish key can no longer change the site (Contents: Read and write is missing)');
      if (ends === null) log('Key check: the publish key has no end date');
      else {
        const days = Math.floor((ends - now) / DAY);
        const date = new Date(ends).toISOString().slice(0, 10);
        if (days < WARN_DAYS) problems.push(`the publish key (tools/github-token.txt) runs out in ${Math.max(days, 0)} day(s), on ${date}: make a new one (README, "Putting it online", step 2)`);
        else log(`Key check: the publish key works until ${date} (${days} days)`);
      }
    }
  } catch (e) {
    problems.push(`GitHub did not answer the key check (${e.message})`);
  }
  for (const p of problems) log(`  problem: ${p}`);
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await keyCheck();
