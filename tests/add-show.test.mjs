import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// "Anime hinzufügen" (app-addshow.js): only with Bearbeitungsrechte; a show without AniList gets its own weekly airings

// Belly signed in with AniList (BelmontGabriel in "Wer ist wer"), an editor
const editors = [{ person: 'Belly', at: '2026-10-20T10:00:00Z' }];
const belly = { anilistAccounts: JSON.stringify([{ name: 'BelmontGabriel', token: 'belly-token' }]) };
const own = { title: 'Der Schatten über Anlegion', link: 'https://www.youtube.com/@sparkasse', start: '2026-10-23', time: '18:00', episodes: 6, by: 'Mia' };
const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja',
  'Der Schatten über Anlegion,Der Schatten über Anlegion,Y,Fr.,18:00,Ja,Nein'].join('\n');
const sheets = { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: csv } };

test('the button is there only with Bearbeitungsrechte', async () => {
  let p = await openPage({ config: { delaysUrl: 'https://delays.test' }, movesFile: { moves: [], editors: [] }, storage: belly });
  try { assert.equal(p.$('addShowButton').hidden, true); } finally { p.close(); }
  p = await openPage({ config: { delaysUrl: 'https://delays.test' }, movesFile: { moves: [], editors }, storage: belly });
  try { assert.equal(p.$('addShowButton').hidden, false); } finally { p.close(); }
});

test('a show of its own is in the week: episode 2 a week after the first, with its YouTube link and a check mark kept in this browser', async () => {
  const p = await openPage({ sheets, movesFile: { moves: [], addedShows: [own] } });
  try {
    const row = [...p.$('list').querySelectorAll('.row')].find(r => /Anlegion/.test(r.textContent));
    assert.ok(row, 'Anlegion in the plan');
    assert.match(row.textContent, /Folge 2/);
    assert.match(row.textContent, /YouTube/);
    assert.equal(row.querySelector('[data-media]'), null, 'nothing sent to a list');
    assert.equal(row.querySelector('[data-added-watch]')?.dataset.addedEpisode, '2');
  } finally { p.close(); }
});

test('the dialog sends the row and the schedule to the helper, signed in', async () => {
  const p = await openPage({ sheets, config: { delaysUrl: 'https://delays.test' }, movesFile: { moves: [], editors }, storage: belly,
    delaysReply: op => ({ updated: new Date().toISOString(), moves: [], editors, addedShows: [op.addShow.added] }) });
  try {
    await p.click(p.$('addShowButton'));
    assert.equal(p.$('addShowDlg').open, true);
    await p.click(p.$('addShowManual'));
    p.$('addShowName').value = 'Neue Webserie';
    p.$('addShowLink').value = 'https://www.youtube.com/playlist?list=PL1';
    p.$('addShowStart').value = '2026-10-31';
    p.$('addShowTime').value = '19:30';
    p.$('addShowEpisodes').value = '6';
    await p.click(p.$('addShowSave'), 300);
    const post = p.state.delayPosts?.at(-1);
    assert.equal(post?.editor, undefined, 'no code goes along');
    assert.deepEqual(post.addShow.row, { romaji: 'Neue Webserie', english: '', start: '31.10.2026', wo: 'Y', tag: 'Sa.', time: '19:30' });
    assert.equal(post.addShow.gid, '111');
    assert.deepEqual(post.addShow.added, { title: 'Neue Webserie', link: 'https://www.youtube.com/playlist?list=PL1', start: '2026-10-31', time: '19:30', episodes: 6 });
    assert.equal(p.$('addShowDlg').open, false);
  } finally { p.close(); }
});

test('Catch-up: open episodes of a show of its own, ticked off in this browser', async () => {
  const storage = { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'x' }]), anilistActive: 'Tester', anilistUser: 'Tester' };
  const p = await openPage({ sheets, storage, movesFile: { moves: [], addedShows: [{ ...own, start: '2026-10-16' }] } });
  try {
    await p.click(p.$('viewCatchup'), 300);
    const row = () => [...p.$('list').querySelectorAll('.row')].find(r => /Anlegion/.test(r.textContent));
    assert.ok(row(), 'Anlegion in Catch-up');
    assert.match(row().textContent, /2 offen/);
    const tick = row().querySelector('[data-added-watch]');
    assert.equal(tick.dataset.addedEpisode, '2');
    await p.click(tick, 300);
    assert.equal(row(), undefined, 'caught up');
    assert.ok(Object.values(JSON.parse(p.window.localStorage.getItem('addedProgress:v1:' + p.window.eval('ownPerson()')))).includes(2));
  } finally { p.close(); }
});

test('with an AniList page a show of its own ticks on the list as usual, and its title links there', async () => {
  const storage = { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'x' }]), anilistActive: 'Tester', anilistUser: 'Tester' };
  const p = await openPage({ sheets, storage, profiles: { MaRyo: [{ provider: 'anilist', name: 'Tester' }] }, movesFile: { moves: [], addedShows: [{ ...own, anilistId: 777, malId: 555 }] } });
  try {
    const row = [...p.$('list').querySelectorAll('.row')].find(r => /Anlegion/.test(r.textContent));
    assert.equal(row.querySelector('.title a').getAttribute('href'), 'https://anilist.co/anime/777');
    assert.equal(row.querySelector('.watch[data-media]')?.dataset.media, '777');
    assert.equal(row.querySelector('[data-added-watch]'), null);
  } finally { p.close(); }
});

test('the dialog takes AniList and MAL links for a show entered by hand', async () => {
  const p = await openPage({ sheets, config: { delaysUrl: 'https://delays.test' }, movesFile: { moves: [], editors }, storage: belly,
    delaysReply: op => ({ updated: new Date().toISOString(), moves: [], editors, addedShows: [op.addShow.added] }) });
  try {
    await p.click(p.$('addShowButton'));
    await p.click(p.$('addShowManual'));
    p.$('addShowName').value = 'Webserie';
    p.$('addShowAniList').value = 'https://anilist.co/anime/123/Webserie/';
    p.$('addShowMal').value = 'https://myanimelist.net/anime/456';
    p.$('addShowStart').value = '2026-10-31';
    p.$('addShowTime').value = '19:30';
    p.$('addShowEpisodes').value = '6';
    await p.click(p.$('addShowSave'), 300);
    const added = p.state.delayPosts?.at(-1)?.addShow.added;
    assert.equal(added.anilistId, 123);
    assert.equal(added.malId, 456);
  } finally { p.close(); }
});
