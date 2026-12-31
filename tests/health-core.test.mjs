import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
// Wartung › Zustand: when a background job, a data file or a helper counts as a problem (health-core.js).
const HealthCore = createRequire(import.meta.url)('../health-core.js');
const H = 3600000, NOW = Date.parse('2026-11-26T15:00:00Z');
const at = hoursAgo => new Date(NOW - hoursAgo * H).toISOString();
const run = (hoursAgo, conclusion, extra = {}) => ({ id: Math.round(hoursAgo * 10), created_at: at(hoursAgo), updated_at: at(hoursAgo), status: conclusion ? 'completed' : 'in_progress', conclusion, html_url: 'https://github.com/x/runs/' + hoursAgo, run_attempt: 1, ...extra });
const daily = HealthCore.JOBS.find(j => j.file === 'morning.yml'), weekly = HealthCore.JOBS.find(j => j.file === 'season-livechart-refresh.yml');

test('a job that ran fine recently is ok, also when GitHub started it hours late', () => {
  const s = HealthCore.jobState(daily, [run(30, 'success'), run(55, 'success')], NOW);
  assert.equal(s.level, 'ok');
  assert.equal(s.restart, null);
  assert.match(s.text, /zuletzt gelaufen vor 30 Std\./);
});

test('overdue only after twice the interval plus half a day; then a fresh start is offered', () => {
  assert.equal(HealthCore.jobState(daily, [run(59, 'success')], NOW).level, 'ok');
  const late = HealthCore.jobState(daily, [run(61, 'success')], NOW);
  assert.equal(late.level, 'warn');
  assert.match(late.text, /überfällig · zuletzt erfolgreich vor 3 Tagen/);
  assert.deepEqual(late.restart, { kind: 'dispatch', file: 'morning.yml' });
  assert.equal(HealthCore.jobState(weekly, [run(300, 'success')], NOW).level, 'ok', 'weekly: fine for two weeks and a bit');
});

test('one failed run of a scheduled job waits for its next turn; it can be rerun once', () => {
  const s = HealthCore.jobState(daily, [run(2, 'failure'), run(26, 'success')], NOW);
  assert.equal(s.level, 'ok');
  assert.equal(s.pending, true);
  assert.match(s.wait, /Morgenlauf hat einmal nicht geklappt/);
  assert.match(s.text, /fehlgeschlagen vor 2 Std\. · zuletzt erfolgreich vor 26 Std\./);
  assert.deepEqual(s.restart, { kind: 'rerun', run: 20 });
  assert.equal(s.url, 'https://github.com/x/runs/2');
  const retried = HealthCore.jobState(daily, [run(1, 'failure', { run_attempt: 2 }), run(26, 'success')], NOW);
  assert.deepEqual(retried.restart, { kind: 'dispatch', file: 'morning.yml' }, 'already retried: a fresh start instead');
  const twice = HealthCore.jobState(daily, [run(1, 'failure'), run(25, 'failure'), run(49, 'success')], NOW);
  assert.match(twice.text, /2× hintereinander/);
  assert.deepEqual([twice.level, twice.wait], ['error', undefined]);
  assert.equal(HealthCore.jobState(daily, [run(40, 'failure'), run(64, 'success')], NOW).level, 'error', 'failed once and no turn since: overdue');
  assert.equal(HealthCore.jobState(daily, [run(2, 'failure')], NOW).level, 'error', 'never worked');
  const post = HealthCore.JOBS.find(j => j.file === 'discord-daily.yml');
  assert.equal(HealthCore.jobState(post, [run(2, 'failure'), run(26, 'success')], NOW).level, 'error', 'the daily post counts at once');
});

test('a failure before the last success no longer counts; cancelled is not a failure', () => {
  assert.equal(HealthCore.jobState(daily, [run(2, 'success'), run(10, 'failure')], NOW).level, 'ok');
  assert.equal(HealthCore.jobState(daily, [run(2, 'cancelled'), run(20, 'success')], NOW).level, 'ok');
});

test('while a run is going nothing is restarted', () => {
  const s = HealthCore.jobState(daily, [run(0.1, null), run(3, 'failure'), run(30, 'success')], NOW);
  assert.equal(s.restart, null);
  assert.match(s.text, /läuft gerade/);
});

