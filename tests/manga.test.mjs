import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const wait = () => new Promise(r => setTimeout(r, 20));
const title = (id, links = []) => ({
  id, title: { romaji: '<b>Titel ' + id + '</b>', english: null }, coverImage: { large: 'https://s4.anilist.co/' + id + '.jpg' },
  chapters: null, status: 'RELEASING', countryOfOrigin: 'KR', siteUrl: 'https://anilist.co/manga/' + id, externalLinks: links
});
async function open(answer, storage = {}, malAnswer = () => null) {
  const { window } = new JSDOM(read('manga.html').replace(/<script[^>]*><\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.test/' });
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  window.malCalls = [];
  window.mal = malAnswer;
  window.calls = [];
  window.answer = answer;
  window.eval(read('common.js') + '\nanilist = async (query, vars, token) => { calls.push({ query, vars, token }); return answer(vars, query); };\n' +
    'const MAL = { mangaList: async a => mal("list", a), mangaOf: async (a, id) => mal("one", a, id) || null, saveManga: async (a, id, e) => { malCalls.push([a.name, id, e]); return mal("save", a, id, e) || e; } };\n' + read('manga.js'));
  await wait();
  return { window, $: id => window.document.getElementById(id) };
}
const pageOf = (media, hasNextPage = false) => ({ Page: { pageInfo: { hasNextPage }, media }, GenreCollection: ['Action', 'Hentai', 'Drama'], ExternalLinkSourceCollection: [{ id: 209, language: 'German' }, { id: 42, language: 'English' }] });

test('titles are escaped, link to a German provider first, and later pages are added', async () => {
  const links = [
    { site: 'Info', url: 'https://info.test', type: 'INFO' },
    { site: 'Bad', url: 'javascript:alert(1)', type: 'STREAMING', language: 'German' },
    { site: 'EN', url: 'https://en.test', type: 'STREAMING', language: 'English' },
    { site: 'DE', url: 'https://de.test', type: 'STREAMING', language: 'German' }
  ];
  const { window, $ } = await open(v => pageOf([title(v.page, v.page === 1 ? links : [])], v.page === 1));
  assert.equal($('mangaList').querySelector('b'), null);
  assert.equal($('mangaList').querySelector('.manga-actions a').getAttribute('href'), 'https://de.test');
  assert.deepEqual([...$('mangaGenre').options].map(o => o.value), ['', 'Action', 'Drama']);
  $('mangaMore').click();
  await wait();
  assert.equal($('mangaList').children.length, 2);
  assert.equal($('mangaList').children[1].querySelector('.manga-actions a'), null);
  assert.equal($('mangaMore').hidden, true);
  assert.doesNotMatch(window.calls[1].query, /GenreCollection/);
});

test('saving a title puts it in the Merkliste; an empty one asks AniList nothing', async () => {
  const { window, $ } = await open(() => pageOf([title(7)]));
  $('mangaSaved').click();
  await wait();
  assert.equal(window.calls.length, 1);
  assert.match($('mangaState').textContent, /Noch nichts gemerkt/);
  $('mangaAll').click();
  await wait();
  $('mangaList').querySelector('[data-save]').click();
  assert.equal(window.localStorage.getItem('mangaSaved'), '[7]');
  $('mangaSaved').click();
  await wait();
  assert.deepEqual([...window.calls.at(-1).vars.ids], [7]);
});

test('a slow older answer never replaces a newer one, and a failure offers a retry', async () => {
  let first;
  const { window, $ } = await open(() => new Promise(r => (first = r)));
  window.answer = () => pageOf([title(2)]);
  $('mangaSort').dispatchEvent(new window.Event('change'));
  await wait();
  first(pageOf([title(1)]));
  await wait();
  assert.equal($('mangaList').querySelector('[data-save]').dataset.save, '2');
  window.answer = () => { throw new Error('weg'); };
  $('mangaSort').dispatchEvent(new window.Event('change'));
  await wait();
  assert.ok($('mangaState').querySelector('.retry-soon'));
  window.close();
});

const ANI = { name: 'Ani', token: 'fixture-a' }, MALACC = { name: 'Mal', token: 'fixture-m', provider: 'mal' };
const answering = media => (vars, query) => (/^mutation/.test(query) ? { SaveMediaListEntry: { progress: vars.progress, status: vars.status } } : pageOf(media()));

test('without an account nothing can be tracked', async () => {
  const { $ } = await open(() => pageOf([title(1)]));
  assert.equal($('mangaList').querySelector('.manga-track'), null);
  assert.equal($('mangaMine').hidden, true);
  assert.match($('mangaAccount').textContent, /^Nicht angemeldet:/);
});

test('+1 saves to AniList and to the linked MAL account; the last chapter completes the title', async () => {
  const media = () => [{ ...title(5), idMal: 50, chapters: 3, status: 'FINISHED', mediaListEntry: { progress: 1, status: 'CURRENT' } }];
  const { window, $ } = await open(answering(media), {
    anilistAccounts: [ANI], malAccounts: [MALACC], listSyncPairs: { 'anilist:Ani': { target: 'mal:Mal', enabled: true } }
  });
  const plus = () => $('mangaList').querySelector('[data-next]');
  plus().click();
  assert.equal(plus().disabled, true, 'no second click while saving');
  await wait();
  const saved = window.calls.at(-1);
  assert.deepEqual({ ...saved.vars }, { id: 5, progress: 2, status: 'CURRENT' });
  assert.equal(saved.token, 'fixture-a');
  assert.deepEqual(JSON.parse(JSON.stringify(window.malCalls)), [['Mal', 50, { progress: 2, status: 'CURRENT' }]]);
  plus().click();
  await wait();
  assert.equal(window.calls.at(-1).vars.status, 'COMPLETED');
  assert.equal(plus().disabled, true);
});

test('a refused save keeps the old number, an invalid one is never sent', async () => {
  const media = () => [{ ...title(5), idMal: 50, mediaListEntry: { progress: 4, status: 'CURRENT' } }];
  const { window, $ } = await open((v, q) => { if (/^mutation/.test(q)) throw new Error('nein'); return pageOf(media()); }, { anilistAccounts: [ANI] });
  const input = () => $('mangaList').querySelector('[data-read]');
  const type = value => { input().value = value; input().dispatchEvent(new window.Event('change', { bubbles: true })); };
  type('9');
  await wait();
  assert.equal(input().value, '4');
  assert.match($('mangaNote').textContent, /Nicht gespeichert/);
  const before = window.calls.length;
  type('-1'); type('2.5'); type('');
  await wait();
  assert.equal(window.calls.length, before);
  assert.equal(input().value, '4');
});

test('a MAL account shows its own progress and its list', async () => {
  const media = () => [{ ...title(5), idMal: 50 }, title(6)];
  const { window, $ } = await open(answering(media), { malAccounts: [MALACC] }, what => (what === 'list' ? new Map([[50, { progress: 8, status: 'PAUSED' }]]) : null));
  assert.equal($('mangaList').querySelector('[data-read]').value, '8');
  assert.equal($('mangaList').querySelectorAll('.manga-track').length, 1, 'no MAL id, no tracking');
  assert.equal(window.calls[0].token, undefined);
  $('mangaMine').click();
  await wait();
  assert.deepEqual([...window.calls.at(-1).vars.malIds], [50]);
});

test('the MAL helper passes on only checked manga changes', async t => {
  const { default: helper } = await import('../workers/mal-helper/index.js');
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => { sent.push([String(url), init.method, String(init.body)]); return Response.json({ status: 'reading', num_chapters_read: 3 }); });
  const env = { MAL_CLIENT_ID: 'x', MAL_CLIENT_SECRET: 'x', SESSIONS: { get: async () => ({ access: 'a', expires: Date.now() + 1e7, renewed: Date.now() }), put() {} } };
  const put = body => helper.fetch(new Request('https://mal.test/manga/50', { method: 'PUT', headers: { Origin: 'https://ryotsushigawa.github.io', Authorization: 'Bearer ' + 'a'.repeat(64) }, body: JSON.stringify(body) }), env);
  const good = { status: 'reading', num_chapters_read: 3, is_rereading: false };
  for (const bad of [{ ...good, score: 3 }, { ...good, status: 'x' }, { ...good, num_chapters_read: -1 }, { ...good, is_rereading: 'no' }, null])
    assert.equal((await put(bad)).status, 400);
  assert.equal(sent.length, 0);
  assert.equal((await put(good)).status, 200);
  assert.equal((await helper.fetch(new Request('https://mal.test/manga/50', { headers: { Origin: 'https://ryotsushigawa.github.io', Authorization: 'Bearer ' + 'a'.repeat(64) } }), env)).status, 200);
  assert.equal(sent.pop()[0], 'https://api.myanimelist.net/v2/manga/50?fields=my_list_status');
  assert.deepEqual(sent, [['https://api.myanimelist.net/v2/manga/50/my_list_status', 'PATCH', 'status=reading&num_chapters_read=3&is_rereading=false']]);
});

test('the linked account keeps its entry when it is already further', async () => {
  const media = () => [{ ...title(5), idMal: 50, mediaListEntry: { progress: 9, status: 'CURRENT' } }];
  const run = async (theirs, value) => {
    const { window, $ } = await open(answering(media), {
      anilistAccounts: [ANI], malAccounts: [MALACC], listSyncPairs: { 'anilist:Ani': { target: 'mal:Mal', enabled: true } }
    }, what => (what === 'one' ? theirs : null));
    const input = $('mangaList').querySelector('[data-read]');
    input.value = value;
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
    await wait();
    assert.equal(window.calls.at(-1).vars.progress, value, 'the own account is always saved');
    return { sent: window.malCalls.length, note: $('mangaNote').textContent };
  };
  const ahead = await run({ progress: 120, status: 'COMPLETED' }, 10);
  assert.equal(ahead.sent, 0);
  assert.match(ahead.note, /MAL ist schon weiter \(Kapitel 120\)/);
  assert.equal((await run({ progress: 120, status: 'CURRENT' }, 8)).sent, 0, 'nor does a correction pull it down');
  assert.equal((await run({ progress: 10, status: 'COMPLETED' }, 10)).sent, 0);
  assert.equal((await run({ progress: 9, status: 'CURRENT' }, 8)).sent, 1, 'a correction of an equal entry goes along');
  assert.equal((await run({ progress: 3, status: 'PAUSED' }, 10)).sent, 1);
});

test('a title that ended after its last chapter was entered can still be completed', async () => {
  const media = () => [{ ...title(5), chapters: 3, status: 'FINISHED', mediaListEntry: { progress: 3, status: 'CURRENT' } }];
  const { window, $ } = await open(answering(media), { anilistAccounts: [ANI] });
  const button = () => $('mangaList').querySelector('[data-next]');
  assert.equal(button().textContent.trim(), 'Durchgelesen');
  button().focus();
  button().click();
  await wait();
  assert.deepEqual({ ...window.calls.at(-1).vars }, { id: 5, progress: 3, status: 'COMPLETED' });
  assert.equal(button().disabled, true);
  assert.equal(window.document.activeElement, $('mangaList').querySelector('[data-read]'), 'the keyboard stays at the title');
});

test('several genres and the language narrow the catalog; the button names a foreign provider', async () => {
  const links = [
    { site: 'DE', url: 'https://de.test', type: 'STREAMING', language: 'German' },
    { site: 'EN', url: 'https://en.test', type: 'STREAMING', language: 'English' }
  ];
  const { window, $ } = await open(() => pageOf([title(1, links), title(2, [{ ...links[0], language: 'Korean' }])]));
  const change = async (id, value) => { $(id).value = value; $(id).dispatchEvent(new window.Event('change')); await wait(); };
  const labels = () => [...$('mangaList').querySelectorAll('[data-open]')].map(a => a.textContent.trim());
  assert.deepEqual(labels(), ['Lesen', 'Lesen · Koreanisch']);
  await change('mangaGenre', 'Action');
  await change('mangaGenre', 'Drama');
  assert.deepEqual([...window.calls.at(-1).vars.genres], ['Action', 'Drama']);
  $('mangaGenres').querySelector('[data-genre="Action"]').click();
  await wait();
  assert.deepEqual([...window.calls.at(-1).vars.genres], ['Drama']);
  await change('mangaLanguage', 'English');
  assert.deepEqual([...window.calls.at(-1).vars.sites], [42]);
  assert.equal(labels()[0], 'Lesen · Englisch');
});

test('the Verlauf lists opened titles, newest first', async () => {
  const links = [{ site: 'DE', url: 'https://de.test', type: 'STREAMING', language: 'German' }];
  const { window, $ } = await open(() => pageOf([title(1, links), title(2, links), title(3, links)]));
  $('mangaList').addEventListener('click', e => e.preventDefault());
  for (const id of [1, 3, 2, 3]) $('mangaList').querySelector(`[data-open="${id}"]`).click();
  assert.equal(window.localStorage.getItem('mangaRecent'), '[3,2,1]');
  $('mangaRecent').click();
  await wait();
  assert.deepEqual([...window.calls.at(-1).vars.ids], [3, 2, 1]);
  assert.deepEqual([...$('mangaList').children].map(li => li.dataset.id), ['3', '2', '1']);
  assert.equal($('mangaSort').disabled, true);
});
