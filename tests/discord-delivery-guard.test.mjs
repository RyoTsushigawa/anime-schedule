import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../tools/discord-daily.mjs', import.meta.url), 'utf8');
const guard = source.slice(source.indexOf('const posted = readRecordedPost();'), source.indexOf('if (!dryRun && !webhook)'));
const run = new Function('post', 'update', 'dryRun', `
  const todayIso = '2026-11-13';
  const readRecordedPost = () => post;
  const console = { log() {} };
  const process = { exit: () => { throw new Error('skip'); } };
  ${guard}
  return true;
`);
const today = { date: '2026-11-13', id: '123' };

test('a recorded daily post blocks a repeat send and allows edit and preview', () => {
  assert.throws(() => run(today, false, false), /skip/);
  assert.equal(run(today, true, false), true);
  assert.equal(run(today, false, true), true);
  assert.equal(run({ ...today, date: '2026-11-12' }, false, false), true);
  assert.equal(run(null, false, false), true);
  assert.throws(() => run(null, true, false), /skip/);
});

test('the post goes out as the bot with its buttons, through the webhook only without a token or after a refusal', async () => {
  const start = source.indexOf("let sent = null, via = 'webhook';"),
    end = source.indexOf('writeFileSync(POST_FILE', start);
  assert.ok(start > 0 && end > start, 'the sending part in tools/discord-daily.mjs moved: update this test');
  const post = new Function('botToken', 'botSend', `
    const console = { log() {} }, webhook = 'https://hook', message = 'Heute', todayIso = '2026-12-24';
    const awayButton = day => ['buttons ' + day], webhookChannel = async () => '1', send = async () => ({ id: 'hook' });
    return (async () => { ${source.slice(start, end)} return [via, sent.id]; })();
  `);
  const bodies = [];
  const works = async (method, path, body) => { bodies.push(body); return { id: 'bot' }; };
  assert.deepEqual(await post('token', works), ['bot', 'bot']);
  assert.deepEqual(bodies[0].components, ['buttons 2026-12-24']);
  assert.deepEqual(await post('', works), ['webhook', 'hook']);
  assert.deepEqual(await post('token', async () => { throw new Error('403'); }), ['webhook', 'hook']);
});
