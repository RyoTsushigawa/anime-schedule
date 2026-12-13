import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { parseAbsenceHint } from '../features/absent-message.js';
import abwesendFeatures, { cleanAbsenceReason } from '../features/absent.js';
import { absentTextFor } from '../features/today.js';
import { allReasons, cleanDelayReason, setFile } from '../features/site-delays.js';
import { rememberDelayReason, todayKey } from '../features/status.js';
import wheelFeatures, { spinButtons, _data as wheelData } from '../features/wheel.js';
import { compareVersions, formatRestartNotice } from '../features/settings.js';
import { integrationSummary } from '../features/settings-check.js';

const [abwesendFeature] = abwesendFeatures;
const [wheelFeature] = wheelFeatures;

test.after(() => {
  for (const name of ['settings.json', 'status.json', 'wheels.json']) {
    rmSync(new URL(`../${name}`, import.meta.url), { force: true });
  }
});

test('parseAbsenceHint detects German day, time and spontan cues and defaults to today whole-day', () => {
  const today = '2026-11-30'; // Monday
  assert.deepEqual(parseAbsenceHint('', today), { day: '2026-11-30', from: null, until: null, maybe: false });
  assert.deepEqual(parseAbsenceHint('bin heute nicht da', today), { day: '2026-11-30', from: null, until: null, maybe: false });
  assert.deepEqual(parseAbsenceHint('bin morgen leider weg', today), { day: '2026-12-01', from: null, until: null, maybe: false });
  assert.deepEqual(parseAbsenceHint('übermorgen erst ab 21 Uhr da', today), { day: '2026-12-02', from: null, until: '21:00', maybe: false });
  assert.deepEqual(parseAbsenceHint('komme heute erst um 20:30', today), { day: '2026-11-30', from: null, until: '20:30', maybe: false });
  assert.deepEqual(parseAbsenceHint('muss freitag ab 20:30 weg', today), { day: '2026-12-04', from: '20:30', until: null, maybe: false });
  assert.deepEqual(parseAbsenceHint('bin nur bis 20 Uhr da', today), { day: '2026-11-30', from: '20:00', until: null, maybe: false });
  assert.deepEqual(parseAbsenceHint('bin am 05.12. nicht da', today), { day: '2026-12-05', from: null, until: null, maybe: false });
  assert.deepEqual(parseAbsenceHint('komme heute vielleicht spontan dazu', today), { day: '2026-11-30', from: null, until: null, maybe: true });
  assert.deepEqual(parseAbsenceHint('morgen evtl da', today), { day: '2026-12-01', from: null, until: null, maybe: true });
  assert.deepEqual(parseAbsenceHint('komme heute vielleicht erst ab 21 Uhr', today), { day: '2026-11-30', from: null, until: '21:00', maybe: false });
});

test('cleanAbsenceReason trims and enforces length and no-link/no-ping rules', () => {
  assert.deepEqual(cleanAbsenceReason(null), { value: '', error: null });
  assert.deepEqual(cleanAbsenceReason('  Spätschicht   bis 22 Uhr  '), { value: 'Spätschicht bis 22 Uhr', error: null });
  assert.ok(cleanAbsenceReason('x'.repeat(61)).error);
  assert.ok(cleanAbsenceReason('siehe https://example.com').error);
  assert.ok(cleanAbsenceReason('hallo @everyone').error);
});

test('absentTextFor honors rule.skip and formats spontan da + reason', () => {
  setFile({
    moves: [],
    absent: [
      { day: '2026-11-30', people: ['Terra'], maybe: true, reason: 'Training' },
      { day: '2026-11-30', people: ['Belly'], until: '21:00' }
    ],
    absentRules: [
      { id: 'r1', person: 'Marius', weekdays: [0], start: '2026-11-01', until: '21:00', skip: ['2026-11-30'] },
      { id: 'r2', person: 'Rei', weekdays: [0], start: '2026-11-01', maybe: true }
    ]
  });
  const text = absentTextFor('2026-11-30', null);
  assert.equal(text, 'Terra (spontan da, Training), Belly (bis 21:00), Rei (spontan da)');
});

