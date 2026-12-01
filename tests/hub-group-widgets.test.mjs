import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
// Season Club and Börse widgets: the group's data from the votes helper with this device's group code, read only.
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const settled=(ms=60)=>new Promise(r=>setTimeout(r,ms));
const seasons={seasons:{'winter-2027':[11,22,33,44,55].map(id=>({english:'Show '+id,cover:'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx'+id+'-x.jpg'}))}};
function hub(storage,answers,errors=[]){
  const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(read('hub.html'),{url:'https://ryotsushigawa.github.io/anime-schedule/hub.html',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
  for(const [k,v] of Object.entries(storage))dom.window.localStorage.setItem(k,typeof v==='string'?v:JSON.stringify(v));
  const calls=[];
  dom.window.fetch=async(url,init={})=>{
    const u=String(url);calls.push({u,code:init.headers?.['X-Group-Code']});
    const ok=body=>({ok:true,status:200,json:async()=>body});
    if(/seasons\.json/.test(u))return ok(seasons);
    if(/config\.json/.test(u))return ok({previewVotesUrl:'https://votes.test'});
    if(u.startsWith('https://votes.test'))return answers(u);
    return {ok:false,status:404,json:async()=>null};
  };
  dom.window.eval(read('member-mappings.js')+'\n'+read('hub.js'));
  return {dom,calls,doc:dom.window.document};
}
const widgets=ids=>ids.map(id=>({id,visible:true,size:6}));
const groupAnswers=u=>({ok:true,status:200,json:async()=>
  /kind=draft/.test(u)?{kind:'draft',v:2,open:true,locked:false,round:2,opens:Date.now()-8*864e5,locks:[-1,1,8,15].map(i=>Date.now()+i*864e5),teams:{Ryo:[22,33],Rei:[44]},joined:['Rei','Ryo','Terra']}
  :/kind=jar/.test(u)?{kind:'jar',submitted:['Ryo']}
  :/\/stocks/.test(u)?{cash:1000,ranking:[{person:'Rei',value:1184},{person:'Ryo',value:1052.6},{person:'Terra',value:990}]}:{}});

test('Season Club and Börse widgets show the group data for this person (MaRyo plays as Ryo / Marvin)',async()=>{
  const errors=[];
  const {dom,calls,doc}=hub({soloPerson:'MaRyo',previewGroupCode:'code','hub.widgets.v1':widgets(['club','boerse'])},groupAnswers,errors);
  try{
    for(let i=0;i<40&&!(doc.querySelector('.hub-boerse-top')&&doc.querySelector('.hub-club-line'));i++)await settled(50);
    const club=doc.querySelector('[data-widget-id="club"]'),boerse=doc.querySelector('[data-widget-id="boerse"]');
    assert.match(club.textContent,/Winter 2027 · Runde 2 von 4 · Picks bis \w+\., \d+\. \w+/);
    assert.deepEqual([...club.querySelectorAll('.hub-strip-title')].map(x=>x.textContent),['Show 22','Show 33']);
    assert.match(club.textContent,/Vorhersagen versiegelt/);
    assert.match(club.textContent,/3 im Draft · 1 versiegelt/);
    assert.match(boerse.textContent,/Platz 2/);
    assert.match(boerse.textContent,/\+5,3 %/);
    assert.equal(boerse.querySelector('.is-me')?.textContent.includes('Ryo'),true);
    assert.ok(calls.filter(c=>c.u.startsWith('https://votes.test')).every(c=>c.code==='code'),'the saved group code is sent');
    // (the Pinnwand, on by default, reads /board)
    assert.equal(calls.some(c=>/votes\.test/.test(c.u)&&!/^https:\/\/votes\.test\/((club|stocks)\?|board$)/.test(c.u)),false,'only reads');
    assert.deepEqual(errors,[]);
  }finally{await settled();dom.window.close();}
});

test('without a group code on this device (Gastansicht) the widgets still read the group data, without a code',async()=>{
  const {dom,calls,doc}=hub({soloPerson:'Rei','hub.widgets.v1':widgets(['club','boerse'])},groupAnswers);
  try{
    const both=()=>/Rei/.test(doc.querySelector('[data-widget-id="boerse"]')?.textContent||'');
    for(let i=0;i<40&&!both();i++)await settled(50);
    assert.match(doc.querySelector('[data-widget-id="boerse"]').textContent,/Rei/);
    const reads=calls.filter(c=>c.u.startsWith('https://votes.test'));
    assert.ok(reads.length&&reads.every(c=>c.code===undefined),'no code is sent');
    assert.equal(reads.some(c=>/\/board/.test(c.u)),false,'the Pinnwand stays private');
  }finally{await settled();dom.window.close();}
});

test('the three new widgets are off by default',async()=>{
  const {dom,doc}=hub({},groupAnswers);
  try{
    for(const id of ['club','boerse','advent'])assert.equal(doc.querySelector(`[data-widget-id="${id}"]`),null,id);
  }finally{await settled();dom.window.close();}
});

// "Startet bald": a show listed again in the next season (second cour) is not a new start
test('Startet bald leaves out second cours of shows that already started', async()=>{
  const day=86400,now=Math.floor(Date.now()/1000);
  const cover=id=>'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx'+id+'-x.jpg';
  seasons.seasons={'fall-2026':[{english:'Old Show',cover:cover(70),premiere:now-60*day}],
    'winter-2027':[{english:'Old Show',cover:cover(70),premiere:now+5*day},{english:'New Show',cover:cover(71),premiere:now+6*day}]};
  const {dom,doc}=hub({'hub.widgets.v1':widgets(['season']),'hub.soon.mine.v1':'all'},groupAnswers);
  try{
    for(let i=0;i<20&&!doc.querySelector('[data-widget-id="season"] .hub-strip-title');i++)await settled(50);
    assert.deepEqual([...doc.querySelectorAll('[data-widget-id="season"] .hub-strip-title')].map(x=>x.textContent),['New Show']);
  }finally{await settled();dom.window.close();}
});
