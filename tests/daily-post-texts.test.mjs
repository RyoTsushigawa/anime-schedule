// K1: the daily Discord post stays as agreed. Changing what it says needs Ryo's explicit OK (AGENTS.md), so a change
// fails here on purpose. After his OK: UPDATE_DAILY_POST=1 node --test tests/daily-post-texts.test.mjs, and commit
// the new tests/daily-post-texts.json (and, for tools/discord-daily.mjs, the new part below) with the change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { openPage } from './harness.mjs';

const TEXTS = new URL('./daily-post-texts.json', import.meta.url);
const ASSEMBLY = new URL('./daily-post-assembly.txt', import.meta.url);
const update = !!process.env.UPDATE_DAILY_POST;
const check = (file, actual, read) => {
  if (update) return writeFileSync(file, typeof actual === 'string' ? actual : JSON.stringify(actual, null, 1) + '\n');
  assert.deepEqual(actual, read(readFileSync(file, 'utf8')), 'Ändert den Daily Post: erst Ryo fragen (AGENTS.md)');
};

test('the daily post text of every day of the test week stays as agreed', async t => {
  // the same test data as the visual check (tools/visual/build.mjs)
  const p = await openPage({
    storage: {
      movesKey: 'fixture-only',
      anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'fixture-only' }]),
      anilistActive: 'Tester',
      anilistUser: 'Tester',
      time: 'watch',
      who: '1',
      planScore: '0'
    },
    list: { 1: { status: 'CURRENT', progress: 1 } }
  });
  t.after(() => p.close());
  await p.settle(600);
  const days = ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01'];
  const texts = Object.fromEntries(days.map(d => [d, p.run(`(d => d ? discordMessage(d) : null)(discordDay('${d}'))`)]));
  assert.ok(Object.values(texts).some(Boolean), 'the test week has no day with a post');
  check(TEXTS, texts, JSON.parse);
});

test('tools/discord-daily.mjs adds nothing new to the post', () => {
  // the part that puts the message together (extra lines, the weekday ping) is kept as agreed
  const source = readFileSync(new URL('../tools/discord-daily.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('let message = today.message;'),
    end = source.indexOf('console.log(message);', start);
  assert.ok(start > 0 && end > start, 'the message assembly in tools/discord-daily.mjs moved: update this test');
  check(ASSEMBLY, source.slice(start, end), text => text);
});
