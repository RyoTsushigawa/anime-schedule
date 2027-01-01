import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('Awards is linked from the tools menu', () => {
  const { window } = new JSDOM(read('index.html'));
  assert.ok(window.document.querySelector('#miscMenu a[href="awards.html"]'));
  window.close();
});

test('seasonal ballots isolate voters and seasons, persist choices, and share the selected ballot', async t => {
  const dom = new JSDOM(read('awards.html'), {
    url: 'https://schedule.example/awards.html', runScripts: 'outside-only'
  });
  const { window } = dom;
  t.after(() => window.close());
  const { document } = window;
  const byId = id => document.getElementById(id);
  const tabs = [{ gid: '1', name: 'Guckplan Sommer 2026' }, { gid: '2', name: 'Guckplan Herbst 2026' }];
  let completeOldRequest;
  let failLoad = false;
  window.loadTestPlan = tab => {
    if (failLoad) return Promise.reject(new Error('offline'));
    const plan = {
      people: ['Ryo', 'Mia'],
      shows: [{ romaji: 'Alpha', english: 'The Alpha' }, { romaji: 'Beta', english: 'Beta EN' }, { romaji: 'Hidden', hidden: true, votes: { Marvin: 'Nein', Mia: 'Default' } }, { romaji: 'Solo', english: 'Solo EN', hidden: true, votes: { Rei: 'Allein' } }]
    };
    if (tab === tabs[0]) return plan;
    return new Promise(resolve => { completeOldRequest = () => resolve(plan); });
  };
  window.testTabs = tabs;
  window.eval(`
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const guckplanTabs = async () => testTabs;
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
    const loadPlan = async tab => loadTestPlan(tab);
    ${read('common.js').match(/^const passing = [\s\S]*?^const notSaved = .*$/m)[0]}
    ${read('common.js').match(/^const memberLogin = [\s\S]*?^const isMember = .*$/m)[0]}
    const savedGroupCode = () => '';
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  await tick();
  const place = (category, i = 0) => byId('awardsBallot').querySelectorAll(`[data-category="${category}"] .awards-place :is(input, select)`)[i];
  const change = (field, value) => {
    field.value = value;
    field.dispatchEvent(new window.Event('change'));
  };
  // 29 categories in groups, three places each; the choices are the visible shows
  assert.equal(byId('awardsBallot').querySelectorAll('fieldset').length, 29);
  assert.equal(byId('awardsBallot').querySelectorAll('[data-category="best"] .awards-points').length, 3);
  assert.equal(byId('awardsBallot').querySelector('[data-category="group"] .awards-hint').textContent, 'Alle Figuren eines Anime zusammen');
  assert.deepEqual([...byId('awardsList-show').options].map(o => o.value), ['Beta EN', 'Solo EN', 'The Alpha'], 'hidden rows someone watched (Allein) count, all-Nein ones not');
  change(place('best'), 'The Alpha');
  // a dropdown of the eligible shows only; a show already on another place is not taken
  assert.deepEqual([...place('best', 1).options].map(o => o.value), ['', 'Beta EN', 'Solo EN', 'The Alpha']);
  change(place('best', 1), 'The Alpha');
  assert.ok(place('best', 1).classList.contains('bad'));
  change(place('best', 1), 'Beta EN');
  assert.ok(!place('best', 1).classList.contains('bad'));
  assert.match(byId('awardsProgress').textContent, /1 von 29/);
  change(byId('awardsPerson'), 'Mia');
  assert.equal(place('best').value, '');
  change(byId('awardsPerson'), 'Ryo');
  assert.equal(place('best').value, 'The Alpha');

  change(byId('awardsSeason'), '2');
  assert.equal(byId('awardsCopy').disabled, true);
  change(byId('awardsSeason'), '1');
  completeOldRequest();
  await tick();
  assert.equal(place('best').value, 'The Alpha');

  change(byId('awardsSeason'), '2');
  completeOldRequest();
  await tick();
  assert.equal(place('best').value, '');
  change(byId('awardsSeason'), '1');
  await tick();
  assert.equal(place('best', 1).value, 'Beta EN');

  byId('awardsCopy').click();
  await tick();
  assert.equal(byId('awardsManual').hidden, false);
  assert.match(byId('awardsText').value, /Sommer 2026 · Ryo\nAnime der Season: 12 The Alpha · 10 Beta EN/);
  change(place('best'), '');
  change(place('best', 1), '');
  assert.equal(byId('awardsCopy').disabled, true);
  assert.equal(byId('awardsManual').hidden, true);

  failLoad = true;
  change(byId('awardsSeason'), '2');
  await tick();
  assert.equal(place('best'), undefined);
  assert.match(byId('awardsStatus').textContent, /konnte nicht geladen werden/);
});

test('shared voting: who voted shows before Auflösen; then the Eurovision show and the points', async t => {
  const dom = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  const { window } = dom;
  t.after(() => window.close());
  const { document } = window;
  const byId = id => document.getElementById(id);
  // a tiny votes helper: ballots stay here until reveal; Ceddl candidates are collected
  const ballots = new Map(); let open = true, ties; const calls = []; let ceddl = [];
  window.fetch = async (url, options = {}) => {
    const u = new URL(url, 'https://schedule.example/'); calls.push((options.method || 'GET') + ' ' + u.pathname);
    const reply = data => ({ ok: true, status: 200, json: async () => data });
    if (u.host !== 'votes.test') return { ok: false, status: 404, json: async () => ({}) };
    if (u.pathname === '/awards') return reply({ season: u.searchParams.get('season'), revealed: !open, voters: [...ballots.keys()],
      ...(!open && { ballots: [...ballots.values()], ties }) });
    if (u.pathname === '/awards/ceddl' && !options.body) return reply({ candidates: ceddl });
    const body = JSON.parse(options.body);
    if (u.pathname === '/awards/ceddl') { ceddl = [...ceddl, { id: 'c' + ceddl.length, name: body.name, anime: body.anime, by: body.by }]; return reply({ ok: true, candidates: ceddl }); }
    if (u.pathname === '/awards/ballot') { ballots.set(body.person, { person: body.person, picks: body.picks }); return reply({ ok: true }); }
    if (u.pathname === '/awards/reveal') { open = false; return reply({ ok: true }); }
    throw Error('unexpected ' + url);
  };
  window.confirm = () => true;
  window.askConfirm = async () => true;
  window.eval(`
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const config = async () => ({ previewVotesUrl: 'https://votes.test/' });
    const guckplanTabs = async () => [{ gid: '2', name: 'Guckplan Herbst 2026' }];
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
    const loadPlan = async () => ({ people: ['MaRyo', 'Mia', 'Rei'], shows: [{ romaji: 'Alpha', english: 'The Alpha' }, { romaji: 'Beta', english: 'Beta EN' }, { romaji: 'Gamma', english: 'Gamma EN' }] });
    const memberHeaders = (own = {}) => own;
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  const tick = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
  await tick();
  const place = (category, i = 0) => byId('awardsBallot').querySelectorAll(`[data-category="${category}"] .awards-place :is(input, select)`)[i];
  const vote = async (person, picks) => {
    byId('awardsPerson').value = person; byId('awardsPerson').dispatchEvent(new window.Event('change'));
    picks.forEach((value, i) => { place('best', i).value = value; place('best', i).dispatchEvent(new window.Event('change')); });
    byId('awardsSubmit').click(); await tick();
  };
  assert.equal(byId('awardsGroup').hidden, false);
  assert.equal(byId('awardsReveal').disabled, true);
  // the shared MaRyo column: Marvin and Ryo each vote
  assert.deepEqual([...byId('awardsPerson').options].map(o => o.value), ['Marvin', 'Ryo', 'Mia', 'Rei']);
  // Ceddl of the Year: a candidate collected now can get points later
  assert.equal(byId('awardsCeddl').hidden, false);
  byId('awardsCeddlName').value = 'Anya Forger'; byId('awardsCeddlAnime').value = 'Spy x Family';
  byId('awardsCeddlAdd').click(); await tick();
  assert.match(byId('awardsCeddlList').textContent, /Anya Forger/);
  assert.deepEqual([...byId('awardsList-ceddl').options].map(o => o.value), ['Anya Forger (Spy x Family)']);
  // the ballot's Ceddl place is free text with the candidates as suggestions (characters without a name too)
  const ceddlField = document.querySelector('[data-category="ceddl"] .awards-place input');
  assert.equal(ceddlField?.getAttribute('list'), 'awardsList-ceddl');
  ceddlField.value = 'Der Busfahrer aus Folge 3'; ceddlField.dispatchEvent(new window.Event('input', { bubbles: true })); ceddlField.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(ceddlField.classList.contains('bad'), false);
  await vote('Marvin', ['The Alpha', 'Beta EN', 'Gamma EN']);
  await vote('Ryo', ['The Alpha', 'Gamma EN']);
  await vote('Mia', ['Beta EN', 'The Alpha']);
  await vote('Rei', ['Beta EN']);
  assert.match(byId('awardsStatus').textContent, /Rei abgegeben/);
  assert.deepEqual(ballots.get('Ryo').picks, { best: ['The Alpha', 'Gamma EN'] });
  assert.match(byId('awardsGroup').textContent, /✓ Marvin.*✓ Ryo.*✓ Mia.*✓ Rei/s);
  assert.equal(byId('awardsResults').hidden, true);
  byId('awardsReveal').click(); await tick();
  assert.equal(byId('awardsResults').hidden, false);
  assert.equal(byId('awardsBallot').hidden, true);
  assert.equal(byId('awardsCeddl').hidden, true);
  // points: The Alpha 12+12+10 = 34, Beta EN 10+12+12 = 34, Gamma 8+10 = 18; the tie: both have two 12s and
  // one 10, so A–Z decides
  const best = [...byId('awardsResultGrid').querySelectorAll('.awards-result')].find(c => /Anime der Season/.test(c.textContent));
  assert.deepEqual([...best.querySelectorAll('li')].map(li => li.textContent), ['Beta EN34 Punkte', 'The Alpha34 Punkte', 'Gamma EN18 Punkte']);
  assert.match(byId('awardsBallotsList').textContent, /Anime der Season34Beta ENMia\u00a012 · Rei\u00a012 · Marvin\u00a010/);
  // the show: "Anime der Season" is last; step through it voter by voter
  const pick = byId('awardsShowPick');
  pick.value = String([...pick.options].findIndex(o => o.text === 'Anime der Season'));
  pick.dispatchEvent(new window.Event('change'));
  assert.equal(pick.options[pick.options.length - 1].text, 'Anime der Season');
  assert.match(byId('awardsShowLine').textContent, /Stimme für Stimme wachsen die Türme/);
  // beat by beat: the points, the pause before every 12, the drum roll; the winner only at the very end
  const lines = [];
  for (let i = 0; i < 40 && !byId('awardsShowSkip').disabled; i++) {
    assert.equal(byId('awardsShowBoard').querySelector('li.winner'), null);
    byId('awardsShowSkip').click();
    lines.push(byId('awardsShowLine').textContent);
  }
  assert.ok(lines.some(l => /unsere 12 Punkte gehen an …“/.test(l)) && lines.some(l => /unsere 12 Punkte gehen an … (Beta EN|The Alpha)!“/.test(l)));
  assert.equal(byId('awardsStage').dataset.scene, 'winner');
  assert.equal(byId('awardsShowBoard').querySelectorAll('li').length, 3);
  assert.ok(byId('awardsShowBoard').querySelector('li.winner'));
  assert.equal(byId('awardsShowNext').textContent, 'Zum Abschluss ▸');
  // both tied shows have two 12s and one 10: the name decides, and the show says so
  assert.match(byId('awardsShowLine').textContent, /Gleichstand mit 34 Punkten: Beta EN gewinnt nach dem Alphabet/);
  // the end of the evening: prizes per anime; from there back to the start, which runs by itself and can be paused
  byId('awardsShowNext').click();
  assert.equal(byId('awardsStage').dataset.scene, 'end');
  assert.match(byId('awardsShowBoard').textContent, /Beta EN\d/);
  assert.match(byId('awardsShowLine').textContent, /Bester Riecher: .+-mal 12 Punkten/);
  byId('awardsShowNext').click();
  assert.equal(byId('awardsShowNext').textContent, 'Show starten');
  byId('awardsShowNext').click();
  assert.equal(byId('awardsShowNext').textContent, 'Pause');
  byId('awardsShowNext').click();
  assert.equal(byId('awardsShowNext').textContent, 'Weiterlaufen');
  pick.value = String(pick.options.length - 1);
  pick.dispatchEvent(new window.Event('change'));
  assert.ok(calls.includes('POST /awards/reveal'));
  // a tie goes to more 12s in the show too, as in the results
  ballots.clear();
  ballots.set('Marvin', { person: 'Marvin', picks: { best: ['Gamma EN', 'Beta EN', 'The Alpha'] } });
  ballots.set('Ryo', { person: 'Ryo', picks: { best: ['Gamma EN', 'Delta', 'The Alpha'] } });
  ballots.set('Mia', { person: 'Mia', picks: { best: ['Beta EN', 'Delta', 'The Alpha'] } });
  await window.eval('loadShared()'); await tick();
  byId('awardsShowAll').click();
  assert.equal(byId('awardsShowBoard').querySelector('li.winner').textContent, 'Gamma EN24');
  assert.match(byId('awardsShowLine').textContent, /Gleichstand mit 24 Punkten: Gamma EN gewinnt mit mehr 12ern \(2 zu 0\)\./);
  // the other ways a category plays (race, duel, cards, records) end with the same winner and tell nobody before
  for (const b of ballots.values()) b.picks = Object.fromEntries(['sequel', 'action', 'romance', 'soundtrack'].map(id => [id, b.picks.best]));
  await window.eval('loadShared()'); await tick();
  for (const [id, format] of [['Beste Fortsetzung', 'race'], ['Bester Action-Anime', 'duel'], ['Beste Romanze', 'cards'], ['Bester Soundtrack', 'records']]) {
    pick.value = String([...pick.options].findIndex(o => o.text === id));
    pick.dispatchEvent(new window.Event('change'));
    assert.equal(byId('awardsStage').dataset.format, format);
    const readable = () => [...byId('awardsShowBoard').querySelectorAll('li:not([aria-hidden="true"]) span')].map(x => x.textContent);
    for (let i = 0; i < 40 && !byId('awardsShowSkip').disabled; i++) {
      assert.equal(byId('awardsShowBoard').querySelector('li.winner'), null, id);
      if (format === 'cards' || format === 'records') assert.ok(!readable().includes('Gamma EN'), 'face down until the end');
      byId('awardsShowSkip').click();
    }
    assert.equal(byId('awardsShowBoard').querySelector('li.winner').textContent, 'Gamma EN24', id);
  }
  // still level: the group rating decided, or the win is shared; the co-winner stays face down until the end too
  for (const [person, title] of [['Marvin', 'Beta EN'], ['Mia', 'The Alpha']]) ballots.get(person).picks = { romance: [title], comedy: [title], action: [title] };
  ballots.get('Ryo').picks = { romance: ['', 'Gamma EN'] };
  ties = {
    comedy: { winners: ['The Alpha'], ratings: { 'Beta EN': 71, 'The Alpha': 80 } },
    romance: { winners: ['Beta EN', 'The Alpha'], ratings: { 'Beta EN': 71, 'The Alpha': 71 } },
    action: { winners: ['Beta EN', 'The Alpha'], ratings: { 'Beta EN': 71, 'The Alpha': null } }
  };
  await window.eval('loadShared()'); await tick();
  for (const [id, winners, line] of [
    ['Beste Comedy', ['The Alpha'], /auch 12er und 10er sind gleich: Eure Wertung entscheidet für The Alpha \(80 zu 71\)\./],
    ['Beste Romanze', ['Beta EN', 'The Alpha'], /Beta EN und The Alpha teilen sich den Sieg, auch eure Wertung ist gleich \(71\)\./],
    ['Bester Action-Anime', ['Beta EN', 'The Alpha'], /teilen sich den Sieg\.$/]
  ]) {
    pick.value = String([...pick.options].findIndex(o => o.text === id));
    pick.dispatchEvent(new window.Event('change'));
    for (let i = 0; i < 40 && !byId('awardsShowSkip').disabled; i++) {
      if (id === 'Beste Romanze') assert.ok(![...byId('awardsShowBoard').querySelectorAll('li:not([aria-hidden="true"]) span')].some(x => winners.includes(x.textContent)));
      byId('awardsShowSkip').click();
    }
    assert.deepEqual([...byId('awardsShowBoard').querySelectorAll('li.winner span')].map(x => x.textContent).sort(), winners, id);
    assert.match(byId('awardsShowLine').textContent, line);
    const card = [...byId('awardsResultGrid').querySelectorAll('.awards-result')].find(c => c.querySelector('h3').textContent === id);
    assert.deepEqual([...card.querySelectorAll('li.winner span')].map(x => x.textContent), winners);
  }
  // "Wer hat was gewählt?": everyone per category with who gave what, or one person's ballot
  const cards = () => Object.fromEntries([...byId('awardsBallotsList').querySelectorAll('section')].map(c =>
    [c.querySelector('h4').textContent, [...c.querySelectorAll('li')].map(li => (li.className ? '*' : '') + li.textContent.replaceAll('\u00a0', ' '))]));
  const who = name => [...byId('awardsBallotsWho').children].find(x => x.textContent === name);
  assert.deepEqual(cards()['Beste Romanze'], ['*12Beta ENMarvin 12', '*12The AlphaMia 12', '10Gamma ENRyo 10']);
  who('Ryo').click();
  assert.equal(who('Ryo').getAttribute('aria-pressed') ?? who('Ryo').ariaPressed, 'true');
  assert.deepEqual(cards(), { 'Beste Romanze': ['10Gamma EN'] });
  who('Alle').click();
  assert.equal(Object.keys(cards()).length, 3);
});

test('N84 Ruhmeshalle: only revealed seasons, their winners, and who picked winners most', async t => {
  const dom = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  const { window } = dom;
  t.after(() => window.close());
  const byId = id => window.document.getElementById(id);
  const data = {
    'Herbst 2026': { revealed: true, voters: ['Ryo', 'Mia', 'Rei'], ballots: [
      { person: 'Ryo', picks: { best: 'Frieren', opening: 'Dandadan' } },
      { person: 'Mia', picks: { best: 'Frieren', opening: 'Gachiakuta' } },
      { person: 'Rei', picks: { best: 'Dandadan', opening: 'Dandadan' } }] },
    'Winter 2027': { revealed: false, voters: ['Ryo'] },
  };
  window.fetch = async url => ({ ok: true, status: 200, json: async () => data[new URL(url).searchParams.get('season')] || { revealed: false, voters: [] } });
  window.eval(`
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const config = async () => ({ previewVotesUrl: 'https://votes.test/' });
    const guckplanTabs = async () => [{ gid: '3', name: 'Guckplan Winter 2027' }, { gid: '2', name: 'Guckplan Herbst 2026' }];
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
    const loadPlan = async () => ({ people: ['Ryo', 'Mia', 'Rei'], shows: [{ romaji: 'Frieren', english: 'Frieren' }] });
    const memberHeaders = (own = {}) => own;
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  const tick = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
  await tick();
  const hall = byId('awardsHall');
  assert.equal(hall.hidden, false);
  hall.open = true; hall.dispatchEvent(new window.Event('toggle'));
  await tick();
  const seasons = [...byId('awardsHallBody').querySelectorAll('.awards-hall-season h3')].map(h => h.textContent);
  assert.deepEqual(seasons, ['Herbst 2026']);
  assert.match(byId('awardsHallBody').textContent, /Anime der Season\s*Frieren/);
  assert.match(byId('awardsHallBody').textContent, /Bestes Opening\s*Dandadan/);
  assert.match(byId('awardsHallBody').querySelector('.awards-hall-note').textContent, /Ryo \(2\), Mia \(1\), Rei \(1\)/);
});

test('only for yourself: your AniList login picks and confirms you; without AniList a PIN; the proof goes along', async t => {
  const dom = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  const { window } = dom;
  t.after(() => window.close());
  const byId = id => window.document.getElementById(id);
  window.localStorage.setItem('anilistAccounts', JSON.stringify([{ name: 'RyoTsushigawa', token: 'ryo-token' }]));
  const sent = [];
  window.fetch = async (url, options = {}) => {
    const u = new URL(url, 'https://schedule.example/');
    const reply = data => ({ ok: true, status: 200, json: async () => data });
    if (u.pathname.endsWith('wrapped-profiles.json')) return reply({ MaRyo: [{ provider: 'anilist', name: 'RyoTsushigawa' }, { provider: 'anilist', name: 'MilkyWay95' }] });
    if (u.host !== 'votes.test') return { ok: false, status: 404, json: async () => ({}) };
    if (u.pathname === '/awards') return reply({ revealed: false, voters: [] });
    if (u.pathname === '/awards/ceddl') return reply({ candidates: [] });
    if (u.pathname === '/awards/ballot') { sent.push({ person: JSON.parse(options.body).person, headers: options.headers }); return reply({ ok: true }); }
    throw Error('unexpected ' + url);
  };
  window.eval(`
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const config = async () => ({ previewVotesUrl: 'https://votes.test/' });
    const guckplanTabs = async () => [{ gid: '2', name: 'Guckplan Herbst 2026' }];
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
    const loadPlan = async () => ({ people: ['MaRyo', 'Rei'], shows: [{ romaji: 'Alpha', english: 'The Alpha' }] });
    const discordLogin = () => null;
    ${read('identity.js')}
    const memberHeaders = (own = {}) => own;
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  const tick = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };
  await tick();
  assert.equal(byId('awardsPerson').value, 'Ryo', 'your own name first');
  assert.match(byId('awardsIdentity').textContent, /Ryo, bestätigt über AniList \(RyoTsushigawa\)/);
  const best = byId('awardsBallot').querySelector('[data-category="best"] .awards-place :is(input, select)');
  best.value = 'The Alpha'; best.dispatchEvent(new window.Event('change'));
  byId('awardsSubmit').click(); await tick();
  assert.deepEqual(sent.map(s => [s.person, s.headers['X-AniList-Token']]), [['Ryo', 'ryo-token']]);
  // Marvin's account isn't in this browser: connect AniList, no PIN
  byId('awardsPerson').value = 'Marvin'; byId('awardsPerson').dispatchEvent(new window.Event('change')); await tick();
  assert.match(byId('awardsIdentity').textContent, /Nicht angemeldet: Marvin hat AniList milkyway95 hinterlegt/);
  assert.equal(byId('awardsSubmit').disabled, true);
  // Rei has no AniList: a PIN
  byId('awardsPerson').value = 'Rei'; byId('awardsPerson').dispatchEvent(new window.Event('change')); await tick();
  const pin = byId('awardsIdentity').querySelector('input[type="password"]');
  assert.ok(pin);
  const b2 = byId('awardsBallot').querySelector('[data-category="best"] .awards-place :is(input, select)');
  b2.value = 'The Alpha'; b2.dispatchEvent(new window.Event('change'));
  assert.equal(byId('awardsSubmit').disabled, true, 'not before the PIN');
  pin.value = 'rei-pin'; byId('awardsIdentity').querySelector('button').click(); await tick();
  assert.match(byId('awardsIdentity').textContent, /PIN für Rei ist in diesem Browser gemerkt/);
  assert.equal(byId('awardsSubmit').disabled, false);
  byId('awardsSubmit').click(); await tick();
  assert.deepEqual(sent.at(-1), { person: 'Rei', headers: sent.at(-1).headers });
  assert.equal(sent.at(-1).headers['X-Person-Pin'], 'rei-pin');
  assert.equal(sent.at(-1).headers['X-AniList-Token'], undefined);  // an invalid pick (here the same show on a second place) is marked and holds back "Stimme abgeben" until changed
  const second = byId('awardsBallot').querySelectorAll('[data-category="best"] .awards-place :is(input, select)')[1];
  second.value = 'The Alpha'; second.dispatchEvent(new window.Event('change'));
  assert.match(byId('awardsBallot').querySelector('[data-category="best"] .awards-bad:not([hidden])')?.textContent, /Schon auf einem anderen Platz/);
  assert.match(byId('awardsProgress').textContent, /1 ungültig/);
  assert.equal(byId('awardsSubmit').disabled, true);
  assert.equal(byId('awardsNextBad').hidden, false);
  second.value = ''; second.dispatchEvent(new window.Event('change'));
  assert.equal(byId('awardsSubmit').disabled, false);
});

test('signed out: the page says how to sign in; name and PIN are remembered, then it loads again', async t => {
  const dom = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  const { window } = dom;
  t.after(() => window.close());
  const byId = id => window.document.getElementById(id);
  const codes = [];
  window.fetch = async (url, options = {}) => {
    const u = new URL(url, 'https://schedule.example/');
    const reply = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
    if (u.pathname.endsWith('wrapped-profiles.json')) return reply({});
    if (u.host !== 'votes.test') return reply({}, 404);
    codes.push(options.headers?.['X-Person-Pin'] || '');
    if (options.headers?.['X-Person-Pin'] !== 'rei-pin') return reply({ error: 'Nicht angemeldet: auf der Hauptseite AniList oder MyAnimeList verbinden.' }, 401);
    if (u.pathname === '/awards/ceddl') return reply({ candidates: [] });
    return reply({ revealed: false, voters: ['Rei'] });
  };
  const common = read('common.js');
  window.eval(`
    ${common.slice(common.indexOf('// The old group code of the votes helper'), common.indexOf('const esc = s =>'))}
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const config = async () => ({ previewVotesUrl: 'https://votes.test/' });
    const guckplanTabs = async () => [{ gid: '2', name: 'Guckplan Herbst 2026' }];
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
    const loadPlan = async () => ({ people: ['Rei'], shows: [{ romaji: 'Alpha', english: 'The Alpha' }] });
    ${common.match(/^const passing = [\s\S]*?^const notSaved = .*$/m)[0]}
    ${read('identity.js')}
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  const tick = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
  await tick();
  const [name, pin] = byId('awardsIdentity').querySelectorAll('.sign-in input');
  assert.ok(pin, byId('awardsIdentity').textContent);
  assert.match(byId('awardsIdentity').textContent, /Nicht angemeldet: mit Discord, auf der Hauptseite AniList oder MyAnimeList verbinden/);
  name.value = 'Rei'; pin.value = 'rei-pin';
  byId('awardsIdentity').querySelector('.sign-in button.primary').click();
  await tick();
  assert.equal(window.localStorage.getItem('personPin:Rei'), 'rei-pin', 'remembered on this device');
  assert.match(byId('awardsGroup').textContent, /✓ Rei/);
  assert.equal(codes.at(-1), 'rei-pin');
});

test('U59 Auslassen and U54 deadline: skipped categories are sent apart; a closed vote disables Abgeben', async t => {
  const dom = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  const { window } = dom;
  t.after(() => window.close());
  const { document } = window;
  const byId = id => document.getElementById(id);
  let sent = null, closed = false;
  window.fetch = async (url, options = {}) => {
    const u = new URL(url, 'https://schedule.example/');
    const reply = data => ({ ok: true, status: 200, json: async () => data });
    if (u.host !== 'votes.test') return { ok: false, status: 404, json: async () => ({}) };
    if (u.pathname === '/awards') return reply({ season: u.searchParams.get('season'), revealed: false, voters: sent ? ['Rei'] : [], closesAt: '2026-12-31T23:00:00.000Z', closed });
    if (u.pathname === '/awards/ceddl') return reply({ candidates: [] });
    if (u.pathname === '/awards/ballot') { sent = JSON.parse(options.body); return reply({ ok: true }); }
    throw Error('unexpected ' + url);
  };
  window.eval(`
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const config = async () => ({ previewVotesUrl: 'https://votes.test/' });
    const guckplanTabs = async () => [{ gid: '2', name: 'Guckplan Herbst 2026' }];
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
    const loadPlan = async () => ({ people: ['Rei'], shows: [{ romaji: 'Alpha', english: 'The Alpha' }] });
    const memberHeaders = (own = {}) => own;
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  const tick = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };
  await tick();
  assert.match(byId('awardsGroup').textContent, /Abstimmen bis Do\., 31\. Dez\./);
  const cat = id => byId('awardsBallot').querySelector(`[data-category="${id}"]`);
  const best = cat('best').querySelector('.awards-place :is(input, select)');
  best.value = 'The Alpha'; best.dispatchEvent(new window.Event('change'));
  // skipping keeps typed picks but they don't count
  const villain = cat('villain'), skip = villain.querySelector('.awards-skip input');
  villain.querySelector('.awards-place :is(input, select)').value = 'The Alpha';
  villain.querySelector('.awards-place :is(input, select)').dispatchEvent(new window.Event('change'));
  skip.checked = true; skip.dispatchEvent(new window.Event('change'));
  assert.ok(villain.classList.contains('skipped'));
  assert.equal(villain.querySelector('.awards-place :is(input, select)').disabled, true);
  assert.match(byId('awardsProgress').textContent, /1 von \d+ Kategorien ausgefüllt · 1 ausgelassen · \d+ offen/);
  byId('awardsSubmit').click(); await tick();
  assert.deepEqual(sent.picks, { best: ['The Alpha'] });
  assert.deepEqual(sent.skipped, ['villain']);
  // the draft remembers the skip
  const draft = JSON.parse(window.localStorage.getItem(Object.keys(window.localStorage).find(k => k.startsWith('seasonal-awards:'))));
  assert.deepEqual(draft._skipped, ['villain']);
  // after the next season started: closed, Abgeben off, Auflösen still there
  closed = true;
  byId('awardsSeason').dispatchEvent(new window.Event('change')); await tick();
  assert.match(byId('awardsGroup').textContent, /Abstimmung geschlossen seit Fr\., 1\. Jan\./);
  assert.equal(byId('awardsSubmit').disabled, true);
  assert.equal(byId('awardsReveal').disabled, false);
});

test('a 2-cour show counts in both seasons, like a split one: only Überraschung and neue Serie where it starts, Finale where it ends', async t => {
  const { window } = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  t.after(() => window.close());
  window.testTabs = [{ gid: '2', name: 'Guckplan Herbst 2026' }];
  window.eval(`
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const guckplanTabs = async () => testTabs;
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace('Guckplan ', '');
    const loadPlan = async () => ({ people: ['Ryo'], shows: [] });
    ${read('common.js').match(/^const passing = [\s\S]*?^const notSaved = .*$/m)[0]}
    ${read('common.js').match(/^const memberLogin = [\s\S]*?^const isMember = .*$/m)[0]}
    const savedGroupCode = () => '';
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
    window.testHook = (titles, info) => { nominees = new Map(titles.map(t => [norm(t), t])); showInfo = new Map(info); return optionsFor; };
  `);
  const hook = window.testHook(['Regular', 'Two Cour', 'Carried'], [
    ['Regular', { stage: '', sequel: false, genres: [] }], ['Two Cour', { stage: 'start', sequel: true, genres: [] }], ['Carried', { stage: 'end', sequel: true, genres: [] }]]);
  const optionsFor = kind => [...hook(kind)];
  assert.deepEqual(optionsFor(undefined), ['Regular', 'Two Cour', 'Carried'], 'Anime der Season, Animation …: both seasons');
  assert.deepEqual(optionsFor('end'), ['Regular', 'Carried'], 'Bestes Finale: where it ends');
  assert.deepEqual(optionsFor('start'), ['Regular', 'Two Cour'], 'Größte Überraschung: where it starts');
  assert.deepEqual(optionsFor('new'), ['Regular'], 'Beste neue Serie: the first part only, and no sequels');
  assert.deepEqual(optionsFor('sequel'), ['Two Cour', 'Carried'], 'Beste Fortsetzung: both seasons');
  assert.deepEqual(optionsFor('genre:Action'), ['Regular', 'Two Cour', 'Carried']);
  assert.deepEqual(optionsFor('theme:OP'), ['Regular', 'Two Cour', 'Carried'], 'songs change between the cours: both seasons');
  const chars = window.testHook(['Show'], [['Show', { stage: '', genres: [], chars: [
    { name: 'Hero', role: 'MAIN', gender: 'Male' }, { name: 'Heroine', role: 'MAIN', gender: 'Female' }, { name: 'Unknown', role: 'SUPPORTING' }] }]]);
  assert.deepEqual([...chars('char:Female')], ['Heroine (Show)', 'Unknown (Show)'], 'Best Waifu: everyone but AniList\'s "Male"');
  assert.deepEqual([...chars('char:Male')], ['Hero (Show)', 'Unknown (Show)'], 'Best Husbando: everyone but AniList\'s "Female"');
  assert.deepEqual([...chars('char:MAIN')], ['Hero (Show)', 'Heroine (Show)']);
  assert.equal(chars('char').length, 3, 'Bester Bösewicht: every character');
});

test('yearly awards: Jahr 2026 gathers the year\'s Guckpläne, is open until January 7 and sends its own ballot', async t => {
  const dom = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  const { window } = dom;
  t.after(() => window.close());
  const { document } = window;
  const byId = id => document.getElementById(id);
  let sent = null;
  window.fetch = async (url, options = {}) => {
    const u = new URL(url, 'https://schedule.example/');
    const reply = data => ({ ok: true, status: 200, json: async () => data });
    if (u.host !== 'votes.test') return { ok: false, status: 404, json: async () => ({}) };
    if (u.pathname === '/awards') return reply({ season: u.searchParams.get('season'), revealed: false, voters: [], closesAt: '2027-01-07T23:00:00.000Z', closed: false });
    if (u.pathname === '/awards/ceddl') return reply({ candidates: { 'Winter 2026': [{ id: 'w', name: 'Bär', anime: 'Alpha', by: 'Rei' }],
      'Herbst 2026': [{ id: 'h', name: 'bär', anime: 'Alpha', by: 'Ryo' }, { id: 'i', name: 'Koch' }], 'Jahr 2026': [{ id: 'j', name: 'Hund' }] }[u.searchParams.get('season')] || [] });
    if (u.pathname === '/awards/ballot') { sent = JSON.parse(options.body); return reply({ ok: true }); }
    throw Error('unexpected ' + url);
  };
  window.eval(`
    const $ = id => document.getElementById(id);
    const markSeasonDone = () => {};
    const ownPersonIn = people => (typeof Identity !== 'undefined' ? Identity.myPeople() : []).find(p => people.includes(p)) || '';
    const flashCopied = () => {};
    const retrySoon = () => {};
    const showLoading = (box, shape, text) => { if (box) box.textContent = text; };
    const SHEET_ID = 'test-sheet';
    const norm = value => value.toLowerCase();
    const config = async () => ({ previewVotesUrl: 'https://votes.test/' });
    const guckplanTabs = async () => [...['Frühling', 'Sommer', 'Herbst'].map((s, i) => ({ gid: String(i + 1), name: 'Guckplan ' + s + ' 2026' })), { gid: '4', name: 'Aniplan Winter 2026' }];
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[2]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => String(t?.name || '').replace(/^(Guck|Ani)plan /, '');
    const loadPlan = async tab => { if (tab.name.includes(window.failing || '-')) throw Error('offline'); return { people: ['Rei'], shows: [{ romaji: tab.name, english: tab.name + ' EN' }] }; };
    const memberHeaders = (own = {}) => own;
    ${read('common.js').match(/async function helperCall[\s\S]*?\n}\n/)[0]}
    ${read('awards-core.js')}
    ${read('awards.js')}
  `);
  const tick = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
  await tick();
  const season = byId('awardsSeason');
  assert.ok([...season.options].some(o => o.textContent === 'Jahr 2026'), 'the year is offered');
  season.value = 'year:2026'; season.dispatchEvent(new window.Event('change')); await tick();
  assert.equal(document.querySelector('h1').textContent, 'Jahres-Anime-Awards');
  assert.match(byId('awardsGroup').textContent, /Abstimmen bis Do\., 7\. Jan\./);
  assert.deepEqual([...byId('awardsList-show').options].map(o => o.value).sort(), ['Aniplan Winter 2026 EN', 'Guckplan Frühling 2026 EN', 'Guckplan Herbst 2026 EN', 'Guckplan Sommer 2026 EN'], 'every season of the year, Winter 2026 too (its tab is still called Aniplan)');
  assert.doesNotMatch(byId('awardsStatus').textContent, /Nicht geladen/);
  const best = byId('awardsBallot').querySelector('[data-category="best"] .awards-place :is(input, select)');
  best.value = 'Guckplan Frühling 2026 EN'; best.dispatchEvent(new window.Event('change'));
  assert.equal(byId('awardsSubmit').disabled, false);
  byId('awardsSubmit').click(); await tick();
  assert.equal(sent.season, 'Jahr 2026');
  assert.deepEqual(sent.picks, { best: ['Guckplan Frühling 2026 EN'] });
  // the Ceddl candidates of the year's seasons come along, each once; only the year's own can be removed here
  assert.deepEqual([...byId('awardsList-ceddl').options].map(o => o.value).sort(), ['Hund', 'Koch', 'bär (Alpha)']);
  assert.deepEqual([...document.querySelectorAll('[data-ceddl-remove]')].map(b => b.dataset.ceddlRemove), ['j']);
  // a season that does not load is named, the others still count
  window.failing = 'Sommer';
  season.dispatchEvent(new window.Event('change')); await tick();
  assert.match(byId('awardsStatus').textContent, /Nicht geladen: Sommer 2026\./);
  assert.equal(byId('awardsList-show').options.length, 3);
});

test('yearly awards keep the rules: genre and new/sequel by title, shows without AniList data apart; typing searches a list', async t => {
  const { window } = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  t.after(() => window.close());
  const { document } = window;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.onclose?.(); };
  window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ status: {} }) });
  window.failSeason = ''; window.failChars = false; window.requests = 0;
  const show = (id, romaji, genres, prequel, more) => ({ id, startDate: { year: 2026, month: 1 }, episodes: 12, ...more, title: { romaji }, genres, relations: { edges: prequel ? [{ relationType: 'PREQUEL' }] : [] },
    characters: { edges: [{ role: 'MAIN', node: { name: { full: 'Held ' + id } } }] } });
  window.answer = { WINTER2026: [show(1, 'Kaiyuu no Hajimari', ['Action'], true), show(9, 'Serie Extra', ['Comedy'], false)], SUMMER2026: [show(2, 'Sommerliebe Anime', ['Romance'], false), show(5, 'Dauerlaeufer', ['Drama'], false, { startDate: { year: 2026, month: 10 }, episodes: 24 })],
    FALL2025: [show(3, 'Vorjahr Laeufer', ['Comedy'], false), show(8, 'Nur im Vorjahr', ['Action'], false)] };
  window.asked = [];
  window.film = show(7, 'Kinofilm', ['Action'], false, { format: 'MOVIE', episodes: 1, startDate: { year: 2026, month: 8 } });
  window.eval(`
    const $ = id => document.getElementById(id);
    const ownPersonIn = () => '';
    const retrySoon = (box, load) => { window.retry = load; };
    const showLoading = () => {};
    const savedCovers = async () => [];
    const SHEET_ID = 'test-sheet';
    const norm = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
    const anilist = async (q, v) => { requests++; if (!v) { if (failChars) throw Error('429'); return Object.fromEntries([...q.matchAll(/(m\\d+): Media/g)].map(([, k]) => [k, { characters: { edges: [{ role: 'SUPPORTING', node: { name: { full: 'Yuuji ' + k } } }] } }])); } if (v.season === failSeason) throw Error('weg'); if (v.from) { asked.push([v.from, v.to]); return { Page: { media: v.from < 20260900 ? [film] : [] } }; } return { Page: { pageInfo: {}, media: answer[v.season + v.year] || [] } }; };
    const guckplanTabs = async () => [{ gid: '2', name: 'Guckplan Sommer 2026' }, { gid: '1', name: 'Guckplan Winter 2026' }];
    ${read('common.js').match(/function withYears[\s\S]*?\n}\n/)[0]}
    const tabFor = tabs => tabs[0]; const closingTab = tabFor, closingQuarter = () => "";
    const pickSeason = () => {};
    const tabSeason = t => t.name.replace('Guckplan ', '');
    const titles = { 1: ['Kaiyu no Hajimari', 'Vorjahr Laeufer', 'Unbekannt', 'Verschollen Season 2'], 2: ['Sommerliebe Anime'] };
    const loadPlan = async tab => ({ people: ['Ryo'], shows: titles[tab.gid].map(romaji => ({ romaji })) });
    ${read('awards-core.js')}
    ${read('awards.js')}
    window.draftKey = () => ballotKey();
    window.forget = () => { infoParts.clear(); localStorage.clear(); };
  `);
  const tick = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r)); };
  await tick();
  const season = document.getElementById('awardsSeason');
  const open = async () => { season.value = 'year:2026'; season.dispatchEvent(new window.Event('change')); await tick(); };
  const pick = id => document.querySelector(`[data-category="${id}"] .awards-place select`);
  const choices = id => [...pick(id).options].filter(o => o.value).map(o => (o.parentElement.label ? '*' : '') + o.value).sort();
  await open();
  assert.deepEqual(choices('action'), ['*Kinofilm', '*Unbekannt', '*Verschollen Season 2', 'Kaiyu no Hajimari']);
  assert.deepEqual(choices('romance'), ['*Unbekannt', '*Verschollen Season 2', 'Sommerliebe Anime']);
  assert.deepEqual(choices('new'), ['*Dauerlaeufer', '*Kinofilm', '*Serie Extra', '*Unbekannt', 'Sommerliebe Anime'], 'not what began the year before');
  assert.ok(choices('best').includes('Vorjahr Laeufer') && !choices('best').includes('*Nur im Vorjahr'), 'the season before only helps to recognise a show');
  assert.ok(choices('finale').includes('Vorjahr Laeufer') && !choices('finale').includes('*Dauerlaeufer'), 'Bestes Finale: what ends this year');
  assert.deepEqual([...pick('best').querySelectorAll('optgroup')].map(g => g.label), ['Filme', 'Weitere aus dem Jahr']);
  assert.deepEqual([...window.asked[0]], [20260701, 20260932].map((d, i) => (i ? d : d - 1)), 'a season asks for its own films');
  assert.deepEqual([...window.asked[1]], [20260100, 20261232]);
  assert.deepEqual(choices('sequel'), ['*Unbekannt', 'Kaiyu no Hajimari', 'Verschollen Season 2']);

  // typing on the field opens its list with the search; Enter takes the first hit
  const field = pick('best'), search = document.getElementById('awardsPickSearch');
  field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 's' }));
  assert.equal(search.value, 's');
  search.value = 'anime sommer'; search.dispatchEvent(new window.Event('input'));
  assert.deepEqual([...document.querySelectorAll('#awardsPickList [data-index]')].map(r => r.textContent), ['Sommerliebe Anime']);
  search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
  assert.equal(field.value, 'Sommerliebe Anime');
  assert.equal(document.getElementById('awardsPickDlg').open, false);
  // a character is found by its anime too
  pick('protagonist').closest('.awards-pick').click();
  search.value = 'kaiyu'; search.dispatchEvent(new window.Event('input'));
  assert.deepEqual([...document.querySelectorAll('#awardsPickList [data-index]')].map(r => r.textContent), ['Held 1']);

  // AniList stops answering halfway: the rules of the seasons already there stay, and the page says so
  window.forget(); window.failSeason = 'WINTER';
  await open();
  assert.match(document.getElementById('awardsStatus').textContent, /nicht alles geliefert/);
  assert.ok(!choices('action').includes('Sommerliebe Anime') && choices('action').includes('*Kaiyu no Hajimari'));
  assert.ok(!choices('best').includes('*Kinofilm'), 'the film is not there yet');
  // picks from shows that didn't load stay as they are: not red, not in the way of "Stimme abgeben"
  const draftKey = window.draftKey();
  const bad = () => [...document.querySelectorAll('.awards-place.bad')].map(r => r.closest('fieldset').dataset.category);
  window.localStorage.setItem(draftKey, JSON.stringify({ best: ['Kinofilm'], protagonist: ['Held 7 (Kinofilm)'], couple: ['Held 1 (Kaiyu no Hajimari) × Held 7 (Kinofilm)'] }));
  await open();
  assert.deepEqual(bad(), []);
  assert.equal(pick('protagonist').value, 'Held 7 (Kinofilm)');
  // the next try asks only for what is missing, and further characters that failed once come later
  window.answer.SUMMER2026[0].characters.pageInfo = { hasNextPage: true };
  window.forget(); window.failSeason = 'FALL'; window.failChars = true;
  await open();
  window.failSeason = ''; window.requests = 0;
  await window.retry(); await tick();
  assert.equal(window.requests, 2, 'the season before and the characters, not the seasons and films already here');
  assert.ok(choices('best').includes('*Kinofilm'));
  assert.match(document.getElementById('awardsStatus').textContent, /nicht alles geliefert/);
  window.failChars = false;
  await window.retry(); await tick();
  assert.equal(document.getElementById('awardsStatus').textContent, '');
  // everything is here now: only what really breaks a rule is red
  window.localStorage.setItem(draftKey, JSON.stringify({ best: ['Kinofilm'], sequel: ['Kinofilm'], protagonist: ['Held 7 (Kinofilm)'] }));
  await open();
  assert.deepEqual(bad(), ['sequel']);
  pick('villain').closest('.awards-pick').click();
  search.value = 'yuji'; search.dispatchEvent(new window.Event('input'));
  assert.deepEqual([...document.querySelectorAll('#awardsPickList [data-index]')].map(r => r.textContent), ['Yuuji m2'], 'long vowels are found either way');
  document.getElementById('awardsPickDlg').close();
  // everything is kept: opening the year again asks nothing
  window.requests = 0;
  await open();
  assert.equal(window.requests, 0);
});
