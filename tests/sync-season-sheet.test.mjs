import test from 'node:test';
import assert from 'node:assert/strict';
import {
  upcomingSeasonKey,
  findSeasonVotingTab,
  formatBerlinPremiere,
  resolveStreamCode,
  buildSeasonSyncPlan,
  previousSeasonKey,
  syncUpcomingSeasonSheet,
} from '../tools/sync-season-sheet.mjs';

const sampleSheet = [
  [],
  ['', 'Sort', 'Slot', 'Anime Titel', 'Eng Anime Titel', 'Startdatum', 'Wo', 'Tag', 'Uhrzeit', 'MaRyo', 'Marius', 'Rei '],
  ['', '', '', 'Carryover Show', 'Carryover Show Eng', '06.10.2026', '', 'Di.', '14:25', 'Ja', 'Nein', 'Ja'],
  ['', '', '', 'MASHLE Sanma Taisou', 'MASHLE Sanma Taisou', 'January 2027', '', '', '', 'Ja', 'Default', 'Ja'],
  ['', '', '', 'Game Sekai Tensei "Dankatsu"', 'Dankatsu Eng', '', '', '', '', 'Default', 'Default', 'Default'],
  ['', '', '', '', '', '', '', '', '', 'Default', 'Default', 'Default'],
  ['', '', '', 'Trailer Liste', '', '', '', '', '', 'MaRyo', 'Marius', 'Rei '],
  ['', '', '', '', '', '', '', '', '', 'Ja', '2', '2'],
];

test('upcomingSeasonKey and findSeasonVotingTab resolve upcoming voting tab and ignore Guckplan tabs', () => {
  assert.equal(upcomingSeasonKey(new Date('2026-12-01T12:00:00Z')), 'winter-2027');
  assert.equal(upcomingSeasonKey(new Date('2027-02-15T12:00:00Z')), 'spring-2027');
  const tabs = [
    { sheetId: 1, title: 'Guckplan Winter 2027' },
    { sheetId: 2, title: 'Winter 2027' },
    { sheetId: 3, title: 'Frühling 2027' },
  ];
  assert.equal(findSeasonVotingTab(tabs, 'winter-2027')?.sheetId, 2);
  assert.equal(findSeasonVotingTab(tabs, 'spring-2027')?.sheetId, 3);
  assert.equal(findSeasonVotingTab([{ sheetId: 1, title: 'Guckplan Winter 2027' }], 'winter-2027'), null);
});

test('formatBerlinPremiere respects precision levels in Europe/Berlin timezone', () => {
  // 2027-01-09T15:00:00Z = Saturday 09.01.2027 16:00 CET
  assert.deepEqual(formatBerlinPremiere({ premiere: 1799506800, precision: 4 }), {
    start: '09.01.2027',
    tag: 'Sa.',
    time: '16:00',
  });
  assert.deepEqual(formatBerlinPremiere({ premiere: 1799506800, precision: 3 }), {
    start: '09.01.2027',
    tag: 'Sa.',
    time: '',
  });
  assert.deepEqual(formatBerlinPremiere({ premiere: 1799506800, precision: 2 }), {
    start: '',
    tag: '',
    time: '',
  });
});

