import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { resolvePlannerTabTarget, locateSheetTable, buildPlannerWritePlan } from '../workers/season-votes/index.js';

const response = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

const sampleTabs = [
  { sheetId: 101, title: 'Guckplan Herbst 2026' },
  { sheetId: 102, title: 'Herbst 2026' },
  { sheetId: 103, title: 'Winter 2027' },
];

const templateRows = [
  [],
  ['', 'Sort', 'Slot', 'Anime Titel', 'Eng Anime Titel', 'Startdatum', 'Wo', 'Tag', 'Uhrzeit', 'MaRyo', 'Rei ', 'Terra'],
  ['', '', '', 'Show Alpha', 'Show Alpha Eng', '04.01.2027', 'C', 'Mo.', '19:00', 'Ja', 'Ja', 'Nein'],
  ['', '', '', 'Show Beta', 'Show Beta Eng', '05.01.2027', 'N', 'Di.', '20:00', 'Default', 'Ja', 'Ja'],
  ['', '', '', '', '', '', '', '', '', 'Default', 'Default', 'Default'],
  ['', '', '', 'Trailer Liste', '', '', '', '', '', 'MaRyo', 'Rei ', 'Terra'],
  ['', '', '', '', '', '', '', '', '', 'Ja', '2', '1'],
];

test('resolvePlannerTabTarget creates new Guckplan, blocks overwrite with 409, and numbers proposals', () => {
  const fresh = resolvePlannerTabTarget(sampleTabs, 'Winter 2027', false, '103', 'plan');
  assert.equal(fresh.targetTitle, 'Guckplan Winter 2027');
  assert.equal(fresh.sourceTab.sheetId, 103);

  const copyFresh = resolvePlannerTabTarget(sampleTabs, 'Winter 2027', false, '', 'copy');
  assert.equal(copyFresh.targetTitle, 'Guckplan Winter 2027');
  assert.equal(copyFresh.sourceTab.sheetId, 103);

  assert.throws(
    () => resolvePlannerTabTarget(sampleTabs, 'Herbst 2026', false, '102', 'plan'),
    err => err.status === 409 && err.extra?.exists === true && err.extra?.title === 'Guckplan Herbst 2026'
  );

  const prop1 = resolvePlannerTabTarget(sampleTabs, 'Fall 2026', true, '101', 'plan');
  assert.equal(prop1.targetTitle, 'Guckplan Herbst 2026 Vorschlag');
  assert.equal(prop1.sourceTab.sheetId, 101);

  const withProp = [...sampleTabs, { sheetId: 201, title: 'Guckplan Herbst 2026 Vorschlag' }];
  const prop2 = resolvePlannerTabTarget(withProp, 'Herbst 2026', true, '', 'plan');
  assert.equal(prop2.targetTitle, 'Guckplan Herbst 2026 Vorschlag 2');

  assert.throws(() => resolvePlannerTabTarget(sampleTabs, 'Sommer 2028', false, '', 'copy'), { status: 404 });
  assert.throws(() => resolvePlannerTabTarget(sampleTabs, 'NotASeason', false, '', 'copy'), { status: 400 });
});

test('locateSheetTable stops before blank rows and footer block and trims person headers', () => {
  const table = locateSheetTable(templateRows);
  assert.equal(table.headerRow, 1);
  assert.equal(table.dataStart, 2);
  assert.equal(table.dataEnd, 4);
  assert.deepEqual(table.personCols.map(p => p.name), ['MaRyo', 'Rei', 'Terra']);
});