test('data files: LiveChart status waits for the next Morgenlauf after 36 hours, errors after 4 days; unreadable is a warning', () => {
  const live = HealthCore.DATA.find(d => d.id === 'data:livechart');
  assert.equal(HealthCore.dataState(live, at(20), NOW).level, 'ok');
  const old = HealthCore.dataState(live, at(40), NOW);
  assert.equal(old.level, 'ok');
  assert.match(old.wait, /nächste Morgenlauf/);
  assert.equal(HealthCore.dataState(live, at(20), NOW).wait, undefined);
  assert.equal(HealthCore.dataState(live, at(100), NOW).level, 'error');
  assert.equal(HealthCore.dataState(live, undefined, NOW).level, 'warn');
});

test('helpers and the summary line', () => {
  const votes = HealthCore.HELPERS[0];
  assert.equal(HealthCore.helperState(votes, 'ok').level, 'ok');
  assert.equal(HealthCore.helperState(votes, 'error').level, 'error');
  assert.equal(HealthCore.helperState(votes, 'offline').level, 'ok', 'offline: not the helper\'s fault');
  assert.equal(HealthCore.summary([{ level: 'ok' }]), 'Nichts zu tun');
  assert.equal(HealthCore.summary([{ level: 'warn' }, { level: 'error' }, { level: 'ok' }]), '2 Sachen für dich');
  assert.equal(HealthCore.worst([{ level: 'warn' }, { level: 'error' }]), 'error');
});

test('every job in the list exists and can be started by hand', async () => {
  const { readFileSync } = await import('node:fs');
  for (const job of HealthCore.JOBS.filter(j => !j.rerunOnly)) {
    const yml = readFileSync(new URL('../.github/workflows/' + job.file, import.meta.url), 'utf8');
    assert.match(yml, /workflow_dispatch/, job.file);
    // runs on its own: GitHub's timer or the Cloudflare helper's signal; a deploy (every: 0) on a change on main
    assert.match(yml, job.every ? /schedule:|repository_dispatch:/ : /push:/, job.file);
  }
});

test('data files: the LiveChart status also counts the PC run\'s stamp, and the next season needs the whole catalog', () => {
  const live = HealthCore.DATA.find(d => d.id === 'data:livechart');
  const input = json => HealthCore.dataInput(live, json);
  // the Sunday PC run writes only "generated"; the twice-daily run adds "statusUpdated": the newer one counts
  assert.equal(HealthCore.dataState(live, input({ generated: at(20) }), NOW).level, 'ok');
  assert.match(HealthCore.dataState(live, input({ generated: at(100), statusUpdated: at(5) }), NOW).text, /vor 5 Std\./);
  assert.match(HealthCore.dataState(live, input({ generated: at(5), statusUpdated: at(100) }), NOW).text, /vor 5 Std\./);
  assert.equal(HealthCore.dataState(live, input(null), NOW).level, 'warn');
  const wo = HealthCore.DATA.find(d => d.id === 'data:season-wo');
  const catalog = { generated: at(20), seasons: { 'fall-2026': [], 'winter-2027': [{ wo: 'C', woChecked: at(3) }, {}] } };
  const s = HealthCore.dataState(wo, HealthCore.dataInput(wo, catalog), NOW);
  assert.match(s.text, /^winter 2027: 1\/2 mit genutztem Dienst · 0 ohne · 1 ungeprüft/);
  // short-form anime don't count: an unchecked short is no warning
  const shorts = { generated: at(20), seasons: { 'winter-2027': [{ wo: 'C', woChecked: at(3) }, { short: true }] } };
  assert.match(HealthCore.dataState(wo, HealthCore.dataInput(wo, shorts), NOW).text, /^winter 2027: 1\/1 mit genutztem Dienst · 0 ohne · 0 ungeprüft/);
  // the PC run checked both, seasons.json lost one: says "fehlen", not "ungeprüft"
  const pc = { pcRefresh: { upcomingSeason: { key: 'winter-2027', shows: 2, checked: 2 } } };
  const lost = HealthCore.dataState(wo, HealthCore.dataInput(wo, catalog, pc), NOW);
  assert.match(lost.text, /1 fehlen \(der PC-Lauf hatte 2 geprüft\)/);
  // weekly from the 15th: checks from two weeks ago that an old PC script skipped are stale, not lost
  const weekly = Date.parse('2026-12-16T12:00:00Z'), old = new Date(weekly - 15 * 24 * H).toISOString();
  const staleCat = { generated: at(20), seasons: { 'winter-2027': [{ wo: 'C', woChecked: old }, { wo: '', woChecked: old }] } };
  const skipped = HealthCore.dataState(wo, HealthCore.dataInput(wo, staleCat, pc), weekly);
  assert.match(skipped.text, /2 ungeprüft/);
  assert.match(skipped.wait, /^2 Anime der nächsten Season prüft der PC-Lauf, sobald der PC an ist\.$/);
  // most left out although the PC ran since the 15th: the run itself has a problem
  const ran = HealthCore.dataState(wo, HealthCore.dataInput(wo, staleCat, { ...pc, generated: '2026-12-16T08:00:00Z' }), weekly);
  assert.equal(ran.level, 'warn');
  assert.match(ran.why, /altes tools\/build-streams\.mjs/);
  // a few new shows after that run: they wait for the next one, with its day
  const few = { seasons: { 'winter-2027': [1, 2, 3].map(() => ({ wo: 'C', woChecked: '2026-12-16T08:00:00Z' })).concat({}) } };
  const waits = HealthCore.dataState(wo, HealthCore.dataInput(wo, few, { generated: '2026-12-16T08:00:00Z' }), weekly);
  assert.equal(waits.level, 'ok');
  assert.match(waits.wait, /^1 Anime der nächsten Season prüft der PC-Lauf ab Di\.?, 22\.12\.$/);
  // the next season is only read in the current season's last month: before that, no list is fine
  const early = Date.parse('2027-01-10T12:00:00Z'), fallOnly = { generated: at(20), seasons: { 'winter-2027': [] } };
  assert.equal(HealthCore.dataState(wo, HealthCore.dataInput(wo, fallOnly), early).level, 'ok');
  assert.equal(HealthCore.dataState(wo, HealthCore.dataInput(wo, fallOnly), Date.parse('2027-03-10T12:00:00Z')).level, 'warn');
  // from the 15th of the last month a check older than 8 days counts as unchecked (weekly before the start)
  const midDec = Date.parse('2026-12-20T12:00:00Z'), checkedAt = days => new Date(midDec - days * 24 * H).toISOString();
  const weekOld = { generated: checkedAt(1), seasons: { 'winter-2027': [{ wo: 'C', woChecked: checkedAt(7) }] } };
  assert.equal(HealthCore.dataState(wo, HealthCore.dataInput(wo, weekOld), midDec).level, 'ok');
  const stale = { generated: checkedAt(1), seasons: { 'winter-2027': [{ wo: 'C', woChecked: checkedAt(10) }] } };
  const late = HealthCore.dataState(wo, HealthCore.dataInput(wo, stale, { generated: checkedAt(1) }), midDec);
  assert.equal(late.level, 'warn');
  assert.match(late.why, /jede Woche/);
  assert.equal(HealthCore.dataState(wo, HealthCore.dataInput(wo, stale), Date.parse('2026-12-10T12:00:00Z')).level, 'ok', 'before the 15th: 35 days');
  const seasons = HealthCore.DATA.find(d => d.id === 'data:seasons');
  assert.equal(HealthCore.dataInput(seasons, catalog), catalog.generated, 'plain entries still get only their stamp');
});

