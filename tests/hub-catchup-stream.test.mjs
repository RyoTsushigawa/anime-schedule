import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import { openPage } from './harness.mjs';
// Catch-up on the Hub: a show's title opens where it streams (Crunchyroll if it is there), passed along by the Plan.
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const settled=(ms=60)=>new Promise(r=>setTimeout(r,ms));

test('the Plan passes each Catch-up show\'s stream link to the Hub (Crunchyroll first)', async t => {
  const p = await openPage({
    storage: { anilistAccounts: JSON.stringify([{ name: 'Tester', token: 'fixture-only' }]), anilistActive: 'Tester', anilistUser: 'Tester' },
    list: { 1: { status: 'CURRENT', progress: 2 } }
  });
  t.after(() => p.close());
  await p.click(p.$('viewCatchup'));
  await p.settle(400);
  const snap = JSON.parse(p.window.localStorage.getItem('hub.catchup.v1'));
  const alpha = snap.next.find(x => x.title === 'Alpha EN');
  assert.equal(alpha.url, 'https://www.crunchyroll.com/alpha');
  assert.equal(alpha.service, 'Crunchyroll');
});

test('the Hub makes the title a link only for an https address', async () => {
  const dom=new JSDOM(read('hub.html'),{url:'https://ryotsushigawa.github.io/anime-schedule/hub.html',runScripts:'outside-only',pretendToBeVisual:true});
  dom.window.fetch=async()=>({ok:false,status:404,json:async()=>null});
  dom.window.localStorage.setItem('hub.catchup.v1',JSON.stringify({saved:Date.now(),owner:'MaRyo',provider:'AniList',open:5,series:2,
    next:[{title:'Alpha EN',open:3,first:4,url:'https://www.crunchyroll.com/alpha',service:'Crunchyroll'},{title:'Beta EN',open:2,first:1,url:'javascript:alert(1)'}]}));
  dom.window.eval(read('member-mappings.js')+'\n'+read('hub.js'));
  try{
    const items=[...dom.window.document.querySelectorAll('[data-widget-id="catchup"] .hub-strip-item')];
    const alpha=items[0].querySelector('a.hub-strip-title');
    assert.equal(alpha.getAttribute('href'),'https://www.crunchyroll.com/alpha');
    assert.equal(alpha.target,'_blank');
    assert.match(alpha.rel,/noopener/);
    assert.equal(alpha.title,'Crunchyroll öffnen');
    assert.equal(items[1].querySelector('a.hub-strip-title'),null,'no link for anything but https');
  }finally{await settled(400);dom.window.close();}
});
