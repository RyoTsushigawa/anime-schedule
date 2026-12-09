import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { readReport, analyse, league, report } from '../scout-core.mjs';
import { readSchedule } from '../tools/scout-fetch.mjs';
import { openPage } from './harness.mjs';

// A made-up report laid out like nuLiga's (Apache FOP: flipped page, one cell per text, Helvetica WinAnsi)
function fakeReport({ result = '3:2 (1:1)', events }) {
  const rows = [
    [[28, 'Spielnummer'], [127, '999001'], [303, 'Gruppe'], [402, 'Testliga']],
    [[28, 'Datum'], [127, '07.11.2026, Spielbeginn 16:15h'], [303, 'Heimmannschaft'], [402, 'Heim SV']],
    [[28, 'Spielort'], [127, 'Halle'], [303, 'Gastmannschaft'], [402, 'Gast Jönköping']],
    [[28, 'Heimmannschaft']], [[28, 'Heim SV']],
    [[28, 'Trikot'], [70, 'Name, Vorname'], [230, 'Geburtsdatum'], [300, 'Pass-Nr'], [360, 'Tore'], [400, '7M'], [430, 'g. Karte'], [470, '1.'], [500, '2.'], [530, '3.'], [560, 'o.B.'], [590, 'm.B.']],
    [[28, '7'], [70, 'Ahlers, Ben'], [230, '-'], [300, '-'], [360, '2'], [400, '1/1'], [470, '12:00']],
    [[28, '9'], [70, 'Brandt, Carl'], [230, '-'], [300, '-'], [360, '1']],
    [[28, 'A'], [70, 'Coach, Dora'], [230, '-'], [300, '-'], [430, '20:00']],
    [[28, '7-Meter'], [360, '1']],
    [[28, 'Gastmannschaft']], [[28, 'Gast Jönköping']],
    [[28, 'Trikot'], [70, 'Name, Vorname'], [230, 'Geburtsdatum'], [300, 'Pass-Nr'], [360, 'Tore'], [400, '7M'], [430, 'g. Karte'], [470, '1.'], [500, '2.'], [530, '3.'], [560, 'o.B.'], [590, 'm.B.']],
    [[28, '5 / B'], [70, 'Özdemir, Ümit'], [230, '-'], [300, '-'], [360, '2']],
    [[28, '7-Meter'], [360, '0']],
    [[28, 'Schiedsrichterbericht']], [[28, 'Ergebnis'], [300, result]],
    [[28, 'Spielverlauf']],
    [[28, 'Team'], [70, 'Zeit'], [110, 'Stand'], [150, 'Ereignis'], [220, 'Person'], [320, 'Team'], [360, 'Zeit'], [400, 'Stand'], [440, 'Ereignis'], [510, 'Person']],
    ...events,
  ];
  const esc = s => s.replace(/[()\\]/g, c => '\\' + c);
  const latin = s => Buffer.from(s, 'latin1').toString('latin1');
  let body = 'q\n1 0 0 -1 0 841.889 cm\n';
  rows.forEach((cells, i) => { for (const [x, text] of cells) body += `q\n1 0 0 1 ${x} ${40 + i * 14} cm\nBT\n/F1 8 Tf\n1 0 0 -1 0 9 Tm [(${esc(latin(text))})] TJ\nET\nQ\n`; });
  body += 'Q\n';
  const data = deflateSync(Buffer.from(body, 'latin1'));
  return new Uint8Array(Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n`), data, Buffer.from('\nendstream\nendobj\n%%EOF\n')]));
}
const course = [
  [[28, 'Heim'], [70, '05:00'], [110, '1:0'], [150, 'Tor'], [220, '7 Ahlers, Ben'], [320, 'Gast'], [360, '40:00'], [400, '2:2'], [440, 'Tor'], [510, '5 Özdemir, Ümit']],
  [[28, 'Gast'], [70, '10:00'], [110, '1:1'], [150, 'Tor'], [220, '5 Özdemir, Ümit'], [320, 'Heim'], [360, '55:00'], [400, '3:2'], [440, '7m mit Tor'], [510, '7 Ahlers, Ben']],
  [[28, 'Heim'], [70, '12:00'], [150, '2 Minuten'], [220, '7 Ahlers, Ben']],
  [[28, 'Heim'], [70, '20:00'], [150, 'Verwarnung'], [220, 'A Coach, Dora']],
  [[28, 'Heim'], [70, '35:00'], [110, '2:1'], [150, 'Tor'], [220, '9 Brandt, Carl']],
];

test('Gegner-Scout reads a report: info, line-ups, both course columns in time order, umlauts', async () => {
  const m = await readReport(fakeReport({ events: course }));
  assert.equal(m.id, '999001');
  assert.equal(m.date, '2026-11-07');
  assert.equal(m.away.name, 'Gast Jönköping');
  assert.deepEqual(m.final, [3, 2]);
  assert.deepEqual(m.half, [1, 1]);
  assert.equal(m.annulled, false);
  assert.deepEqual(m.home.players.map(p => [p.nr, p.goals, p.sevenGoals, p.penalties.length]), [['7', 2, 1, 1], ['9', 1, 0, 0]]);
  assert.equal(m.home.officials[0].role, 'A');
  assert.equal(m.away.players[0].nr, '5');
  assert.equal(m.away.players[0].name, 'Özdemir, Ümit');
  assert.deepEqual(m.events.map(e => e.t), [300, 600, 720, 1200, 2100, 2400, 3300]);
  assert.deepEqual(m.events.map(e => e.type), ['goal', 'goal', 'two', 'yellow', 'goal', 'goal', 'seven-goal']);
  assert.equal(m.events.find(e => e.type === 'yellow').official, true);
});

test('an annulled game (0:0 in the report) keeps the score that was played', async () => {
  const m = await readReport(fakeReport({ result: '0:0 ()', events: course }));
  assert.equal(m.annulled, true);
  assert.deepEqual(m.final, [3, 2]);
  assert.deepEqual(m.half, [1, 1]);
});

test('something else than a report is refused with a readable reason', async () => {
  await assert.rejects(readReport(new Uint8Array(Buffer.from('%PDF-1.4\n%%EOF'))), /Spielbericht/);
});

test('the written report covers scorers, penalties (with the bench) and the course', async () => {
  const m = await readReport(fakeReport({ events: course }));
  const a = analyse([m], 'Heim SV');
  const text = report(a, league([m])).map(s => s.title + ': ' + s.lines.join(' ')).join('\n');
  assert.match(text, /1 Spielbericht ausgewertet: 1 Siege/);
  assert.match(text, /Strafen: 1 Zeitstrafe in 1 Spiel/);
  assert.match(text, /Dora Coach \(Offizieller\) 1× \(Verwarnung am 07\.11\., 20\. Minute\)/);
  assert.match(text, /In Unterzahl \(zusammen 2 Minuten\)/);
  assert.match(text, /07\.11\. gegen Gast Jönköping 3:2 \(1:1\)/);
});

test('the schedule keeps games without a report: postponed, scored at the table, not played, ahead', () => {
  const row = (date, time, nr, home, away, result, link = '') => `<tr><td></td><td>${date}</td><td>${time}</td><td>1</td><td>${nr}</td><td>${home}</td><td>${away}</td><td>${result}</td><td>${link}</td></tr>`;
  const html = `<table class="result-set"><tr><th>Tag</th></tr>
${row('05.09.2026', '13:30', '1', 'A', 'B', '38:27', '<a href="/x/nuDokument?dokument=meetingReportHB&amp;meeting=11">Bericht</a>')}
${row('', '15:00', '2', 'C', 'D', 'WH', '<a href="/x/nuDokument?dokument=meetingReportHB&amp;meeting=12">Bericht</a>')}
<tr><td colspan="2">Termin offen</td><td></td><td>9</td><td>3</td><td>E</td><td>F</td><td>0:0</td></tr>
${row('14.11.2026', '15:45 x', '4', 'G', 'H', '0:0')}
${row('05.12.2026', '16:00 v', '5', 'A', 'C', 'Eise.')}
</table>`;
  const s = readSchedule(html, '2026-11-22');
  assert.deepEqual(s.map(r => [r.nr, r.date, r.status, r.result, r.meeting, r.note]), [
    ['1', '2026-09-05', 'gespielt', '38:27', '11', ''],
    ['2', '2026-09-05', 'gewertet', 'WH', '12', ''],
    ['3', '', 'offen', '0:0', '', ''],
    ['4', '2026-11-14', 'ausgefallen', '0:0', '', 'geändert'],
    ['5', '2026-12-05', 'geplant', '', '', 'verlegt'],
  ]);
});

test('Mehr shows the Gegner-Scout only while Rei\'s or Ryo\'s account is connected', async t => {
  const other = await openPage({ storage: { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'fixture-only' }]) } });
  t.after(() => other.close());
  assert.equal(other.$('scoutLink').hidden, true);
  const marvin = await openPage({ storage: { anilistAccounts: JSON.stringify([{ name: 'MilkyWay95', token: 'fixture-only' }]), anilistActive: 'MilkyWay95' } });
  t.after(() => marvin.close());
  assert.equal(marvin.$('scoutLink').hidden, true);
  const rei = await openPage({ storage: { anilistAccounts: JSON.stringify([{ name: 'Reidroc', token: 'fixture-only' }]), anilistActive: 'Reidroc' } });
  t.after(() => rei.close());
  assert.equal(rei.$('scoutLink').hidden, false);
  assert.equal(rei.$('scoutLink').getAttribute('href'), 'scout.html');
  const ryo = await openPage({ storage: { anilistAccounts: JSON.stringify([{ name: 'RyoTsushigawa', token: 'fixture-only' }]), anilistActive: 'RyoTsushigawa' } });
  t.after(() => ryo.close());
  assert.equal(ryo.$('scoutLink').hidden, false);
});
