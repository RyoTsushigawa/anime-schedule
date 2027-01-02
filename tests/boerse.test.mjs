import test from 'node:test';
import assert from 'node:assert/strict';
import { CASH, marketOpen, tradingWindow, tradesHidden, inSeason, dropValue, fairValue, nextClose, closeParts, noise, halted, trade, settle, accountValue, valueHistory, latestPrices, ranking, demandEffect, betsLockedSum, betWindow, earlyFreezeDay, betLegOdds, betComboOdds, evaluateBetLeg } from '../boerse-core.mjs';
import { seasonShows, updateSeason, closingDay, inFifties } from '../tools/boerse-prices.mjs';
// Anime-Börse: the daily market (prices from AniList and the group), trading rules like Wall Street

test('trading runs from 14 days before the season starts until a week after the next season starts', () => {
  const at = iso => Date.parse(iso);
  assert.equal(tradingWindow('Winter 2027', at('2026-12-17T12:00:00Z')).open, false);
  assert.equal(tradingWindow('Winter 2027', at('2026-12-19T12:00:00Z')).open, true);
  assert.equal(tradingWindow('Winter 2027', at('2027-04-07T12:00:00Z')).open, true);
  assert.equal(tradingWindow('Winter 2027', at('2027-04-08T12:00:00Z')).open, false);
  assert.equal(tradingWindow('Herbst 2026', at('2026-11-13T12:00:00Z')).open, true);
  assert.equal(tradingWindow('Guckplan Herbst 2026'), null);
});

test('hidden Guckplan rows are traded from Winter 2027 on; AniList is asked for 50 shows at a time', () => {
  assert.deepEqual(['Herbst 2026', 'Winter 2027', 'Frühling 2027', 'Unsinn'].map(tradesHidden), [false, true, true, false]);
  assert.deepEqual(inFifties(Array.from({ length: 63 }, (_, i) => i)).map(l => l.length), [50, 13]);
  assert.deepEqual(inFifties([]), []);
});

test('drops cost value, the earlier the more; never more than the given score', () => {
  const drop = (progress, episodes, score = 0) => ({ status: 'DROPPED', progress, episodes, score });
  assert.equal(dropValue(drop(1, 12)), 0);
  assert.equal(dropValue(drop(6, 12)), 18);
  assert.equal(dropValue(drop(12, 12)), 40);
  assert.equal(dropValue(drop(3, null)), 7, 'unknown length: 12 episodes');
  assert.equal(dropValue(drop(2, 12, 90)), 4, 'a high score does not save a drop');
});

test('fair value blends AniList (70 = par) with the group (60 = par), the group weighing more with more ratings', () => {
  assert.equal(fairValue({}), 100);
  assert.equal(Math.round(fairValue({ community: 84 })), 120);
  assert.equal(Math.round(fairValue({ community: 70, group: 90, groupCount: 5 })), 138);
  assert.ok(fairValue({ community: 70, group: 30, groupCount: 5 }) < fairValue({ community: 70, group: 30, groupCount: 1 }));
});

test('a day\'s close moves towards the fair value, with momentum, drop shocks, noise; circuit breaker at -7 %', () => {
  const base = { prev: 100, fair: 130, seed: 'x' };
  const up = nextClose(base);
  assert.ok(up > 108 && up < 112, String(up));
  assert.ok(nextClose({ ...base, popNow: 1100, popBefore: 1000 }) > up, 'members gained push it');
  const early = nextClose({ ...base, newDrops: [{ progress: 1, episodes: 12 }] }), late = nextClose({ ...base, newDrops: [{ progress: 11, episodes: 12 }] });
  assert.ok(early < late && early < 100, `${early} ${late}`);
  assert.equal(nextClose(base), nextClose(base), 'the same for everyone');
  for (let i = 0; i < 50; i++) assert.ok(Math.abs(noise('d' + i)) <= 0.015);
  assert.equal(halted(93, 100), true);
  assert.equal(halted(94, 100), false);
});

