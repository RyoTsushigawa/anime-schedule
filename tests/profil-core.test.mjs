import test from 'node:test';
import assert from 'node:assert/strict';
import { peopleOf, columnOf, partnersOf, accountsOf, behindOf, moodOf, awardHits, favouriteDay, funFacts, colourOf, careerOf, assignTypes, stageOf, TYPES, TITLES, titlesFor, autoTitle, memberNo, seasonsBefore } from '../profil-core.mjs';
// Profiles: a profile is a person, never a shared column (MaRyo = Ryo and Marvin).
const profiles = { MaRyo: [{ provider: 'anilist', name: 'RyoTsushigawa' }, { provider: 'anilist', name: 'MilkyWay95' }, { provider: 'mal', name: 'RyoTsushigawa' }], Rei: [{ provider: 'anilist', name: 'ReiAni' }] };
test('MaRyo is two people with their own accounts and one shared column', () => {
  assert.deepEqual(peopleOf(['MaRyo', 'Rei', 'Terra'], profiles), ['Marvin', 'Rei', 'Ryo', 'Terra']);
  assert.equal(columnOf('Ryo', ['MaRyo', 'Rei']), 'MaRyo');
  assert.equal(columnOf('Marvin', ['MaRyo']), 'MaRyo');
  assert.equal(columnOf('Rei', ['MaRyo', 'Rei']), 'Rei');
  assert.deepEqual(partnersOf('Ryo'), ['Marvin']);
  assert.deepEqual(partnersOf('Rei'), []);
  assert.deepEqual(accountsOf('Ryo', profiles).map(a => a.provider + ':' + a.name), ['anilist:RyoTsushigawa', 'mal:RyoTsushigawa']);
  assert.deepEqual(accountsOf('Marvin', profiles).map(a => a.name), ['MilkyWay95']);
  assert.deepEqual(accountsOf('Rei', profiles).map(a => a.name), ['ReiAni']);
});
test('backlog: aired but unwatched episodes, and the mood line', () => {
  assert.equal(behindOf([
    { progress: 5, media: { status: 'RELEASING', nextAiringEpisode: { episode: 8 } } }, // 2 behind
    { progress: 10, media: { status: 'FINISHED', episodes: 12 } },                    // 2 behind
    { progress: 3, media: { status: 'RELEASING', episodes: null } },                  // unknown: 0
    { progress: 9, media: { status: 'RELEASING', nextAiringEpisode: { episode: 4 } } }, // ahead: 0
  ]), 4);
  assert.deepEqual([0, 3, 9, 20].map(moodOf), ['Alles aufgeholt', 'Fast aufgeholt', 'Ein kleiner Stapel', 'Der Stapel wächst']);
});
test('Awards: how often a person\'s 12 points picked the winner', () => {
  const ballots = [
    { person: 'Ryo', picks: { best: ['A', 'B', 'C'], op: ['X'] } },
    { person: 'Rei', picks: { best: ['A', 'C', 'B'], op: ['Y'] } },
    { person: 'Terra', picks: { best: ['B', 'A'], op: ['Y'] } },
  ];
  assert.equal(awardHits(ballots, 'Ryo'), 1);
  assert.equal(awardHits(ballots, 'Rei'), 2);
  assert.equal(awardHits(ballots, 'Marvin'), null, 'no ballot: no stamp');
});
test('fun facts and watch types come from real data only', () => {
  const day = favouriteDay([{ tag: 'Mi.' }, { tag: 'Mi.' }, { tag: 'So.' }]);
  assert.deepEqual(day, { day: 'mittwochs', count: 2 });
  assert.equal(favouriteDay([{ tag: 'Mi.' }, { tag: 'So.' }]), null, 'no clear favourite');
  assert.deepEqual(funFacts({ minutes: 43200, day, bestBoerse: { profit: 182.4, season: 'Summer 2026' } }),
    ['30 Tage Anime laut AniList', 'Die meisten Anime laufen mittwochs (2)', 'Bestes Börsen-Ergebnis: +182 Taler (Summer 2026)']);
  assert.deepEqual(funFacts({}), []);
  const people = ['Marvin', 'Rei', 'Ryo'];
  assert.equal(memberNo('Ryo', people), '003');
  assert.notEqual(colourOf('Ryo', people), colourOf('Marvin', people));
  assert.equal(colourOf('Ryo', people, '#7cc58a'), '#7cc58a', 'a chosen colour from the palette wins');
  assert.equal(colourOf('Ryo', people, 'red'), colourOf('Ryo', people));
});
test('career from the Season Chronicle: a shared column counts for both, "(feat …)" for the person', () => {
  const chronicle = { seasons: [
    { key: 'summer-2026', plan: { people: ['MaRyo', 'Rei (feat Rene)', 'Belly'], shows: [
      { time: '23:00', weekday: 'sa', m: ['yes', 'alone', 'no'] },
      { time: '18:00', weekday: 'mi', m: ['maybe', 'try', 'default'] }] } },
    { key: 'fall-2026', plan: { people: ['Belly'], shows: [{ time: '19:00', weekday: 'so', m: ['yes'] }] } },
    { key: 'spring-2020', plan: null }] };
  const c = careerOf(chronicle);
  assert.deepEqual(Object.keys(c).sort(), ['Belly', 'Marvin', 'Rei', 'Ryo']);
  assert.deepEqual([c.Ryo.yes, c.Ryo.late, c.Ryo.weekend, c.Ryo.maybe, c.Ryo.seasons], [1, 1, 1, 1, 1]);
  assert.deepEqual([c.Rei.alone, c.Rei.try, c.Rei.yes], [1, 1, 1]);
  assert.deepEqual([c.Belly.seasons, c.Belly.no, c.Belly.answers, c.Belly.yes], [2, 1, 2, 1], 'a "Default" cell is no answer');
});
test('watch types grow in stages and every type goes to one person only', () => {
  const junkie = TYPES.find(t => t.id === 'junkie');
  assert.deepEqual(stageOf(junkie, 20), { stage: 1, name: 'Binge Watcher', next: { name: 'Marathon Runner', need: 230 } }, 'below the first step it is still stage 1');
  assert.deepEqual(stageOf(junkie, 260).stage, 2);
  assert.deepEqual(stageOf(junkie, 900), { stage: 3, name: 'Anime Machine', next: null });
  const career = (yes, late, seasons, alone = 0) => ({ seasons, yes, late, alone, no: 10, maybe: 2, try: 1, weekend: 3, elsewhere: 0, answers: yes + 13 });
  const data = {
    A: { career: career(300, 40, 10) }, B: { career: career(310, 41, 11) }, C: { career: career(20, 0, 1, 15) },
    D: { career: null, anilist: { count: 900, meanScore: 70, minutes: 300000, genres: { Romance: 400 } } },
    E: { career: null, anilist: { count: 400, meanScore: 60, minutes: 90000, genres: { Romance: 10 } } } };
  const out = assignTypes(data);
  const all = Object.values(out).flat().map(t => t.id);
  assert.equal(new Set(all).size, all.length, 'no type twice');
  for (const [p, types] of Object.entries(out)) assert.equal(types.length, 2, p + ' has two types');
  assert.ok(out.C.some(t => t.id === 'solo'), 'the only one watching alone is the lone wolf');
  assert.deepEqual(assignTypes(data), out, 'the same for everyone who looks');
});
test('titles: free ones, earned ones, and the hardest earned one without a choice', () => {
  assert.ok(!TITLES.some(t => /Ceddl/.test(t.name)));
  assert.equal(new Set(TITLES.map(t => t.id)).size, TITLES.length);
  assert.ok(TITLES.every(t => /^[a-z0-9-]{1,24}$/.test(t.id)), 'ids the votes helper accepts');
  const fresh = titlesFor({ seasons: 1, yes: 4 });
  assert.equal(fresh.filter(t => t.open).length, 5);
  assert.equal(autoTitle({ seasons: 1, yes: 4 }), null);
  assert.equal(autoTitle({ seasons: 16, yes: 120 }).name, 'Sensei');
  assert.equal(autoTitle({ seasons: 16, yes: 450 }).name, 'Final Boss');
  assert.equal(autoTitle({ seasons: 16, yes: 450, og: true }).name, 'OG', 'the first four show OG');
  assert.ok(!titlesFor({ seasons: 20, yes: 900 }).find(t => t.id === 'og').open, 'no one else becomes OG');
});
test('the seasons before, by the Börse and Awards names', () => {
  assert.deepEqual(seasonsBefore('Herbst 2026', 4), ['Sommer 2026', 'Frühling 2026', 'Winter 2026', 'Herbst 2025']);
  assert.deepEqual(seasonsBefore('Winter 2027', 2), ['Herbst 2026', 'Sommer 2026']);
  assert.deepEqual(seasonsBefore('Summer 2026', 1), ['Frühling 2026']);
});