test('/abwesend add auto-detects caller, supports spontan + grund, and remove skips recurring rule day', async () => {
  const origFetch = globalThis.fetch;
  const origUrl = process.env.DELAYS_URL;
  const origKey = process.env.DELAYS_KEY;
  process.env.DELAYS_URL = 'https://helper.test/';
  process.env.DELAYS_KEY = 'test-key-that-is-long-enough-123';

  const day = todayKey();
  const wd = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;
  const sent = [];
  let remoteFile = {
    moves: [],
    absent: [],
    absentRules: [{ id: 'rule-1', person: 'Marius', weekdays: [wd], start: '2026-01-01', until: '21:00' }]
  };

  globalThis.fetch = async (url, options = {}) => {
    const u = String(url);
    const jsonReply = data => ({ ok: true, status: 200, json: async () => data });
    if (u.endsWith('wrapped-profiles.json')) return jsonReply({ MaRyo: [], Marius: [], Rei: [], Terra: [] });
    if (u.startsWith('https://api.github.com/')) return jsonReply(remoteFile);
    if (u === 'https://helper.test/') {
      const op = JSON.parse(options.body);
      sent.push(op);
      remoteFile = {
        ...remoteFile,
        absent: [...remoteFile.absent.filter(x => !op.days.includes(x.day)), ...op.absent],
        ...(op.rules ? { absentRules: op.rules } : {})
      };
      return jsonReply(remoteFile);
    }
    throw new Error('unexpected fetch: ' + u);
  };

  const makeInteraction = ({ sub, strings = {}, bools = {}, displayName = 'Terra', username = 'terramel' }) => {
    const replies = [];
    return {
      replies,
      member: { displayName },
      user: { globalName: displayName, username },
      options: {
        getSubcommand: () => sub,
        getString: k => strings[k] ?? null,
        getBoolean: k => bools[k] ?? null
      },
      deferReply: async () => {},
      reply: async r => { replies.push(r); },
      editReply: async r => { replies.push(r); },
      deleteReply: async () => {}
    };
  };

  try {
    // 1) Auto-detect caller when person is omitted, with spontan: true and grund
    const iAdd = makeInteraction({
      sub: 'add',
      bools: { spontan: true },
      strings: { grund: 'Komme evtl nach Training' }
    });
    await abwesendFeature.execute(iAdd);
    assert.deepEqual(sent.at(-1), {
      absent: [{ day, people: ['Terra'], maybe: true, reason: 'Komme evtl nach Training' }],
      days: [day]
    });
    assert.match(iAdd.replies[0].content, /Terra spontan da.*Komme evtl nach Training/);

    // 2) Remove on a recurring rule day adds day to rule.skip and sends `rules`
    const iRem = makeInteraction({
      sub: 'remove',
      displayName: 'Marius',
      username: 'marius'
    });
    await abwesendFeature.execute(iRem);
    assert.deepEqual(sent.at(-1), {
      absent: [{ day, people: ['Terra'], maybe: true, reason: 'Komme evtl nach Training' }],
      days: [day],
      rules: [{ id: 'rule-1', person: 'Marius', weekdays: [wd], start: '2026-01-01', until: '21:00', skip: [day] }]
    });
    assert.match(iRem.replies[0].content, /Ausnahme für wiederkehrende Abwesenheit/);

    // 3) Re-adding Marius with matching until: '21:00' clears skip without creating a duplicate single-day entry
    const iReAdd = makeInteraction({
      sub: 'add',
      strings: { person: 'Marius', until_time: '21:00' }
    });
    await abwesendFeature.execute(iReAdd);
    assert.deepEqual(sent.at(-1), {
      absent: [{ day, people: ['Terra'], maybe: true, reason: 'Komme evtl nach Training' }],
      days: [day],
      rules: [{ id: 'rule-1', person: 'Marius', weekdays: [wd], start: '2026-01-01', until: '21:00' }]
    });
  } finally {
    globalThis.fetch = origFetch;
    if (origUrl === undefined) delete process.env.DELAYS_URL; else process.env.DELAYS_URL = origUrl;
    if (origKey === undefined) delete process.env.DELAYS_KEY; else process.env.DELAYS_KEY = origKey;
  }
});