test('trades: fee, T+1, short sales up to 1000 Taler, circuit breaker; value and ranking', () => {
  const prices = new Map([['A', 100], ['B', 50]]);
  let a = trade({ cash: CASH }, { title: 'A', qty: 3, price: 100, today: '2027-01-04' }, prices);
  assert.equal(a.cash, 699);
  a = trade(a, { title: 'A', qty: -1, price: 100, today: '2027-01-04' }, prices);
  assert.deepEqual(a.pending, [{ amount: 99, on: '2027-01-05' }]);
  assert.throws(() => trade(a, { title: 'B', qty: 14, price: 50, today: '2027-01-04' }, prices), /nächsten Tag/);
  assert.equal(settle(a, '2027-01-05').cash, 798);
  a = trade(a, { title: 'B', qty: -20, price: 50, today: '2027-01-04' }, prices);
  assert.equal(a.holdings.B, -20);
  assert.throws(() => trade(a, { title: 'B', qty: -1, price: 50, today: '2027-01-04' }, prices), /1000 Taler/);
  assert.throws(() => trade(a, { title: 'A', qty: 1, price: 100, today: '2027-01-04', halt: true }, prices), /Circuit Breaker/);
  // halted: selling shares you own still works, a short sale doesn't
  assert.equal(trade(a, { title: 'A', qty: -1, price: 100, today: '2027-01-04', halt: true }, prices).holdings.A, 1);
  assert.throws(() => trade(a, { title: 'B', qty: -1, price: 50, today: '2027-01-04', halt: true }, prices), /Circuit Breaker/);
  assert.throws(() => trade(a, { title: 'A', qty: 0, price: 100, today: '2027-01-04' }, prices), /Anzahl/);
  // B rises, the shorts are over the limit: buying, covering and selling own shares still work
  const risen = new Map([['A', 100], ['B', 60]]);
  assert.equal(trade(a, { title: 'A', qty: 1, price: 100, today: '2027-01-04' }, risen).holdings.A, 3);
  assert.equal(trade(a, { title: 'B', qty: 1, price: 60, today: '2027-01-04' }, risen).holdings.B, -19);
  assert.equal(trade(a, { title: 'A', qty: -1, price: 100, today: '2027-01-04' }, risen).holdings.A, 1);
  // short B falls to 30: the short gains
  const later = new Map([['A', 100], ['B', 30]]);
  assert.equal(accountValue(a, later), 699 + 99 + 999 + 200 - 600);
  assert.deepEqual(ranking([{ person: 'Rei', ...a }, { person: 'Mia', cash: CASH }], later).map(r => r.person), ['Rei', 'Mia']);
});

test('the price job: shows from the Guckplan, one close per day, the same day recomputed, new drops shock once', async () => {
  const csv = ',Sort,Slot,Anime Titel,Eng Anime Titel,Startdatum\n,,1,Alpha Romaji,Alpha,01.10.2026\n,,1,Beta Romaji,,02.10.2026\n,,1,Hidden,Hidden EN,\n';
  assert.deepEqual(seasonShows(csv, [4]).map(s => s.title), ['Alpha', 'Beta Romaji']);
  const shows = seasonShows(csv, [4]);
  const media = new Map([['Alpha', { id: 1, averageScore: 84, popularity: 1000 }]]);
  let s = await updateSeason(undefined, shows, '2026-11-13', { media, ratings: new Map() });
  assert.deepEqual(s.shows.Alpha.closes, [100]);
  s = await updateSeason(s, shows, '2026-11-14', { media, ratings: new Map() });
  const first = s.shows.Alpha.closes[1];
  assert.ok(first > 100);
  s = await updateSeason(s, shows, '2026-11-14', { media, ratings: new Map() });
  assert.deepEqual(s.days, ['2026-11-13', '2026-11-14']);
  assert.equal(s.shows.Alpha.closes[1], first, 'a second run the same day gives the same close');
  const dropped = new Map([['Alpha', [{ user: 'u', status: 'DROPPED', progress: 1, episodes: 12, score: 0 }]]]);
  s = await updateSeason(s, shows, '2026-11-15', { media, ratings: dropped });
  assert.ok(s.shows.Alpha.closes[2] < first * 0.85, 'an early drop crashes it');
  assert.equal(s.shows.Alpha.halted, '2026-11-16', 'halted the next trading day');
  s = await updateSeason(s, shows, '2026-11-16', { media, ratings: dropped });
  assert.equal(s.shows.Alpha.drops, 1);
  assert.equal(s.shows.Alpha.halted, undefined, 'only for that one day');
});

