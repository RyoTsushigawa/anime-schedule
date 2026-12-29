import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, sec, NOW } from './harness.mjs';

// A tab that stays open: a break the afternoon's LiveChart run found shows without reloading the page
const status = { titles: ['Show Beta', 'Beta EN'], next: { episode: 3, at: sec(2026, 10, 6, 16) } };
const file = extra => ({ generated: new Date(NOW).toISOString(), byAnilist: {}, release: {}, status: { 2: { ...status, ...extra } } });
const count = (p, name) => p.run('__asked').filter(u => u.includes(name)).length;
async function open(t) {
  const opts = { streams: file() };
  const p = await openPage(opts);
  t.after(() => p.close());
  await p.settle(600);
  p.run('globalThis.__asked = []; { const f = window.fetch; window.fetch = (u, o) => { __asked.push(String(u)); return f(u, o); }; }');
  return { opts, p };
}

test('every 30 minutes the open page reads the breaks again, and the airing times with the next load', async t => {
  const { opts, p } = await open(t);
  opts.streams = file({ notes: [{ at: sec(2026, 9, 30, 16), text: 'No episode this week' }] });
  await p.run('followSiteData()');
  assert.equal(count(p, 'streams-de.json'), 0, 'not before 30 minutes');
  p.advance(31 * 60000);
  await p.run('followSiteData()');
  assert.equal(count(p, 'streams-de.json'), 1);
  assert.equal(p.run('streamsDe.status[2].notes.length'), 1);
  await p.run('sharedAirings()');
  assert.equal(count(p, 'airings.json'), 1, 'not the copy from when the tab was opened');
});

test('"Aktualisieren" and coming back read them too; without an answer the last ones stay', async t => {
  const { opts, p } = await open(t);
  opts.streams = file({ notes: [{ at: 1 }] });
  await p.run('forceRefreshSchedule()');
  assert.equal(p.run('streamsDe.status[2].notes.length'), 1);
  opts.streams = file();
  await p.run('freshen(true)');
  assert.equal(p.run('streamsDe.status[2].notes'), undefined);
  p.fail.streams = true;
  await p.run('freshen()');
  assert.ok(p.run('streamsDe.status[2]'));
});
