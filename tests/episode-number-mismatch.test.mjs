import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

test('known, different episode totals are displayed with both source names', async () => {
  const p = await openPage();
  try {
    assert.match(p.run('episodeNumberWarning({malEpisodeCount:13, anilistEpisodeCount:12, episodes:13})'), /AniList 12 · MAL 13/);
    for(const media of [{malEpisodeCount:0,episodes:12},{malEpisodeCount:12,anilistEpisodeCount:0,episodes:12},{malEpisodeCount:12,anilistEpisodeCount:12}, {episodes:12}])
      assert.equal(p.run('episodeNumberWarning('+JSON.stringify(media)+')'), '');
    assert.equal(p.run('MAL.episodeMismatch({malEpisodeCount:13,anilistEpisodeCount:12}).mal'),13);
  } finally { p.close(); }
});

test('a MAL list retains both reported totals and displays the warning in Catch-up', async () => {
  const p = await openPage({
    storage:{view:'catchup',soloPerson:'MaRyo',listProvider:'mal',malAccounts:JSON.stringify([{provider:'mal',name:'Tester',token:'test'}])},
    malList:{1:{progress:0,status:'watching'}},
    malNumEpisodes:{1:13}
  });
  try {
    await p.settle(500);
    const m = p.run('catchupById.get(1)?.m');
    assert.equal(m.malEpisodeCount,13);
    assert.equal(m.anilistEpisodeCount,12);
    assert.match(p.$('list').textContent,/Folgenzahl: AniList 12 · MAL 13/);
    assert.equal(p.malList[1].progress,0,'informational: no list write');
  } finally { p.close(); }
});
