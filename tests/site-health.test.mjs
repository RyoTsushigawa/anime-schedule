import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// The website check (tools/site-health.mjs) against a small fake site: a changed security rule,
// a key in the repo and an older sw.js are each reported; a matching site is "Alles in Ordnung".
const tool = new URL('../tools/site-health.mjs', import.meta.url).pathname;
const page = rule => `<!doctype html><meta http-equiv="Content-Security-Policy" content="${rule}"><title>x</title>`;
const RULE = "default-src 'self'; script-src 'self'; connect-src 'self' https://example.test";
function repo(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'site-health-'));
  mkdirSync(join(dir, 'tools'));
  writeFileSync(join(dir, 'index.html'), page(RULE));
  writeFileSync(join(dir, 'sw.js'), "const CACHE = 'schedule-v10';");
  for (const [name, text] of Object.entries(extra)) writeFileSync(join(dir, name), text);
  return dir;
}
test('a site that matches the repo: all fine', async () => {
  const run = await checkAsync(repo({ '.env.example': 'TOKEN=paste-your-bot-token-here', 'tools/secret-scan.mjs': 'export {};' }), { 'index.html': page(RULE), 'sw.js': "const CACHE = 'schedule-v10';" });
  assert.equal(run.code, 0, run.out);
  assert.match(run.out, /Alles in Ordnung/);
});
test('a changed security rule, a key in the repo and an older sw.js are reported', async () => {
  const dir = repo({ 'notes.js': 'const t = "ghp_' + 'a'.repeat(36) + '";', 'tools/github-token.txt': 'x', 'secret.json': '{}', 'my-secret.mjs': 'const t = "ghp_' + 'b'.repeat(36) + '";' });
  const run = await checkAsync(dir, { 'index.html': page("default-src 'self'; script-src 'self' https://evil.test"), 'sw.js': "const CACHE = 'schedule-v9';" });
  assert.equal(run.code, 1);
  assert.match(run.out, /index\.html: die Sicherheitsregel live ist eine andere/);
  assert.match(run.out, /notes\.js: enthält ein GitHub-Token/);
  assert.match(run.out, /tools\/github-token\.txt: sieht nach einer Schlüssel-Datei aus/);
  assert.match(run.out, /secret\.json: sieht nach einer Schlüssel-Datei aus/);
  assert.match(run.out, /my-secret\.mjs: enthält ein GitHub-Token/);
  assert.match(run.out, /live v9, im Repo v10/);
});
test('a page that loads outside scripts is reported even when live matches', async () => {
  const bad = "default-src 'self'; script-src 'self' https://cdn.test";
  const dir = repo({ 'index.html': page(bad) });
  const run = await checkAsync(dir, { 'index.html': page(bad), 'sw.js': "const CACHE = 'schedule-v10';" });
  assert.equal(run.code, 1);
  assert.match(run.out, /lädt Skripte nicht nur von der eigenen Seite/);
});
// the tool runs as a child process while this process serves the fake site
async function checkAsync(dir, live) {
  const { spawn } = await import('node:child_process');
  const server = createServer((req, res) => { const f = live[req.url.split('?')[0].slice(1)]; res.writeHead(f ? 200 : 404); res.end(f || ''); });
  await new Promise(r => server.listen(0, r));
  try {
    return await new Promise(resolve => {
      const child = spawn(process.execPath, [tool], { cwd: dir, env: { ...process.env, SITE_URL: `http://localhost:${server.address().port}/`, PAGES_WAIT_MS: '0' } });
      let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
      child.on('close', code => resolve({ code, out }));
    });
  } finally { server.close(); }
}
