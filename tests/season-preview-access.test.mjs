import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const src=readFileSync(new URL('../season-preview.js',import.meta.url),'utf8');
const access=src.slice(src.indexOf('function currentVoter('),src.indexOf('function votingControls('));
function setup({people=['Quecks','MaRyo'],shownPeople=['MaRyo'],accounts=['Quecks'],linked={'Quecks':{'X-AniList-Token':'linked'}},generic={'X-AniList-Token':'unrelated'},discord=null,answer=()=>({ok:true,status:200})}={}){
 const dom=new JSDOM('<div id="previewMember"><div id="previewVotingInfo"></div><label id="previewPersonLabel"><select id="previewPerson"></select></label></div><select id="previewVoteFilter"><option value="all">Alle</option></select>',{url:'https://example.test/'});
 const w=dom.window,calls=[];
 w.localStorage.setItem('soloPerson','Quecks');
 const identity={ready:Promise.resolve(),myPeople:()=>accounts,headers:person=>linked[person]||{},askSignIn:box=>{box.textContent='Anmelden';}};
 const build=new Function('document','Option','localStorage','Identity','memberLogin','memberHeaders','discordLogin','fetch','config','people','shownPeople',`
  let member=null,memberError='',voteApi='',voteAccessHeaders=null,accessChecking=false,accessRequest=0,current={};
  const pv=id=>document.getElementById(id);
  const failText=(error,prefix)=>prefix+': '+error.message;
  const render=()=>{};
  ${access}
  return {configureVoting,currentVoter,signedColumn,member:()=>member,headers:()=>voteAccessHeaders};
 `);
 const page=build(w.document,w.Option,w.localStorage,identity,()=>generic,headers=>({...headers}),()=>discord,
  async (url,opts)=>{calls.push(opts.headers);const result=answer(opts.headers);return {...result,json:async()=>({error:result.error})};},
  async()=>({previewVotesUrl:'https://example.test'}),people,shownPeople);
 return {...page,calls,document:w.document,close:()=>w.close()};
}
test('Quecks uses his linked account and can vote even when his own column is hidden in the overview',async()=>{
 const p=setup({answer:headers=>({ok:headers['X-AniList-Token']==='linked',status:headers['X-AniList-Token']==='linked'?200:403})});
 try{
  await p.configureVoting();
  assert.equal(p.currentVoter(),'Quecks');
  assert.equal(p.member().person,'Quecks');
  assert.deepEqual(p.headers(),{'X-AniList-Token':'linked'});
  assert.equal(p.calls.length,1);
 }finally{p.close();}
});
test('an expired stored AniList token falls back to an already connected Discord account',async()=>{
 const p=setup({discord:{person:'Quecks',token:'discord'},answer:headers=>headers['X-Discord-Token']?{ok:true,status:200}:{ok:false,status:401,error:'Anmeldung abgelaufen.'}});
 try{
  await p.configureVoting();
  assert.equal(p.currentVoter(),'Quecks');
  assert.deepEqual(p.headers(),{'X-Discord-Token':'discord'});
  assert.equal(p.calls.length,2);
 }finally{p.close();}
});
test('denied access shows the actual error, login action and a working retry; it never unlocks locally',async()=>{
 let allowed=false;
 const p=setup({answer:()=>allowed?{ok:true,status:200}:{ok:false,status:403,error:'Konto nicht zugeordnet.'}});
 try{
  await p.configureVoting();
  assert.equal(p.member(),null);
  const info=p.document.getElementById('previewVotingInfo');
  assert.match(info.textContent,/Konto nicht zugeordnet/);
  assert.match(info.textContent,/Anmelden/);
  assert.equal(p.currentVoter(),'');
  allowed=true;
  const retry=info.querySelector('button');
  assert.equal(retry.textContent,'Zugang erneut prüfen');
  await retry.onclick();
  assert.equal(p.currentVoter(),'Quecks');
  assert.equal(info.textContent,'');
 }finally{p.close();}
});
test('if a verified member has no column, the page explains why rather than picking another person',async()=>{
 const p=setup({people:['MaRyo']});
 try{
  await p.configureVoting();
  assert.equal(p.currentVoter(),'');
  assert.match(p.document.getElementById('previewVotingInfo').textContent,/Für Quecks fehlt.*Abstimmungsspalte/);
 }finally{p.close();}
});

test('recovery cannot silently switch from Quecks to another stored member',async()=>{
 const p=setup({
  accounts:['Quecks','Ryo'],
  linked:{Quecks:{'X-AniList-Token':'expired'},Ryo:{'X-AniList-Token':'other'}},
  discord:{person:'Ryo',token:'other-discord'},
  answer:headers=>headers['X-AniList-Token']==='expired'?{ok:false,status:401,error:'Anmeldung abgelaufen.'}:{ok:true,status:200}
 });
 try{
  await p.configureVoting();
  assert.equal(p.member(),null);
  assert.equal(p.currentVoter(),'');
  assert.equal(p.calls.length,1);
 }finally{p.close();}
});
