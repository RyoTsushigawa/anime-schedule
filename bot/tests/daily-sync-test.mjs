import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDailyPost, dailyShowsWithDelays, dailyAnchorShows } from '../features/site-daily.js';
import { formatTodayMessage } from '../features/today.js';

const samplePost = {
  date: '2026-11-30',
  text: [
    '<@&1093452925554151474>',
    '',
    'Heute stehen an:',
    '',
    '19:00 Blue Box (Finale) <@123>',
    '19:30 Full Clearing another World / Kanata kara',
    '20:00 Ao Ashi',
    '',
    'Passt?',
    '',
    'Abwesend: Rei, Marius (bis 21:00)',
    '',
    'Fällt aus:',
    'Horror Collector – Skip',
    'Appraisal Skill – Pause'
  ].join('\n'),
  shows: [
    { time: '19:00', planned: '19:00', name: 'Blue Box' },
    { time: '19:30', planned: '20:00', name: 'Full Clearing another World / Kanata kara' },
    { time: '20:00', planned: '20:30', name: 'Ao Ashi' }
  ]
};

test('parseDailyPost extracts shows, absent line and skipped entries cleanly', () => {
  const parsed = parseDailyPost(samplePost);
  assert.equal(parsed.date, '2026-11-30');
  assert.deepEqual(parsed.shows.map(s => `${s.time} ${s.name}`), [
    '19:00 Blue Box',
    '19:30 Full Clearing another World / Kanata kara',
    '20:00 Ao Ashi'
  ]);
  assert.equal(parsed.absent, 'Rei, Marius (bis 21:00)');
  assert.deepEqual(parsed.skipped, ['Horror Collector – Skip', 'Appraisal Skill – Pause']);
});

test('dailyShowsWithDelays applies delays against planned anchors without double-counting', () => {
  const delays = [{ start: 20 * 60, minutes: 15 }]; // +15 min from original 20:00 slot
  const live = dailyShowsWithDelays(samplePost, '2026-11-30', delays);
  assert.deepEqual(live.map(s => `${s.time} ${s.name}`), [
    '19:00 Blue Box',
    '19:45 Full Clearing another World / Kanata kara',
    '20:15 Ao Ashi'
  ]);
});

test('dailyShowsWithDelays falls back to null for another date and handles legacy posts without shows[]', () => {
  assert.equal(dailyShowsWithDelays(samplePost, '2026-12-01', []), null);
  const legacy = { date: '2026-11-30', text: samplePost.text };
  const live = dailyShowsWithDelays(legacy, '2026-11-30', [{ start: 19 * 60, minutes: 20 }]);
  // Legacy text already reflects delays at post time; should not double-add.
  assert.deepEqual(live.map(s => s.time), ['19:00', '19:30', '20:00']);
});

test('dailyAnchorShows returns planned anchors with displayTime for /delay add', () => {
  const anchors = dailyAnchorShows(samplePost, '2026-11-30');
  assert.deepEqual(anchors.map(a => `${a.displayTime}->${a.time}`), ['19:00->19:00', '19:30->20:00', '20:00->20:30']);
});

test('formatTodayMessage renders live shows, active delays, absences and skips', () => {
  const msg = formatTodayMessage({
    key: '2026-11-30',
    shows: [{ time: '19:00', name: 'Blue Box' }, { time: '19:45', name: 'Ao Ashi' }],
    delays: [{ at: '20:00', title: 'Ao Ashi', minutes: 15, reason: 'Essen' }],
    absent: 'Rei, Marius (bis 21:00)',
    skipped: ['Horror Collector – Skip'],
    source: 'daily-post'
  });
  assert.match(msg, /\*\*19:00\*\* Blue Box/);
  assert.match(msg, /Verspätung:\*\* \+15 Min\. \(Zeiten oben schon angepasst\) · Essen$/m);
  assert.doesNotMatch(msg, /Slot|ab 20:00/);
  assert.match(msg, /Abwesend:\*\* Rei, Marius \(bis 21:00\)/);
  assert.match(msg, /Fällt aus:\*\*\nHorror Collector – Skip/);
});
