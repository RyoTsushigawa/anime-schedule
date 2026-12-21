import test from 'node:test';
import assert from 'node:assert/strict';
import { build, classify, readTab, meaning, planMeanings, personOf } from '../tools/chronicle.mjs';
// Season Chronicle (tools/chronicle.mjs): one foundation for the group's history, plans and season lists apart.
const season = { key: 'fall-2026', name: 'Herbst 2026', year: 2026, quarter: 3, start: '2026-10-01' };
const csv = rows => rows.map(r => r.map(c => /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c).join(',')).join('\n');

test('a tab: header found below empty rows, people after the meta columns, English title when the Japanese one is empty, hidden = dropped / inactive', () => {
  const text = csv([[''], ['', 'Sort', 'Slot', 'Anime Titel', 'Eng Anime Titel', 'Startdatum', 'Wo', 'Tag', 'Uhrzeit', 'MaRyo', 'Belly', 'Sophie'],
    ['', 'B', '1', 'Kikansha', 'A Returner', '07.10.2026', 'C', 'Mi.', '19:00', 'Ja', 'Default', ''],
    ['', '', '1', '', 'Only English', '9.10.26', 'P', 'Fr.', '19:30', 'Nein', 'Allein', 'Ja']]);
  const t = readTab({ name: 'Guckplan Herbst 2026', gid: 1, hiddenRows: [4], hiddenColumns: [12] }, text, season);
  assert.deepEqual(t.people, ['MaRyo', 'Belly', 'Sophie']);
  assert.deepEqual(t.hiddenPeople, ['Sophie']);
  assert.deepEqual(t.shows[0], { title: 'Kikansha', alt: 'A Returner', start: '2026-10-07', weekday: 'mi', time: '19:00', order: 'B', slot: '1', platform: 'C', e: ['Ja', 'Default', ''] });
  assert.equal(t.shows[1].title, 'Only English');
  assert.equal(t.shows[1].start, '2026-10-09');
  assert.equal(t.shows[1].dropped, true, 'sheet row 4 is hidden');
});

test('entries keep what was written; the known ones get a meaning, anything else stays "other"', () => {
  assert.equal(meaning('Ja'), 'yes');assert.equal(meaning('TRUE'), 'yes');
  assert.equal(meaning('Vielleicht'), 'maybe');assert.equal(meaning('Alleine'), 'alone');
  assert.equal(meaning('FALSE'), 'no');assert.equal(meaning('Default'), 'default');
  assert.equal(meaning(''), 'blank');assert.equal(meaning('Demons'), 'present');assert.equal(meaning('Yuigahama noises'), 'other');
  // the free text of 2020-22: the common answers, nothing more
  for (const [v, m] of [['YESSSSS', 'yes'], ['Joa', 'yes'], ['jupp', 'yes'], ['Si', 'yes'], ['Test', 'try'], ['give it a try', 'try'], ['maybe later', 'maybe'],
    ['nah', 'no'], ['neee', 'no'], ['nö', 'no'], ['pass', 'no'], ['Nein.', 'no'], ['tell me if gud', 'other'], ['-', 'other']]) assert.equal(meaning(v), m, v);
});

test('classification: plan by name or watch order, a lone list is all there is, another group and drafts are left out', () => {
  const tab = (name, gid, read) => ({ name, gid, read: { shows: [{ title: 'x' }], people: [], hiddenPeople: [], timedShows: 1, ordered: false, ...read } });
  const { seasons, excluded } = classify([
    tab('Guckplan Herbst 2026', 1), tab('Herbst 2026', 2, { modern: true }),
    tab('Wochenplan Summer 2024', 3, { ordered: true }), tab('Summer 2024 Plan', 4),
    tab('Fall 2023', 5),
    tab('Fall 2022', 6, { timedShows: 0 }), tab('Liste Fall 2022', 7),
    tab('Winter 2027', 8, { modern: true }),
    tab('Winter 2026 MAG', 9), tab('Kopie von Guckplan Summer 2026', 10), tab('Waifu/Husbando Fall 21', 11), tab('Seasonpläne', 12),
  ]);
  const by = Object.fromEntries(seasons.map(s => [s.key, s]));
  assert.equal(by['fall-2026'].plan.tab, 'Guckplan Herbst 2026');assert.equal(by['fall-2026'].catalog.tab, 'Herbst 2026');
  assert.equal(by['summer-2024'].plan.tab, 'Wochenplan Summer 2024', 'the named "Plan" tab has release times: it is the list');
  assert.equal(by['summer-2024'].catalog.tab, 'Summer 2024 Plan');
  assert.equal(by['fall-2023'].plan.source, 'list');assert.equal(by['fall-2023'].catalog, null);
  assert.equal(by['fall-2022'].plan.tab, 'Fall 2022');assert.equal(by['fall-2022'].plan.source, 'plan');assert.equal(by['fall-2022'].plan.timed, false);
  assert.equal(by['fall-2022'].catalog.tab, 'Liste Fall 2022');
  assert.equal(by['winter-2027'].plan.tab, 'Guckplan Winter 2027', 'the Winter plan tab exists since 20 December');assert.equal(by['winter-2027'].catalog.tab, 'Winter 2027');
  assert.deepEqual(excluded.map(x => [x.tab, x.reason.split(' ')[0]]), [['Winter 2026 MAG', 'andere'], ['Kopie von Guckplan Summer 2026', 'Entwurf'], ['Waifu/Husbando Fall 21', 'kein'], ['Seasonpläne', 'Hilfstabelle']]);
});

