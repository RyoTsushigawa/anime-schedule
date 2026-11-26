import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
// the Hub keeps loading in the background and redraws when that arrives: let it finish before closing the page
const settled=()=>new Promise(r=>setTimeout(r,30));

const read = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');
function planPage() {
  const dom = new JSDOM('<div id="list"><section class="day" data-date="2026-11-23"><div class="row" data-watch-time="19:00"><img src="https://s4.anilist.co/file/test.jpg"><span class="time">19:00</span><span class="title">Show A</span><span class="ep">Folge 4</span><button class="watch" data-media="1" data-ep="4">✓</button></div></section></div>',{
    url:'https://example.test/',runScripts:'outside-only',pretendToBeVisual:true
  });
  const source=read('app.js');
  const first=source.indexOf("const HUB_TODAY_KEY");
  const last=source.indexOf("function updateWeekMarkup(",first);
  assert(first>=0&&last>first,'Hub snapshot publisher is present');
  dom.window.eval(`const $ = id => document.getElementById(id);
    const mode='solo',soloPerson='MaRyo';
    let lastWeekRender=null; // the Plan's last drawn week (who is in the Guckplan); none in this mini page
    const isoDay = ()=>'2026-11-23',watchEvening=()=>new Date('2026-11-23T18:00:00Z');
    ${source.slice(first,last)}`);
  return dom;
}

test('Plan publishes a read-only schedule with the selected account context',()=>{
  const dom=planPage();
  try {
    dom.window.eval('publishHubToday()');
    const data=JSON.parse(dom.window.localStorage.getItem('hub.today.v1'));
    assert.equal(data.mode,'solo');
    assert.equal(data.person,'MaRyo');
    assert.equal(data.tracking,true);
    assert.equal(data.rows[0].title,'Show A');
    assert.equal(data.rows[0].done,false);
  } finally {dom.window.close();}
});

test('checked and queued states are reflected without a full Plan redraw',async()=>{
  const dom=planPage();
  try {
    dom.window.eval('publishHubToday()');
    const button=dom.window.document.querySelector('.watch');
    button.classList.add('done');
    await new Promise(resolve=>setTimeout(resolve,220));
    let snap=JSON.parse(dom.window.localStorage.getItem('hub.today.v1'));
    assert.equal(snap.rows[0].done,true);
    button.classList.add('queued');
    await new Promise(resolve=>setTimeout(resolve,220));
    snap=JSON.parse(dom.window.localStorage.getItem('hub.today.v1'));
    assert.equal(snap.rows[0].done,false,'queued update must not look confirmed');
    button.classList.remove('queued');
    button.classList.add('save-failed');
    await new Promise(resolve=>setTimeout(resolve,220));
    snap=JSON.parse(dom.window.localStorage.getItem('hub.today.v1'));
    assert.equal(snap.rows[0].done,false,'failed update must not look confirmed');
  } finally {dom.window.close();}
});

test('widget size changes retain keyboard focus in the editor',async()=>{
  const dom=new JSDOM(read('hub.html'),{
    url:'https://example.test/hub.html',runScripts:'outside-only',pretendToBeVisual:true
  });
  try {
    dom.window.fetch=async()=>({ok:false,json:async()=>null});
    dom.window.eval(read('hub.js'));
    dom.window.document.getElementById('hubCustomize').click();
    // − on the widget's own bar: half a column narrower, and the focus stays on − after the Hub redraws
    const minus=dom.window.document.querySelector('[data-widget-id="season"] .hub-edit-step');
    minus.focus();
    minus.click();
    const replacement=dom.window.document.querySelector('[data-widget-id="season"] .hub-edit-step');
    assert.notEqual(replacement,minus,'the widget has re-rendered');
    assert.equal(dom.window.document.activeElement,replacement);
    assert.equal(dom.window.document.querySelector('[data-widget-id="season"] .hub-edit-size').textContent,'96 %');
  } finally { await settled(); dom.window.close(); }
});

test('Hub data updates do not destroy typed notes or editor controls',async()=>{
  const html=read('hub.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
  const dom=new JSDOM(html,{url:'https://example.test/hub.html',runScripts:'outside-only',pretendToBeVisual:true});
  try {
    dom.window.fetch=async()=>({ok:false,json:async()=>null});
    // the note is off by default since 24 Nov; this person switched it on
    dom.window.localStorage.setItem('hub.widgets.v1',JSON.stringify([{id:'note',visible:true,size:6}]));
    dom.window.eval(read('hub.js'));
    dom.window.document.getElementById('hubCustomize').click();
    const textarea=dom.window.document.querySelector('.hub-note-area');
    textarea.value='Still typing';
    const editor=dom.window.document.getElementById('hubEditor');
    assert.equal(editor.hidden,false);
    dom.window.dispatchEvent(new dom.window.StorageEvent('storage',{key:'hub.today.v1'}));
    assert.equal(dom.window.document.querySelector('.hub-note-area'),textarea);
    assert.equal(textarea.value,'Still typing');
    assert.equal(editor.hidden,false);
  } finally { await settled(); dom.window.close(); }
});
