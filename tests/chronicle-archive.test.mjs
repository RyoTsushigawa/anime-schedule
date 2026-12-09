import test from 'node:test';
import assert from 'node:assert/strict';
import { planChanges, planVersions, seasonArchive } from '../tools/chronicle-archive.mjs';
// Season archive: how a season's plan changed, built from the backup's saved versions; frozen once over.
const v = (at, shows, people = ['MaRyo', 'Belly'], hiddenPeople = []) => ({ at, people, hiddenPeople, shows });
const show = (title, extra = {}) => ({ title, weekday: 'mi', time: '19:00', slot: '1', e: ['Ja', 'Nein'], ...extra });

test('changes: added, removed, dropped, back, moved, entries, people hidden', () => {
  const before = v('1', [show('A'), show('B'), show('C', { dropped: true }), show('D')]);
  const after = v('2', [show('A', { e: ['Vielleicht', 'Nein'] }), show('B', { dropped: true }), show('C'), show('D', { weekday: 'fr', time: '19:30' }), show('E')], ['MaRyo', 'Belly'], ['Belly']);
  assert.deepEqual(planChanges(before, after), {
    added: ['E'], dropped: ['B'], returned: ['C'],
    moved: [{ title: 'D', from: { weekday: 'mi', time: '19:00', slot: '1' }, to: { weekday: 'fr', time: '19:30', slot: '1' } }],
    entries: [{ title: 'A', person: 'MaRyo', from: 'Ja', to: 'Vielleicht' }],
    people: { hidden: ['Belly'] },
  });
  assert.equal(planChanges(before, before), null, 'nothing changed: no entry');
  assert.deepEqual(planChanges(v('1', [show('A')]), v('2', [])), { removed: ['A'] });
});

test('versions: followed by gid through a renamed tab; equal versions only once', () => {
  const csv = e => 'Sort,Slot,Anime Titel,Eng Anime Titel,Startdatum,Wo,Tag,Uhrzeit,MaRyo\nB,1,A,,07.10.2026,C,Mi.,19:00,' + e + '\n';
  const files = { c1: { 'index.json': { tabs: [{ name: 'Herbst Plan', gid: 7, file: 'Herbst Plan.csv' }] }, 'Herbst Plan.csv': csv('Ja') },
    c2: { 'index.json': { tabs: [{ name: 'Herbst Plan', gid: 7, file: 'Herbst Plan.csv' }] }, 'Herbst Plan.csv': csv('Ja') },
    c3: { 'index.json': { tabs: [{ name: 'Guckplan Herbst 2026', gid: 7, file: 'Guckplan Herbst 2026.csv' }] }, 'Guckplan Herbst 2026.csv': csv('Nein') } };
  const git = { commits: () => ['c1', 'c2', 'c3'].map((sha, i) => ({ sha, at: '2026-11-1' + i + 'T00:00:00Z' })),
    show: (sha, path) => { const f = files[sha][path.replace('backup/sheet/', '')]; if (f === undefined) throw Error('missing'); return typeof f === 'string' ? f : JSON.stringify(f); } };
  const versions = planVersions(7, { year: 2026, quarter: 3 }, git);
  assert.deepEqual(versions.map(x => [x.at, x.tab, x.shows[0].e[0]]), [['2026-11-10T00:00:00Z', 'Herbst Plan', 'Ja'], ['2026-11-12T00:00:00Z', 'Guckplan Herbst 2026', 'Nein']]);
});

test('a season file: running, then frozen two weeks after its end and never written again', () => {
  const season = { key: 'fall-2026', name: 'Herbst 2026', start: '2026-10-01', plan: { tab: 'P' }, catalog: null };
  const versions = [v('2026-11-12T00:00:00Z', [show('A')]), v('2026-11-20T00:00:00Z', [show('A', { e: ['Nein', 'Nein'] })])];
  const running = seasonArchive(season, versions, Date.parse('2026-11-26'));
  assert.equal(running.status, 'laufend');assert.equal(running.frozen, undefined);
  assert.deepEqual(running.changes, [{ at: '2026-11-20T00:00:00Z', entries: [{ title: 'A', person: 'MaRyo', from: 'Ja', to: 'Nein' }] }]);
  assert.match(running.history.note, /seit Beginn der nächtlichen Sicherung erfasst \(2026-11-12\)/);
  const done = seasonArchive(season, versions, Date.parse('2027-01-20'));
  assert.equal(done.status, 'abgeschlossen');assert.equal(done.frozen, true);
  assert.equal(seasonArchive({ ...season, plan: { tab: 'changed later' } }, [], Date.parse('2027-06-01'), done), done, 'frozen: the sheet can no longer change it');
});

test('a season that was over before the backup began: finished, not frozen (still correctable)', () => {
  const old = seasonArchive({ key: 'fall-2025', name: 'Herbst 2025', start: '2025-10-01', plan: {}, catalog: null }, [v('2026-11-12T00:00:00Z', [])], Date.parse('2026-11-26'));
  assert.equal(old.status, 'abgeschlossen');assert.equal(old.frozen, undefined);assert.deepEqual(old.changes, []);
});
