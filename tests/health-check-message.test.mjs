import test from 'node:test';
import assert from 'node:assert/strict';
import { message, siteItem } from '../tools/health-check.mjs';
// The daily Wartung check's message for the logs channel: nothing when all is fine; problems with their links.
test('all fine: no message at all', () => {
  assert.equal(message([{ level: 'ok', name: 'A', text: 'x' }]), '');
});
test('what needs Ryo: what it is, what it means, the one step and the run\'s link', () => {
  const pc = { level: 'warn', name: 'Stream-Links', text: 'Stand vor 10 Tagen · 65 Sheet-Titel', title: 'PC-Lauf fehlt seit 10 Tagen', why: 'Neue Links fehlen.', fix: 'PC einschalten.' };
  assert.equal(message([pc, { level: 'ok', name: 'Trailer-Listen', text: 'x', wait: 'kommt noch' }]), [
    '**PC-Lauf fehlt seit 10 Tagen**', 'Neue Links fehlen.', '→ PC einschalten.',
    '[Wartung öffnen](<https://ryotsushigawa.github.io/anime-schedule/#wartung>)'].join('\n'));
  const two = message([pc, { level: 'error', name: 'Daily Post', text: 'fehlgeschlagen vor 3 Std.', url: 'https://github.com/r/runs/1' }]);
  assert.match(two, /^2 Sachen für dich:\n/);
  assert.match(two, /\*\*Daily Post: fehlgeschlagen vor 3 Std\.\*\*\n\[Protokoll\]\(<https:\/\/github\.com\/r\/runs\/1>\)/);
});
test('the website check is part of the same message, also when it broke before it could write anything', () => {
  assert.equal(message([siteItem(false, '')]), '');
  assert.match(message([siteItem(true, 'x.txt: enthält ein GitHub-Token', 'https://run')]), /^\*\*Website-Check: x\.txt: enthält ein GitHub-Token\*\*\n→ /);
  assert.match(message([siteItem(true, 'a\nb')]), /^\*\*Website-Check: 2 Auffälligkeiten\*\*\na\nb\n/);
  assert.match(message([siteItem(true, '')]), /konnte nicht laufen/);
});
