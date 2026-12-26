import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
// Bestes Opening / Ending: the songs from AnimeThemes (by AniList id) in the dropdown, grouped by show; a show
// without known songs stays pickable by its title; the songs can be heard as a playlist first
const theme = (type, sequence, title, artist, audio) => ({ type, sequence, slug: type + sequence,
  song: { title: { romaji: title }, staff: [{ artist: { name: { main: artist } } }] },
  entries: [{ nsfw: true, videos: { nodes: [{ audio: { link: 'https://a.animethemes.moe/nsfw.ogg' } }] } }, { nsfw: false, videos: { nodes: [{ audio: null }, { audio: { link: audio } }] } }] });
async function page(t, down = [], aniList = null, more = [], before = () => {}) {
  const dom = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  const { window } = dom; t.after(() => window.close());
  const asked = [];
  window.aniList = aniList; // a promise AniList's answer waits for
  window.down = down; // addresses that don't answer
  window.fetch = async (url, options = {}) => {
    const u = new URL(url, 'https://schedule.example/'), reply = data => ({ ok: true, status: 200, json: async () => data });
    if (u.pathname.endsWith('streams-de.json')) return reply({ status: { 101: { titles: ['Alpha', 'The Alpha'] }, 102: { titles: ['Beta', 'Beta EN'] } } });
    if (u.host === 'votes.test') return reply(u.pathname === '/awards' ? window.votes : {});
    if (u.host === 'graphql.anilist.co') return reply({ data: { Page: { media: [] } } });
    if (u.host.endsWith('animethemes.moe')) {
      const { query, variables } = JSON.parse(options.body);
      asked.push(u.host + ' ' + query.match(/anime: (\w+)/)[1] + ' ' + [...variables.ids].sort());
      if (window.down.includes(u.host)) return { ok: false, status: 503, json: async () => ({}) };
      if (window.down.includes('error ' + u.host)) return reply({ data: null, errors: [{ message: 'Unknown field' }] });
      return reply({ data: { anime: [{ resources: { nodes: [{ site: 'MAL', externalId: 102 }, { site: 'ANILIST', externalId: 101 }] }, themes: [
        theme('ED', 1, 'Ending Song', 'Singer B', 'https://a.animethemes.moe/Alpha-ED1.ogg'),
        theme('OP', 1, 'Opening Song', 'Singer A', 'https://a.animethemes.moe/Alpha-OP1.ogg')] }, ...more] } });
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  before(window);
  window.eval(`
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const config = async () => (window.votes ? { previewVotesUrl: 'https://votes.test' } : {});
    const memberHeaders = (own = {}) => own;
    const anilist = async () => (await window.aniList, { Page: { media: [] } });
    const guckplanTabs = async () => [{ gid: '2', name: 'Guckplan Herbst 2026' }];
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0];
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
    const loadPlan = async () => ({ people: ['Mia'], shows: [{ romaji: 'Alpha', english: 'The Alpha' }, { romaji: 'Beta', english: 'Beta EN' }] });
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
  return { window, doc: window.document, asked };
}
test('openings in the dropdown by show, a show without songs by title, an earlier title pick stays valid', async t => {
  const { doc, asked } = await page(t);
  assert.deepEqual(asked, ['rs.animethemes.moe filterAnimeByExternalSite 101,102'], 'all shows in one request');
  const select = doc.querySelector('[data-category="opening"] .awards-place select');
  const groups = [...select.querySelectorAll('optgroup')].map(g => [g.label, [...g.children].map(o => o.textContent)]);
  assert.deepEqual(groups, [['The Alpha', ['OP1 „Opening Song“ – Singer A']], ['Ohne Songdaten', ['Beta EN']]]);
  select.value = 'The Alpha – OP1 „Opening Song“'; select.dispatchEvent(new doc.defaultView.Event('change'));
  assert.equal(select.classList.contains('bad'), false);
  const ending = doc.querySelector('[data-category="ending"] .awards-place select');
  assert.ok([...ending.options].some(o => o.value === 'The Alpha – ED1 „Ending Song“'));
  // a pick from before the songs were known (just the show) is still accepted
  ending.value = 'Beta EN'; ending.dispatchEvent(new doc.defaultView.Event('change'));
  assert.equal(ending.classList.contains('bad'), false);
});
test('the playlist: openings or endings, a tap plays it and the next one follows', async t => {
  const { doc } = await page(t);
  const box = doc.getElementById('awardsListen');
  assert.equal(box.hidden, false);
  const tracks = () => [...doc.querySelectorAll('#awardsTracks [data-track]')].map(b => b.textContent);
  assert.deepEqual(tracks(), ['The Alpha · OP1„Opening Song“ – Singer A']);
  box.querySelector('[data-listen="ED"]').click();
  assert.deepEqual(tracks(), ['The Alpha · ED1„Ending Song“ – Singer B']);
  doc.querySelector('#awardsTracks [data-track]').click();
  assert.equal(doc.getElementById('awardsAudio').getAttribute('src'), 'https://a.animethemes.moe/Alpha-ED1.ogg');
  assert.ok(doc.querySelector('#awardsTracks button.playing'));
});

test('the documented address does not answer or no longer knows a field: the other one is asked', async t => {
  for (const down of ['rs.animethemes.moe', 'error rs.animethemes.moe']) {
    const { asked, doc } = await page(t, [down]);
    assert.deepEqual(asked, ['rs.animethemes.moe filterAnimeByExternalSite 101,102', 'graphql.animethemes.moe findAnimeByExternalSite 101,102']);
    assert.equal(doc.querySelectorAll('.awards-listen-here').length, 2);
  }
});
test('no songs: Bestes Opening / Ending say so and offer another try', async t => {
  const { window, doc } = await page(t, ['rs.animethemes.moe', 'graphql.animethemes.moe']);
  const box = doc.querySelector('[data-category="opening"] .awards-songs');
  assert.match(box.textContent, /konnten nicht geladen werden/);
  window.down = [];
  box.querySelector('button').click();
  assert.match(box.textContent, /werden geladen/);
  for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
  assert.equal(doc.querySelector('[data-category="opening"] .awards-songs').textContent, '♫ Openings anhören');
});
test('the playlist opens right at Bestes Opening / Ending and goes back above the ballot', async t => {
  const { doc } = await page(t);
  const box = doc.getElementById('awardsListen'), ballot = doc.getElementById('awardsBallot');
  doc.querySelector('[data-category="ending"] .awards-listen-here').click();
  assert.ok(ballot.contains(box) && box.open);
  assert.match(doc.getElementById('awardsTracks').textContent, /ED1/);
  doc.getElementById('awardsPerson').onchange();
  assert.ok(ballot.contains(box), 'still there after the ballot is drawn anew');
  const season = doc.getElementById('awardsSeason');
  season.dispatchEvent(new doc.defaultView.Event('change'));
  assert.ok(doc.getElementById('awardsListen') && !ballot.contains(box));
  for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r)); // let the season finish loading
});
test('AniList takes long: the songs (or that they failed) show without waiting for it', async t => {
  const never = new Promise(() => {});
  const { doc, asked } = await page(t, [], never);
  assert.equal(asked.length, 1);
  assert.equal(doc.querySelectorAll('.awards-listen-here').length, 2);
  assert.ok(doc.querySelector('[data-category="opening"] option[value*="Opening Song"]'));
  const failed = await page(t, ['rs.animethemes.moe', 'graphql.animethemes.moe'], never);
  assert.match(failed.doc.querySelector('[data-category="opening"] .awards-songs').textContent, /konnten nicht geladen werden/);
});
test('the player: play, next, back, pause; looking at the endings keeps the openings running', async t => {
  const beta = { resources: { nodes: [{ site: 'ANILIST', externalId: 102 }] }, themes: [theme('OP', 1, 'Second', 'Singer C', 'https://a.animethemes.moe/Beta-OP1.ogg')] };
  const { window, doc } = await page(t, [], null, [beta]);
  const audio = doc.getElementById('awardsAudio'), q = act => doc.querySelector(`[data-player="${act}"]`);
  let paused = true;
  Object.defineProperty(audio, 'paused', { get: () => paused });
  audio.play = async () => { paused = false; audio.dispatchEvent(new window.Event('play')); };
  audio.pause = () => { paused = true; audio.dispatchEvent(new window.Event('pause')); };
  const now = () => doc.getElementById('awardsNow').textContent;
  assert.equal(q('next').disabled, true);
  q('play').click();
  assert.match(now(), /Beta EN · OP1 „Second“ – Singer C/);
  assert.equal(q('play').title, 'Pause');
  doc.querySelector('[data-listen="ED"]').click();
  q('next').click();
  assert.match(now(), /The Alpha · OP1 „Opening Song“/);
  assert.equal(q('next').disabled, true, 'the last one');
  audio.currentTime = 10;
  q('back').click();
  assert.equal(audio.currentTime, 0);
  assert.match(now(), /The Alpha/, 'first to the start of the song');
  q('back').click();
  assert.match(now(), /Beta EN/);
  q('play').click();
  assert.equal(q('play').title, 'Abspielen');
  audio.dispatchEvent(new window.Event('ended'));
  assert.match(now(), /The Alpha/, 'the next one follows');
  audio.dispatchEvent(new window.Event('error'));
  assert.match(now(), /nicht abspielen/);
  doc.getElementById('awardsSeason').dispatchEvent(new window.Event('change'));
  assert.equal(now(), 'Noch kein Song gewählt', 'another season stops it');
  for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
});
const draftKey = 'seasonal-awards:' + JSON.stringify(['test-sheet', '2', 'Mia']);
const betaTwo = { resources: { nodes: [{ site: 'ANILIST', externalId: 102 }] }, themes: [
  theme('OP', 1, 'First', 'Singer C', 'https://a.animethemes.moe/Beta-OP1.ogg'), theme('OP', 2, 'Second', 'Singer C', 'https://a.animethemes.moe/Beta-OP2.ogg')] };
test('a title picked before the songs were known becomes its only song; with several the page asks which', async t => {
  const { window, doc } = await page(t, [], null, [betaTwo], w =>
    w.localStorage.setItem(draftKey, JSON.stringify({ opening: ['The Alpha', 'Beta EN'] })));
  const box = doc.querySelector('[data-category="opening"]'), selects = box.querySelectorAll('.awards-place select');
  assert.equal(selects[0].value, 'The Alpha – OP1 „Opening Song“');
  assert.equal(selects[1].value, 'Beta EN');
  const which = box.querySelector('.awards-which');
  assert.deepEqual([...which.querySelectorAll('button')].map(b => b.textContent), ['OP1 „First“', 'OP2 „Second“']);
  which.querySelectorAll('button')[1].click();
  assert.equal(selects[1].value, 'Beta EN – OP2 „Second“');
  assert.equal(box.querySelector('.awards-which'), null);
  assert.deepEqual(JSON.parse(window.localStorage.getItem(draftKey)).opening,
    ['The Alpha – OP1 „Opening Song“', 'Beta EN – OP2 „Second“']);
});
test("the show plays the winner's song once the winner stands, not before", async t => {
  const { window, doc } = await page(t, [], null, [betaTwo], w => {
    w.votes = { revealed: true, voters: ['Mia', 'Ryo'], ballots: [
      { person: 'Mia', picks: { best: ['The Alpha'], opening: ['Beta EN – OP2 „Second“', 'The Alpha – OP1 „Opening Song“'] } },
      { person: 'Ryo', picks: { opening: ['Beta EN – OP2 „Second“'] } }] };
    w.HTMLMediaElement.prototype.play = async function () { this.dispatchEvent(new w.Event('play')); };
    w.HTMLMediaElement.prototype.pause = () => {};
  });
  const song = doc.getElementById('awardsShowSong'), audio = doc.getElementById('awardsAudio'), next = doc.getElementById('awardsShowNext');
  assert.match(doc.getElementById('awardsShowCat').textContent, /Bestes Opening/);
  next.click(); next.click();
  assert.equal(song.hidden, true, 'one vote is still to come');
  assert.equal(audio.getAttribute('src'), null);
  next.click();
  assert.equal(audio.getAttribute('src'), 'https://a.animethemes.moe/Beta-OP2.ogg');
  assert.equal(song.hidden, false);
  assert.match(song.textContent, /OP2 „Second“/);
  next.click();
  assert.equal(song.hidden, true, 'the next category stops it');
  assert.equal(doc.getElementById('awardsNow').textContent, 'Noch kein Song gewählt');
  doc.getElementById('awardsShowAll').click();
  assert.equal(song.hidden, true, 'Anime der Season has no song');
});
