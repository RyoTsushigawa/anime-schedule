import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/schedule-delays/index.js';
import { openPage, MEDIA, sec } from './harness.mjs';
// "Release-Zeit": the official release time of a show, noted by the group (30 Dec 2026)
const CSV = ['Anime Titel,Eng Anime Titel,Wo,Tag,Uhrzeit,MaRyo,Belly', 'Show Beta,Beta EN,C,Mi.,20:00,Ja,Ja'].join('\n');
const jp = sec(2026, 9, 28, 10);
const streams = { byAnilist: {}, release: {}, status: { 2: { titles: ['Show Beta', 'Beta EN'], next: { episode: 5, at: jp + 7 * 86400 }, airings: [{ episode: 4, at: jp }] } } };
const open = async (releases, extra = {}) => {
  const p = await openPage({ airings: [{ airingAt: jp, episode: 4, media: MEDIA[2] }], streams: structuredClone({ ...streams, ...extra }),
    sheets: { tabs: [['Guckplan Herbst 2026', 111], ['Herbst 2026', 222]], csv: { 111: CSV } },
    movesFile: { moves: [], ...(releases && { releases }) }, storage: { movesKey: 'fixture-only', mode: 'group', time: 'both' } });
  await p.settle(500);
  return p;
};
const row = p => [...p.document.querySelectorAll('#list .day[data-date="2026-10-28"] .row')].find(r => r.textContent.includes('Beta EN'));
const own = offset => ({ id: 2, title: 'Beta EN', offset, service: 'Crunchyroll' });

test('entered in the series menu, shown in the plan, saved as the distance to Japan, taken back', async t => {
  const p = await open();
  t.after(() => p.close());
  const before = row(p).dataset.at;
  p.run(`document.body.classList.contains('editing') || $('editSchedule').click()`);
  await p.settle(300);
  await p.click(row(p).querySelector('.move'));
  assert.equal(p.$('moveRelease').hidden, false);
  await p.click(p.$('moveRelease'));
  assert.equal(p.$('releaseDlg').open, true);
  assert.equal(p.$('releaseRemove').hidden, true);
  const start = p.$('releaseTime').value;
  p.$('releaseTime').value = 'abends';
  await p.click(p.$('releaseSave'));
  assert.match(p.$('releaseMsg').textContent, /Uhrzeit/);
  const later = String((Number(start.slice(0, 2)) + 1) % 24).padStart(2, '0') + start.slice(3);
  p.$('releaseTime').value = later;
  await p.click(p.$('releaseSave'));
  await p.settle(300);
  assert.deepEqual(p.state.movesSaved.releases, [own(3600)]);
  assert.equal(p.$('releaseDlg').open, false);
  assert.equal(row(p).dataset.at - before, 3600000);
  assert.equal(p.run('streamsDe.status[2].next.at'), jp + 7 * 86400 + 3600);
  await p.click(row(p).querySelector('.move'));
  assert.match(p.$('moveReleaseNow').textContent, /eingetragen/);
  await p.click(p.$('moveRelease'));
  await p.click(p.$('releaseRemove'));
  await p.settle(300);
  assert.equal(row(p).dataset.at, before);
  assert.equal(p.run('streamsDe.status[2].next.at'), jp + 7 * 86400);
});

test('counts instead of the automatic time, and only once; a regional lag stays', async t => {
  const p = await open([own(3600)], { release: { 2: { offset: 1800, service: 'Netflix', lag: 1 } } });
  t.after(() => p.close());
  assert.deepEqual(JSON.parse(p.run('JSON.stringify(streamsDe.release[2])')), { offset: 3600, service: 'Crunchyroll', lag: 1 });
  assert.equal(p.run('streamsDe.status[2].airings[0].at'), jp + 1800);
  p.run('applyOwnReleases()');
  assert.equal(p.run('streamsDe.status[2].airings[0].at'), jp + 1800);
});

test('the helper: only with edit rights, checked, one entry per show, the rest stays', async t => {
  let file = { moves: [{ show: 'x' }], editors: [{ person: 'Belly', at: 'x' }], releases: [{ id: 9, offset: 0 }] };
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    if (o?.method === 'PUT') file = JSON.parse(Buffer.from(JSON.parse(o.body).content, 'base64').toString());
    return new Response(JSON.stringify({ sha: 's', content: Buffer.from(JSON.stringify(file)).toString('base64') }));
  });
  const env = { GITHUB_TOKEN: 'x', VOTES: { fetch: async (url, o) => new Response(JSON.stringify({ ok: true, person: o.headers['X-Discord-Token'].slice(2) })) } };
  const send = async (who, release) => (await worker.fetch(new Request('https://delays.test/', { method: 'POST',
    headers: { Origin: 'https://ryotsushigawa.github.io', 'CF-Connecting-IP': String(Math.random()), 'X-Discord-Token': 'd-' + who }, body: JSON.stringify({ release }) }), env, { waitUntil() {} })).status;
  assert.equal(await send('Marius', own(3600)), 403);
  assert.equal(await send('Belly', own(3600)), 200);
  assert.equal(await send('Ryo', own(5400)), 200);
  assert.deepEqual(file.releases.map(r => [r.id, r.offset, r.by]), [[9, 0, undefined], [2, 5400, 'Ryo']]);
  assert.deepEqual(file.moves, [{ show: 'x' }]);
  for (const bad of [null, {}, { ...own(3600), id: 'x' }, own(1.5), own(30 * 86400), { ...own(0), service: 'https://x.de' }]) assert.equal(await send('Ryo', bad), 400, JSON.stringify(bad));
  assert.equal(await send('Ryo', { id: 2, remove: true }), 200);
  assert.deepEqual(file.releases, [{ id: 9, offset: 0 }]);
});
