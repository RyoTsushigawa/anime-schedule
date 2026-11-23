import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
function hub(snapshot){
 const dom=new JSDOM(read('hub.html'),{url:'https://example.test/hub.html',runScripts:'outside-only',pretendToBeVisual:true});
 if(snapshot)dom.window.localStorage.setItem('hub.voting.v1',JSON.stringify(snapshot));
 dom.window.fetch=async()=>({ok:false,json:async()=>null});
 dom.window.eval(read('hub.js'));
 return dom;
}
const sample={season:'Winter 2027',gid:'123',saved:Date.now(),total:8,
 voter:'Rei',access:'unlocked',open:3,pending:[{title:'Serie Alpha'},{title:'Serie Beta'}]};

test('new voting widget is available in the normal Hub and editor',()=>{
 const dom=hub(sample);
 try{
  const panel=dom.window.document.querySelector('[data-widget-id="voting"]');
  assert(panel);
  assert.match(panel.textContent,/Winter 2027/);
  assert.match(panel.textContent,/Rei/);
  assert.match(panel.textContent,/3/);
  assert.match(panel.textContent,/Serie Alpha/);
  assert.equal(panel.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'),'5');
  assert(panel.querySelector('a[href="season-preview.html"]'));
  dom.window.document.getElementById('hubCustomize').click();
  assert(dom.window.document.querySelector('[data-hub-id="voting"]'));
 }finally{dom.window.close();}
});

test('without confirmed voter access, the Hub does not claim participation',()=>{
 const dom=hub({...sample,access:'locked',voter:'',open:null,pending:[]});
 try{
  const panel=dom.window.document.querySelector('[data-widget-id="voting"]');
  assert.match(panel.textContent,/freigeschalteter Abstimmungsstand/);
  assert.equal(panel.querySelector('[role="progressbar"]'),null);
 }finally{dom.window.close();}
});

test('missing data invites opening Season Preview',()=>{
 const dom=hub();
 try{
  const panel=dom.window.document.querySelector('[data-widget-id="voting"]');
  assert.match(panel.textContent,/Öffne die Season Preview/);
 }finally{dom.window.close();}
});

test('an already completed vote is not presented as pending',()=>{
 const dom=hub({...sample,open:0,pending:[]});
 try{
  const panel=dom.window.document.querySelector('[data-widget-id="voting"]');
  assert.match(panel.textContent,/alles abgestimmt/);
  assert.equal(panel.querySelectorAll('.hub-voting-list li').length,0);
 }finally{dom.window.close();}
});

test('preview caches only confirmed votes, never group access codes or raw ballot lists',()=>{
 const src=read('season-preview.js');
 const begin=src.indexOf('function publishHubVoting(){');
 const end=src.indexOf('\n}',begin)+2;
 assert(begin>=0&&end>begin);
 const code=src.slice(begin,end);
 assert.match(code,/voteValue\(show,voter\)==='Default'/);
 assert.match(code,/access:member\?'unlocked':'locked'/);
 assert(!/groupCode|storedGroupCode|localStorage\.getItem\('movesKey'\)/.test(code));
 assert(!/votes:/.test(code));
 const fake=new Map();
 const fn=new Function('localStorage','current','seasonLoadedAt','shows','member','currentVoter','voteValue',code+';return publishHubVoting;')(
   {setItem:(k,v)=>fake.set(k,v)},
   {name:'Winter 2027',gid:'123'},Date.now(),
   [{title:'A',english:'',votes:[{name:'Rei',value:'Ja'}]},
    {title:'B',english:'',votes:[{name:'Rei',value:'Default'}]}],
   {},()=> 'Rei',(show,person)=>show.votes.find(v=>v.name===person)?.value || 'Default'
 );
 fn();
 const saved=JSON.parse(fake.get('hub.voting.v1'));
 assert.equal(saved.open,1);
 assert.equal(saved.total,2);
 assert.deepEqual(saved.pending,[{title:'B'}]);
 assert.equal(saved.voter,'Rei');
});
