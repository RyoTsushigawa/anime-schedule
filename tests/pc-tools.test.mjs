import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findSecrets, scanFiles } from '../tools/secret-scan.mjs';
import { parseExpiry, keyCheck } from '../tools/key-check.mjs';
import { problemsIn, message } from '../tools/weekly-alert.mjs';
import { keepProviders } from '../tools/season-window.mjs';
// The PC run's helpers: the secret guard before every upload, and the publish key's end date

test('secret guard: finds keys without printing them, skips pictures', () => {
  // built at run time, so this file itself holds nothing that looks like a key
  const fakeKey = 'ghp' + '_' + 'a1'.repeat(18), hook = 'discord.com/api/web' + 'hooks/123456789/' + 'x'.repeat(30);
  assert.deepEqual(findSecrets(`ok\nconst t = '${fakeKey}'`).map(h => [h.line, h.kind]), [[2, 'a GitHub key']]);
  assert.equal(findSecrets('https://' + hook)[0].kind, 'a Discord webhook address');
  assert.deepEqual(findSecrets('my secret text here', ['secret text here']).map(h => h.kind), ['the text of a key file']);
  assert.deepEqual(scanFiles([{ name: 'icon.png', text: fakeKey }, { name: 'a.js', text: 'fine' }]), []);
  assert.equal(scanFiles([{ name: 'a.js', text: fakeKey }])[0].includes(fakeKey), false, 'the key is never printed');
});

test('key check: reads GitHub\'s end date and warns three weeks ahead', async () => {
  assert.equal(parseExpiry('2027-01-31 12:00:00 UTC'), Date.parse('2027-01-31T12:00:00Z'));
  assert.equal(parseExpiry('2027-01-31 12:00:00 +0100'), Date.parse('2027-01-31T11:00:00Z'));
  assert.equal(parseExpiry('soon'), null);
  const answer = (expiry, push = true) => async () => ({ ok: true, status: 200, headers: { get: () => expiry }, json: async () => ({ permissions: { push } }) });
  const now = Date.parse('2027-01-20T12:00:00Z'), quiet = () => {};
  assert.match((await keyCheck({ token: 't', fetcher: answer('2027-01-31 12:00:00 UTC'), log: quiet, now }))[0], /runs out in 11 day/);
  assert.deepEqual(await keyCheck({ token: 't', fetcher: answer('2027-06-01 12:00:00 UTC'), log: quiet, now }), []);
  assert.match((await keyCheck({ token: 't', fetcher: async () => ({ status: 401 }), log: quiet, now }))[0], /no longer accepts/);
});

test('weekly alert: the retired helper check on the PC says nothing any more, real problems still do', () => {
  const old = ['  problem: the MAL helper on Cloudflare is version 3, this PC has 2', '  problem: the helper on Cloudflare is version 33',
    '  problem: another website got 200 instead of 403', 'the MAL helper did not answer (timeout)'].join('\n');
  assert.deepEqual(problemsIn(old + '\n[2026-12-23T15:53:00Z] Done'), []);
  const found = problemsIn(old + '\r\n  problem: the publish key (tools/github-token.txt) runs out in 5 day(s), on 2026-12-28: x\r\n[x] Stopped (exit 1)');
  assert.equal(found.length, 2);
  assert.match(message(found), /stops working in 5 days[\s\S]*didn't finish/);
  assert.doesNotMatch(message(found), /Cloudflare/);
});

test('publish: GitHub\'s newer seasons.json keeps the German services this PC read later', () => {
  const remote = { generated: 'new', seasons: { 'winter-2027': [
    { livechartId: '1', premiere: 5, wo: 'C', woChecked: '2026-12-17T15:00:00Z' }, { livechartId: '2' }, { livechartId: '3', wo: 'N', woChecked: '2026-12-23T16:00:00Z' }, { livechartId: '4' }] } };
  const local = { generated: 'old', seasons: { 'winter-2027': [
    { livechartId: 1, premiere: 1, wo: 'N', woChecked: '2026-12-23T15:40:00Z' }, { livechartId: '2', wo: '', woChecked: '2026-12-23T15:41:00Z' }, { livechartId: '3', wo: 'C', woChecked: '2026-12-17T15:00:00Z' }] } };
  assert.deepEqual(keepProviders(remote, local), { generated: 'new', seasons: { 'winter-2027': [
    { livechartId: '1', premiere: 5, wo: 'N', woChecked: '2026-12-23T15:40:00Z' }, { livechartId: '2', wo: '', woChecked: '2026-12-23T15:41:00Z' }, { livechartId: '3', wo: 'N', woChecked: '2026-12-23T16:00:00Z' }, { livechartId: '4' }] } });
});

test('title check: runs with the page\'s own rules, and an odd title stays in the log', () => {
  // the tool's two requests: common.js as it is in the repo, AniList with four shows (one kept, one clean, two odd)
  const fake = `import { readFileSync } from 'node:fs';
    const media = [[204011, 'KEPT TITLE'], [1, 'Clean Title'], [2, 'TANK CHAIR'], [3, 'ODDLY Written']].map(([id, english]) => ({ id, title: { english } }));
    globalThis.fetch = async url => String(url).endsWith('/common.js') ? new Response(readFileSync('common.js'))
      : Response.json({ data: { Page: { media: String(url).includes('anilist') && !globalThis.sent ? (globalThis.sent = true, media) : [] } } });`;
  const root = fileURLToPath(new URL('..', import.meta.url));
  const run = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(fake), 'tools/title-check.mjs'], { cwd: root, encoding: 'utf8' });
  assert.match(run.stdout, /Title check: 4 shows/);
  assert.match(run.stdout, /check: 3  ODDLY Written/);
  assert.doesNotMatch(run.stdout, /KEPT|Clean|skipped/);
  assert.deepEqual(problemsIn(run.stdout), []);
});
