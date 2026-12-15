import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonExtras } from '../tools/livechart-pages.mjs';
// The Season-Helfer's tick list: shows of LiveChart's "All" list beyond its TV list, without movies, OVAs,
// specials or short-form; with earlier parts only when someone in the group watched one of them

test('season extras: web series yes, movies, specials and short-form no; sequels only when watched before', () => {
  const card = (id, anilist, extra = {}) => ({ id, anilist, list: { romaji: 'Show ' + id, livechartId: id, short: false, ...extra } });
  const all = [card('1', '10'), card('2', '20'), card('3', '30'), card('4', '40'), card('5', '50'), card('6', '60', { short: true }), card('7', '70'), card('8', '')];
  const tv = [card('1', '10')], movies = [card('2', '20')];
  const media = {
    10: { format: 'TV', related: [] },
    20: { format: 'ONA', related: [] },
    30: { format: 'ONA', related: [] }, // a new web series
    40: { format: 'ONA', related: [400] }, // a sequel someone watched
    50: { format: 'ONA', related: [500] }, // a sequel nobody watched
    60: { format: 'ONA', related: [] },
    70: { format: 'SPECIAL', related: [] },
  };
  const got = seasonExtras(all, tv, movies, media, new Set([400]));
  assert.deepEqual(got.map(e => [e.livechartId, e.format, !!e.sequel]), [['3', 'ONA', false], ['4', 'ONA', true]]);
});
