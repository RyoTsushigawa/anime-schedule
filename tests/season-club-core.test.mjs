import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
// K4: the Season Club rules without the page (season-club-core.js)
const core = vm.runInNewContext(
  readFileSync(new URL('../season-club-core.js', import.meta.url), 'utf8') +
    '\n;({ yearSeason, seasonStart, seasonEnd, countdown, startedBefore, clubEntries, teamScore, betShowsOf, taler, targetLabel })'
);
const plain = x => JSON.parse(JSON.stringify(x));
const show = (id, english, extra = {}) => ({ english, cover: `https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx${id}-a.jpg`, ...extra });

test('seasons: name, start, end and the countdown in each phase', () => {
  assert.equal(core.yearSeason('fall-2026'), 'Herbst 2026');
  assert.equal(new Date(core.seasonStart('winter-2027')).toISOString().slice(0, 10), '2027-01-01');
  assert.equal(new Date(core.seasonEnd('fall-2026')).toISOString().slice(0, 10), '2027-01-01');
  assert.match(core.countdown('winter-2027', 'jar', Date.UTC(2026, 11, 18)), /^✦ Einsendeschluss vor Season-Start: 1\. Jan\. 2027$/);
  assert.equal(core.countdown('fall-2026', 'jar', Date.UTC(2026, 11, 18)), 'Versiegelt bis zum Ende der Season.');
  assert.match(core.countdown('summer-2026', 'draft', Date.UTC(2026, 11, 18)), /^Die Season ist abgeschlossen/);
});

test('shows that count: no leftovers from the season before, no early starts, sequels marked', () => {
  const catalog = {
    'summer-2026': [show(1, 'Leftover')],
    'fall-2026': [
      show(1, 'Leftover'),
      show(2, 'Beta'),
      show(2, 'Beta'),
      show(3, 'Alpha Season 2'),
      show(4, 'Early', { premiere: Date.UTC(2026, 7, 1) / 1000, precision: 3 }),
      show(5, 'Month only', { premiere: Date.UTC(2026, 8, 1) / 1000, precision: 2 }),
      { english: 'No cover' }
    ]
  };
  const { entries, sequels } = core.clubEntries(catalog, 'fall-2026', { 'fall-2026': [5] });
  assert.deepEqual(plain(entries.map(e => e.id)), [3, 2, 5]);
  assert.deepEqual(plain(sequels), [3, 5]);
  // precision 2 (month only): September may still mean the end of September, so it counts
  assert.equal(core.startedBefore({ premiere: Date.UTC(2026, 8, 1) / 1000, precision: 2 }, Date.UTC(2026, 8, 17)), false);
  assert.equal(core.startedBefore({ premiere: Date.UTC(2026, 8, 1) / 1000, precision: 1 }, Date.UTC(2027, 0, 1)), false);
});

test('team score, bet shows and labels', () => {
  assert.deepEqual(plain(core.teamScore([1, 2, 3], new Map([[1, 80], [2, 0], [3, 70]]))), { count: 2, avg: 75 });
  assert.deepEqual(plain(core.teamScore([9], new Map())), { count: 0, avg: 0 });
  const shows = core.betShowsOf([show(2, 'Beta'), show(1, 'Alpha'), show(3, 'Beta'), show(4, 'Short', { short: true })]);
  assert.deepEqual(plain(shows), [{ title: 'Alpha', id: 1 }, { title: 'Beta', id: 2 }]);
  assert.equal(core.taler(12.345), '12,35');
  assert.equal(core.targetLabel('under', 60), 'Unter 60 %');
});