test('opening hours: 8:00 to 24:00 German time, summer and winter time', () => {
  const at = iso => Date.parse(iso);
  assert.equal(marketOpen(at('2026-11-14T06:59:00Z')), false); // 7:59 winter time
  assert.equal(marketOpen(at('2026-11-14T07:00:00Z')), true); // 8:00
  assert.equal(marketOpen(at('2026-11-14T20:59:00Z')), true); // 21:59
  assert.equal(marketOpen(at('2026-11-14T21:00:00Z')), true); // 22:00
  assert.equal(marketOpen(at('2027-07-01T06:00:00Z')), true); // 8:00 summer time
  assert.equal(marketOpen(at('2027-07-01T20:00:00Z')), true); // 22:00 summer time
});

test('season borders are midnight German time, in summer time too', () => {
  // Sommer 2027 starts 1 Jul 00:00 CEST = 30 Jun 22:00 UTC; trading ends a week after 1 Oct 00:00 CEST
  const w = tradingWindow('Sommer 2027', 0);
  assert.equal(new Date(w.to).toISOString(), '2027-10-07T22:00:00.000Z');
  assert.equal(new Date(w.from + 14 * 86400000).toISOString(), '2027-06-30T22:00:00.000Z');
  // Herbst trades until 8 Jan in winter time; Winter until 8 Apr in summer time
  assert.equal(new Date(tradingWindow('Herbst 2026', 0).to).toISOString(), '2027-01-07T23:00:00.000Z');
  assert.equal(new Date(tradingWindow('Winter 2027', 0).to).toISOString(), '2027-04-07T22:00:00.000Z');
});

test('the Sheet counts below the list ("Amount", services) are not shows; old number entries are removed', async () => {
  const csv = [',,,,', ',Sort,Slot,Anime Titel,Eng Anime Titel,Startdatum', ',,,Alpha,Alpha EN,01.10.2026', ',,,Beta,,02.10.2026', ',,,,', ',,Trailer Liste,,',
    ',,Crunchyroll (C),,42,"64,62%"', ',,,Amount,65,'].join('\n');
  assert.deepEqual(seasonShows(csv).map(s => s.title), ['Alpha EN', 'Beta']);
  const s = await updateSeason({ days: ['2026-11-13'], shows: { 65: { closes: [100], pops: [0], droppedBy: {} } } }, seasonShows(csv), '2026-11-13', { media: new Map(), ratings: new Map() });
  assert.deepEqual(Object.keys(s.shows).sort(), ['Alpha EN', 'Beta']);
});


test('midnight boundary and close date in Berlin, including DST changes', () => {
 for(const [before,after,date] of [['2026-11-14T22:59:59Z','2026-11-14T23:00:00Z','2026-11-14'],['2027-07-01T21:59:59Z','2027-07-01T22:00:00Z','2027-07-01']]) {
 assert.equal(marketOpen(Date.parse(before)),true);assert.equal(marketOpen(Date.parse(after)),false);assert.equal(closingDay(Date.parse(after)),date);
 }
 assert.equal(closingDay(Date.parse('2027-03-28T06:00:00Z')),'2027-03-27');
 assert.equal(closingDay(Date.parse('2026-10-25T07:00:00Z')),'2026-10-24');
});

test('dividends: the rate follows the group rating; Sunday closes record the rates', async () => {
  const { dividendRate, isSunday } = await import('../boerse-core.mjs');
  assert.deepEqual([85, 72, 64, 55, 40].map(g => dividendRate(g, 2)), [0.02, 0.015, 0.01, 0.005, 0]);
  assert.equal(dividendRate(null, 0), 0, 'unrated pays nothing');
  assert.equal(isSunday('2026-11-15'), true);
  assert.equal(isSunday('2026-11-14'), false);
  const shows = [{ title: 'Alpha' }, { title: 'Beta' }];
  const ratings = new Map([['Alpha', [{ user: 'a', status: 'CURRENT', score: 85 }, { user: 'b', status: 'CURRENT', score: 81 }]], ['Beta', [{ user: 'a', status: 'CURRENT', score: 40 }]]]);
  let s = await updateSeason(undefined, shows, '2026-11-14', { media: new Map(), ratings });
  assert.equal(s.dividends, undefined, 'Saturday: none');
  s = await updateSeason(s, shows, '2026-11-15', { media: new Map(), ratings });
  assert.equal(s.shows.Alpha.group, 83);
  assert.deepEqual(s.dividends, [{ day: '2026-11-15', rates: { Alpha: 0.02 } }]);
});

