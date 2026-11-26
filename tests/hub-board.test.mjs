import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,VirtualConsole} from 'jsdom';
// Pinnwand widget on the Hub: the group's notes from the votes helper (/board), posting as yourself.
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const settled=(ms=60)=>new Promise(r=>setTimeout(r,ms));
const soon=new Date(Date.now()+86400000).toISOString(),earlier=new Date(Date.now()-3600000).toISOString();
const NOTES={owner:'Ryo',notes:[
  {id:'11111111-1111-4111-8111-111111111111',person:'Marius',text:'Erst ab 21:00 da.',at:earlier,until:soon},
  {id:'22222222-2222-4222-8222-222222222222',person:'Ryo',text:'Draft schließt am 1. Januar.',at:earlier,until:soon}]};
function hub(storage,errors=[]){
  const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(read('hub.html'),{url:'https://ryotsushigawa.github.io/anime-schedule/hub.html',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
  for(const [k,v] of Object.entries(storage))dom.window.localStorage.setItem(k,typeof v==='string'?v:JSON.stringify(v));
  const calls=[];
  dom.window.fetch=async(url,init={})=>{
    const u=String(url);calls.push({u,method:init.method||'GET',headers:init.headers||{},body:init.body});
    const ok=body=>({ok:true,status:200,json:async()=>body});
    if(/config\.json/.test(u))return ok({previewVotesUrl:'https://votes.test'});
    if(/wrapped-profiles\.json/.test(u))return ok({MaRyo:[{provider:'anilist',name:'RyoTsushigawa'}],Marius:[{provider:'anilist',name:'Farawyn98'}]});
    if(u==='https://votes.test/board'&&(init.method||'GET')==='GET')return ok(NOTES);
    if(u==='https://votes.test/board')return ok({ok:true,note:{id:'33333333-3333-4333-8333-333333333333',...JSON.parse(init.body),at:new Date().toISOString(),until:soon}});
    return {ok:false,status:404,json:async()=>null};
  };
  dom.window.eval(read('member-mappings.js')+'\n'+read('identity.js')+'\nwindow.Identity=Identity;\n'+read('hub.js'));
  return {dom,calls,doc:dom.window.document};
}
const until=async(doc,sel)=>{for(let i=0;i<40&&!doc.querySelector(sel);i++)await settled(50);};

test('a saved layout without the Pinnwand gets it right after "Heute im Programm", on by default',async()=>{
  const {dom,doc}=hub({'hub.widgets.v1':[{id:'today',visible:true,size:12},{id:'availability',visible:true,size:6}]});
  try{
    const order=[...doc.querySelectorAll('#hubWidgets > section')].map(s=>s.dataset.widgetId);
    assert.deepEqual(order.slice(0,3),['today','board','availability']);
    await settled(400); // the other default widgets finish loading before the page closes
  }finally{dom.window.close();}
});

test('notes show for everyone with the group code; only the owner (Ryo) can delete someone else\'s',async()=>{
  const errors=[];
  const {dom,calls,doc}=hub({ownPerson:'MaRyo',previewGroupCode:'code-code-code-code',
    anilistAccounts:[{provider:'anilist',name:'RyoTsushigawa',token:'tok'}]},errors);
  try{
    await until(doc,'.hub-board-note');
    const notes=[...doc.querySelectorAll('.hub-board-note')];
    assert.deepEqual(notes.map(n=>n.querySelector('b').textContent),['Marius','Ryo']);
    assert.equal(doc.querySelectorAll('.hub-board-del').length,2,'Ryo is the owner: both');
    assert.equal(calls.find(c=>c.u==='https://votes.test/board').headers['X-Group-Code'],'code-code-code-code');
    assert.deepEqual(errors,[]);
  }finally{dom.window.close();}
});

test('someone else sees a delete button only on their own notes',async()=>{
  const {dom,doc}=hub({ownPerson:'Marius',previewGroupCode:'code-code-code-code'});
  try{
    await until(doc,'.hub-board-note');
    const own=[...doc.querySelectorAll('.hub-board-note')].map(n=>[n.querySelector('b').textContent,!!n.querySelector('.hub-board-del')]);
    assert.deepEqual(own,[['Marius',true],['Ryo',false]]);
  }finally{dom.window.close();}
});

test('posting sends the note as the logged-in person, with their login, and shows it at once',async()=>{
  const {dom,calls,doc}=hub({ownPerson:'MaRyo',previewGroupCode:'code-code-code-code',
    anilistAccounts:[{provider:'anilist',name:'RyoTsushigawa',token:'tok'}]});
  try{
    await until(doc,'.hub-board-note');
    doc.querySelector('.hub-board-new').click();
    await until(doc,'.hub-board-input');
    const area=doc.querySelector('.hub-board-input');area.value='Heute ohne mich.';area.dispatchEvent(new dom.window.Event('input'));
    const select=doc.querySelector('.hub-board-compose select');select.value='week';select.dispatchEvent(new dom.window.Event('change'));
    doc.querySelector('.hub-board-compose').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    for(let i=0;i<40&&doc.querySelectorAll('.hub-board-note').length<3;i++)await settled(50);
    const post=calls.find(c=>c.method==='POST');
    assert.deepEqual(JSON.parse(post.body),{text:'Heute ohne mich.',until:'week',person:'Ryo'});
    assert.equal(post.headers['X-AniList-Token'],'tok');
    assert.equal(doc.querySelector('.hub-board-note .hub-board-text').textContent,'Heute ohne mich.');
    assert.equal(doc.querySelector('.hub-board-compose'),null,'the form closes after posting');
  }finally{dom.window.close();}
});

test('without the group code the widget says where to enter it',async()=>{
  const {dom,doc}=hub({ownPerson:'Marius'});
  try{
    for(let i=0;i<40&&!/Gruppencode fehlt/.test(doc.querySelector('[data-widget-id="board"]').textContent);i++)await settled(50);
    assert.match(doc.querySelector('[data-widget-id="board"]').textContent,/Gruppencode fehlt/);
    await settled(400); // the other default widgets finish loading before the page closes
  }finally{dom.window.close();}
});