test('resolveStreamCode uses entry.wo first and falls back to streams-de.json', () => {
  assert.equal(resolveStreamCode({ wo: 'C' }, null), 'C');
  const streams = {
    byAnilist: {
      177704: [{ name: 'Prime Video DE', extra: 'aniverse' }],
      189323: [{ name: 'Disney+' }],
    },
    status: {
      189323: { url: 'https://www.livechart.me/anime/13126' },
    },
  };
  assert.equal(resolveStreamCode({ wo: '', cover: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/small/bx177704-abc.png' }, streams), 'AM');
  assert.equal(resolveStreamCode({ wo: '', livechartId: '13126' }, streams), 'D+');
});

test('buildSeasonSyncPlan updates empty/rough metadata, never touches votes or carryovers, and inserts new non-shorts above footer', () => {
  const entries = [
    // Existing 2-cour carryover: keep its 06.10.2026 Startdatum/Tag/Uhrzeit, only fill empty Wo
    {
      romaji: 'Carryover Show',
      english: 'Carryover Show Eng',
      premiere: 1802278800,
      precision: 4,
      wo: 'AM',
      short: false,
    },
    // Existing show with rough Startdatum ("January 2027") and identical Eng title: upgrade metadata, never touch votes
    {
      romaji: 'MASHLE Sanma Taisou',
      english: 'MASHLE: Magic and Muscles Final',
      premiere: 1799506800,
      precision: 4,
      wo: 'C',
      short: false,
    },
    // Existing show with slightly different quotes: must NOT duplicate
    {
      romaji: 'Game Sekai Tensei Dankatsu',
      english: 'Dankatsu Eng',
      premiere: 1799568000,
      precision: 3,
      wo: 'N',
      short: false,
    },
    // Short anime: must NOT be auto-inserted
    {
      romaji: 'Tiny Short Anime',
      english: 'Tiny Short',
      premiere: 1799568000,
      precision: 4,
      wo: 'Y',
      short: true,
    },
    // Brand-new non-short show: must be inserted at dataEnd (index 5, right above blank buffer + Trailer Liste)
    {
      romaji: 'Brand New Show',
      english: 'Brand New Show English',
      premiere: 1799568000, // 10.01.2027 09:00 CET (So.)
      precision: 4,
      wo: 'C',
      mal: 'https://myanimelist.net/anime/65555',
      short: false,
    },
  ];

  const plan = buildSeasonSyncPlan(sampleSheet, entries, null, { sheetId: 42, tabTitle: 'Winter 2027' });
  assert.equal(plan.changed, true);
  assert.equal(plan.dataStart, 2);
  assert.equal(plan.dataEnd, 5);

  const byRange = new Map(plan.metadataUpdates.map(u => [u.range, u.value]));
  // Carryover: Wo filled (G3), Startdatum/Tag/Uhrzeit untouched
  assert.equal(byRange.get("'Winter 2027'!G3"), 'AM');
  assert.equal(byRange.has("'Winter 2027'!F3"), false);
  // MASHLE: Eng title (E4), Startdatum (F4), Wo (G4), Tag (H4), Uhrzeit (I4) updated; votes (J4..L4) untouched
  assert.equal(byRange.get("'Winter 2027'!E4"), 'MASHLE: Magic and Muscles Final');
  assert.equal(byRange.get("'Winter 2027'!F4"), '09.01.2027');
  assert.equal(byRange.get("'Winter 2027'!G4"), 'C');
  assert.equal(byRange.get("'Winter 2027'!H4"), 'Sa.');
  assert.equal(byRange.get("'Winter 2027'!I4"), '16:00');
  for (const update of plan.metadataUpdates) {
    assert.ok(!/[JKL]\d+$/.test(update.range), 'Vote column must never be modified: ' + update.range);
  }
  // Dankatsu matched despite missing quotes: metadata updated, not inserted as new row
  assert.equal(byRange.get("'Winter 2027'!G5"), 'N');
  assert.equal(plan.newRows.length, 1);
  assert.equal(plan.newRows[0].title, 'Brand New Show');
  // Inserted right at index 5 (above buffer row & Trailer Liste) with inheritFromBefore: true
  assert.deepEqual(plan.insertRequest.insertDimension, {
    range: { sheetId: 42, dimension: 'ROWS', startIndex: 5, endIndex: 6 },
    inheritFromBefore: true,
  });
  assert.equal(plan.appendRange, "'Winter 2027'!A6:L6");
  assert.deepEqual(plan.appendValues[0], [
    '', '', '', 'Brand New Show', 'Brand New Show English', '10.01.2027', 'C', 'So.', '09:00', 'Default', 'Default', 'Default',
  ]);
  assert.equal(plan.linkRequests.length, 2);
});

test('buildSeasonSyncPlan never inserts last season\'s shows (left out when nobody watched them)', () => {
  assert.equal(previousSeasonKey('winter-2027'), 'fall-2026');
  assert.equal(previousSeasonKey('spring-2027'), 'winter-2027');
  const entries = [
    { romaji: 'Genso Suikoden', english: 'Suikoden: The Anime', premiere: 1799159400, precision: 1, mal: 'https://myanimelist.net/anime/61140', short: false },
    { romaji: 'Brand New Show', premiere: 1799568000, precision: 4, mal: 'https://myanimelist.net/anime/65555', short: false },
  ];
  const plan = buildSeasonSyncPlan(sampleSheet, entries, null, { carryOver: ['https://myanimelist.net/anime/61140', undefined] });
  assert.deepEqual(plan.newRows.map(r => r.title), ['Brand New Show']);
});

test('syncUpcomingSeasonSheet skips without credentials, supports dry-run, and writes with RAW option', async () => {
  const seasonsData = {
    seasons: {
      'winter-2027': [
        { romaji: 'New Winter Show', english: 'New Winter Show Eng', premiere: 1799568000, precision: 4, wo: 'C', mal: 'https://myanimelist.net/anime/77777', short: false },
      ],
    },
  };

  const noCreds = await syncUpcomingSeasonSheet({ env: {}, seasonKey: 'winter-2027', seasonsData });
  assert.equal(noCreds.skipped, true);

  const calls = [];
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'tok' }), { status: 200 });
    if (u.includes('fields=sheets')) return new Response(JSON.stringify({ sheets: [{ properties: { sheetId: 42, title: 'Winter 2027' } }] }), { status: 200 });
    if (u.includes('/values:batchUpdate')) { calls.push({ kind: 'valuesBatch', body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); }
    if (u.includes(':batchUpdate')) { calls.push({ kind: 'sheetBatch', body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); }
    if (u.includes('/values/') && init.method === 'PUT') { calls.push({ kind: 'put', url: u, body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); }
    if (u.includes('/values/')) return new Response(JSON.stringify({ values: structuredClone(sampleSheet) }), { status: 200 });
    throw new Error('Unexpected fetch: ' + u);
  };
  const env = { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', GOOGLE_REFRESH_TOKEN: 'r', SHEET_ID: 'sheet-1' };

  const dry = await syncUpcomingSeasonSheet({ env, seasonKey: 'winter-2027', dryRun: true, seasonsData, fetchImpl: mockFetch });
  assert.equal(dry.skipped, false);
  assert.equal(dry.insertedRows, 1);
  assert.equal(calls.length, 0);

  const live = await syncUpcomingSeasonSheet({ env, seasonKey: 'winter-2027', dryRun: false, seasonsData, fetchImpl: mockFetch });
  assert.equal(live.skipped, false);
  assert.equal(live.insertedRows, 1);
  assert.equal(calls[0].kind, 'sheetBatch');
  assert.ok(calls[0].body.requests[0].insertDimension);
  assert.equal(calls[1].kind, 'put');
  assert.ok(calls[1].url.includes('valueInputOption=RAW'));
  assert.equal(calls[2].kind, 'sheetBatch');
  assert.ok(calls[2].body.requests[0].updateCells);
});
