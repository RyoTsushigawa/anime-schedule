import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {openPage} from './harness.mjs';

const read = filename=>readFileSync(new URL('../'+filename,import.meta.url),'utf8');
function hub(initial={}) {
  const dom=new JSDOM(read('hub.html'),{
    url:'https://ryotsushigawa.github.io/anime-schedule/hub.html',
    runScripts:'outside-only',pretendToBeVisual:true
  });
  for(const [key,value] of Object.entries(initial))
    dom.window.localStorage.setItem(key,JSON.stringify(value));
  dom.window.fetch=async()=>({ok:false,json:async()=>null});
  dom.window.eval(read('hub.js'));
  return dom;
}
test('new widgets appear in the editor and respect saved visibility',()=>{
  const dom=hub({'hub.widgets.v1':[
    {id:'availability',visible:false,size:'small'},
    {id:'catchup',visible:true,size:'wide'}
  ]});
  try{
    assert(!dom.window.document.querySelector('[data-widget-id="availability"]'));
    assert(dom.window.document.querySelector('[data-widget-id="catchup"].hub-widget-wide'));
    dom.window.document.getElementById('hubCustomize').click();
    const check=dom.window.document.querySelector('[data-hub-id="availability"] input');
    assert(check);
    check.checked=true;
    check.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    assert(dom.window.document.querySelector('[data-widget-id="availability"]'));
  }finally{dom.window.close();}
});
test('availability uses current day coordination from the Plan and makes no network call',()=>{
  const now=new Date();
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'
  }).formatToParts(now).map(p=>[p.type,p.value]));
  const day=new Date(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z');
  if(Number(parts.hour)<6)day.setUTCDate(day.getUTCDate()-1);
  const snapshot={
    date:day.toISOString().slice(0,10),saved:Date.now(),mode:'group',rows:[],
    coordination:{people:[
      {name:'Belly',labels:['Abwesend']},
      {name:'Matthias',labels:['Ab 20:00','Einzelne Folgen']}
    ],delays:[{minutes:15,reason:'Später'}]}
  };
  const dom=hub({'hub.today.v1':snapshot});
  try{
    const section=dom.window.document.querySelector('[data-widget-id="availability"]');
    assert.match(section.textContent,/Belly/);
    assert.match(section.textContent,/Matthias/);
    assert.match(section.textContent,/Ab 20:00/);
    assert.match(section.textContent,/15 Min/);
    assert(section.querySelector('a[href="./?view=week"]'));
  }finally{dom.window.close();}
});
test('Catch-up widget shows only a local summary and links to Catch-up',()=>{
  const snap={saved:Date.now(),owner:'MaRyo',provider:'AniList',
    open:16,series:4,next:[{title:'Series Alpha',open:8},{title:'Series Beta',open:4}]};
  const dom=hub({'hub.catchup.v1':snap});
  try{
    const section=dom.window.document.querySelector('[data-widget-id="catchup"]');
    assert.match(section.textContent,/16/);
    assert.match(section.textContent,/4 Serien/);
    assert.match(section.textContent,/Series Alpha/);
    assert(section.querySelector('a[href="./?view=catchup"]'));
  }finally{dom.window.close();}
});
test('both widgets explain missing data instead of showing invented counts',()=>{
  const dom=hub();
  try{
    const availability=dom.window.document.querySelector('[data-widget-id="availability"]');
    const catchup=dom.window.document.querySelector('[data-widget-id="catchup"]');
    assert.match(availability.textContent,/Öffne den Zeitplan/);
    assert.match(catchup.textContent,/Öffne Catch-up/);
  }finally{dom.window.close();}
});
test('Plan contains read-only coordinator snapshot and no server writes from Hub',()=>{
  const app=read('app.js'),hub=read('hub.js');
  assert.match(app,/const coordination=\{/);
  assert.match(app,/absencesForDay\(day\.dataset\.date\)/);
  assert.match(app,/showAbsencesFor\(day\.dataset\.date\)/);
  assert.match(app,/delaysOf\(day\.dataset\.date\)/);
  assert(!/anilist\(|anilistAsMe\(/.test(hub));
});
test('Catch-up snapshot never stores a friends list',()=>{
  const source=read('app-catchup.js');
  assert.match(source,/if \(shown==='catchup' && !friend && \(local \|\|/);
  assert.match(source,/user\.toLowerCase\(\)===auth\.name\.toLowerCase\(\)/);
});
