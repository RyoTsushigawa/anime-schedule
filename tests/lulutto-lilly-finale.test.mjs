import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
import { applyConfirmedReleaseLag } from '../tools/release-lag.mjs';

test('German Lulutto Lilly episode 11 is not a finale, episode 12 appears in the next week', async () => {
  const id = 209032;
  const status = {
    titles: ['Mahou no Shimai Lulutto Lilly Part 2', 'Magical Sisters Lulutto Lilly Part 2'],
    airingStatus: { status: 'FINISHED', episodes: 12 },
    next: { episode: 12, at: 1798243200 },
    airings: [{ episode: 11, at: 1797168600 }, { episode: 12, at: 1798243200 }],
  };
  const release = applyConfirmedReleaseLag(id, status);
  const p = await openPage({streams: {generated:'2026-12-20T15:42:00.128Z',status: {[id]: status}, release: {[id]: release}, byAnilist: {}}});
  try {
    assert.equal(p.run('lagOf(209032)'), 1);
    assert.doesNotMatch(p.run('episodeTags([12 - lagOf(209032)], 12)'), /Finale/);
    const current = await p.run("liveChartWeek(new Date('2026-12-14T00:00:00+01:00'))");
    assert.equal(current.find(a => a.media.id === id)?.episode, 12);
    const tail = p.run("lagTail(new Date('2026-12-21T00:00:00+01:00'))");
    assert.equal(tail.length, 1);
    assert.equal(tail[0].episode - release.lag, 12);
    assert.match(p.run('episodeTags([13 - lagOf(209032)], 12)'), /Finale/);
  } finally {p.close();}
});
