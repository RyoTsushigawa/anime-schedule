import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { openPage } from './harness.mjs';
// "Anime hinzufügen" (app-addshow.js): only with Bearbeitungszugang; a show without AniList gets its own weekly airings

const CODE = 'mia-code-0123456789abcdefghij';
const editors = [{ name: 'Mia', hash: createHash('sha256').update(CODE).digest('hex'), at: '2026-10-20T10:00:00Z' }];
const own = { title: 'Der Schatten über Anlegion', link: 'https://www.youtube.com/@sparkasse', start: '2026-10-23', time: '18:00', episodes: 6, by: 'Mia' };
const csv = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Alpha,Alpha EN,C,Mi.,20:00,Ja,Ja',
  'Der Schatten über Anlegion,Der Schatten über Anlegion,Y,Fr.,18:00,Ja,Nein'].join('\n');
const sheets = { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: csv } };

test('the button is there only with Bearbeitungszugang', async () => {
  let p = await openPage({ config: { delaysUrl: 'https://delays.test' }, movesFile: { moves: [], editors } });
  try { assert.equal(p.$('addShowButton').hidden, true); } finally { p.close(); }
  p = await openPage({ config: { delaysUrl: 'https://delays.test' }, movesFile: { moves: [], editors }, storage: { editorCode: CODE } });
  try { assert.equal(p.$('addShowButton').hidden, false); } finally { p.close(); }
});

test('a show of its own is in the week: episode 2 a week after the first, with its YouTube link and no check mark', async () => {
  const p = await openPage({ sheets, movesFile: { moves: [], addedShows: [own] } });
  try {
    const row = [...p.$('list').querySelectorAll('.row')].find(r => /Anlegion/.test(r.textContent));
    assert.ok(row, 'Anlegion in the plan');
    assert.match(row.textContent, /Folge 2/);
    assert.match(row.textContent, /YouTube/);
    assert.equal(row.querySelector('.watch, [data-watch]'), null);
  } finally { p.close(); }
});

test('the dialog sends the row and the schedule to the helper, with the editor code', async () => {
  const p = await openPage({ sheets, config: { delaysUrl: 'https://delays.test' }, movesFile: { moves: [], editors }, storage: { editorCode: CODE },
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
    assert.equal(post?.editor, CODE);
    assert.deepEqual(post.addShow.row, { romaji: 'Neue Webserie', english: '', start: '31.10.2026', wo: 'Y', tag: 'Sa.', time: '19:30' });
    assert.equal(post.addShow.gid, '111');
    assert.deepEqual(post.addShow.added, { title: 'Neue Webserie', link: 'https://www.youtube.com/playlist?list=PL1', start: '2026-10-31', time: '19:30', episodes: 6 });
    assert.equal(p.$('addShowDlg').open, false);
  } finally { p.close(); }
});