test('demand: net shares bought push the close up, sold down, 0.3 % each, at most ±5 % a day', () => {
  assert.equal(demandEffect(0), 0);
  assert.equal(Math.round(demandEffect(10) * 1000) / 1000, 0.03);
  assert.equal(demandEffect(50), 0.05);
  assert.equal(demandEffect(-500), -0.05);
  const base = { prev: 100, fair: 100, seed: 'x' };
  const still = nextClose(base), bought = nextClose({ ...base, flow: 20 }), sold = nextClose({ ...base, flow: -20 });
  assert.ok(bought > still && sold < still);
  assert.ok(Math.abs(bought / still - 1.05) < 0.002, 'capped at +5 %');
});

test('the daily close applies the day\'s demand per show', async () => {
  const shows = [{ title: 'Frieren', romaji: 'Frieren', english: 'Frieren' }, { title: 'Dandadan', romaji: 'Dandadan', english: 'Dandadan' }];
  const media = new Map([['Frieren', { id: 1, averageScore: 70, popularity: 1000 }], ['Dandadan', { id: 2, averageScore: 70, popularity: 1000 }]]);
  const first = await updateSeason(undefined, shows, '2026-11-13', { media, ratings: new Map() });
  const plain = await updateSeason(structuredClone(first), shows, '2026-11-14', { media, ratings: new Map() });
  const busy = await updateSeason(structuredClone(first), shows, '2026-11-14', { media, ratings: new Map(), flow: { Frieren: 100, Dandadan: -3 } });
  const ratio = t => busy.shows[t].closes[1] / plain.shows[t].closes[1];
  assert.ok(Math.abs(ratio('Frieren') - 1.05) < 0.002, 'capped at +5 %');
  assert.ok(Math.abs(ratio('Dandadan') - 0.991) < 0.002, '-3 shares: -0.9 %');
});

test('betting helpers: both bets in week 1, 3-week freeze, odds, combo cap, leg evaluation, and locked stakes', () => {
  assert.equal(earlyFreezeDay('Winter 2027'), '2027-01-22');
  const pre = betWindow('Winter 2027', Date.parse('2026-11-29T12:00:00Z'));
  assert.equal(pre.earlyOpen, true);
  assert.equal(pre.open, true);
  assert.equal(pre.frozen, false);
  const week2 = betWindow('Winter 2027', Date.parse('2027-01-12T12:00:00Z'));
  assert.equal(week2.earlyOpen, false);
  assert.equal(week2.open, false, 'both bets close after the first week');
  assert.equal(week2.frozen, false);
  const week4 = betWindow('Winter 2027', Date.parse('2027-01-23T12:00:00Z'));
  assert.equal(week4.earlyOpen, false);
  assert.equal(week4.open, false);
  assert.equal(week4.frozen, true);
  assert.equal(betLegOdds({ kind: 'trend', pick: 'up_big' }), 3.2);
  assert.equal(betLegOdds({ kind: 'over', target: 85 }), 4.0);
  assert.equal(betLegOdds({ kind: 'under', target: 60 }), 3.4);
  assert.equal(betLegOdds({ kind: 'over', target: 99 }), null);
  assert.equal(betComboOdds([{ kind: 'trend', pick: 'up' }, { kind: 'over', target: 80 }]), 5.2);
  assert.equal(betComboOdds([{ kind: 'over', target: 85 }, { kind: 'over', target: 85 }, { kind: 'over', target: 85 }]), 15, 'capped at 15x');
  assert.equal(evaluateBetLeg({ kind: 'trend', pick: 'up_big' }, { startScore: 70, endScore: 73 }), 'won');
  assert.equal(evaluateBetLeg({ kind: 'trend', pick: 'up_big' }, { startScore: 70, endScore: 72 }), 'lost');
  assert.equal(evaluateBetLeg({ kind: 'trend', pick: 'flat' }, { startScore: 70, endScore: 71 }), 'won');
  assert.equal(evaluateBetLeg({ kind: 'trend', pick: 'down_big' }, { startScore: 70, endScore: 67 }), 'won');
  assert.equal(evaluateBetLeg({ kind: 'over', target: 80 }, { startScore: null, endScore: 80 }), 'won');
  assert.equal(evaluateBetLeg({ kind: 'under', target: 70 }, { startScore: null, endScore: 69 }), 'won');
  assert.equal(evaluateBetLeg({ kind: 'trend', pick: 'up' }, { startScore: null, endScore: 80 }), 'void');
  assert.equal(evaluateBetLeg({ kind: 'over', target: 80 }, { startScore: 70, endScore: null }), 'void');
  const acct = { cash: 700, bets: [{ status: 'open', stake: 200 }, { status: 'won', stake: 100 }] };
  assert.equal(betsLockedSum(acct), 200);
  assert.equal(accountValue(acct, new Map()), 900);
});

