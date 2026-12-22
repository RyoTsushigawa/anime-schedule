import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { markLate } from '../tools/season-window.mjs';
import { openPage, sec } from './harness.mjs';
const N = createRequire(import.meta.url)('../notify-core.js');
// Shows that join the running season's list after it has started (22 Dec 2026): bell and Plan

test('only a show first seen after the season start gets a day, and keeps it', () => {
  const known = [['fall-2026', [{ livechartId: '1' }, { livechartId: '2', added: '2026-10-10' }]], ['summer-2026', [{ livechartId: '3' }]]];
  const mark = (season, now, from = known) => {
    const list = ['1', '2', '3', '4'].map(livechartId => ({ livechartId }));
    markLate(season, list, from, new Date(now));
    return list.map(x => x.added || '');
  };
  assert.deepEqual(mark('fall-2026', '2026-11-03T05:00:00Z'), ['', '2026-10-10', '', '2026-11-03'], 'a show running on from summer is not new');
  assert.deepEqual(mark('fall-2026', '2026-09-20T05:00:00Z'), ['', '2026-10-10', '', '']);
  assert.deepEqual(mark('winter-2027', '2027-01-02T05:00:00Z'), ['', '', '', ''], 'first read of a season: nothing is new');
  // the published copy lags behind this one: the day is still found
  assert.equal(mark('fall-2026', '2026-11-20T05:00:00Z', [...known, ['fall-2026', [{ livechartId: '2' }]]])[1], '2026-10-10');
});

const show = (livechartId, romaji, extra = {}) => ({ livechartId, romaji, english: '', short: false, rough: '', premiere: sec(2026, 10, 6, 16), added: '2026-10-27', ...extra });
const catalog = { seasons: { 'fall-2026': [show('1', 'Late Show'), show('2', 'Late Short', { short: true }), show('3', 'Show Alpha'), show('4', 'Known', { added: undefined })], 'summer-2026': [show('5', 'Old')] } };

test('the bell: each late show once, for two weeks, off with the Guckplan switch', () => {
  const at = Date.parse('2026-10-29T10:00:00Z'), items = (on, now = at) => N.personal(N.merge(on), { person: 'Ryo', catalog }, now).filter(x => x.id.startsWith('late:'));
  assert.deepEqual(items(null).map(x => x.id), ['late:1', 'late:3']);
  assert.match(items(null)[0].text, /dazu · Startet Fr\., 6\. Nov/);
  assert.deepEqual(items({ on: { gaps: false } }), []);
  assert.deepEqual(items(null, Date.parse('2026-11-20T10:00:00Z')), []);
});

test('the Plan: a line for editors with "Einplanen", not for shows in the Guckplan, gone once waved off', async t => {
  const open = async storage => {
    const p = await openPage({ storage, seasons: catalog });
    await p.settle(500);
    return p;
  };
  const viewer = await open({});
  t.after(() => viewer.close());
  assert.equal(viewer.document.querySelector('[data-late-add]'), null);
  const p = await open({ movesKey: 'fixture-only' });
  t.after(() => p.close());
  // in the week's overview, not as a line of its own above the plan
  assert.match(p.$('airingWarnings').textContent, /^1 neu/);
  assert.match(p.$('airingBody').textContent, /Neu in dieser Season: Late Show/);
  assert.doesNotMatch(p.$('airingBody').textContent, /Neu in dieser Season: (Show Alpha|Late Short|Known|Old)/);
  await p.click(p.document.querySelector('[data-late-add]'));
  assert.equal(p.$('addShowDlg').open, true);
  assert.equal(p.$('addShowQuery').value, 'Late Show');
  await p.click(p.document.querySelector('[data-late-skip]'), 500);
  assert.equal(p.document.querySelector('[data-late-add]'), null);
});
