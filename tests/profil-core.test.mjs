import test from 'node:test';
import assert from 'node:assert/strict';
import { peopleOf, columnOf, partnersOf, accountsOf, behindOf, moodOf, awardHits, favouriteDay, funFacts, colourOf, careerOf, assignTarot, rankOf, statsOf, seasonalOf, recordsOf, STATS, TAROT, RESERVED, TITLES, titlesFor, autoTitle, memberNo, memberOrder, seasonsBefore } from '../profil-core.mjs';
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
  assert.equal(awardHits(ballots, 'Terra', { best: { winners: ['A', 'B'] } }), 2, 'a shared win counts for both');
});
test('fun facts and watch types come from real data only', () => {
  const day = favouriteDay([{ tag: 'Mi.' }, { tag: 'Mi.' }, { tag: 'So.' }]);
  assert.deepEqual(day, { day: 'mittwochs', count: 2 });
  assert.equal(favouriteDay([{ tag: 'Mi.' }, { tag: 'So.' }]), null, 'no clear favourite');
  assert.deepEqual(funFacts({ minutes: 43200, day, bestBoerse: { profit: 182.4, season: 'Summer 2026' } }),
    ['30 Tage Anime laut AniList', 'Die meisten Anime laufen mittwochs (2)', 'Bestes Börsen-Ergebnis: +182 Taler (Summer 2026)']);
  assert.deepEqual(funFacts({}), []);
  const people = ['Marvin', 'Rei', 'Ryo'];
  const chronicle = { seasons: [{ plan: { people: ['MaRyo', 'Marius', 'Belly', 'Dennis', 'Rei (feat Rene)'] } }, { plan: { people: ['MaRyo', 'Terra', 'Rei'] } }] };
  const order = memberOrder(chronicle, ['Zoe', 'Terra', 'Rei', 'Ryo', 'Marvin', 'Belly', 'Marius']);
  assert.deepEqual(order, ['Ryo', 'Marvin', 'Belly', 'Marius', 'Rei', 'Terra', 'Zoe'], 'Dennis left: no gap for him');
  assert.equal(memberNo('Ryo', order), '001');
  assert.equal(memberNo('Marius', order), '004');
  assert.equal(memberNo('Rei', order), '005');
  assert.equal(memberNo('Zoe', order), '007', 'not in any Guckplan yet: at the end');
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
test('career compares each answer with the group: against the majority, with it, together', () => {
  const show = m => ({ time: '20:00', weekday: 'mi', m });
  const c = careerOf({ seasons: [{ key: 'fall-2026', plan: { people: ['A', 'B', 'C', 'D', 'E'], shows: [
    show(['yes', 'no', 'no', 'no', 'no']),
    show(['yes', 'yes', 'yes', 'yes', 'no']),
    show(['no', 'no', 'no', 'yes', 'default'])] } }] });
  assert.equal(c.A.contrarian, 1, 'Ja where the others say Nein');
  assert.equal(c.A.shared, 1, 'Ja with at least three others');
  assert.equal(c.A.consensus, 2, 'with the majority twice');
  assert.equal(c.D.consensus, 2, 'Nein with the majority, Ja with the majority, Ja against it');
});
test('tarot: one card per person, never twice, ranks E to S; Ryo keeps The Emperor', () => {
  assert.deepEqual(rankOf([5, 10, 20, 40, 80], 0), { rank: 'E', next: { rank: 'D', need: 5 } });
  assert.deepEqual(rankOf([5, 10, 20, 40, 80], 25), { rank: 'B', next: { rank: 'A', need: 15 } });
  assert.deepEqual(rankOf([5, 10, 20, 40, 80], 99), { rank: 'S', next: null });
  assert.equal(new Set(TAROT.map(c => c.no)).size, TAROT.length);
  for (const gendered of [2, 3, 4, 12]) assert.ok(TAROT.find(c => c.no === gendered).reserved, 'gendered cards only when chosen on the tarot page');
  assert.equal(TAROT.length, 22, 'all 22 major arcana');
  const career = (yes, late, alone, seasons) => ({ seasons, yes, late, alone, no: 40, maybe: 5, try: 2, weekend: 10, elsewhere: 1, answers: yes + 48,
    contrarian: 2, consensus: 30, shared: 10, perSeason: Object.fromEntries(Array.from({ length: seasons }, (_, i) => ['s' + i, Math.round(yes / seasons)])) });
  const data = { Ryo: { career: career(400, 8, 17, 21) }, A: { career: career(300, 60, 5, 10) }, B: { career: career(310, 2, 60, 11) },
    C: { career: career(50, 1, 1, 3), anilist: { count: 900, meanScore: 80, statuses: { COMPLETED: 800, DROPPED: 5 }, tags: { Isekai: 120 } } },
    D: { career: career(60, 0, 0, 3), anilist: { count: 400, meanScore: 55, statuses: { COMPLETED: 200, DROPPED: 120 }, tags: { Isekai: 3 } } } };
  const out = assignTarot(data);
  assert.equal(out.Ryo.id, 'emperor', 'Ryo holds The Emperor, whatever the numbers say');
  const withMarvin = assignTarot({ ...data, Marvin: { career: career(10, 0, 0, 2) } });
  assert.equal(withMarvin.Marvin.id, 'moon', 'Marvin holds The Moon');
  assert.ok(!Object.entries(withMarvin).some(([p, c]) => p !== 'Marvin' && c.id === 'moon'), 'no one else gets The Moon');
  const ids = Object.values(out).map(c => c.id);
  assert.equal(new Set(ids).size, ids.length, 'no card twice');
  assert.equal(Object.keys(out).length, 5, 'everyone gets a card');
  // the one clearly ahead on a measure gets its card (here: by far the most alone)
  const solo = { ...data, E: { career: { ...career(100, 0, 90, 5), alone: 90 } } };
  assert.equal(assignTarot(solo).E.id, 'hermit');
  assert.deepEqual(assignTarot(data), out, 'the same for everyone who looks');
  assert.ok(Object.values(assignTarot({ A: data.A, B: data.B }, RESERVED)).every(c => c.id !== 'emperor'), 'The Emperor is never handed out by the numbers');
});
test('stats: traits compared season by season, so joining later is no advantage', () => {
  // two seasons: in the early one A watches late more than B and C; in the newer one everyone watches late and
  // newcomer N no more than the rest. Compared over all seasons at once, N would look like the night owl.
  const plan = (people, shows) => ({ plan: { people, shows } });
  const times = (n, time, m) => Array.from({ length: n }, () => ({ time, weekday: 'mo', m }));
  const early = { key: 'w20', ...plan(['A', 'B', 'C'], [...times(6, '23:00', ['yes', 'no', 'no']), ...times(10, '20:00', ['yes', 'yes', 'yes'])]) };
  const late = { key: 'w21', ...plan(['A', 'B', 'C', 'N'], [...times(10, '23:00', ['yes', 'yes', 'yes', 'yes']), ...times(4, '20:00', ['yes', 'yes', 'yes', 'yes'])]) };
  const seasonal = seasonalOf({ seasons: [early, late] });
  assert.ok(seasonal.A.night > seasonal.N.night, 'A, not the newcomer, is the night owl');
  const data = Object.fromEntries(Object.entries(seasonal).map(([p, s]) => [p, { career: null, anilist: null, seasonal: s }]));
  const st = statsOf(data);
  assert.equal(Object.keys(st.A).length, STATS.length);
  assert.equal(STATS.length, 8);
  // AniList traits: the most minutes is the most STAMINA, dropping a lot is the least FINISHER
  const ani = { D: { anilist: { minutes: 900000, statuses: { COMPLETED: 90, DROPPED: 10 } } }, E: { anilist: { minutes: 1000, statuses: { COMPLETED: 50, DROPPED: 50 } } }, F: { anilist: { minutes: 5000, statuses: { COMPLETED: 70, DROPPED: 30 } } } };
  const s2 = statsOf(ani);
  assert.equal(s2.D.stamina, 'S');
  assert.equal(s2.E.finisher, 'E');
  assert.equal(s2.D.night, null, 'no Guckplan, no Guckplan traits');
  assert.deepEqual(recordsOf(ani).stamina, 'D');
  assert.equal(recordsOf({ X: ani.D, Y: ani.D }).stamina, undefined, 'a tie at the top holds no record');
  assert.ok(!STATS.some(s => s.id === 'taste' || s.id === 'juggler'), 'no stat that judges taste or rewards an untidy list');
  assert.ok(STATS.every(s => s.hint && !/\p{Extended_Pictographic}/u.test(s.name)), 'a plain explanation, no emoji');
});
test('titles: free ones, earned ones, and the hardest earned one without a choice', () => {
  assert.ok(!TITLES.some(t => /Ceddl/.test(t.name)));
  assert.equal(new Set(TITLES.map(t => t.id)).size, TITLES.length);
  assert.ok(TITLES.every(t => /^[a-z0-9-]{1,24}$/.test(t.id)), 'ids the votes helper accepts');
  const fresh = titlesFor({ seasons: 1, yes: 4 });
  assert.equal(fresh.filter(t => t.open).length, 5);
  assert.equal(autoTitle({ seasons: 1, yes: 4 }), null);
  assert.equal(autoTitle({ seasons: 16, yes: 120 }).name, 'Sensei');
  // Final Boss is a record now: lots of "Ja" alone is not enough, the most STAMINA is
  assert.equal(autoTitle({ seasons: 21, yes: 450 }).name, 'Sensei');
  assert.equal(autoTitle({ seasons: 21, yes: 450, records: ['stamina'] }).name, 'Final Boss');
  assert.equal(TITLES.filter(t => t.record).length, STATS.length, 'one record title per stat');
  assert.ok(!TITLES.some(t => t.id === 'og'), 'OG is the seal on the photo, not a title');
  // one-of-a-kind: only Rei has (and sees) the Isekai truck title, and it is Rei's automatic one
  assert.equal(autoTitle({ person: 'Rei', seasons: 16, yes: 450 }).name, 'Isekai-Truck-Fahrer');
  assert.ok(!titlesFor({ person: 'Belly' }).some(t => t.id === 'isekai-truck'));
});
test('the seasons before, by the Börse and Awards names', () => {
  assert.deepEqual(seasonsBefore('Herbst 2026', 4), ['Sommer 2026', 'Frühling 2026', 'Winter 2026', 'Herbst 2025']);
  assert.deepEqual(seasonsBefore('Winter 2027', 2), ['Herbst 2026', 'Sommer 2026']);
  assert.deepEqual(seasonsBefore('Summer 2026', 1), ['Frühling 2026']);
});

test('Geschmacks-Match: shared ratings only, 5 or more, closest and furthest pair', async () => {
  const { tasteMatch } = await import('../profil-core.mjs');
  const a = [10, 20, 30, 40, 50].map((id, i) => ({ id, title: 'T' + id, score: 80 - i }));
  const b = [{ id: 10, title: 'T10', score: 80 }, { id: 20, title: 'T20', score: 40 }, { id: 30, title: 'T30', score: 78 }, { id: 40, title: 'T40', score: 77 }, { id: 50, title: 'T50', score: 0 }, { id: 60, title: 'T60', score: 70 }, { id: 99, title: 'X', score: 90 }];
  assert.equal(tasteMatch(a, b), null, 'only 4 shared ratings (a 0 is no rating)');
  b[4].score = 76;
  const m = tasteMatch(a, b);
  assert.equal(m.count, 5);
  assert.equal(m.percent, 92);
  assert.equal(m.disagree.title, 'T20');
  assert.equal(m.agree.title, 'T10');
});
