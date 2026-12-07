import test from 'node:test';
import assert from 'node:assert/strict';
import { openVotes, previewLine } from '../tools/discord-extras.mjs';
import { parseCsv } from '../tools/sheet-backup.mjs';

const at = iso => Date.parse(iso);
const csv = [',,,,,,,,,,,', ',Sort,Slot,Anime Titel,Eng Anime Titel,Startdatum,Wo,Tag,Uhrzeit,MaRyo,Rei ,Terra',
  ',,,Alpha,Alpha EN,03.01.2027,,Sa.,11:25,Ja,Default,Nein', ',,,Beta,,04.01.2027,,Di.,14:25,"Nein,",,Ja', ',,,Gamma,,05.01.2027,,Di.,14:25,Ja,Default,Ja',
  ',,,,,,,,,,,', ',,Crunchyroll (C),,0,"0,00%",,,,,,', ',,,Amount,3,,,,,,,'].join('\n');
test('open Season Preview votes per voter: empty or Default, only the show list (not the counts below)', () => {
  assert.deepEqual(openVotes(parseCsv(csv)), [{ name: 'Rei', open: 3 }]);
});
test('preview reminder only in the 14 days before the start, and only with open votes', () => {
  const rows = parseCsv(csv);
  assert.equal(previewLine('Winter 2027', rows, at('2026-12-23T08:00:00Z'), 'https://site/'), '🗳️ **Season Preview Winter 2027** startet in 9 Tagen · noch offen: Rei (3)\n<https://site/season-preview.html>');
  assert.match(previewLine('Winter 2027', rows, at('2026-12-31T08:00:00Z')), /startet morgen/);
  assert.equal(previewLine('Winter 2027', rows, at('2026-12-10T08:00:00Z')), '', 'too early');
  assert.equal(previewLine('Winter 2027', rows, at('2027-01-02T08:00:00Z')), '', 'already started');
  const done = parseCsv(csv.replace(/Default/g, 'Ja').replace(',,Ja\n', ',Ja,Ja\n'));
  assert.equal(previewLine('Winter 2027', done, at('2026-12-23T08:00:00Z')), '');
});
