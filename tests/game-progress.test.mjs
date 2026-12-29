import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyKeys, dailyProgress, validProgress } from '../game-progress.mjs';
import { berlinDay } from '../cover-core.mjs';

const day = berlinDay();
const slot = 'normal';
const value = { id: 'normal:daily:' + day, word:'STARS', guesses:['MOONS'], done:false };
const initial = {slot,day,revision:0,value};
const final = {...initial, revision:1, value:{...value,guesses:['MOONS','STARS'],won:true,done:true}};
const store = new Map();
const db = {get:k=>store.get(k),put:(k,v)=>store.set(k,v)};
const send = (person, body) => dailyProgress(db,person,day,body);

test('one player across devices, isolated accounts and Berlin day rollover', async () => {
  assert.equal((await send('A',initial)).revision,1);
  assert.deepEqual((await send('B',{day})).games,{});
  assert.deepEqual((await send('A',{day})).games.normal.value,value);
  assert.equal((await send('A',final)).revision,2);
  assert.equal((await send('A',final)).revision,2);
  assert.equal((await send('A',initial)).status,409);
  assert.equal((await send('A',{...initial,revision:2})).status,409);
  assert.deepEqual((await dailyProgress(db,'A','2099-01-01',{day:'2099-01-01'})).games,{});
  assert.equal((await send('A',{...initial,day:'2000-01-01'})).status,409);
});

test('rejects unknown slots, invalid guesses and external image addresses', async () => {
  assert.equal((await send('B',{...initial,slot:'__proto__'})).status,400);
  assert.equal(validProgress(slot,day,{...value,guesses:['<foo>']}),false);
  assert.equal(validProgress('duel',day,{pairs:Array(5).fill([{id:1,image:'https://example.org/',score:1,name:'X'},{}]),picks:[]}),false);
});

test('all seven slots can coexist, old updates cannot overwrite a different run',async()=>{
  const item={id:1,image:'https://s4.anilist.co/file/cover.jpg',score:85,name:'A'};
  const values={
    cover:{day,total:5,score:100,answers:[1],helps:[],rounds:Array(5).fill({target:item,options:Array(4).fill(item)})},
    quiz:{day,total:5,score:1,answers:['A'],questions:Array(5).fill({prompt:'?',answer:'A',options:['A','B','C','D']})},
    synopsis:{day,tries:[1],puzzle:{target:2,options:[1,2,3,4]}},
    duel:{pairs:Array(10).fill([item,item]),picks:[1]}
  };
  for (const level of ['normal','hard','extreme']) values[level]={...value,id:level+':daily:'+day};
  for (const key of Object.keys(dailyKeys(day)))
    assert.equal((await send('C',{day,slot:key,value:values[key],revision:0})).revision,1,key);
  assert.equal(Object.keys((await send('C',{day})).games).length,7);
  assert.equal((await send('C',{...final,revision:0})).status,409);
});

test('browser integration: guest import is optional, two devices resume, two people stay separate', async t => {
  const keys=dailyKeys(day);
  function element() {
    return {setAttribute(){},append(){},prepend(){},hidden:false};
  }
  const names=['document','window','localStorage','Identity','memberLogin','votesApi','memberHeaders','fetch'];
  const originals=names.map(k=>Object.getOwnPropertyDescriptor(globalThis,k));
  t.after(()=>names.forEach((k,i)=>originals[i]?Object.defineProperty(globalThis,k,originals[i]):delete globalThis[k]));
  globalThis.document={createElement:element,querySelector:element};
  globalThis.window={addEventListener(){}};
  globalThis.memberLogin=()=>null;
  globalThis.votesApi=async()=>'https://example.invalid';
  globalThis.memberHeaders=x=>x;
  let offline=false, count=0;
  globalThis.fetch=async (url,options)=>{
    if (offline) throw Error('offline');
    const body=JSON.parse(options.body);
    assert.equal(body.person,options.headers.test);
    const data=await send(body.person,body);
    return Response.json(data,{status:data.status||200});
  };
  const browser=async (who,local)=>{
    globalThis.localStorage={getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v)};
    globalThis.Identity={ready:Promise.resolve(),myPeople:()=>who?[who]:[],canAct:p=>p===who,headers:p=>({test:p})};
    return import('../game-account.mjs?browser='+ ++count);
  };
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const first=new Map([[keys.normal,JSON.stringify(final.value)]]);
  const guest=await browser('',first);
  assert.deepEqual(guest.gameRead(keys.normal),final.value);
  const a=await browser('Ada',first);
  assert.equal(a.gameRead(keys.normal),null);
  a.gameWrite(keys.normal,value);
  await tick();
  const second=new Map();
  const b=await browser('Ada',second);
  assert.deepEqual(b.gameRead(keys.normal),value);
  offline=true;
  b.gameWrite(keys.normal,final.value);
  await tick();
  offline=false;
  await browser('Ada',second);
  await tick();
  const c=await browser('Ada',first);
  assert.deepEqual(c.gameRead(keys.normal),final.value);
  assert.equal((await browser('Bea',first)).gameRead(keys.normal),null);
  assert.deepEqual((await send('Bea',{day})).games,{});
});

test('signing in keeps earlier statistics; an outage hides neither settings nor endless rounds', async t => {
  const names=['document','window','localStorage','Identity','memberLogin','votesApi'];
  const originals=names.map(k=>Object.getOwnPropertyDescriptor(globalThis,k));
  t.after(()=>names.forEach((k,i)=>originals[i]?Object.defineProperty(globalThis,k,originals[i]):delete globalThis[k]));
  const element=()=>({setAttribute(){},append(){},prepend(){},hidden:false});
  const stats='titleGameStats:v2:normal:daily', endless='titleGame:v2:normal:endless:index';
  const local=new Map([[stats,'{"played":12}'],['synopsisHistoryV1','{"2026-12-01":{}}'],['dailyShares','{"day":"x"}'],[endless,'4']]);
  globalThis.document={createElement:element,querySelector:element};
  globalThis.window={addEventListener(){}};
  globalThis.localStorage={getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v)};
  globalThis.memberLogin=()=>null;
  globalThis.votesApi=async()=>{throw Error('offline');};
  globalThis.Identity={ready:Promise.resolve(),myPeople:()=>['Ada'],canAct:()=>true,headers:()=>({})};
  const game=await import('../game-account.mjs?browser=stats');
  assert.equal(game.gameRead(stats).played,12);
  assert.ok(game.gameRead('synopsisHistoryV1')['2026-12-01']);
  assert.equal(game.gameRead('dailyShares'),null);
  assert.equal(game.gameRead(endless),4);
  game.gameWrite(stats,{played:13});
  assert.equal(game.gameRead(stats).played,13);
  assert.equal(local.get(stats),'{"played":12}');
});
