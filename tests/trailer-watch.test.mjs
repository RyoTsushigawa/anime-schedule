import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { openPage } from './harness.mjs';
import { trailerWatchLine } from '../tools/discord-extras.mjs';
const N = createRequire(import.meta.url)('../notify-core.js');
const prefs = N.merge(null);
const at = s => Date.parse(s);
const set = { season: 'Winter 2027', day: '2026-12-20', time: '15:00' }, tba = { ...set, time: '' };

test('bell: on by default, the day before and on the day until three hours after the start', () => {
  assert.equal(N.watchItem(prefs, set, at('2026-12-18T12:00:00Z')), null);
  assert.match(N.watchItem(prefs, set, at('2026-12-19T12:00:00Z')).text, /^Morgen um 15:00/);
  assert.match(N.watchItem(prefs, set, at('2026-12-20T09:00:00Z')).text, /^Heute um 15:00/);
  assert.equal(N.watchItem(prefs, set, at('2026-12-20T17:30:00Z')), null); // 18:30 Berlin
  assert.match(N.watchItem(prefs, tba, at('2026-12-20T20:00:00Z')).text, /^Heute, Uhrzeit tba/);
  assert.equal(N.watchItem(N.merge({ on: { trailer: false } }), set, at('2026-12-20T09:00:00Z')), null);
  assert.equal(N.watchItem(prefs, {}, at('2026-12-20T09:00:00Z')), null);
  assert.equal(N.berlinAt('2026-12-20', '15:00'), at('2026-12-20T14:00:00Z'));
  assert.equal(N.berlinAt('2027-07-01', '15:00'), at('2027-07-01T13:00:00Z'));
});

test('daily post: a line only on the day itself', () => {
  assert.equal(trailerWatchLine(set, at('2026-12-19T08:00:00Z')), '');
  assert.match(trailerWatchLine(set, at('2026-12-20T08:00:00Z'), 'https://x/'), /Trailer watch Winter 2027\*\* heute um 15:00 .*\n<https:\/\/x\/season-preview\.html>/);
  assert.match(trailerWatchLine(tba, at('2026-12-20T08:00:00Z')), /heute, Uhrzeit tba/);
  assert.equal(trailerWatchLine({}, at('2026-12-20T08:00:00Z')), '');
});

test('Plan: a "Trailer watch" row on its day, linking to the voting', async () => {
  // the harness week runs Mon 26 Oct – Sun 1 Nov 2026; Alpha airs Wed 28 Oct at 15:00
  const p = await openPage({ trailerWatch: { season: 'Winter 2027', day: '2026-10-29', time: '' }, storage: { range: 'week' } });
  try {
    const row = p.document.querySelector('.day[data-date="2026-10-29"] .trailer-watch-row');
    assert.ok(row, 'row missing');
    assert.equal(row.getAttribute('href'), 'season-preview.html');
    assert.match(row.textContent, /Trailer watch.*Klicke hier für die Auswahl/s);
    assert.match(row.querySelector('.time').textContent, /tba/);
    assert.equal(p.document.querySelectorAll('.trailer-watch-row').length, 1);
    assert.equal(p.document.querySelector('.day[data-date="2026-10-29"] .row'), row, 'tba: first in the day');
  } finally { p.close(); }
});
