import test from 'node:test';
import assert from 'node:assert/strict';
import { feed } from '../tools/feed.mjs';

test('feed: running plans only, titles escaped, no votes', () => {
  const xml = feed([
    { key: 'fall-2026', name: 'Herbst 2026', status: 'laufend', catalog: { shows: [{ title: 'A & B <3', alt: 'Say "hi"', start: '2026-10-03', e: ['Ja'] }] } },
    { key: 'summer-2026', name: 'Sommer 2026', status: 'abgeschlossen', catalog: { shows: [{ title: 'Old' }] } },
  ], new Map([['say "hi"', 'https://myanimelist.net/anime/1']]));
  assert.match(xml, /<description>Say &quot;hi&quot;<\/description>/);
  assert.match(xml, /<title>A &amp; B &lt;3<\/title><link>https:\/\/myanimelist.net\/anime\/1<\/link>/, 'MAL link found by the English title');
  assert.match(xml, /<pubDate>Sat, 03 Oct 2026 12:00:00 GMT<\/pubDate>/);
  assert.doesNotMatch(xml, /Old|Ja/);
});
