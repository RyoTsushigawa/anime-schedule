import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_SOURCE } from './app-source.mjs';

test('Catch-up only recovers cached, authorized own AniList lists on temporary outages', () => {
  const app = APP_SOURCE;
  const start = app.indexOf('async function anilistList(');
  const end = app.indexOf("$('refreshCatchup').onclick", start);
  assert.ok(start >= 0 && end > start);
  const list = app.slice(start, end);
  assert.match(list, /const own = !publicOnly && auth/);
  assert.match(list, /if \(!own\) \{\s*stash\.drop\(key\)/);
  assert.match(list, /if \(fresh \|\| !own \|\| !Array\.isArray\(saved\?\.entries\)\) throw e;/);
  assert.match(list, /\[401, 403, 404\]\.includes\(e\.status\)/);
  assert.match(list, /return fixTitles\(saved\.entries\);/);
});

test('Catch-up local error messages disappear after successful recovery', () => {
  const app = APP_SOURCE;
  assert.match(app, /extra = await localCatalog\(person\);\s*setNote\('catchup:local', null\)/);
  assert.match(app, /notesHtml\(\['list:' \+ user\.toLowerCase\(\), 'catchup:plan', 'catchup:missing', 'catchup:local'\]\)/);
});
