import test from 'node:test';
import assert from 'node:assert/strict';
import { peopleOf, columnOf, partnersOf, accountsOf, behindOf, moodOf, awardHits, favouriteDay, funFacts, watchTypes, colourOf, memberNo, seasonsBefore } from '../profil-core.mjs';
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
  assert.deepEqual(watchTypes({ shows: 19, boersePlace: 2, shared: true }), ['Serienjunkie', 'Börsen-Profi']);
  assert.deepEqual(watchTypes({ shows: 8, day }), ['Mittwoch-Mensch']);
  const people = ['Marvin', 'Rei', 'Ryo'];
  assert.equal(memberNo('Ryo', people), '003');
  assert.notEqual(colourOf('Ryo', people), colourOf('Marvin', people));
});
test('the seasons before, by the Börse and Awards names', () => {
  assert.deepEqual(seasonsBefore('Herbst 2026', 4), ['Sommer 2026', 'Frühling 2026', 'Winter 2026', 'Herbst 2025']);
  assert.deepEqual(seasonsBefore('Winter 2027', 2), ['Herbst 2026', 'Sommer 2026']);
  assert.deepEqual(seasonsBefore('Summer 2026', 1), ['Frühling 2026']);
});
