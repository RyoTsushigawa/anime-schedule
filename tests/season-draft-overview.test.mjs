import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const item = { english: 'Example Anime', cover: 'https://s4.anilist.co/file/cover/large/bx123-a.jpg' };
const season = 'winter-2027';
function setup() {
  const dom = new JSDOM(read('season-club.html'), {
    url: 'https://example.test/season-club.html#draft', runScripts: 'outside-only',
  });
  const w = dom.window, calls = [], failures = [];
  w.addEventListener('error', event => failures.push(event.message));
  const ok = data => ({ok:true,status:200,json:async()=>data});
  let response = () => ok({kind:'draft', season, locks:[Date.now()+86400000], opens:Date.now()-1,
    open:true, round:1, settled:0, joined:['Tester'], teams:{Tester:[123]}, rounds:[], mine:{list:[123]}});
  w.fetch = async (url, opts={}) => {
    calls.push({url:String(url),method:opts.method||'GET'});
    if (String(url).includes('/club?')) return response();
    if (url==='seasons.json') return ok({seasons:{[season]:[item]}});
    if (url==='season-sequels.json') return ok({seasons:{}});
    if (url==='backup/sheet/index.json') return ok({tabs:[]});
    throw Error('Unexpected request: '+url);
  };
  Object.assign(w, {
    $: id=>w.document.getElementById(id),
    config:async()=>({previewVotesUrl:'https://example.test'}),
    pickSeason:()=>{}, ownPersonIn:()=> 'Tester',
    Identity:{ready:Promise.resolve(),profiles:Promise.resolve({Tester:{}}),headers:()=>({}),canAct:()=>true,draw:()=>{},askSignIn:()=>{}},
    memberHeaders: own=>own,
    showLoading:(box,shape,msg)=>{box.textContent=msg;},
    anilist:async()=>({Page:{media:[]}}),
  });
  w.eval(read('season-club-core.js')+'\n'+read('season-club.js'));
  return {dom,w,calls,failures,setResponse:fn=>{response=fn;}};
}
async function until(predicate) {
  const end=Date.now()+2000;
  while(!predicate()&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,10));
  assert.ok(predicate(),'Draft state did not update');
}
test('direct draft link shows group teams and own list without other club requests', async () => {
  const {dom,w,calls,failures}=setup();
  try {
    const el = id=>w.document.getElementById(id);
    await until(()=>el('clubStatus').textContent.includes('Draft-Übersicht geladen'));
    assert.deepEqual(failures,[]);
    assert.equal(el('draftPanel').hidden,false);
    assert.equal(el('jarPanel').hidden,true);
    assert.match(el('clubStatus').textContent,/Draft-Übersicht geladen/);
    assert.match(el('draftStandings').textContent,/Example Anime/);
    assert.match(el('draftList').textContent,/Example Anime/);
    assert.equal(el('draftSave').hidden,true);
    assert.equal(el('draftGrantBox').hidden,true);
    const worker = calls.filter(c=>c.url.includes('/club?'));
    assert.equal(worker.length,1);
    assert.equal(new URL(worker[0].url).searchParams.get('kind'),'draft');
    assert.ok(calls.every(c=>c.method==='GET'));
  } finally {dom.window.close();}
});
test('failed draft refresh is visible and retry recovers independently', async () => {
  const {dom,w,setResponse}=setup();
  try {
    const el = id=>w.document.getElementById(id);
    await until(()=>el('clubStatus').textContent.includes('Draft-Übersicht geladen'));
    setResponse(()=>({ok:false,status:503,json:async()=>({error:'Vorübergehend nicht erreichbar'})}));
    el('clubReload').click();
    await until(()=>el('clubStatus').textContent.includes('Vorübergehend nicht erreichbar'));
    assert.match(el('clubStatus').textContent,/Vorübergehend nicht erreichbar/);
    assert.equal(el('draftRetry').hidden,false);
    assert.equal(el('draftStandings').textContent,'');
    setResponse(()=>({ok:true,status:200,json:async()=>({kind:'draft',season,locks:[],teams:{},rounds:[]})}));
    el('draftRetry').click();
    await until(()=>el('clubStatus').textContent.includes('Draft-Übersicht geladen'));
    assert.match(el('clubStatus').textContent,/Draft-Übersicht geladen/);
    assert.equal(el('draftRetry').hidden,true);
  } finally {dom.window.close();}
});