test('price job freezes earlyScore/startScore after 3 weeks (freezeDay) and keeps last known score', async () => {
  const shows = [{ title: 'Alpha' }], freezeDay = '2027-01-22';
  let s = await updateSeason(undefined, shows, '2027-01-05', { media: new Map([['Alpha', { id: 1, averageScore: 70, popularity: 500 }]]), ratings: new Map(), freezeDay });
  assert.equal(s.shows.Alpha.earlyScore, undefined, 'not frozen before 3 weeks');
  assert.equal(s.shows.Alpha.score, 70);
  s = await updateSeason(s, shows, '2027-01-22', { media: new Map([['Alpha', { id: 1, averageScore: 75, popularity: 650 }]]), ratings: new Map(), freezeDay });
  assert.equal(s.shows.Alpha.earlyScore, 75, 'frozen at 3 weeks');
  assert.equal(s.shows.Alpha.startScore, 75);
  assert.equal(s.shows.Alpha.earlyScoreDay, '2027-01-22');
  assert.equal(s.shows.Alpha.score, 75);
  s = await updateSeason(s, shows, '2027-02-20', { media: new Map([['Alpha', { id: 1, averageScore: 81, popularity: 800 }]]), ratings: new Map(), freezeDay });
  assert.equal(s.shows.Alpha.earlyScore, 75, 'frozen 3-week score stays fixed');
  assert.equal(s.shows.Alpha.startScore, 75);
  assert.equal(s.shows.Alpha.score, 81);
  s = await updateSeason(s, shows, '2027-02-21', { media: new Map([['Alpha', { id: 1, averageScore: null, popularity: 800 }]]), ratings: new Map(), freezeDay });
  assert.equal(s.shows.Alpha.score, 81, 'last known score preserved when AniList omits it');
});


test('a close splits into parts that add up to the change from the day before', () => {
  const args = { prev: 90, fair: 110, popNow: 1100, popBefore: 1000, trending: 50, newDrops: [{ progress: 2, episodes: 12 }], seed: '2026-12-15:X', flow: 4 };
  const { close, parts } = closeParts(args);
  assert.equal(close, nextClose(args));
  const sum = parts.toFair + parts.momentum + parts.drops + parts.demand + parts.noise;
  assert.ok(Math.abs(sum - (close - 90)) < 0.005);
  assert.ok(parts.toFair > 0 && parts.drops < 0 && parts.demand > 0);
});

test('the Börse opens on the calendar season: Herbst until New Year, then Winter', () => {
  const at = s => Date.parse(s);
  assert.equal(inSeason('Herbst 2026', at('2026-12-31T22:59:00Z')), true);
  assert.equal(inSeason('Winter 2027', at('2026-12-31T22:59:00Z')), false); // listed, but not started
  assert.equal(inSeason('Winter 2027', at('2026-12-31T23:00:00Z')), true); // midnight in Berlin
  assert.equal(inSeason('Herbst 2026', at('2026-12-31T23:00:00Z')), false);
  assert.equal(inSeason('Quatsch', at('2027-01-02T12:00:00Z')), false);
});

test('the depot chart ends at the real value, also when old payouts are no longer kept', () => {
  const season = { days: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], shows: { A: { closes: [100, 110, 120, 130] } } };
  // 1000 start, 2 A bought on 2 Dec (221 with the fee), 50 kept from 4 Dec; 300 came from payouts no longer kept
  const account = { cash: 1129, holdings: { A: 2 }, trades: [{ day: '2026-12-02', title: 'A', qty: 2, price: 110, fee: 1 }], payouts: [{ day: '2026-12-04', amount: 50 }] };
  assert.deepEqual(valueHistory(account, season), [1075, 1149, 1244, 1389]);
  assert.equal(accountValue(account, latestPrices(season)), 1389);
  // nothing dropped: the plain replay; shares that moved along from the season before count from the start
  const moved = { cash: 1200, carried: 450, carriedCash: 200, carriedShares: { A: 2 }, holdings: { A: 2 } };
  assert.deepEqual(valueHistory(moved, season), [1400, 1420, 1440, 1460]);
});
