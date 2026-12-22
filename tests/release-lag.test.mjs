import test from 'node:test';
import assert from 'node:assert/strict';
import { derivedLag, applyConfirmedReleaseLag, lagAfterFinal, reconcileRegionalLag, isDubOnly, keepAiredDates } from '../tools/release-lag.mjs';

// Welsh & Shedar, December 2026: LiveChart lists only the YouTube release (episode 8, Thursday 19:00 UTC),
// AniList the Japanese one (episode 12, the finale, Friday 12:25 UTC).
test('a later release LiveChart numbers on its own gives lag and offset', () => {
  assert.deepEqual(derivedLag({ episode: 8, at: 1797534000 }, { episode: 12, airingAt: 1797596700 }), { lag: 4, offset: -62700 });
});

// The day after: YouTube's episode 8 is out, LiveChart counts down to 9 (Thursday 24 Dec, 02:35), AniList
// still to the Japanese finale 12 (Friday 18 Dec): a week apart, still 4 behind.
test('a week apart between the two releases: lined up on the same week', () => {
  assert.deepEqual(derivedLag({ episode: 9, at: 1798076100 }, { episode: 12, airingAt: 1797596700 }), { lag: 4, offset: 1798076100 - 1797596700 - 7 * 86400 });
});

test('same numbers, the same time or far apart: no lag', () => {
  const at = 1797596700;
  assert.equal(derivedLag({ episode: 12, at: at - 62700 }, { episode: 12, airingAt: at }), null);
  assert.equal(derivedLag({ episode: 3, at: at + 600 }, { episode: 15, airingAt: at }), null); // second cour counted from 1
  assert.equal(derivedLag({ episode: 8, at: at + 4 * 86400 }, { episode: 12, airingAt: at }), null);
  assert.equal(derivedLag({ episode: 1, at }, { episode: 20, airingAt: at - 7200 }), null);
  assert.equal(derivedLag(null, { episode: 12, airingAt: at }), null);
});

test('Lulutto Lilly keeps the German finale one episode behind Japan across status refreshes', () => {
  const japan = { episode: 12, at: 1797773400 };
  const germany = { episode: 12, at: 1798243200 };
  const status = { next: germany, airings: [{ episode: 11, at: 1797168600 }, germany] };
  const release = applyConfirmedReleaseLag(209032, status);
  assert.deepEqual(release, { offset: 0, service: 'YouTube', lag: 1 });
  assert.equal(japan.episode - release.lag, 11);
  assert.deepEqual(status.next, { episode: 13, at: germany.at });
  assert.equal(status.next.episode - release.lag, 12);
  assert.deepEqual(status.airings, [{ episode: 11, at: 1797168600 }, japan, status.next]);
  assert.deepEqual(applyConfirmedReleaseLag(209032, status), release);
  assert.equal(status.airings.length, 3); // already-normalized history is not shifted twice
  status.next = null;
  assert.deepEqual(applyConfirmedReleaseLag(209032, status), release);
  assert.equal(status.airings.at(-1).episode, 13);
  assert.equal(applyConfirmedReleaseLag(12345, status), null);
});

test('a separate regional schedule can reveal a lag even after the Japanese finale', () => {
  const final = {episode:12, airingAt:1797596700};
  assert.deepEqual(lagAfterFinal({episode:12, at:final.airingAt+7*86400}, final, 12), {lag:1,offset:0});
  assert.deepEqual(lagAfterFinal({episode:9, at:1798138800}, final, 12), {lag:4,offset:-62700});
  assert.equal(lagAfterFinal({episode:12, at:final.airingAt}, final, 12), null);
  assert.equal(lagAfterFinal({episode:13, at:final.airingAt+7*86400}, final, 12), null);
  assert.equal(lagAfterFinal({episode:10, at:final.airingAt+7*86400}, {...final,episode:11}, 12), null);
});

test('Welsh & Shedar retains canonical history and four-week lag over empty or repeated refreshes', () => {
  const previousRelease = {lag:4,offset:-62700,service:'YouTube'};
  const previousStatus = {airings:[{episode:12,at:1797534000}],next:{episode:13,at:1798138800}};
  const local = {episode:10,at:1798743600,service:'YouTube'};
  const status = {airingStatus:{episodes:12}, airings:[local],next:local};
  const now = 1798200000*1000;
  assert.deepEqual(reconcileRegionalLag({status,previousStatus,previousRelease,local,now}), previousRelease);
  assert.deepEqual(status.airings.map(a=>a.episode), [12,13,14]);
  assert.equal(status.next.episode - previousRelease.lag,10);
  const empty = {airingStatus:{episodes:12}};
  assert.deepEqual(reconcileRegionalLag({status:empty,previousStatus:status,previousRelease,now}), previousRelease);
  assert.equal(empty.next,null);
  assert.deepEqual(empty.airings,status.airings);
  const refreshed = {airingStatus:{episodes:12}};
  assert.deepEqual(reconcileRegionalLag({status:refreshed,previousStatus:empty,previousRelease,local,now}), previousRelease);
  assert.deepEqual(refreshed.airings,status.airings);
});

