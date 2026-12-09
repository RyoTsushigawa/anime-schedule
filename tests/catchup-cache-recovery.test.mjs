import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_SOURCE } from './app-source.mjs';
// source is matched with its whitespace collapsed, so formatting doesn't break the check
const flat = s => s.replace(/\s+/g, ' ');

test('Catch-up only recovers cached, authorized own AniList lists on temporary outages', () => {
  const app = APP_SOURCE;
  const start = app.indexOf('async function anilistList(');
  const end = app.indexOf("$('refreshCatchup').onclick", start);
  assert.ok(start >= 0 && end > start);
  const list = app.slice(start, end);
  assert.match(flat(list), /const own = !publicOnly && auth/);
  assert.match(flat(list), /if \(!own\) \{\s*stash\.drop\(key\)/);
  assert.match(flat(list), /if \(fresh \|\| !own \|\| !Array\.isArray\(saved\?\.entries\)\) throw e;/);
  assert.match(flat(list), /\[401, 403, 404\]\.includes\(e\.status\)/);
  assert.match(flat(list), /return fixTitles\(saved\.entries\);/);
});

test('Catch-up local error messages disappear after successful recovery', () => {
  const app = APP_SOURCE;
  assert.match(flat(app), /extra = await localCatalog\(person\);\s*setNote\('catchup:local', null\)/);
  assert.match(flat(app), /notesHtml\(\['list:' \+ user\.toLowerCase\(\), 'catchup:plan', 'catchup:missing', 'catchup:local'\]\)/);
});
