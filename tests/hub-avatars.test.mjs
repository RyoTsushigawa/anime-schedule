import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from './harness.mjs';
// The group's AniList pictures reach the Hub through the read-only snapshot, next to each person's colour.
test('the Hub snapshot carries each person\'s AniList picture, and nothing from other addresses', async t => {
  const p = await openPage();
  t.after(() => p.close());
  await p.settle(400);
  const names = JSON.parse(p.storage()['hub.today.v1']).people.map(x => x.name);
  assert.ok(names.length >= 2, 'the test group has people');
  const [a, b] = names;
  p.run(`groupAvatars = { _at: Date.now(), ${JSON.stringify(a)}: 'https://s4.anilist.co/file/anilistcdn/user/avatar/medium/a.png', ${JSON.stringify(b)}: 'https://evil.test/b.png' }; publishHubToday();`);
  const snap = JSON.parse(p.storage()['hub.today.v1']);
  const of = name => snap.people.find(x => x.name === name);
  assert.equal(of(a).avatar, 'https://s4.anilist.co/file/anilistcdn/user/avatar/medium/a.png');
  assert.equal(of(b).avatar, '', 'an address outside AniList is dropped');
});
test('pictures are only looked up while the Hub is in use, and at most once a week', async t => {
  const p = await openPage();
  t.after(() => p.close());
  await p.settle(400);
  p.run(`profileList = { Belly: [{ provider: 'anilist', name: 'BelmontGabriel' }], Rei: [{ provider: 'anilist', name: 'Reidroc' }] };
    groupAvatars = {}; groupAvatarsAsked = false; localStorage.removeItem('hub.seen.v1');`);
  await p.run('refreshGroupAvatars()');
  assert.equal(p.run('groupAvatarsAsked'), false, 'Hub not in use: nothing asked');
  p.run(`localStorage.setItem('hub.seen.v1', String(Date.now())); groupAvatars = { _at: Date.now() - 86400000 };`);
  await p.run('refreshGroupAvatars()');
  assert.equal(p.run('groupAvatarsAsked'), false, 'looked up yesterday: not again this week');
});
test('when AniList can\'t be reached nothing is stored, so the next visit tries again', async t => {
  const p = await openPage({ fail: new Set(['anilist']) });
  t.after(() => p.close());
  await p.settle(400);
  p.run(`profileList = { Belly: [{ provider: 'anilist', name: 'BelmontGabriel' }] }; groupAvatars = {}; groupAvatarsAsked = false;
    localStorage.setItem('hub.seen.v1', String(Date.now())); localStorage.removeItem('groupAvatars');`);
  await p.run('refreshGroupAvatars()');
  assert.equal(p.storage()['groupAvatars'], undefined);
});