test('new lag requires observed regional dates; explicit lag survives both refresh modes', () => {
  const status = {airingStatus:{episodes:12}};
  const japanFinal = {episode:12,airingAt:1797596700};
  assert.equal(reconcileRegionalLag({status,japanFinal,now:1798200000*1000}), null);
  const local = {episode:12,at:japanFinal.airingAt+7*86400,service:'YouTube'};
  assert.deepEqual(reconcileRegionalLag({status,japanFinal,local,now:1798200000*1000}), {lag:1,offset:0,service:'YouTube'});
  assert.equal(status.next.episode,13);
  const explicit = {lag:2,offset:0,service:'Crunchyroll'};
  const direct = {airingStatus:{episodes:12}};
  assert.deepEqual(reconcileRegionalLag({status:direct,reported:explicit,local:{episode:8,at:1798138800,service:'Crunchyroll'},now:1798200000*1000}),explicit);
  assert.equal(direct.next.episode,10);
});

test('Welsh & Shedar published Thursday schedule extends to its regional finale on 14 January', () => {
  const status = {airingStatus:{episodes:12}};
  const release = applyConfirmedReleaseLag(216895,status,{now:Date.parse('2026-12-20T18:00:00Z')});
  assert.equal(release.lag,4);
  assert.equal(status.next.episode-release.lag,9);
  assert.equal(status.airings.at(-1).episode-release.lag,12);
  assert.equal(new Date(status.airings.at(-1).at*1000).toISOString(),'2027-01-14T19:00:00.000Z');
  const later = {airingStatus:{episodes:12}};
  applyConfirmedReleaseLag(216895,later,{previousStatus:status,previousRelease:release,now:Date.parse('2027-01-01T10:00:00Z')});
  assert.equal(later.next.episode-release.lag,11);
});

test('Beerus sub simulcast cannot inherit the falsely inferred delayed dub numbering', () => {
  const status = {airingStatus:{status:'RELEASING'}};
  const release = applyConfirmedReleaseLag(206814,status,{previousRelease:{lag:5,offset:-252900,service:'Crunchyroll'},
    previousStatus:{airings:[{episode:12,at:1798128000}]},
    japaneseAirings:[{episode:11,airingAt:1797776100},{episode:12,airingAt:1798380900}],
    now:Date.parse('2026-12-20T18:00:00Z')});
  assert.equal(release.lag,undefined);
  assert.equal(status.next.episode,12);
  assert.deepEqual(status.airings,[{episode:11,at:1797782400},{episode:12,at:1798387200}]);
});

test('a dubbed countdown is not evidence for the subtitled regional lag', () => {
  for (const title of ['Streaming (Dubbed)', 'Simulcast (Dub)', 'Streaming (German Dub)']) assert.equal(isDubOnly({title}),true);
  for (const title of ['Streaming (Subbed)', 'Streaming', 'Simulcast (Sub & Dub)']) assert.equal(isDubOnly({title}),false);
});

// Secret Saint, 20/21 Dec 2026: the finale was out on 19 Dec, then LiveChart counted down to "episode 13" on 26 Dec and
// the finale left everyone's Catch-up.
test('an aired episode keeps its date when LiveChart counts on after it', () => {
  const at = day => Date.UTC(2026, 11, day, 13) / 1000, now = Date.UTC(2026, 11, 21, 8);
  const run = (old, next, status, japan) => {
    const s = { airingStatus: { status }, airings: [{ episode: 13, at: next }] };
    keepAiredDates(s, { airings: [{ episode: 13, at: old }] }, japan, now);
    return s.airings[0].at;
  };
  const aired = [{ episode: 13, airingAt: at(19) }];
  assert.equal(run(at(19), at(26), 'FINISHED', []), at(19));
  assert.equal(run(at(19), at(26), 'RELEASING', aired), at(19), 'AniList has it aired, its status is still behind');
  assert.equal(run(at(21), at(28), 'RELEASING', aired), at(21), 'out in Japan, ours only hours away');
  assert.equal(run(at(19), at(26), 'RELEASING', [{ episode: 13, airingAt: at(26) }]), at(26), 'really postponed');
  assert.equal(run(at(26), at(28), 'RELEASING', []), at(28), 'still to come: rescheduled');
  assert.equal(run(at(19), at(19) + 3600, 'FINISHED', aired), at(19) + 3600, 'corrected by an hour');
});