test('cleanDelayReason and rememberDelayReason validate and merge custom delay reasons into pool', () => {
  assert.equal(cleanDelayReason('Katze blockiert Tastatur'), 'Katze blockiert Tastatur');
  assert.equal(cleanDelayReason('https://spam.example'), null);
  assert.equal(cleanDelayReason('a'.repeat(81)), null);

  setFile({ moves: [], reasons: ['Standard-Grund'] });
  const added = rememberDelayReason('Pizza noch im Ofen');
  assert.equal(added.ok, true);
  assert.equal(added.added, true);
  assert.ok(allReasons().includes('Standard-Grund'));
  assert.ok(allReasons().includes('Pizza noch im Ofen'));

  const dup = rememberDelayReason('pizza noch im ofen');
  assert.equal(dup.ok, true);
  assert.equal(dup.added, false);

  const bad = rememberDelayReason('http://evil.test');
  assert.equal(bad.ok, false);
});

test('wheel spinButtons and drop button enforce permissions and remove the shown winner', async () => {
  const rows = spinButtons({ personal: false, ownerId: '0', winnerIndex: 1, canDrop: true });
  assert.equal(rows[0].components.length, 2);
  assert.equal(rows[0].components[0].label, '🔄 Nochmal drehen');
  assert.equal(rows[0].components[1].label, '🗑️ Gewinner entfernen');

  const noDrop = spinButtons({ personal: true, ownerId: 'u1', winnerIndex: 0, canDrop: false });
  assert.equal(noDrop[0].components.length, 1);

  wheelData['g1'] = {
    group: { entries: ['Frieren', 'Dandadan', 'Solo Leveling'], editorUsers: ['ed1'], editorRoles: [] },
    personal: { u1: ['Alpha', 'Beta'] }
  };

  // Non-owner rejected on personal wheel
  const blockedReplies = [];
  await wheelFeature.button({
    customId: 'wheel:spin:mine:u1',
    guildId: 'g1',
    user: { id: 'u2' },
    member: { displayName: 'Other', roles: { cache: new Set() } },
    memberPermissions: { has: () => false },
    reply: async r => { blockedReplies.push(r); }
  });
  assert.match(blockedReplies[0].content, /Nur die Person/);

  // Non-editor rejected when trying to drop from group wheel
  const blockedDrop = [];
  await wheelFeature.button({
    customId: 'wheel:drop:group:0:1',
    guildId: 'g1',
    user: { id: 'u2' },
    member: { displayName: 'Viewer', roles: { cache: new Set() } },
    memberPermissions: { has: () => false },
    message: { content: '🎡 **Group wheel**\n# 🎉 Dandadan' },
    reply: async r => { blockedDrop.push(r); }
  });
  assert.match(blockedDrop[0].content, /Nur Admins oder Editoren/);
  assert.deepEqual(wheelData['g1'].group.entries, ['Frieren', 'Dandadan', 'Solo Leveling']);

  // Editor can drop shown winner and button disables further drop
  const updates = [];
  await wheelFeature.button({
    customId: 'wheel:drop:group:0:0',
    guildId: 'g1',
    user: { id: 'ed1' },
    member: { displayName: 'Editor', roles: { cache: new Set() } },
    memberPermissions: { has: () => false },
    message: { content: '🎡 **Group wheel**\n# 🎉 Dandadan' },
    update: async u => { updates.push(u); }
  });
  assert.deepEqual(wheelData['g1'].group.entries, ['Frieren', 'Solo Leveling']);
  assert.match(updates[0].content, /Dandadan.*wurde vom Rad entfernt \(2 übrig\)/);
  assert.equal(updates[0].components[0].components.length, 1);
});

test('formatRestartNotice shows versions and flags updates vs rollbacks', () => {
  assert.equal(compareVersions('8.1.0', '8.0.0'), 1);
  assert.equal(compareVersions('8.0.0', '8.1.0'), -1);
  assert.equal(compareVersions('8.1.0', '8.1.0'), 0);

  assert.match(
    formatRestartNotice({ firstStart: true, codeChanged: false, unexpectedStop: false, prevPkg: null, nextPkg: '8.1.0' }),
    /Bot started.*v8\.1\.0/
  );
  assert.match(
    formatRestartNotice({ firstStart: false, codeChanged: true, unexpectedStop: false, prevPkg: '8.0.0', nextPkg: '8.1.0' }),
    /Bot updated.*v8\.0\.0.*v8\.1\.0/
  );
  assert.match(
    formatRestartNotice({ firstStart: false, codeChanged: true, unexpectedStop: false, prevPkg: '8.12.0', nextPkg: '8.12.1', bySignal: true }),
    /Bot updated.*v8\.12\.1.*and restarted right after the release$/
  );
  assert.match(
    formatRestartNotice({ firstStart: false, codeChanged: true, unexpectedStop: false, prevPkg: '8.1.0', nextPkg: '8.0.0' }),
    /Bot rolled back.*v8\.1\.0.*v8\.0\.0/
  );
  assert.match(
    formatRestartNotice({ firstStart: false, codeChanged: false, unexpectedStop: true, prevPkg: '8.1.0', nextPkg: '8.1.0' }),
    /unexpected stop.*v8\.1\.0/
  );
});

