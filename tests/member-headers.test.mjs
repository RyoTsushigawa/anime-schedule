import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Without the group code: the votes helper is reached with this browser's list login or PIN (common.js), and the
// Season Preview votes in the signed-in person's column with nothing to choose (season-preview.js signedColumn)
const common = readFileSync(new URL('../common.js', import.meta.url), 'utf8');
const helpers = common.slice(common.indexOf('const savedGroupCode = '), common.indexOf('// "19:30"'));
function browser(items) {
  // like the real storage: the items are its keys (Object.keys), the methods are not
  const store = Object.defineProperties({ ...items }, {
    getItem: { value(k) { return Object.hasOwn(this, k) ? this[k] : null; } },
    setItem: { value(k, v) { this[k] = String(v); } },
    removeItem: { value(k) { delete this[k]; } },
  });
  return new Function('localStorage', 'sessionStorage', `${helpers}; return { memberHeaders, isMember, memberLogin };`)(store, { getItem: () => null });
}
test('a list login goes along (AniList first), else the PIN person; an own login is not replaced', () => {
  const later = Date.now() + 60000;
  let b = browser({ anilistAccounts: JSON.stringify([{ name: 'RyoTsushigawa', token: 'ani', expires: later }]), malAccounts: JSON.stringify([{ provider: 'mal', name: 'Ryo', token: 'mal' }]) });
  assert.deepEqual(b.memberHeaders(), { 'X-AniList-Token': 'ani' });
  assert.deepEqual(b.memberHeaders({ 'X-MAL-Token': 'mal', 'Content-Type': 'application/json' }), { 'X-MAL-Token': 'mal', 'Content-Type': 'application/json' });
  b = browser({ anilistAccounts: JSON.stringify([{ name: 'Old', token: 'gone', expires: 1 }]), malAccounts: JSON.stringify([{ provider: 'mal', name: 'Ryo', token: 'mal' }]) });
  assert.deepEqual(b.memberHeaders(), { 'X-MAL-Token': 'mal' }, 'an expired login is skipped');
  b = browser({ 'personPin:Matthias': '1234', previewGroupCode: 'group-code-1234567890' });
  assert.deepEqual(b.memberHeaders(), { 'X-Group-Code': 'group-code-1234567890', 'X-Person': 'Matthias', 'X-Person-Pin': '1234' });
  const discord = JSON.stringify({ token: 'dc', person: 'Matthias', name: 'matthias', expires: later });
  assert.deepEqual(browser({ discordLogin: discord, 'personPin:Matthias': '1234' }).memberHeaders(), { 'X-Discord-Token': 'dc' }, 'Discord before the PIN');
  assert.deepEqual(browser({ discordLogin: discord }).memberHeaders({ 'X-Person-Pin': '1234' }), { 'X-Person-Pin': '1234' });
  assert.deepEqual(browser({ discordLogin: JSON.stringify({ token: 'dc', person: 'Matthias', expires: 1 }) }).memberHeaders(), {}, 'an expired Discord login');
  assert.equal(browser({}).isMember(), false);
  assert.deepEqual(browser({}).memberHeaders(), {});
});
const preview = readFileSync(new URL('../season-preview.js', import.meta.url), 'utf8');
const signed = preview.slice(preview.indexOf('function signedColumn('), preview.indexOf('// without one ('));
const columnFor = (people, me, pinPerson = '') => new Function('people', 'Identity', 'memberLogin', `${signed}; return signedColumn();`)(
  people, { myPeople: () => me }, () => (pinPerson ? { 'X-Person': pinPerson } : null));
test('the Season Preview votes in the signed-in column: Ryo and Marvin in MaRyo, a PIN person in their own', () => {
  const people = ['Belly', 'MaRyo', 'Matthias', 'Rei'];
  assert.equal(columnFor(people, ['Ryo']), 'MaRyo');
  assert.equal(columnFor(people, ['Marvin']), 'MaRyo');
  assert.equal(columnFor(people, ['Rei']), 'Rei');
  assert.equal(columnFor(people, [], 'Matthias'), 'Matthias');
  assert.equal(columnFor(people, []), '', 'nobody signed in: the choice stays');
  assert.equal(columnFor(people, ['Blue']), '', 'not in this season list');
});
