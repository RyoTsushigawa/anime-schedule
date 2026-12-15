// The secret guard: before anything is uploaded (publish.mjs) or zipped for the bot host, every file
// is read for keys that must never become public. One hit stops the whole upload; nothing goes out.
// It names the file, the line and what kind of key it looks like. It never prints the key.
//   GitHub keys (ghp_…, github_pat_…), Discord webhook addresses, Discord bot tokens, private keys,
//   and the exact text of any key file passed in (tools/github-token.txt).
// Usage on its own: node tools/secret-scan.mjs file1 file2 …   (exit 1 when something is found)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PATTERNS = [
  ['a GitHub key', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['a Discord webhook address', /discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d{5,}\/[\w-]{20,}/i],
  ['a Discord bot token', /\b[MNO][A-Za-z\d_-]{23,27}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,40}\b/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
// Pictures and icons are not text: nothing to read there
const BINARY = /\.(png|jpe?g|gif|webp|ico|zip|woff2?)$/i;

// What in this text looks like a key: [{ line, kind }]. `known` are exact secrets (8+ characters).
export function findSecrets(text, known = []) {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const [kind, pattern] of PATTERNS) if (pattern.test(line)) hits.push({ line: i + 1, kind });
    if (known.some(k => k.length >= 8 && line.includes(k))) hits.push({ line: i + 1, kind: 'the text of a key file' });
  });
  return hits;
}

// Files as { name, text } (text: what would be uploaded). Returns the problems as readable lines.
export function scanFiles(files, known = []) {
  return files.filter(f => !BINARY.test(f.name))
    .flatMap(f => findSecrets(f.text, known).map(h => `${f.name}, line ${h.line}: looks like ${h.kind}`));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const problems = scanFiles(process.argv.slice(2).map(name => ({ name, text: BINARY.test(name) ? '' : readFileSync(name, 'utf8') })));
  for (const p of problems) console.log(p);
  console.log(problems.length ? 'Secret guard: found something (see above).' : 'Secret guard: nothing found.');
  process.exitCode = problems.length ? 1 : 0;
}
