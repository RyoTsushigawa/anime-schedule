import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// The LiveChart refresh (tools/build-streams.mjs) runs end to end on the season lists, in a copy of the tools
// (it writes its files next to them), with LiveChart answering an empty season page. It crashed from 29 Nov to
// 1 Dec 2026 because a local variable hid the function `seasons()`; every daily run and the PC run stopped.
test('build-streams writes seasons.json without crashing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'streams-')), tools = join(dir, 'tools');
  mkdirSync(tools);
  for (const f of ['build-streams.mjs', 'fallback-links.mjs', 'livechart-pages.mjs', 'release-lag.mjs', 'season-window.mjs', 'sheet-backup.mjs']) copyFileSync(new URL('../tools/' + f, import.meta.url), join(tools, f));
  writeFileSync(join(dir, 'stub.mjs'), "globalThis.fetch = async () => new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });\n");
  const run = spawnSync(process.execPath, ['--import', join(dir, 'stub.mjs'), join(tools, 'build-streams.mjs'), '--seasons-only', 'fall-2026'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(run.status, 0, run.stderr);
  assert.ok('fall-2026' in JSON.parse(readFileSync(join(dir, 'seasons.json'), 'utf8')).seasons);
});

test('two seasons at most: the current one, and the next one only in its last month', async () => {
  const { seasonWindow } = await import('../tools/season-window.mjs');
  assert.deepEqual(seasonWindow(new Date('2026-11-15T12:00:00Z')).active, ['fall-2026']);
  assert.deepEqual(seasonWindow(new Date('2026-12-02T12:00:00Z')).active, ['fall-2026', 'winter-2027']);
  assert.deepEqual(seasonWindow(new Date('2027-01-10T12:00:00Z')).active, ['winter-2027']);
  assert.deepEqual(seasonWindow(new Date('2027-01-10T12:00:00Z')).kept, ['fall-2026', 'winter-2027', 'spring-2027']);
});

// 1 Jan 2027: after the change only the new season's list was read, so the old plan's shows were looked for one by one
// on AniList and the run hit its time limit; the season before is read too
test('build-streams reads the season before as well', async () => {
  const { seasonWindow } = await import('../tools/season-window.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'streams-')), tools = join(dir, 'tools');
  mkdirSync(tools);
  for (const f of ['build-streams.mjs', 'fallback-links.mjs', 'livechart-pages.mjs', 'release-lag.mjs', 'season-window.mjs', 'sheet-backup.mjs']) copyFileSync(new URL('../tools/' + f, import.meta.url), join(tools, f));
  writeFileSync(join(dir, 'stub.mjs'), "globalThis.fetch = async () => new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });\n");
  const run = spawnSync(process.execPath, ['--import', join(dir, 'stub.mjs'), join(tools, 'build-streams.mjs'), '--seasons-only'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(run.status, 0, run.stderr);
  const w = seasonWindow();
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(dir, 'seasons.json'), 'utf8')).seasons).filter(s => [w.prev, ...w.active].includes(s)).sort(), [w.prev, ...w.active].sort());
});
