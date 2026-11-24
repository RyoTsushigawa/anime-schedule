import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
// the Hub keeps loading in the background (seasons.json …) and redraws when that arrives: let it finish before closing the page
const settled=()=>new Promise(r=>setTimeout(r,30));

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const watchDay=()=>{
  const now=new Date();
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  const day=new Date(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z');
  if(+parts.hour<6)day.setUTCDate(day.getUTCDate()-1);
  return day.toISOString().slice(0,10);
};
function hub(snapshot,settings){
 const dom=new JSDOM(read('hub.html'),{
   url:'https://ryotsushigawa.github.io/anime-schedule/hub.html',
   runScripts:'outside-only',pretendToBeVisual:true
 });
 if(snapshot)dom.window.localStorage.setItem('hub.today.v1',JSON.stringify(snapshot));
 if(settings)dom.window.localStorage.setItem('hub.widgets.v1',JSON.stringify(settings));
 dom.window.fetch=async()=>({ok:false,json:async()=>null});
 dom.window.eval(read('hub.js'));
 return dom;
}
const sample=()=>{
 const today=watchDay();
 const row=(title,cover)=>({title,cover,episode:'Folge 4',time:'20:00',done:false});
 return {date:today,saved:Date.now(),mode:'group',
   rows:[row('Anime Alpha','https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/test.jpg')],
   days:[{date:today,rows:[
    row('Anime Alpha','https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/test.jpg'),
    row('Anime Beta','https://u.livechart.me/anime/cover.jpg')
   ]}]};
};

test('spotlight is available but initially hidden to avoid a crowded Hub',async()=>{
 const dom=hub(sample());
 try{
  assert(!dom.window.document.querySelector('[data-widget-id="spotlight"]'));
  dom.window.document.getElementById('hubCustomize').click();
  const checkbox=dom.window.document.querySelector('[data-hub-id="spotlight"] input');
  assert(checkbox);
  assert.equal(checkbox.checked,false);
  checkbox.checked=true;
  checkbox.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  const panel=dom.window.document.querySelector('[data-widget-id="spotlight"]');
  assert(panel);
  assert(panel.querySelector('a[href="./?view=week"]'));
  assert(panel.querySelector('img[src^="https://"]'));
  assert.match(panel.textContent,/Diese Woche im Programm/);
 }finally{await settled();dom.window.close();}
});
test('weekly spotlight pick is stable and only uses scheduled shows',async()=>{
 const snap=sample();
 const settings=[{id:'spotlight',visible:true,size:'small'}];
 const first=hub(snap,settings),second=hub(snap,settings);
 try{
  const title=dom=>dom.window.document.querySelector('[data-widget-id="spotlight"] .hub-spotlight-title')?.textContent;
  assert(['Anime Alpha','Anime Beta'].includes(title(first)));
  assert.equal(title(first),title(second),'reopening the Hub preserves the weekly selection');
 }finally{await settled();first.window.close();second.window.close();}
});
test('missing schedule shows an honest fallback instead of invented artwork',async()=>{
 const dom=hub(null,[{id:'spotlight',visible:true,size:'small'}]);
 try{
  const panel=dom.window.document.querySelector('[data-widget-id="spotlight"]');
  assert.match(panel.textContent,/Öffne den Zeitplan/);
  assert.equal(panel.querySelectorAll('img').length,0);
 }finally{await settled();dom.window.close();}
});
test('spotlight never includes AI art or additional image fetches',async()=>{
 const src=read('hub.js'),css=read('hub.css');
 assert.match(src,/const cover=sized\(coverOf\(pick\),'large'\)/);
 assert.match(src,/function spotlightPick\(/);
 assert.match(css,/\.hub-spotlight\s*\{/);
 assert(!/imagegen|dall.e|stable.diffusion|midjourney|unsplash\.com\/source/.test(src.slice(src.indexOf('function spotlightPick('),src.indexOf('function renderSeason('))));
});
