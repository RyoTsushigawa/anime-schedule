import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';

// The list sync (settings button; it no longer runs by itself) goes AniList → MyAnimeList only. Real case (24 Nov): shows only on MyAnimeList
// (never watched) were copied onto AniList, and a rewatch at episode 8 was overwritten with the completed count 24.
test('list sync: AniList is never written; MyAnimeList follows AniList, rewatches are left alone', async () => {
  const p = await openPage();
  try {
    p.window.saves = [];
    p.run(`
      const ani = { name: 'Ryo', token: 't' }, mal = { name: 'Ryo', provider: 'mal', token: 'm' };
      accounts = [ani, mal];
      const media = (id, idMal, t) => ({ id, idMal, title: { english: t } });
      anilist = async (q, vars) => /mutation/.test(q) ? (saves.push(['anilist', vars.mediaId, vars]), { SaveMediaListEntry: {} }) : ({ MediaListCollection: { lists: [{ entries: [
        { status: 'CURRENT', progress: 5, media: media(1, 101, 'Ahead on AniList') },
        { status: 'REPEATING', progress: 8, media: media(2, 102, 'Ace Attorney') },
        { status: 'CURRENT', progress: 3, media: media(4, 104, 'Only on AniList') }] }] } });
      MAL.list = async () => ({ entries: [
        { status: 'CURRENT', progress: 4, media: media(1, 101, 'Ahead on AniList') },
        { status: 'COMPLETED', progress: 24, media: media(2, 102, 'Ace Attorney') },
        { status: 'CURRENT', progress: 6, media: media(3, 103, 'Only on MyAnimeList') }] });
      MAL.save = async (account, id, vars) => { saves.push(['mal', id, vars]); return {}; };
      window.__done = reconcileListPair({ ani, mal, key: 'k' });
    `);
    await p.run('__done');
    const plain = JSON.parse(JSON.stringify(p.window.saves));
    assert.deepEqual(plain.map(s => s.slice(0, 2)).sort(), [['mal', -101], ['mal', -104]]);
    assert.deepEqual(plain.find(s => s[1] === -101)[2], { progress: 5 });
    assert.match(p.$('fullSyncStatus').textContent, /AniList bleibt unverändert/);
  } finally { p.close(); }
});
