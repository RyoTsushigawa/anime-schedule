import test from 'node:test';
import assert from 'node:assert/strict';
import { anlegionLines } from '../tools/discord-extras.mjs';

const entry = (id, title, published) => `<entry><id>yt:video:${id}</id><yt:videoId>${id}</yt:videoId><title>${title}</title><published>${published}</published></entry>`;
const feed = [
  entry('ep2xxxxxxxx', 'Der Schatten über Anlegion | Folge 2', '2027-01-14T17:00:00+00:00'),
  entry('trailerxxxx', 'Der Schatten über Anlegion – Trailer', '2027-01-14T18:00:00+00:00'),
  entry('otherxxxxxx', 'Sparkasse Werbung', '2027-01-14T18:00:00+00:00'),
  entry('ep1xxxxxxxx', 'Der Schatten über Anlegion | Folge 1', '2027-01-07T17:00:00+00:00'),
].join('');

test('daily post: Anlegion line only in the first post after an upload', () => {
  // 15 Jan, 09:00 Berlin = 08:00 UTC: the window is 14 Jan 08:00 to 15 Jan 08:00 UTC
  assert.equal(anlegionLines(feed, Date.parse('2027-01-15T08:00:00Z')),
    '🆕 **Der Schatten über Anlegion** · Folge 2 ist neu auf YouTube\n<https://www.youtube.com/watch?v=ep2xxxxxxxx>');
  // an --update later that day keeps the same line
  assert.match(anlegionLines(feed, Date.parse('2027-01-15T15:00:00Z')), /Folge 2/);
  // next day: gone
  assert.equal(anlegionLines(feed, Date.parse('2027-01-16T08:00:00Z')), '');
  // without a number
  assert.match(anlegionLines(entry('abcdefghijk', 'Anlegion: Das Erwachen', '2027-01-14T17:00:00Z'), Date.parse('2027-01-15T08:00:00Z')), /Eine neue Folge ist neu/);
  assert.equal(anlegionLines('', Date.parse('2027-01-15T08:00:00Z')), '');
});

test('Anlegion window follows summer time', () => {
  // 1 Jul, 09:00 Berlin = 07:00 UTC; an upload at 07:30 UTC counts the next day
  const f = entry('summerxxxxx', 'Anlegion Folge 6', '2027-06-30T07:30:00Z');
  assert.match(anlegionLines(f, Date.parse('2027-07-01T07:00:00Z')), /Folge 6/);
  assert.equal(anlegionLines(entry('summerxxxxx', 'Anlegion Folge 6', '2027-07-01T07:30:00Z'), Date.parse('2027-07-01T07:10:00Z')), '');
});