test('next season Guckplan tab: checked from mid-December, ok once the nightly copy found it', () => {
  const late = Date.parse('2026-12-20T12:00:00Z');
  assert.equal(HealthCore.nextSeasonKey(late), 'winter-2027');
  assert.equal(HealthCore.nextSeasonKey(Date.parse('2026-04-02T12:00:00Z')), 'summer-2026');
  assert.equal(HealthCore.planState(null, Date.parse('2026-12-03T12:00:00Z')).level, 'ok');
  const missing = HealthCore.planState({ plan: null }, late);
  assert.equal(missing.level, 'warn');
  assert.match(missing.fix, /Guckplan Winter 2027/);
  assert.equal(HealthCore.planState({ plan: { source: 'list', tab: 'Liste Winter 2027' } }, late).level, 'warn', 'the vote list alone is not the plan');
  assert.equal(HealthCore.planState({ plan: { source: 'plan', tab: 'Guckplan Winter 2027' } }, late).level, 'ok');
});

test('next season Guckplan tab: with a Trailer watch date, only checked from the day after it', () => {
  const tw = { season: 'Winter 2027', day: '2026-12-20', time: '16:00' };
  assert.equal(HealthCore.planState({ plan: null }, Date.parse('2026-12-16T06:00:00Z'), tw).level, 'ok', 'before the watch');
  assert.match(HealthCore.planState({ plan: null }, Date.parse('2026-12-16T06:00:00Z'), tw).text, /nach dem Trailer watch \(20\.12\.\)/);
  assert.equal(HealthCore.planState({ plan: null }, Date.parse('2026-12-20T20:00:00Z'), tw).level, 'ok', 'the evening of the watch');
  assert.equal(HealthCore.planState({ plan: null }, Date.parse('2026-12-21T06:00:00Z'), tw).level, 'warn', 'the day after');
  assert.equal(HealthCore.planState({ plan: null }, Date.parse('2026-12-16T06:00:00Z'), { ...tw, season: 'Herbst 2026' }).level, 'warn', 'an old watch: mid-month rule');
});

