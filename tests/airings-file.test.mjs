import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, NOW } from './harness.mjs';
import { pack, checkComplete } from '../tools/airings.mjs';
// The Plan reads the Guckplan shows' airing times from the morning's airings.json, not from AniList
const sec = (d, h) => Date.UTC(2026, 9, d, h) / 1000;
const items = [
  { airingAt: sec(21, 14), episode: 3, media: MEDIA[1] }, { airingAt: sec(28, 14), episode: 4, media: MEDIA[1] },
  { airingAt: sec(23, 16), episode: 1, media: MEDIA[2] }, { airingAt: sec(30, 16), episode: 2, media: MEDIA[2] },
];
const file = (now = NOW) => pack(items, [1, 2, 3], { from: now / 1000 - 14 * 86400, to: now / 1000 + 28 * 86400 }, now);
const asked = p => p.calls.filter(c => c.query.includes('airingSchedules')).length;

test('the week comes from airings.json: no AniList request for the airing times', async () => {
  const p = await openPage({ airingsFile: file() });
  try {
    assert.equal(asked(p), 0);
    assert.match(p.$('list').textContent, /Alpha EN/);
    assert.match(p.$('list').textContent, /Beta EN/);
  } finally { p.close(); }
});

test('an old file or none: AniList as before', async () => {
  for (const airingsFile of [file(NOW - 2 * 86400000), undefined]) {
    const p = await openPage({ airingsFile });
    try { assert.ok(asked(p) > 0); assert.match(p.$('list').textContent, /Alpha EN/); } finally { p.close(); }
  }
});

test('pack keeps each show once and the airings small', () => {
  const f = file();
  assert.deepEqual(Object.keys(f.media), ['1', '2']);
  assert.deepEqual(f.airings[0], [1, sec(21, 14), 3]);
});

test('YouTube uploads of an added show: its episodes from the feed, nothing else', async () => {
  const { feedUploads, feedUrl } = await import('../tools/airings.mjs');
  const entry = (title, at) => `<entry><yt:videoId>x</yt:videoId><title>${title}</title><published>${at}</published></entry>`;
  const feed = [entry('Der Schatten über Anlegion | Folge 2', '2027-01-16T17:00:00+00:00'), entry('Anlegion – Trailer', '2026-12-20T10:00:00+00:00'),
    entry('Sparkasse erklärt: Girokonto', '2027-01-12T10:00:00+00:00'), entry('Der Schatten über Anlegion – Folge 1', '2027-01-09T17:00:00+00:00')].join('');
  assert.deepEqual(feedUploads(feed, 'Der Schatten über Anlegion'), [[1, Date.parse('2027-01-09T17:00:00Z') / 1000], [2, Date.parse('2027-01-16T17:00:00Z') / 1000]]);
  assert.equal(feedUrl('https://www.youtube.com/playlist?list=PLabc-1'), 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLabc-1');
  assert.equal(feedUrl('https://www.youtube.com/@sparkasse'), null);
  assert.equal(feedUrl('https://www.youtube.com/@sparkasse', '"externalId":"UC69OqmGIFxOA_TLlz4iehPQ"'), 'https://www.youtube.com/feeds/videos.xml?channel_id=UC69OqmGIFxOA_TLlz4iehPQ');
});

test('an empty or halved AniList answer keeps the last file', () => {
  const last = (n, days) => ({ generated: NOW - days * 86400000, airings: Array(n).fill([1, 1, 1]) });
  assert.throws(() => checkComplete(0, null, NOW), /kept the old/);
  assert.throws(() => checkComplete(0, last(240, 5), NOW), /kept the old/);
  assert.throws(() => checkComplete(100, last(240, 1), NOW), /only 100 airings \(last time 240\)/);
  checkComplete(190, last(293, 1), NOW);
  checkComplete(100, last(240, 5), NOW);
  checkComplete(5, null, NOW);
});