test('buildPlannerWritePlan resizes above footer, trims person names, hides parallel rows, and validates MAL URLs', () => {
  const payload = {
    people: ['MaRyo', 'Rei', 'Terra'],
    rows: [
      {
        sort: '1', slot: '1', romaji: 'Show Alpha', english: 'Show Alpha Eng',
        mal: 'https://myanimelist.net/anime/58934',
        start: '04.01.2027', wo: 'C', tag: 'Mo.', time: '19:00', hidden: false,
        votes: { MaRyo: 'Ja', Rei: 'Show Gamma Eng', Terra: 'Nein' },
      },
      {
        sort: '1', slot: '1', romaji: 'Show Gamma', english: 'Show Gamma Eng',
        mal: 'javascript:alert(1)',
        start: '04.01.2027', wo: 'C', tag: 'Mo.', time: '19:00', hidden: true,
        votes: { MaRyo: 'Nein', Rei: 'Ja', Terra: 'Nein' },
      },
      {
        sort: '2', slot: '2', romaji: 'Show Beta', english: 'Show Beta Eng',
        mal: 'https://example.com/not-mal',
        start: '05.01.2027', wo: 'N', tag: 'Di.', time: '20:00', hidden: false,
        votes: { MaRyo: 'Default', Rei: 'Ja', Terra: 'Ja' },
      },
    ],
  };
  const plan = buildPlannerWritePlan(templateRows, payload, 777, 'Guckplan Winter 2027');
  // Template had 2 anime rows (rows 2..3), plan has 3 -> insert 1 row at index 4 (before footer)
  assert.equal(plan.resizeRequests.length, 1);
  assert.deepEqual(plan.resizeRequests[0].insertDimension, {
    range: { sheetId: 777, dimension: 'ROWS', startIndex: 4, endIndex: 5 },
    inheritFromBefore: true,
  });
  assert.equal(plan.range, "'Guckplan Winter 2027'!A3:L5");
  // Person column "Rei " (index 10) received the trimmed vote value
  assert.equal(plan.values[0][10], 'Show Gamma Eng');
  assert.equal(plan.values[1][10], 'Ja');
  // First postBatchRequest unhides [2, 5), second hides row 3 (index 3..4)
  assert.equal(plan.postBatchRequests[0].updateDimensionProperties.properties.hiddenByUser, false);
  assert.deepEqual(plan.postBatchRequests[1].updateDimensionProperties.range, {
    sheetId: 777, dimension: 'ROWS', startIndex: 3, endIndex: 4,
  });
  assert.equal(plan.postBatchRequests[1].updateDimensionProperties.properties.hiddenByUser, true);
  // Only valid myanimelist.net/anime/<id> URL produces link requests (for Anime Titel + Eng Anime Titel)
  const links = plan.postBatchRequests.filter(r => r.updateCells);
  assert.equal(links.length, 2);
  assert.equal(links[0].updateCells.rows[0].values[0].userEnteredFormat.textFormat.link.uri, 'https://myanimelist.net/anime/58934');
});

test('buildPlannerWritePlan deletes excess rows cleanly when plan has fewer rows than template', () => {
  const plan = buildPlannerWritePlan(templateRows, {
    rows: [{ romaji: 'Only One', english: 'Only One', tag: 'Mo.', time: '19:00', slot: '1', votes: { MaRyo: 'Ja' } }],
  }, 888, 'Guckplan Winter 2027');
  assert.equal(plan.resizeRequests.length, 1);
  assert.deepEqual(plan.resizeRequests[0].deleteDimension, {
    range: { sheetId: 888, dimension: 'ROWS', startIndex: 3, endIndex: 4 },
  });
});

