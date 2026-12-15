import test from 'node:test';
import assert from 'node:assert/strict';
import { findSecrets, scanFiles } from '../tools/secret-scan.mjs';
import { parseExpiry, keyCheck } from '../tools/key-check.mjs';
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