test('an override decides instead of a guess', () => {
  const tab = (name, gid) => ({ name, gid, read: { shows: [], people: [], hiddenPeople: [], timedShows: 0 } });
  const { seasons } = classify([tab('Fall 2023', 5), tab('Fall 2023 Extra', 6)], { 6: { role: 'plan' }, 5: { role: 'catalog' } });
  assert.equal(seasons[0].plan.tab, 'Fall 2023 Extra');assert.equal(seasons[0].catalog.tab, 'Fall 2023');
});

test('the real backup: every season from 2020 on, the cases discussed sorted right', async () => {
  const c = await build();
  const by = Object.fromEntries(c.seasons.map(s => [s.key, s]));
  assert.equal(c.seasons[0].key, 'spring-2020');
  assert.equal(by['summer-2024'].plan.tab, 'Wochenplan Summer 2024');
  assert.ok(by['fall-2025'].plan.shows.length >= 55, 'Herbst 2025 with all its shows (rows with only the English title)');
  assert.ok(!c.seasons.some(s => (s.plan?.shows || []).some(x => /^(\d+|amount)$/i.test(x.title))), 'count rows are not shows');
  assert.equal(by['fall-2020'].plan.source, 'grid');assert.ok(by['fall-2020'].plan.shows.some(s => s.title === 'Jujutsu Kaisen' && s.weekday === 'fr'));
  assert.equal(by['winter-2027'].plan.tab, 'Guckplan Winter 2027', 'the Winter plan tab exists since 20 December');
  for (const s of c.seasons) for (const part of [s.plan, s.catalog].filter(Boolean)) for (const show of part.shows) assert.equal(show.e?.length ?? 0, show.e ? part.people.length : 0, s.key);
  assert.ok(c.excluded.some(x => x.tab === 'Winter 2026 MAG' && /andere Gruppe/.test(x.reason)));
  assert.ok(!c.seasons.some(s => [s.plan?.tab, s.catalog?.tab].some(t => /MAG|Kopie von|Scuff|Seasonpläne/.test(t || ''))));
});

test('meanings in the plan: "Wenn Belly dabei ist" follows Belly, a show name means watching that show, Okinawa 3 counts, one person per column', () => {
  const plan = planMeanings({ people: ['Rei (feat Rene)', 'Belly', 'Terra'], hiddenPeople: [], shows: [
    { title: 'Slime Taoshite 300-nen', e: ['Ja', 'Ja', 'Okinawa 3'] },
    { title: 'Mono', e: ['Slime 300', 'Wenn Belly dabei ist', 'Demons'] },
    { title: 'Other', e: ['Wenn Belly dabei ist', 'Ja', 'Wenn Belly dabei ist'] },
    { title: 'No', e: ['Wenn Belly dabei ist', 'Nein', 'tell me if gud'] }] });
  assert.deepEqual(plan.who, ['Rei', 'Belly', 'Terra']);
  assert.deepEqual(plan.shows.map(s => s.m), [['yes', 'yes', 'group'], ['elsewhere', 'yes', 'present'], ['yes', 'yes', 'yes'], ['if', 'no', 'other']]);
  assert.equal(personOf('Rei (feat. Rene)'), 'Rei');
});
