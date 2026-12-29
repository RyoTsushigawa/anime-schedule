import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, MEDIA, sec } from './harness.mjs';
// Idea 6: a finale this week with a sequel AniList already knows → "Fortsetzung angekündigt" next to "Finale".
// Idea 48: the Discord message marks last episodes "(Finale)".
const finale = { ...MEDIA[1], episodes: 4 };
const sequel = { relations: { edges: [
  { relationType: 'PREQUEL', node: { id: 90, type: 'ANIME', format: 'TV', status: 'FINISHED', title: { english: 'Alpha Zero' }, startDate: {} } },
  { relationType: 'SEQUEL', node: { id: 91, type: 'ANIME', format: 'TV', status: 'NOT_YET_RELEASED', title: { english: 'Alpha Season 2' }, startDate: { year: 2027, month: 4 } } },
] } };
const open = media => openPage({ airings: [{ airingAt: sec(2026, 9, 28, 14), episode: 4, media: finale }], media: { 1: { episodes: 4, ...media } } });
const alpha = p => [...p.$('list').querySelectorAll('.row')].find(r => r.textContent.includes('Alpha EN'));

test('finale with an announced sequel: a link to it next to "Finale"', async () => {
  const p = await open(sequel);
  await new Promise(r => setTimeout(r, 50));
  const tag = alpha(p).querySelector('.sequel-tag');
  assert.ok(tag, 'tag shown');
  assert.equal(tag.textContent, 'Fortsetzung offiziell angekündigt');
  assert.match(tag.getAttribute('href'), /anilist\.co\/anime\/91$/);
  assert.match(tag.title, /Alpha Season 2 · April 2027/);
  p.close();
});
test('finale without a sequel: no tag', async () => {
  const p = await open({ relations: { edges: [] } });
  await new Promise(r => setTimeout(r, 50));
  assert.ok(alpha(p).textContent.includes('Finale'));
  assert.equal(alpha(p).querySelector('.sequel-tag'), null);
  p.close();
});
test('the Discord message marks the finale', async () => {
  const p = await open({ relations: { edges: [] } });
  const day = p.window.discordDay('2026-10-28');
  assert.ok(day, 'Wednesday rendered');
  assert.match(p.window.discordMessage(day), /\(Finale\)/);
  p.close();
});

test('fresh episode metadata supplies a finale and sequel when the morning airing snapshot has no total', async () => {
  const p = await openPage({
    airings: [{ airingAt: sec(2026, 9, 28, 14), episode: 4, media: { ...finale, episodes: null } }],
    media: { 1: { episodes: 4, ...sequel } }
  });
  try {
    await p.settle(100);
    assert.ok(alpha(p).textContent.includes('Finale'));
    assert.equal(alpha(p).querySelector('.sequel-tag')?.textContent, 'Fortsetzung offiziell angekündigt');
    assert.match(p.window.discordMessage(p.window.discordDay('2026-10-28')), /\(Finale\)/);
    assert.equal(p.run('knownEpisodes({ id: 187402, episodes: null })'), 13);
    assert.match(p.run('episodeTags([13], knownEpisodes({ id: 187402, episodes: null }))'), /Finale/);
    assert.equal(p.run('knownEpisodes({ id: 999999, episodes: null })'), null);
  } finally { p.close(); }
});

test('a cached negative sequel result expires after fifteen minutes instead of three days', async () => {
  const p = await openPage({
    airings: [{ airingAt: sec(2026, 9, 28, 14), episode: 4, media: finale }],
    media: { 1: { episodes: 4, ...sequel } },
    storage: { 'sequel:1': JSON.stringify({ time: sec(2026, 9, 28, 12) * 1000, sequel: null }) }
  });
  try {
    await p.settle(100);
    p.run('sequelOf.set(1, { time: Date.now() - 16 * 60000, sequel: null }); pendingSequels.clear(); checkingSequels.clear()');
    assert.equal(p.run('sequelTag({ id: 1, episodes: 4 }, [4])'), '');
    assert.equal(p.run('pendingSequels.has(1)'), true);
    await p.run('lookUpSequels()');
    assert.match(p.run('sequelTag({ id: 1, episodes: 4 }, [4])'), /Fortsetzung offiziell angekündigt/);
  } finally { p.close(); }
});

test('Secret Saint has a sourced unconfirmed report until an official sequel relation appears', async () => {
  const p = await openPage();
  try {
    await p.run('loadSequelReports()');
    assert.equal(p.run('sequelTag({ id: 187402, episodes: null }, [12])'), '');
    const report = p.run('sequelTag({ id: 187402, episodes: null }, [13])');
    assert.match(report, /Fortsetzung gemeldet \(inoffiziell\)/);
    assert.match(report, /2132520786275840123/);
    assert.match(report, /nicht offiziell bestätigt/);
    p.run("sequelOf.set(187402, { time: Date.now(), sequel: { id: 91, format: 'TV', title: 'Part 2', start: { year: 2027 } } })");
    assert.match(p.run('sequelTag({ id: 187402, episodes: null }, [13])'), /Fortsetzung offiziell angekündigt/);
  } finally { p.close(); }
});
