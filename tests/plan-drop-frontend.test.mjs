import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../app-progress.js', import.meta.url), 'utf8');
const segment = source.slice(source.indexOf('// Drop Sync is opt-out'), source.indexOf('function remember(records'));
function fixture({ enabled = true, query = '', available = true, status = 'DROPPED', provider = 'anilist' } = {}) {
  const account = { name: 'Tester', token: 'test-only', provider };
  const show = { romaji: 'Example' },
    sheet = { shows: [show], catalog: [] };
  const tab = { gid: '17', start: new Date(2026, 9, 1).getTime() };
  const requests = [];
  const state = { account, status, available, enabled };
  const build = new Function(
    'state',
    'show',
    'sheet',
    'tab',
    'requests',
    'query',
    'const stash={get:()=>state.enabled?"1":"0"},berlinIso=d=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin"}).format(d),location={search:query},tabs=[tab],VOTES_URL="https://official.invalid",savedGroupCode=()=>"",memberHeaders=own=>own,planDropSource=()=>({title:"Example",expected:"Ja"});let auth=state.account;const entryForAccount=async()=>({status:state.status});const fetch=async(url,opts)=>{requests.push({url,opts});return {ok:true,json:async()=>url.endsWith("/status")?{enabled:state.available}:{ok:true,undoReceipt:{data:"receipt"}}}};' +
      segment +
      'return {planDropContext,attachPlanDrop,confirmPlanDropContext,setAuth:a=>auth=a};'
  );
  const api = build(state, show, sheet, tab, requests, query);
  return {
    api,
    account,
    show,
    sheet,
    requests,
    state,
    context: () => api.planDropContext(show, new Map([['17', sheet]]), 'Rei', account, new Date('2026-11-26T12:00:00Z'))
  };
}
test('current official plan context is opt-out and historical/custom sheets are excluded', () => {
  const f = fixture();
  assert.deepEqual(f.context(), { title: 'Example', expected: 'Ja', gid: '17', person: 'Rei', shared: false });
  assert.equal(fixture({ enabled: false }).context(), null);
  assert.equal(fixture({ query: '?sheet=custom' }).context(), null);
  assert.equal(
    f.api.planDropContext(f.show, new Map([['17', f.sheet]]), 'Rei', f.account, new Date('2027-01-01T00:00:00Z')),
    null
  );
});
test('retry when capability unavailable sends no write and retains recovery', async () => {
  const f = fixture({ available: false });
  const r = { mediaId: 1 };
  f.api.attachPlanDrop(r, f.context(), f.account);
  await assert.rejects(r.retryPlanDrop(), /nicht verfügbar/);
  assert.equal(r.planDrop.attempted, false);
  assert.equal(f.requests.length, 1);
  f.state.available = true;
  await r.retryPlanDrop();
  assert.equal(r.planDrop.pending, false);
  assert.deepEqual(r.planDrop.receipt, { data: 'receipt' });
  assert.equal(f.requests.at(-1).opts.headers['X-AniList-Token'], 'test-only');
  assert.equal(r.retryPlanDrop, undefined);
});
test('retry refuses changed tracker status, account, or opt-out', async () => {
  for (const mode of ['status', 'account', 'optout']) {
    const f = fixture();
    const r = { mediaId: 1 };
    f.api.attachPlanDrop(r, f.context(), f.account);
    if (mode === 'status') f.state.status = 'CURRENT';
    if (mode === 'account') f.api.setAuth({ name: 'Other' });
    if (mode === 'optout') f.state.enabled = false;
    await assert.rejects(r.retryPlanDrop());
    assert.equal(
      f.requests.some(x => x.opts.method === 'POST'),
      false
    );
  }
});
test('MAL credentials use only the official endpoint and correct header', async () => {
  const f = fixture({ provider: 'mal' });
  const r = { mediaId: 1 };
  f.api.attachPlanDrop(r, f.context(), f.account);
  await r.retryPlanDrop();
  const request = f.requests.at(-1);
  assert.equal(request.url, 'https://official.invalid/plan/drop');
  assert.equal(request.opts.headers['X-MAL-Token'], 'test-only');
  assert.equal(request.opts.headers['X-AniList-Token'], undefined);
});

