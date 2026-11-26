import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hubArchive } from '../tools/hub-archive.mjs';
import { planMeanings } from '../tools/chronicle.mjs';
// The Hub's history index comes from the Season Chronicle: one plan per season, nothing else.
const plan = (source, shows, people = ['Ryo', 'Belly', 'Sophie'], hiddenPeople = ['Sophie']) => planMeanings({ tab: 'Plan', gid: '7', source, timed: true, people, hiddenPeople, shows });
const chronicle = { generated: 'x', seasons: [
  { key: 'fall-2026', name: 'Herbst 2026', plan: plan('plan', [
    { title: 'A', alt: 'A EN', start: '2026-10-07', weekday: 'mi', time: '19:00', e: ['Ja', 'Vielleicht', 'Ja'] },
    { title: 'Gone', weekday: 'do', dropped: true, e: ['Ja', 'Ja', ''] },
    { title: 'Nobody', weekday: 'fr', e: ['Nein', 'Default', ''] }]), catalog: { shows: [{ title: 'Only in the list' }] } },
  { key: 'fall-2023', name: 'Herbst 2023', plan: plan('list', [{ title: 'Voted', e: ['YES', 'try', ''] }, { title: 'Not voted', e: ['nah', 'Nein', ''] }]) },
  { key: 'winter-2027', name: 'Winter 2027', plan: null, catalog: { shows: [{ title: 'x' }] } },
] };

test('one entry per season with a plan; dropped shows out; people = Ja / Allein / try of active columns', () => {
  const { seasons } = hubArchive(chronicle);
  assert.deepEqual(seasons.map(s => s.name), ['Herbst 2026', 'Herbst 2023']);
  const fall = seasons[0];
  assert.deepEqual([fall.year, fall.quarter, fall.gid], [2026, 3, '7']);
  assert.deepEqual(fall.shows.map(s => s.title), ['A', 'Nobody'], 'a dropped show is not part of the history; a planned one nobody marked stays');
  assert.deepEqual(fall.shows[0], { title: 'A', english: 'A EN', start: '2026-10-07', weekday: 3, time: '19:00', people: ['Ryo'] }, 'Vielleicht does not count, Sophie\'s column is hidden');
  assert.deepEqual(seasons[1].shows.map(s => [s.title, s.people]), [['Voted', ['Ryo', 'Belly']]], 'a list season: only what someone said yes / try to');
});

test('the real index: no season list, no other group, no draft; every season once', () => {
  const index = JSON.parse(readFileSync(new URL('../hub-archive.json', import.meta.url), 'utf8'));
  const names = index.seasons.map(s => s.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(!names.some(n => /MAG|Kopie|Scuff|Guckplan|Aniplan|Liste/.test(n)));
  assert.equal(index.source, 'chronicle.json');
  assert.ok(index.seasons.find(s => s.name === 'Herbst 2025').shows.length >= 40);
});
