import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_SOURCE } from './app-source.mjs';
// source is matched with its whitespace collapsed, so formatting doesn't break the check
const flat = s => s.replace(/\s+/g, ' ');

test('Catch-up refresh is scoped to the account, person and view that started it', () => {
  const source = APP_SOURCE;
  const start = source.indexOf("$('refreshCatchup').onclick = async () => {");
  const end = source.indexOf('async function anilistAsMe(', start);
  assert.ok(start >= 0 && end > start, 'refresh handler exists');
  const handler = source.slice(start, end);
  assert.match(flat(handler), /friend = friendList\.value, account = auth, selectedView = view/);
  assert.match(flat(handler), /auth === account && view === selectedView/);
  assert.match(flat(handler), /listUser\(\) === user && friendList\.value === friend/);
  assert.match(flat(handler), /await anilistList\(user, true, !!friend\);\s*if \(!stillSelected\(\)\) return;/);
  assert.match(flat(handler), /await loadMe\(\);\s*if \(!stillSelected\(\)\) return;/);
  assert.match(flat(handler), /notice\(catchupRefreshMessage\(before, refreshed\)\)/);
  assert.match(flat(handler), /Weiterhin sichtbar: Stand/);
});

test('refresh distinguishes new episodes, confirmed progress and other removals', () => {
  const source = APP_SOURCE.slice(APP_SOURCE.indexOf('function catchupRefreshMessage('), APP_SOURCE.indexOf('async function anilistList('));
  const message = new Function(source+'\nreturn catchupRefreshMessage;')();
  const scope = 'current-list';
  const before = {scope, rows:new Map([[1,{first:3,out:4}],[2,{first:1,out:1}]])};
  const after = {scope, provider:'AniList', rows:new Map([[1,{first:4,out:6}]]), progress:new Map([[1,3]])};
  assert.equal(message(before,after),'2 neue Folgen · 1 Folge laut AniList gesehen · 1 weitere Folge entfallen.');
  assert.equal(message(after,after),'Liste aktualisiert · keine Änderung.');
  assert.equal(message(before,{...after,scope:'another-list'}),'Liste aktualisiert.');
});
