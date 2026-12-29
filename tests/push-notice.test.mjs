import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { message } from '../tools/push-notice.mjs';
// What the logs channel gets when a friend pushes (tools/push-notice.mjs).
const commit = (id, text, distinct = true) => ({ id, message: text, distinct, url: `https://github.com/o/r/commit/${id}` });
const push = (ref, commits, extra = {}) => ({ ref: `refs/heads/${ref}`, commits, sender: { login: 'freund' }, compare: 'https://github.com/o/r/compare/a...b', forced: false, deleted: false, ...extra });

test('a push to main says it is live, what was done and which parts it touches', () => {
  const text = message(push('main', [commit('a', 'Neue Farbe im Plan (#1)\n\nDie Karten sind jetzt blau.\n\nCo-authored-by: X <x@y.z>', false)]), { a: { files: ['plan.css', 'bot/index.js', 'README.md', 'moves.json'], merge: false } });
  assert.match(text, /\*\*freund\*\* hat eine Änderung gepusht, \*\*direkt auf die Live-Seite\*\*/);
  assert.match(text, /- Neue Farbe im Plan \\\(\\#1\\\)\n {2}Die Karten sind jetzt blau\.\n/);
  assert.doesNotMatch(text, /Co-authored/);
  assert.match(text, /- Discord-Bot: index\.js\n- Doku: README\.md\n- Daten: moves\.json\n- Website: plan\.css/);
  assert.match(text, /commit\/a>\)$/);
});
test('a branch push lists only new work, not what came over from main', () => {
  const commits = [commit('a', 'Von Ryo', false), commit('b', 'Mein Teil'), commit('c', "Merge branch 'main' into x")];
  const text = message(push('x', commits), { c: { files: ['app.js'], merge: true } });
  assert.match(text, /eine Änderung gepusht, auf den Branch \*\*x\*\* \(noch nicht live\)/);
  assert.match(text, /Mein Teil/);
  assert.doesNotMatch(text, /Von Ryo|Merge|app\.js/);
});
test('nothing new: no message; an overwritten branch is told', () => {
  assert.equal(message(push('x', [])), '');
  assert.equal(message(push('x', [], { deleted: true, forced: true })), '');
  assert.match(message(push('x', [], { forced: true })), /Force-Push/);
});
test('texts from outside stay plain text and the message fits into Discord', () => {
  const text = message(push('`x`', [commit('a', '<@1> @everyone **x** [klick](https://evil.test)\n\n# Titel')]));
  assert.match(text, /- \\<\\@1\\> \\@everyone \\\*\\\*x\\\*\\\* \\\[klick\\\]\\\(https\\:\/\/evil\.test\\\)\n {2}\\# Titel/);
  assert.match(text, /\*\*\\`x\\`\*\*/);
  const many = Array.from({ length: 60 }, (_, i) => commit(`c${i}`, '*'.repeat(300) + '\n\n' + '_'.repeat(900)));
  const files = ['.github/', 'workers/', 'bot/', 'tools/', 'tests/', 'docs/', ''].flatMap(d => Array.from({ length: 9 }, (_, i) => `${d}${'_'.repeat(45)}${i}`));
  const long = message(push('y'.repeat(200), many, { forced: true }), { c0: { files } });
  assert.ok(long.length <= 2000, String(long.length));
  assert.match(long, /und \d+ weitere\n/);
  assert.match(long, /ansehen\]\(<.*>\)$/);
});
test('the workflow skips the owner and bots and puts nothing from the push into a command', () => {
  const yml = readFileSync(new URL('../.github/workflows/push-notice.yml', import.meta.url), 'utf8');
  assert.match(yml, /github\.actor != github\.repository_owner && !endsWith\(github\.actor, '\[bot\]'\)/);
  assert.deepEqual(yml.match(/^\s+run: .*$/gm).map(l => l.trim()), ['run: node tools/push-notice.mjs']);
});
