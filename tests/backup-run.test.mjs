import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// The backup server's run (tools/backup-run.mjs): builds, then pushes only its two files on top of main as it is
// then, also when someone else pushed while it was building

test('backup run pushes streams-de.json and seasons.json on top of a newer main', () => {
  const dir = mkdtempSync(join(tmpdir(), 'backup-run-'));
  const sh = (cwd, ...args) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const origin = join(dir, 'origin.git'), seed = join(dir, 'seed'), server = join(dir, 'server');
  sh(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  sh(dir, 'clone', '-q', origin, seed);
  for (const c of [seed]) { sh(c, 'config', 'user.email', 't@t'); sh(c, 'config', 'user.name', 't'); }
  mkdirSync(join(seed, 'tools'));
  copyFileSync(new URL('../tools/backup-run.mjs', import.meta.url), join(seed, 'tools', 'backup-run.mjs'));
  // a stand-in for build-streams.mjs: writes both files, and meanwhile "the daily GitHub run" pushes another file
  writeFileSync(join(seed, 'tools', 'build-streams.mjs'), `
import { writeFileSync } from 'node:fs'; import { spawnSync } from 'node:child_process';
writeFileSync('streams-de.json', '{"new":1}\\n'); writeFileSync('seasons.json', '{"new":2}\\n');
const other = ${JSON.stringify(join(dir, 'other'))};
spawnSync('git', ['clone', '-q', ${JSON.stringify(origin)}, other]);
writeFileSync(other + '/status.txt', 'meanwhile\\n');
for (const a of [['add', '.'], ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'meanwhile'], ['push', '-q', 'origin', 'HEAD:main']]) spawnSync('git', a, { cwd: other });
`);
  writeFileSync(join(seed, 'streams-de.json'), '{"old":1}\n');
  writeFileSync(join(seed, 'seasons.json'), '{"old":2}\n');
  sh(seed, 'add', '.'); sh(seed, 'commit', '-q', '-m', 'seed'); sh(seed, 'push', '-q', 'origin', 'HEAD:main');
  sh(dir, 'clone', '-q', '--depth', '1', 'file://' + origin, server);
  sh(server, 'config', 'user.email', 's@s'); sh(server, 'config', 'user.name', 's');
  const run = spawnSync(process.execPath, [join(server, 'tools', 'backup-run.mjs'), '--force'], { cwd: server, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const check = join(dir, 'check');
  sh(dir, 'clone', '-q', origin, check);
  assert.equal(readFileSync(join(check, 'streams-de.json'), 'utf8'), '{"new":1}\n');
  assert.equal(readFileSync(join(check, 'seasons.json'), 'utf8'), '{"new":2}\n');
  assert.equal(readFileSync(join(check, 'status.txt'), 'utf8'), 'meanwhile\n', 'the other push is kept');
  assert.match(sh(check, 'log', '-1', '--format=%s'), /backup server/);
});
