import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
const settled=()=>new Promise(r=>setTimeout(r,30));
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
function hub(storage,errors=[]){
  const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(read('hub.html'),{url:'https://ryotsushigawa.github.io/anime-schedule/hub.html',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
  for(const [k,v] of Object.entries(storage))dom.window.localStorage.setItem(k,typeof v==='string'?v:JSON.stringify(v));
  const archive=JSON.parse(read('hub-archive.json'));
  dom.window.fetch=async url=>/hub-archive\.json/.test(String(url))?{ok:true,json:async()=>archive}:{ok:false,json:async()=>null};
  dom.window.eval(read('hub.js'));
  return dom;
}

// "Default" in the Season Preview sheet is an untouched vote, not a choice
test('Startet bald (Meine): untouched "Default" votes count as open, not as voted', async()=>{
  const ahead='2099-01-0';
  const dom=hub({soloPerson:'Belly','hub.votes.v1':{saved:Date.now(),season:'Winter 2099',shows:[
    {t:'Show Ja',d:ahead+'1',v:{Belly:'Ja'}},
    {t:'Show Default',d:ahead+'2',v:{Belly:'Default'}},
    {t:'Show Leer',d:ahead+'3',v:{}},
    {t:'Show Nein',d:ahead+'4',v:{Belly:'Nein'}}]}});
  try{
    const panel=dom.window.document.querySelector('[data-widget-id="season"]');
    assert(panel);
    assert.deepEqual([...panel.querySelectorAll('.hub-strip-title')].map(x=>x.textContent),['Show Ja']);
    assert.doesNotMatch(panel.textContent,/Default/);
    assert.match(panel.textContent,/2 neue Serien warten auf deine Stimme/);
  }finally{await settled();dom.window.close();}
});

test('Zeitmaschine shows an archived show without a script error (cover lookup)', async()=>{
  const errors=[];
  const dom=hub({'hub.widgets.v1':[{id:'timemachine',visible:true,size:6}]},errors);
  try{
    await new Promise(r=>setTimeout(r,200));
    const panel=dom.window.document.querySelector('[data-widget-id="timemachine"]');
    assert(panel);
    assert.match(panel.textContent,/Damals eingeplant/);
    assert.deepEqual(errors,[]);
  }finally{await settled();dom.window.close();}
});

// Polish (24 Nov): when you're already away all day, one line replaces the four quick buttons; the private note is off by default
const watchDay=()=>{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  const day=new Date(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z');
  if(+parts.hour<6)day.setUTCDate(day.getUTCDate()-1);
  return day.toISOString().slice(0,10);
};
const snap=away=>({date:watchDay(),saved:Date.now(),mode:'group',rows:[],days:[],people:[{name:'Belly',kind:away?'away':'',note:away?'ganztägig':''},{name:'Rei'}]});
test('Wer ist heute dabei: already away all day → one line with "Ändern" instead of the quick buttons', async()=>{
  const away=hub({soloPerson:'Belly','hub.today.v1':snap(true)}), here=hub({soloPerson:'Belly','hub.today.v1':snap(false)});
  try{
    const quick=d=>d.window.document.querySelector('[data-widget-id="availability"] .hub-away-quick');
    assert.match(quick(away).textContent,/Du bist heute als abwesend eingetragen\..*Ändern/);
    assert.equal(quick(away).querySelectorAll('a').length,1);
    assert.match(quick(away).querySelector('a').href,/awayPerson=Belly/);
    assert.equal(quick(here).querySelectorAll('a').length,4);
  }finally{await settled();away.window.close();here.window.close();}
});
test('the private Notizzettel is not on the Hub by default, but can be switched on', async()=>{
  const dom=hub({});
  try{
    assert(!dom.window.document.querySelector('[data-widget-id="note"]'));
    dom.window.document.getElementById('hubCustomize').click();
    assert(dom.window.document.querySelector('[data-hub-id="note"] .hub-tray-add'));
  }finally{await settled();dom.window.close();}
});