test('integrationSummary reports version, helper, signal channel and tracked Schichtpläne without leaking secrets', () => {
  const out = integrationSummary(
    { shifts: { plans: [{ person: 'Marius' }] } },
    { hasMessageContent: true },
    { DELAYS_URL: 'https://secret.example/', DELAYS_KEY: 'super-secret-key', SIGNAL_CHANNEL: '12345' }
  );
  // the version in package.json (not a fixed number, so a new version doesn't break the test)
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(out.includes('v' + version), out);
  assert.match(out, /Helper.*configured/);
  assert.match(out, /<#12345>/);
  assert.match(out, /1 tracked \(Marius\)/);
  assert.doesNotMatch(out, /super-secret-key/);
  assert.doesNotMatch(out, /secret\.example/);
});

test('ETag / If-None-Match 304 responses skip JSON parsing and preserve cached data', async () => {
  const { loadDelays, allMoves, scheduleSyncHealth } = await import('../features/site-delays.js');
  const { loadDailyPost, dailyPost, dailySyncHealth } = await import('../features/site-daily.js');
  const { loadStatusMetadata, metadata, metadataSyncHealth } = await import('../features/status-sync.js');

  const origFetch = globalThis.fetch;
  const seenHeaders = [];
  let round = 0;

  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    seenHeaders.push({ u, inm: opts.headers?.['If-None-Match'] || null });
    if (round === 0) {
      const headers = new Map([['etag', `"etag-${u.split('/').pop()}"`]]);
      if (u.includes('moves.json')) return { ok: true, status: 200, headers, json: async () => ({ moves: [{ show: 'frieren', skip: true }], delays: [] }) };
      if (u.includes('daily-post.json')) return { ok: true, status: 200, headers, json: async () => ({ date: '2026-11-30', text: '19:00 Frieren' }) };
      if (u.includes('streams-de.json')) return { ok: true, status: 200, headers, json: async () => ({ status: { '1': { titles: ['Frieren'] } }, byAnilist: {} }) };
      if (u.includes('nicknames.json')) return { ok: true, status: 200, headers, json: async () => ({ names: { '1': 'Frieren' } }) };
    }
    return { ok: false, status: 304, headers: new Map(), json: async () => { throw new Error('should not parse 304'); } };
  };

  try {
    await Promise.all([loadDelays(true), loadDailyPost(true), loadStatusMetadata(true)]);
    assert.equal(allMoves().length, 1);
    assert.equal(dailyPost().date, '2026-11-30');
    assert.equal(metadata().names['1'], 'Frieren');

    round = 1;
    seenHeaders.length = 0;
    await Promise.all([loadDelays(true), loadDailyPost(true), loadStatusMetadata(true)]);
    assert.equal(seenHeaders.length, 4);
    assert.ok(seenHeaders.every(h => h.inm && h.inm.startsWith('"etag-')));
    assert.equal(scheduleSyncHealth().lastError, null);
    assert.equal(dailySyncHealth().lastError, null);
    assert.equal(metadataSyncHealth().lastError, null);
    assert.equal(allMoves().length, 1);
    assert.equal(dailyPost().date, '2026-11-30');
    assert.equal(metadata().names['1'], 'Frieren');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('parseAbsenceHint: the day named first is the one the message is about', () => {
  const today = '2026-11-30';
  assert.equal(parseAbsenceHint('kann heute nicht, morgen aber schon', today).day, '2026-11-30');
  assert.equal(parseAbsenceHint('bin morgen nicht da, heute aber schon', today).day, '2026-12-01');
  assert.equal(parseAbsenceHint('übermorgen keine Zeit', today).day, '2026-12-02');
});
