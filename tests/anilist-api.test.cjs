'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const between = (value, from, to) => {
  const begin = value.indexOf(from), end = value.indexOf(to, begin);
  assert(begin >= 0 && end > begin, 'Source fragment not found: ' + from);
  return value.slice(begin, end);
};

function mockAniList(responses = [{ status:200 }]) {
  const src = read('common.js');
  const limits = between(src, 'const RETRY_WAITS', 'const TITLE_FIXES');
  const caller = between(src, 'async function anilist(', '\nconst WEEKDAYS');
  let now = 900000;
  const calls = [];
  const fetch = async (_url,options) => {
    calls.push({time:now,query:JSON.parse(options.body).query});
    const answer = responses[Math.min(calls.length - 1, responses.length - 1)];
    return {
      status:answer.status || 200,
      headers:{get(key) {
        return ({'retry-after':answer.retry || null,
          'x-ratelimit-limit': answer.limit || null,
          'x-ratelimit-remaining': answer.remaining ?? null,
          'x-ratelimit-reset':answer.reset || null})[key] ?? null;
      }},
      json:async()=>answer.json || {data:{ok:true}},
    };
  };
  // Controlled virtual clock means minute-window tests take milliseconds.
  const timer = (cb,ms) => { now += Math.max(50,ms); cb(); };
  const code = "const API='https://graphql.anilist.co';" + limits + caller +
    'return {anilist,aniQueryCost,aniLimit};';
  const result = new Function('fetch','Date','setTimeout','AbortSignal','navigator',
    'document','fixTitles',code)(fetch,{now:()=>now},timer,
      {timeout:()=>null},{onLine:true},{querySelector:()=>null},x=>x);
  return {...result,calls};
}

test('15 aliased Page searches consume 15 rate units',async()=>{
  const api=mockAniList();
  const query='query { '+Array.from({length:15},(_,i)=>'p'+i+
    ': Page(perPage:1) { media { id } }').join(' ')+' }';
  assert.equal(api.aniQueryCost(query),15);
  await api.anilist(query);
  assert.equal(api.aniLimit.sent[0].cost,15);
});

test('parallel requests obey the rolling 30-unit quota',async()=>{
  const api=mockAniList();
  const query='query { Page(perPage:1) { media { id } } }';
  await Promise.all(Array.from({length:32},()=>api.anilist(query)));
  const count=new Map();
  for(const request of api.calls){
    const minute=Math.floor(request.time/60000);
    count.set(minute,(count.get(minute)||0)+1);
  }
  assert.equal(api.calls.length,32);
  assert([...count.values()].every(value=>value<=30));
});

test('429 retries only after cooldown',async()=>{
  const api=mockAniList([{status:429,retry:'3',remaining:0},{status:200,remaining:29}]);
  await api.anilist('query { Viewer { id } }',{},undefined,{retries:1});
  assert.equal(api.calls.length,2);
  assert(api.calls[1].time-api.calls[0].time>=3000);
});

for(const status of [401,403])test('HTTP '+status+' stays an explicit access error',async()=>{
  const api=mockAniList([{status,json:{errors:[{message:'Access denied'}]}}]);
  await assert.rejects(api.anilist('query { Viewer { id } }'),e=>e.status===status);
});

function ownListScenario({stored,auth,publicOnly=false,fresh=false,status=null}){
  const src=between(read('app-accounts.js'),
    'async function anilistList(', "\n$('refreshCatchup').onclick");
  const cache=new Map(stored?[['list:example',JSON.stringify({
    time:100,entries:[{media:{id:44},progress:8}]
  })]]:[]);
  const erased=[];
  const mocks={
    MAL:{},setNote:()=>{},savedAt:x=>x,fixTitles:x=>x,
    unreachable:()=>'',listLoadedAt:new Map(),LIST_CACHE_MS:60000,
    LIST_QUERY:'QUERY',auth,stash:{
      set:(k,v)=>cache.set(k,v),
      drop:k=>{erased.push(k);cache.delete(k);}
    },localStorage:{getItem:k=>cache.get(k)||null},Date:{now:()=>101}
  };
  let requests=0,token;
  const anilist=async (_query,_vars,t)=>{
    requests++;token=t;
    if(status)throw Object.assign(new Error(status===403?'Private':'Unavailable'),{status});
    return {MediaListCollection:{lists:[{entries:[{media:{id:99},progress:0}]}]}};
  };
  const scores=between(read('app-progress.js'),'let scoreVersion = 0;', 'const notOnList');
  const fn=new Function(...Object.keys(mocks),'anilist',scores+src+'return anilistList;')(
    ...Object.values(mocks),anilist);
  return {run:()=>fn('example',fresh,publicOnly),cache,erased,
    get requests(){return requests;},get token(){return token;}};
}

test('public Catch-up never reuses or persists an old list',async()=>{
  const a=ownListScenario({stored:true,auth:null,status:403});
  await assert.rejects(a.run(),e=>e.status===403);
  assert(!a.cache.has('list:example'));
  assert(a.erased.includes('list:example'));
  const b=ownListScenario({stored:true,auth:null});
  const entries=await b.run();
  assert.equal(entries[0].media.id,99);
  assert(!b.cache.has('list:example'));
});

test('own AniList cache still works, but is purged after 403',async()=>{
  const auth={name:'example',token:'secret'};
  const cached=ownListScenario({stored:true,auth});
  assert.equal((await cached.run())[0].media.id,44);
  assert.equal(cached.requests,0);
  const denied=ownListScenario({stored:true,auth,fresh:true,status:403});
  await assert.rejects(denied.run(),e=>e.status===403);
  assert.equal(denied.token,'secret');
  assert(!denied.cache.has('list:example'));
});

test('Wordle Hard Mode discards old private-user title snapshots',async()=>{
  const src=between(read('games.js'),
    'async function anilistEntries(username)', '// hard mode also draws');
  const cache=new Map([['titleGameAniList:privateuser','old titles']]);
  const fn=new Function('localStorage','anilist','titleEntries',
    src+'return anilistEntries;')(
      {removeItem:k=>cache.delete(k)},
      async()=>{throw Object.assign(new Error('Private'),{status:403});},
      titles=>titles.map(x=>x.title)
    );
  await assert.rejects(fn('PrivateUser'),e=>e.status===403);
  assert(!cache.has('titleGameAniList:privateuser'));
});

test('Tier List checks visibility again rather than returning a cached profile',async()=>{
  const src=between(read('tierlist.js'),'async function tierAniList(username)',
    'async function loadPersonAni()');
  let requests=0;
  const fn=new Function('anilist',src+'return tierAniList;')(
    async()=>{
      requests++;
      if(requests===2)throw Object.assign(new Error('Private'),{status:403});
      return {MediaListCollection:{hasNextChunk:false,lists:[{
        entries:[{status:'CURRENT',media:{id:99}}]
      }]}};
    });
  assert.equal((await fn('person'))[0].id,99);
  await assert.rejects(fn('person'),e=>e.status===403);
  assert.equal(requests,2);
});

test('Catch-up clears previously shown third-party rows on access denial',()=>{
  const src=read('app-catchup.js');
  assert.match(src,/if \(!ownRequestedList \|\| !document\.querySelector/);
  assert.match(src,/if \(current\(\) && accessDenied\)/);
  assert.match(src,/catchupSnapshot = null;/);
});
