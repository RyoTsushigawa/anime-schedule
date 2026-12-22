// The website check, daily in the Wartung check (.github/workflows/health-check.yml), read-only. It replaces the PC's live-check:
// on GitHub it always checks against the newest code, so there is no list of its own to keep up to date.
//
//   node tools/site-health.mjs     prints what needs a look (also into site-problems.txt, for the Wartung check's one
//                                  message, tools/health-check.mjs); exit code 1 when something does
//
// 1. Security rules: every live page has the same security rule (Content-Security-Policy) as the page in this
//    checkout, and every page still loads scripts only from the site itself ("script-src 'self'").
//    Which outside servers a page may contact is decided by the pages themselves, not by a list here.
// 2. No keys in the repo: no file named like a key or token, and no text that looks like one
//    (GitHub tokens, Discord webhook addresses, private keys, Google refresh tokens).
// 3. GitHub Pages is current: the live sw.js is the one in this checkout (its cache version changes with
//    every change to the site). Pages takes a minute or two after a change, so a mismatch is checked again.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SITE = process.env.SITE_URL || 'https://ryotsushigawa.github.io/anime-schedule/';
const ROOT = process.cwd();
const problems = [];
const problem = text => { problems.push(text); console.log('PROBLEM  ' + text); };
const ok = text => console.log('ok       ' + text);
const SKIP_DIRS = new Set(['.git', 'node_modules']);
function files(dir = ROOT) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name), st = statSync(path);
    if (st.isDirectory()) out.push(...files(path));
    else out.push(relative(ROOT, path).split('\\').join('/'));
  }
  return out;
}
const all = files();
async function get(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url + (url.includes('?') ? '&' : '?') + 'check=' + Date.now(), { cache: 'no-store' });
      if (res.ok) return await res.text();
      if (res.status === 404) return null;
    } catch {}
    await new Promise(r => setTimeout(r, 3000));
  }
  throw new Error('nicht erreichbar: ' + url);
}
const csp = html => (html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i) || [])[1]?.replace(/\s+/g, ' ').trim() || null;

// 1. security rules
const pages = all.filter(f => f.endsWith('.html') && !f.startsWith('tests/') && !f.startsWith('tools/'));
for (const page of pages) {
  const local = csp(readFileSync(page, 'utf8'));
  if (!local) { problem(`${page}: hat keine Sicherheitsregel (Content-Security-Policy)`); continue; }
  const script = (local.match(/script-src ([^;]*)/) || [])[1]?.trim();
  if (script !== "'self'") problem(`${page}: lädt Skripte nicht nur von der eigenen Seite (script-src ${script || 'fehlt'})`);
  if (/unsafe-eval/.test(local)) problem(`${page}: erlaubt 'unsafe-eval'`);
  let live;
  try { live = await get(SITE + page); } catch (e) { problem(`${page}: ${e.message}`); continue; }
  if (live === null) { problem(`${page}: ist im Repo, aber live nicht zu finden`); continue; }
  const liveCsp = csp(live);
  if (!liveCsp) problem(`${page}: live ohne Sicherheitsregel`);
  else if (liveCsp !== local) problem(`${page}: die Sicherheitsregel live ist eine andere als im Repo`);
  else ok(`${page}: Sicherheitsregel wie im Repo`);
}

// 2. no keys
const KEY_NAMES = /(^|\/)(\.env(\..*)?|[^/]*token[^/]*\.txt|[^/]*secret[^/]*(?<!\.m?js)|youtube-client\.json|alert-webhook\.txt|delays-url\.txt|[^/]*\.pem|[^/]*\.key|id_rsa[^/]*)$/i;
const KEY_TEXT = [
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'ein GitHub-Token'],
  [/github_pat_[A-Za-z0-9_]{40,}/, 'ein GitHub-Token'],
  [/discord(?:app)?\.com\/api\/webhooks\/\d{5,}\/[\w-]{20,}/, 'eine Discord-Webhook-Adresse'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'ein privater Schlüssel'],
  [/\b1\/\/0[\w-]{30,}/, 'ein Google-Refresh-Token'],
  [/"client_secret"\s*:\s*"[^"]{10,}"/, 'ein Google-Client-Secret'],
];
const TEXT = /\.(m?js|json|html|css|md|txt|ya?ml|csv|toml|cmd|sh|webmanifest|example)$/i;
let keyProblems = 0;
for (const f of all) {
  // a *.example (bot/.env.example) holds placeholders; its text still goes through the key patterns below
  if (KEY_NAMES.test(f) && !f.startsWith('tests/') && !f.endsWith('.example')) { problem(`${f}: sieht nach einer Schlüssel-Datei aus, gehört nicht ins Repo`); keyProblems++; continue; }
  if (!TEXT.test(f) || statSync(f).size > 5e6) continue;
  const text = readFileSync(f, 'utf8');
  for (const [pattern, what] of KEY_TEXT) if (pattern.test(text)) { problem(`${f}: enthält ${what}`); keyProblems++; break; }
}
if (!keyProblems) ok(`keine Schlüssel in ${all.length} Dateien`);

// 3. GitHub Pages is current
const localSw = readFileSync('sw.js', 'utf8');
let liveSw = await get(SITE + 'sw.js').catch(() => null);
if (liveSw !== localSw) { await new Promise(r => setTimeout(r, Number(process.env.PAGES_WAIT_MS ?? 180000))); liveSw = await get(SITE + 'sw.js').catch(() => null); }
const version = text => (text?.match(/const CACHE = '[^']*?(v\d+)'/) || [])[1] || '?';
if (liveSw === localSw) ok(`GitHub Pages zeigt den neuesten Stand (${version(localSw)})`);
else problem(`GitHub Pages zeigt nicht den neuesten Stand (live ${version(liveSw)}, im Repo ${version(localSw)})`);

console.log(problems.length ? `\n${problems.length} Ding(e) brauchen einen Blick.` : '\nAlles in Ordnung.');
writeFileSync('site-problems.txt', problems.join('\n'));
process.exit(problems.length ? 1 : 0);
