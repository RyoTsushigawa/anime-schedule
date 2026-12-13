import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, NOW } from './harness.mjs';
import { pack } from '../tools/airings.mjs';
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