test('shared column requires an explicit affirmative confirmation; cancel is tracker-only', () => {
  const f = fixture(),
    ctx = { ...f.context(), person: 'Ryo', shared: true };
  let asked = 0;
  assert.equal(
    f.api.confirmPlanDropContext(ctx, () => {
      asked++;
      return false;
    }),
    null
  );
  assert.deepEqual(
    f.api.confirmPlanDropContext(ctx, () => {
      asked++;
      return true;
    }),
    { ...ctx, confirmShared: true }
  );
  assert.equal(ctx.confirmShared, undefined);
  assert.deepEqual(
    f.api.confirmPlanDropContext(f.context(), () => {
      throw Error('unexpected confirmation');
    }),
    f.context()
  );
  assert.equal(asked, 2);
});
const scoreSegment = source.slice(source.indexOf('let scoreVersion = 0;'), source.indexOf('const notOnList'));
const undoSegment = source.slice(
  source.indexOf('let undoing = false;'),
  source.indexOf("document.addEventListener('keydown'", source.indexOf('let undoing = false;'))
);
function undoFixture({
  pending = false,
  attempted = false,
  receipt = true,
  changed = false,
  planFails = false,
  trackerFails = false
} = {}) {
  const account = { name: 'Tester', token: 'test-only' },
    after = { status: 'DROPPED', progress: 2, score: 0 },
    before = { onList: true, status: 'CURRENT', progress: 2, score: 0 };
  const plan = { context: { person: 'Rei' }, pending, attempted, receipt: receipt ? { data: 'receipt' } : null };
  const record = { mediaId: 1, account, before, after, planDrop: plan };
  const state = {
    current: { ...after, onList: true, ...(changed ? { status: 'CURRENT' } : {}) },
    planFails,
    trackerFails
  };
  const events = [],
    steps = [{ records: [record], planDrops: [plan], time: Date.now(), token: account.token, name: account.name }];
  const build = new Function(
    'account',
    'state',
    'events',
    'undoSteps',
    'let auth=account;const accounts=[account],view="week",bulkSaving=false,pendingChanges=new Set(),UNDO_MS=600000,document={activeElement:null,body:{},querySelector:()=>null},accountKey=a=>a.name,entryForAccount=async()=>state.current,planDropRequest=async()=>{events.push("plan");if(state.planFails)throw Error("plan conflict");},saveForAccount=async()=>{events.push("tracker");if(state.trackerFails)throw Error("tracker failed");},knownEntries=new Map(),myProgress=new Map(),invalidateAccount=()=>{},listChanged=()=>{},rememberEntryWrite=()=>{},notice=(text)=>events.push(text),offerSyncRetry=()=>{},load=async()=>{},listView=()=>false,$=()=>null;' +
      scoreSegment +
      undoSegment +
      'return undo;'
  );
  return { state, events, steps, undo: build(account, state, events, steps) };
}
test('combined undo restores plan then tracker and consumes the undo step', async () => {
  const f = undoFixture();
  await f.undo();
  assert.deepEqual(
    f.events.filter(x => x === 'plan' || x === 'tracker'),
    ['plan', 'tracker']
  );
  assert.equal(f.steps.length, 0);
});
test('undo leaves both systems alone when tracker changed or plan conflicts', async () => {
  const changed = undoFixture({ changed: true });
  await changed.undo();
  assert.equal(changed.events.includes('plan'), false);
  assert.equal(changed.events.includes('tracker'), false);
  assert.equal(changed.steps.length, 1);
  const conflict = undoFixture({ planFails: true });
  await conflict.undo();
  assert.equal(conflict.events.includes('tracker'), false);
  assert.equal(conflict.steps.length, 1);
});
test('partial undo retries only remaining tracker work', async () => {
  const f = undoFixture({ trackerFails: true });
  await f.undo();
  assert.equal(f.steps[0].planDrops.length, 0);
  f.state.trackerFails = false;
  await f.undo();
  assert.equal(f.events.filter(x => x === 'plan').length, 1);
  assert.equal(f.events.filter(x => x === 'tracker').length, 2);
  assert.equal(f.steps.length, 0);
});
test('unattempted plan write does not block tracker undo; uncertain write does', async () => {
  const safe = undoFixture({ pending: true, attempted: false, receipt: false });
  await safe.undo();
  assert.ok(safe.events.includes('tracker'));
  const uncertain = undoFixture({ pending: true, attempted: true, receipt: false });
  await uncertain.undo();
  assert.equal(uncertain.events.includes('tracker'), false);
  assert.equal(uncertain.steps.length, 1);
});
