import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';

test('deadline is the next future group session for a later episode, never just a release', async () => {
  const p = await openPage();
  try {
    assert.equal(p.run(`catchupGroupDeadline(new Map([
      ['1:2', 200], ['1:3', 90], ['1:4', 400], ['1:5', 300], ['2:4', 150]
    ]), 1, 2, 100)`), 300);
    assert.equal(p.run(`catchupGroupDeadline(new Map([['1:2', 200], ['1:3', 90], ['2:4', 150]]), 1, 2, 100)`), 0);
    assert.equal(p.$('catchupSort').value, 'group');
  } finally { p.close(); }
});

test('open episodes for the scheduled group show carry its actual viewing deadline', async () => {
  const p = await openPage({ storage: { time: 'watch' } });
  try {
    const data = p.run(`(() => {
      const plan = lastWeekRender[2].values().next().value;
      const media = ${JSON.stringify({...MEDIA[1],nextAiringEpisode: {episode:5,airingAt:sec(2026,10,4,14)}})};
      const me = catchupRows([{media,progress:1}],[],plan,'MaRyo');
      const other = catchupRows([{media,progress:1}],[],plan,'Nicht dabei');
      return { me: me.rows[0], other: other.rows[0], expected: new Date(2026,9,28,20).getTime()/1000 };
    })()`);
    assert.equal(data.me.out, 3);
    assert.equal(data.me.groupDue, data.expected);
    assert.equal(data.other.groupDue, 0);
  } finally { p.close(); }
});

test('cached next-week group slots add deadlines without changing current catch-up eligibility', async () => {
  const p = await openPage({ storage: { time: 'watch' } });
  try {
    await p.run('fetchWeek(weekStart(1))');
    await p.settle(200);
    const data = p.run(`(() => {
      const plan = lastWeekRender[2].values().next().value;
      const timing = catchupWeekTiming(plan);
      return {
        due: timing.group.get('1:5'),
        eligibility: timing.watch.has('1:5'),
        expected: new Date(2026,10,4,20).getTime()/1000
      };
    })()`);
    assert.equal(data.due, data.expected);
    assert.equal(data.eligibility, false);
  } finally { p.close(); }
});
