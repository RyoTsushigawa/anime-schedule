import test from 'node:test';
import assert from 'node:assert/strict';
import { titleIndex, extractReport, mergeReports, collectReports } from '../tools/sugoi-reports.mjs';

const index = titleIndex(
  { media: { 187402: { title: { english: 'A Tale of the Secret Saint', romaji: 'Daiseijo' } }, 2: { title: { english: 'Firefly Wedding' } }, 3: { title: { english: 'Other Anime' } } } },
  { status: { 4: { titles: ['Other Anime'] } } }
);
const post = (text, id = '2132520786275840123') => ({ id, text });
const sourcePost = post('TV anime "A Tale of the Secret Saint" will receive part 2 (cour 2), scheduled for 2027.');

test('recognizes affirmative reports about one exact plan title, including the cour and year', () => {
  const match = extractReport(sourcePost, index);
  assert.equal(match.id, '187402');
  assert.match(match.report.title, /Cour 2 · 2027/);
  assert.match(match.report.title, /nicht offiziell bestätigt/);
  assert.equal(match.report.source, 'Sugoi LITE');
  assert.equal(match.report.url, 'https://x.com/SugoiLITE/status/2132520786275840123');
  assert.equal(match.report.reportedAt, '2026-12-14');
  assert.equal(extractReport(post('Season 2 of TV anime "Firefly Wedding" is currently in development.'), index).id, '2');
  for (const text of [
    'TV anime "Other Anime" will receive season 2.',
    'TV anime "Firefly Wedding" might receive season 2.',
    'TV anime "Firefly Wedding" season 2 is not officially confirmed.',
    'TV anime "Firefly Wedding" new key visual announced for season 2.',
    'Anime "Daiseijo" and "Firefly Wedding" will receive season 2.',
    'Manga "Firefly Wedding" will receive part 2.',
    'Anime "Firefly" will receive season 2.'
  ]) assert.equal(extractReport(post(text), index), null, text);
});

test('older reports do not replace newer or manually entered reports, and the cursor advances', () => {
  const old = post('Anime "Firefly Wedding" will receive season 2.', '2132520786275840121');
  const later = { source: 'Sugoi LITE', reportedAt: '2026-12-16', url: 'https://x.com/SugoiLITE/status/2133000000000000000', title: 'Later report' };
  const state = { reports: { 2: later, 99: { title: 'Manual record' } } };
  const result = mergeReports(state, [sourcePost, old, post('No anime news today.', '2132520786275840125')], index);
  assert.deepEqual(result.reports[2], later);
  assert.equal(result.reports[99].title, 'Manual record');
  assert.match(result.reports[187402].title, /Cour 2/);
  assert.equal(result.sinceId, '2132520786275840125');
});

test('reads only the authorized account, uses the cursor and follows pagination', async () => {
  const requests = [];
  const responses = [
    { data: { id: '1312479165757579264', username: 'SugoiLITE' } },
    { data: [sourcePost], meta: { next_token: 'next' } },
    { data: [post('Anime "Firefly Wedding" will receive season 2.', '2132520786275840121')], meta: { result_count: 1 } }
  ];
  const fetcher = async (url, opts) => {
    requests.push({ url: new URL(url), auth: opts.headers.Authorization });
    return { ok: true, json: async () => responses.shift() };
  };
  const state = { reports: {}, sinceId: '2132520786275840100' };
  const result = await collectReports(state, index, 'test-only', fetcher);
  assert.equal(result.sourceUserId, '1312479165757579264');
  assert.equal(requests[0].url.pathname, '/2/users/by/username/SugoiLITE');
  assert.equal(requests[1].url.pathname, '/2/users/1312479165757579264/tweets');
  assert.equal(requests[1].url.searchParams.get('since_id'), state.sinceId);
  assert.equal(requests[1].url.searchParams.get('exclude'), 'replies,retweets');
  assert.equal(requests[2].url.searchParams.get('pagination_token'), 'next');
  assert(requests.every(r => r.auth === 'Bearer test-only'));
  assert.equal(result.sinceId, sourcePost.id);
  assert.equal(Object.keys(result.reports).length, 2);
});

test('a missing credential, failed response or over-limit timeline leaves data unchanged', async () => {
  const state = { sourceUserId: '1312479165757579264', sinceId: '2132520786275840100', reports: { 1: { title: 'Previous' } } };
  const previous = JSON.stringify(state);
  await assert.rejects(collectReports(state, index, '', async () => { throw Error('Must not fetch'); }), /credential/);
  await assert.rejects(collectReports(state, index, 'test-only', async () => ({ ok: false, status: 429 })), /429/);
  let pages = 0;
  await assert.rejects(collectReports(state, index, 'test-only', async () => {
    pages++;
    return { ok: true, json: async () => ({ data: [sourcePost], meta: { next_token: 'more' } }) };
  }), /read cap/);
  assert.equal(pages, 2);
  assert.equal(JSON.stringify(state), previous);
});
