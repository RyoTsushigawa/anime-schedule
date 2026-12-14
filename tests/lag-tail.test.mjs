import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec } from './harness.mjs';

// Delta streams on YouTube 2 episodes behind Japan; Japan's finale (episode 4) aired last week, so AniList has
// no dates left, but YouTube still releases episode 3 this Wednesday (LiveChart, in Japanese numbers: 5).
const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Delta,Delta EN,Y,Mi.,20:00,Ja,Ja'].join('\n');
const streams = {
  generated: new Date().toISOString(), byAnilist: {},
  release: { 4: { offset: -7200, service: 'YouTube', lag: 2 } },
  status: { 4: { titles: ['Show Delta', 'Delta EN'], next: { episode: 5, at: sec(2026, 9, 28, 14) },
    airingStatus: { status: 'FINISHED', episodes: 4, endDate: { year: 2026, month: 10, day: 23 } } } },
};
test('a show behind Japan keeps its last episodes after the Japanese finale', async () => {
  const p = await openPage({ sheets: { csv: { 111: csv, 222: csv } }, streams, airings: [], storage: { mode: 'solo', soloPerson: 'MaRyo', range: 'week' } });
  try {
    const row = p.run('render(...lastWeekRender,true).flatMap(d=>d.rows)').find(r => r.show?.english === 'Delta EN');
    assert.ok(row && !row.pause, JSON.stringify(row));
    assert.deepEqual(Array.from(row.episodes), [3]);
  } finally { p.close(); }
});