async function mockCreateTab(run, { actor = 'RyoTsushigawa', tabs = sampleTabs, groupCode = 'secret-group-code-123456' } = {}) {
  const original = globalThis.fetch;
  const calls = [];
  const env = {
    GROUP_ACCESS_CODE: groupCode,
    SHEET_ID: 'test-sheet-id',
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'csec',
    GOOGLE_REFRESH_TOKEN: 'rtok',
  };
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('wrapped-profiles.json')) {
      return response({
        MaRyo: [{ provider: 'anilist', name: 'RyoTsushigawa' }, { provider: 'anilist', name: 'MilkyWay95' }],
        Rei: [{ provider: 'anilist', name: 'ReiTest' }],
      });
    }
    if (u === 'https://graphql.anilist.co') return response({ data: { Viewer: { name: actor } } });
    if (u.includes('oauth2.googleapis.com/token')) return response({ access_token: 'mock-google-token' });
    if (u.includes('fields=sheets')) return response({ sheets: tabs.map(properties => ({ properties })) });
    if (u.includes(':batchUpdate') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      calls.push({ kind: 'batchUpdate', body });
      if (body.requests?.[0]?.duplicateSheet) {
        return response({
          replies: [{ duplicateSheet: { properties: { sheetId: 999, title: body.requests[0].duplicateSheet.newSheetName } } }],
        });
      }
      return response({ replies: [{}] });
    }
    if (u.includes('/values/') && init.method === 'PUT') {
      calls.push({ kind: 'putValues', url: u, body: JSON.parse(init.body) });
      return response({ updatedCells: 24 });
    }
    if (u.includes('/values/')) {
      return response({ values: structuredClone(templateRows) });
    }
    throw new Error('Unexpected fetch in planner-sheet-worker test: ' + u);
  };
  const send = (body, headers = {}) =>
    worker.fetch(
      new Request('https://example.workers.dev/planner/create-tab', {
        method: 'POST',
        headers: {
          Origin: 'https://ryotsushigawa.github.io',
          'Content-Type': 'application/json',
          'X-Group-Code': groupCode,
          'X-AniList-Token': 'tok-' + actor,
          ...headers,
        },
        body: JSON.stringify(body),
      }),
      env
    );
  try {
    await run(send, calls);
  } finally {
    globalThis.fetch = original;
  }
}

test('POST /planner/create-tab needs a member (code or login) and the owner', async () => {
  await mockCreateTab(async (send, calls) => {
    const badCode = await send({ mode: 'copy', season: 'Winter 2027' }, { 'X-Group-Code': 'wrong-code-1234567890', 'X-AniList-Token': '' });
    assert.equal(badCode.status, 401);
    assert.equal(calls.length, 0);
  });
  await mockCreateTab(async (send, calls) => {
    const notOwner = await send({ mode: 'copy', season: 'Winter 2027' });
    assert.equal(notOwner.status, 403);
    assert.equal(calls.length, 0);
  }, { actor: 'ReiTest' });
});

test('POST /planner/create-tab copy mode duplicates list tab 1:1 without overwriting values', async () => {
  await mockCreateTab(async (send, calls) => {
    const res = await send({ mode: 'copy', season: 'Winter 2027', sourceGid: '103' });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.mode, 'copy');
    assert.equal(data.title, 'Guckplan Winter 2027');
    assert.equal(data.sheetId, 999);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.requests[0].duplicateSheet, {
      sourceSheetId: 103,
      insertSheetIndex: 0,
      newSheetName: 'Guckplan Winter 2027',
    });
  });
});

test('POST /planner/create-tab returns 409 exists on conflict and creates Vorschlag when asProposal=true', async () => {
  await mockCreateTab(async (send, calls) => {
    const conflict = await send({ mode: 'copy', season: 'Herbst 2026' });
    assert.equal(conflict.status, 409);
    const body = await conflict.json();
    assert.equal(body.exists, true);
    assert.equal(body.title, 'Guckplan Herbst 2026');
    assert.equal(calls.length, 0);

    const proposal = await send({
      mode: 'plan',
      season: 'Herbst 2026',
      sourceGid: '102',
      asProposal: true,
      people: ['MaRyo', 'Rei', 'Terra'],
      rows: [
        { sort: '1', slot: '1', romaji: 'Show Alpha', english: 'Show Alpha Eng', mal: 'https://myanimelist.net/anime/1234', tag: 'Mo.', time: '19:00', hidden: false, votes: { MaRyo: 'Ja', Rei: 'Ja', Terra: 'Nein' } },
        { sort: '2', slot: '2', romaji: 'Show Beta', english: 'Show Beta Eng', tag: 'Di.', time: '20:00', hidden: false, votes: { MaRyo: 'Default', Rei: 'Ja', Terra: 'Ja' } },
      ],
    });
    assert.equal(proposal.status, 200);
    const ok = await proposal.json();
    assert.equal(ok.title, 'Guckplan Herbst 2026 Vorschlag');
    assert.equal(calls[0].body.requests[0].duplicateSheet.newSheetName, 'Guckplan Herbst 2026 Vorschlag');
    const put = calls.find(c => c.kind === 'putValues');
    assert.ok(put);
    assert.ok(put.url.includes('valueInputOption=RAW'));
  });
});