test('bot update: warns when the bot PC has not fetched the release a day after publishing', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const release = (count, hours) => ({ assets: [{ name: 'bot-update.json', download_count: 0 }, { name: 'bot-update-8.6.0.zip', download_count: count, updated_at: new Date(now - hours * 3600000).toISOString() }] });
  assert.equal(HealthCore.botState(release(1, 30), now).text, 'v8.6.0 geholt');
  assert.equal(HealthCore.botState(release(0, 1), now).level, 'ok');
  assert.equal(HealthCore.botState(release(0, 20), now).level, 'ok', 'off for an evening');
  const stuck = HealthCore.botState(release(0, 30), now);
  assert.equal(stuck.level, 'warn');
  assert.match(stuck.fix, /auto-update\.sh/);
  assert.equal(HealthCore.botState(null, now).level, 'ok', 'an unreadable release is no alarm');
});

test('a deploy job: never overdue, only a failure counts', () => {
  const deploy = HealthCore.JOBS.find(j => j.file === 'schedule-delays-deploy.yml');
  const run = (hours, conclusion) => ({ status: 'completed', conclusion, created_at: at(hours), updated_at: at(hours) });
  assert.equal(HealthCore.jobState(deploy, [run(24 * 90, 'success')], NOW).level, 'ok', 'months without a change');
  assert.equal(HealthCore.jobState(deploy, [], NOW).level, 'ok');
  assert.equal(HealthCore.jobState(deploy, [run(2, 'failure'), run(24 * 90, 'success')], NOW).level, 'error');
});

test('PC run: last report from the votes helper, next due date, a stop tries again by itself', () => {
  const now = Date.parse('2026-12-16T09:00:00Z'), gen = '2026-12-15T11:38:22Z';
  const none = HealthCore.pcRunState(null, gen, now);
  assert.equal(none.level, 'ok');
  assert.match(none.text, /noch kein Bericht vom PC · nächster Lauf ab Mo\.?, 21\.12\./);
  const skipped = HealthCore.pcRunState({ at: '2026-12-16T04:01:00Z', status: 'skipped', note: 'Daten 0,7 Tage alt' }, gen, now);
  assert.match(skipped.text, /^zuletzt vor 5 Std\.: übersprungen \(Daten 0,7 Tage alt\)/);
  // a crashed check no longer stops the upload: the run is done, and says which check broke
  const checked = HealthCore.pcRunState({ at: '2026-12-16T04:20:00Z', status: 'done', note: 'title-check.mjs brach ab (exit 3)' }, gen, now);
  assert.equal(checked.level, 'ok');
  assert.match(checked.text, /^zuletzt vor 5 Std\.: erledigt \(title-check\.mjs brach ab \(exit 3\)\)/);
  const stopped = HealthCore.pcRunState({ at: '2026-12-16T04:20:00Z', status: 'stopped', note: 'publish.mjs brach ab (exit 1)' }, gen, now);
  assert.equal(stopped.level, 'ok');
  assert.match(stopped.wait, /beim nächsten Start wieder/);
  // links 10 days old: the one warning is the stream links', and the PC line shows the reason and the command
  const links = HealthCore.DATA.find(d => d.id === 'data:streams'), old = '2026-12-05T08:00:00Z';
  const late = HealthCore.pcRunState({ at: '2026-12-16T04:20:00Z', status: 'stopped', note: 'exit 1' }, old, now);
  assert.equal(late.wait, undefined);
  assert.match(late.text, /abgebrochen: exit 1 .*weekly-run\.mjs --force/);
  assert.equal(HealthCore.dataState(links, { generated: '2026-12-07T08:00:00Z' }, now).level, 'ok');
  const missed = HealthCore.dataState(links, { generated: old }, now);
  assert.deepEqual([missed.level, missed.title], ['warn', 'PC-Lauf fehlt seit 11 Tagen']);
  assert.match(HealthCore.pcRunState({ at: '2026-12-10T04:00:00Z', status: 'done' }, '2026-12-10T04:30:00Z', now).text, /seitdem kein Bericht \(PC aus\?\) · nächster Lauf: fällig/);
});

test('every warning that needs a person says how to fix it', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  for (const entry of HealthCore.DATA) {
    const s = HealthCore.dataState(entry, null, now);
    if (s.level !== 'ok') assert.ok(s.fix, entry.id);
  }
  assert.ok(HealthCore.planState({ plan: null }, now).fix);
  assert.ok(HealthCore.helperState(HealthCore.HELPERS[0], 'error').fix);
});

