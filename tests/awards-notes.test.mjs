import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
// Awards-Merkzettel: notes from the Plan's day menu and the top Tier-Liste row above the ballot
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('the Merkzettel lists this season\'s notes and the top tier, and forgets a note', async t => {
  const dom = new JSDOM(read('awards.html'), { url: 'https://schedule.example/awards.html', runScripts: 'outside-only' });
  const { window } = dom;
  t.after(() => window.close());
  const byId = id => window.document.getElementById(id);
  window.localStorage.setItem('awards-notes', JSON.stringify([
    { season: 'Sommer 2026', title: 'The Alpha', ep: 7, note: 'bester Kampf', at: 1 },
    { season: 'Herbst 2026', title: 'Beta EN', ep: 2, note: '', at: 2 },
  ]));
  window.localStorage.setItem('tierlist:Sommer 2026:Ryo', JSON.stringify({ S: ['Beta'], A: ['Alpha'], pool: [] }));
  window.localStorage.setItem('tierlist:Sommer 2026:Ryo:rows', JSON.stringify([{ id: 'S', name: 'Top' }, { id: 'A', name: 'A' }]));
  window.testTabs = [{ gid: '1', name: 'Guckplan Sommer 2026' }];
  window.loadTestPlan = async () => ({ people: ['Ryo'], shows: [{ romaji: 'Alpha', english: 'The Alpha' }, { romaji: 'Beta', english: 'Beta EN' }] });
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
  await new Promise(resolve => setImmediate(resolve));
  const box = byId('awardsNoted');
  assert.equal(box.hidden, false);
  assert.deepEqual([...box.querySelectorAll('li')].map(li => li.firstChild.textContent), ['The Alpha · Folge 7: bester Kampf']);
  assert.match(box.textContent, /Aus deiner Tier-Liste \(Top\): Beta EN/);
  box.querySelector('.awards-forget').click();
  assert.equal(box.querySelectorAll('li').length, 0);
  assert.equal(JSON.parse(window.localStorage.getItem('awards-notes')).length, 1);
});
