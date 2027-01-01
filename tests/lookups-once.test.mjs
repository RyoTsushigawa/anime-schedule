import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('a redraw while AniList still answers does not ask for the same show again', async () => {
  const page = await openPage();
  try {
    const { asked, again } = await page.run(`(async () => {
      let asked = 0, answer;
      anilist = () => { asked++; return new Promise(r => { answer = r; }); };
      const show = { romaji: 'Once Only' };
      nextFromAniList('987'); const next = lookUpNext();
      nextFromAniList('987');
      const nextWaiting = pendingNext.has('987');
      answer({ Page: { media: [] } }); await next;
      rewatchFor(show); const old = lookUpRewatches();
      rewatchFor({ ...show });
      const oldWaiting = pendingRewatch.size;
      answer({ Media: null }); await old;
      return { asked, again: [nextWaiting, oldWaiting, checkingNext.size, checkingRewatch.size] };
    })()`);
    assert.equal(asked, 2);
    assert.deepEqual([...again], [false, 0, 0, 0]);
  } finally {
    page.close();
  }
});