test('Season-Start: only in the last month before a season; the Trailer watch as its first step', () => {
  const at = s => Date.parse(s);
  assert.equal(HealthCore.seasonStart(at('2026-11-30T12:00:00Z')), null);
  assert.deepEqual(HealthCore.seasonStart(at('2026-12-16T12:00:00Z')), { name: 'Winter 2027', month: 'Januar' });
  assert.deepEqual(HealthCore.seasonStart(at('2027-03-02T12:00:00Z')), { name: 'Frühling 2027', month: 'April' });
  assert.equal(HealthCore.seasonStart(at('2027-09-20T12:00:00Z')).month, 'Oktober');
  const trailer = { season: 'Winter 2027', day: '2026-12-20', time: '16:00' };
  const before = HealthCore.trailerState(trailer, at('2026-12-16T12:00:00Z'));
  assert.equal(before.pending, true);
  assert.match(before.text, /20\.12\., 16:00 \(in 4 Tagen\)/);
  assert.match(HealthCore.trailerState(trailer, at('2026-12-19T22:00:00Z')).text, /\(morgen\)/);
  const after = HealthCore.trailerState(trailer, at('2026-12-21T09:00:00Z'));
  assert.deepEqual([after.pending, after.text.startsWith('war am ')], [undefined, true]);
  assert.equal(HealthCore.trailerState({ season: 'Herbst 2026', day: '2026-09-20' }, at('2026-12-16T12:00:00Z')).text, 'noch kein Termin');
  assert.equal(HealthCore.planState(null, at('2026-12-16T12:00:00Z'), trailer).pending, true, 'waiting, not done');
});

test('the PC key: warned two weeks before it runs out, an error once it has', () => {
  const now = Date.parse('2026-12-16T12:00:00Z'), run = { at: '2026-12-16T05:00:00Z', status: 'done' };
  assert.equal(HealthCore.pcRunState({ ...run, keyEnds: '2027-02-01T00:00:00Z' }, '2026-12-15T11:00:00Z', now).level, 'ok');
  const soon = HealthCore.pcRunState({ ...run, keyEnds: '2026-12-25T00:00:00Z' }, '2026-12-15T11:00:00Z', now);
  assert.equal(soon.level, 'warn');
  assert.match(soon.text, /GitHub-Schlüssel des PCs läuft ab am 25\.12\.2026/);
  assert.match(soon.fix, /github-token\.txt/);
  assert.equal(HealthCore.pcRunState({ ...run, keyEnds: '2026-12-10T00:00:00Z' }, '2026-12-15T11:00:00Z', now).level, 'error');
});

test('V64 restore rehearsal: none yet is fine, a fresh good one is fine, a failed or stale one needs a look', () => {
 const now = Date.parse('2026-12-20T12:00:00Z');
 assert.equal(HealthCore.ledgerCheckState(null, now).level, 'ok');
 assert.equal(HealthCore.ledgerCheckState({ at: '2026-12-07T21:30:00Z', day: '2026-12-06', ok: true, records: 120, differ: [] }, now).level, 'ok');
 assert.equal(HealthCore.ledgerCheckState({ at: '2026-10-05T21:30:00Z', day: '2026-10-04', ok: true, records: 120, differ: [] }, now).level, 'warn');
 const bad = HealthCore.ledgerCheckState({ at: '2026-12-07T21:30:00Z', day: '2026-12-06', ok: false, records: 120, differ: ['board:1'] }, now);
 assert.deepEqual([bad.level, /board:1/.test(bad.text)], ['warn', true]);
});

test('H4: the Pages run and the Daily Post are watched; Pages can only be run again, never started anew', () => {
  const pages = HealthCore.JOBS.find(j => j.name === 'Website veröffentlichen');
  assert.ok(HealthCore.JOBS.some(j => j.file === 'discord-daily.yml') && HealthCore.JOBS.some(j => j.file === 'bot-release.yml'));
  assert.equal(HealthCore.jobState(pages, [run(300, 'success')], NOW).level, 'ok', 'no change for days: not overdue');
  assert.deepEqual(HealthCore.jobState(pages, [run(1, 'failure'), run(5, 'success')], NOW).restart, { kind: 'rerun', run: 10 });
  const twice = HealthCore.jobState(pages, [run(1, 'failure', { run_attempt: 2 }), run(5, 'success')], NOW);
  assert.equal(twice.level, 'error');
  assert.equal(twice.restart, null);
  assert.match(twice.fix, /nächste Änderung auf main/);
});
