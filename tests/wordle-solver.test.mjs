import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import {scoreGuess} from '../games-logic.mjs';
import './votes-identity-stub.mjs';
import {matchingCandidates,validateGuesses} from '../workers/season-votes/wordle-solver.mjs';
test('exact feedback handles duplicate yellow, gray and green letters',()=>{
 const pool=['APPLE','AMPLE','ALIEN','ALLEY'].map(word=>({word}));
 const marks=scoreGuess('ALLEY','APPLE');assert.deepEqual(marks,['hit','near','miss','near','miss']);
 assert.deepEqual(matchingCandidates(pool,[{word:'ALLEY',marks}],5).map(e=>e.word),['AMPLE','APPLE']);
 assert.deepEqual(matchingCandidates(pool,[{word:'ALLEY',marks},{word:'PAPER',marks:scoreGuess('PAPER','APPLE')}],5).map(e=>e.word),['APPLE']);
 assert.equal(matchingCandidates(pool,[{word:'APPLE',marks:Array(5).fill('miss')}],5).length,0);
});
test('input limits reject malformed and unbounded searches',()=>{
 for(const body of [{length:4,source:'anime',rows:[]},{length:5,source:'bad',rows:[]},{length:5,source:'anime',rows:Array(13).fill({})},{length:5,source:'anime',rows:[{word:'APPLE',marks:['hit']}]},{length:5,source:'anime',rows:[{word:'APPLE',marks:Array(5).fill('unknown')}]}])assert.throws(()=>validateGuesses(body));
});
test('only Ryo signed in with an account can search; PINs, other accounts and bad logins fail',async()=>{
 const real=globalThis.fetch;let dictionaryReads=0;
 const kv=()=>{const data=new Map();return {get:async k=>data.get(k)??null,put:async(k,v)=>{data.set(k,v);},delete:async k=>{data.delete(k);},list:async()=>({keys:[],list_complete:true})};};
 const env={SITE_ORIGIN:'https://ryotsushigawa.github.io',AWARDS:kv()};
 globalThis.fetch=async(url,init)=>{
  if(/games-(words|endless|guesses)\.json$/.test(String(url)))dictionaryReads++;
  if(String(url).endsWith('games-words.json'))return Response.json({words:[{word:'APPLE',title:'Apple anime'}]});
  if(String(url).endsWith('games-endless.json'))return Response.json({words:[{word:'AMPLE',title:'Ample anime'}]});
  if(String(url).endsWith('games-guesses.json'))return Response.json({words:{5:'APPLE AMPLE ALLEY'}});
  return real(url,init);
 };
 const call=async(token,path='/wordle-solver/access',body,extra={})=>worker.fetch(new Request('https://worker.test'+path,{method:body?'POST':'GET',headers:{Origin:'https://ryotsushigawa.github.io',...(token?{'X-AniList-Token':token}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})}),env);
 try{
  for(const [token,status,extra] of [['',401,{'X-Person':'Ryo','X-Person-Pin':'1234'}],['tok-MilkyWay95',403],['expired',401]])assert.equal((await call(token,undefined,undefined,extra)).status,status);
  assert.equal(dictionaryReads,0);assert.equal((await call('tok-RyoTsushigawa')).status,200);
  const body={length:5,source:'anime',rows:[{word:'ALLEY',marks:scoreGuess('ALLEY','APPLE')}]};
  assert.equal((await call('tok-MilkyWay95','/wordle-solver/solve',body)).status,403);assert.equal(dictionaryReads,0);
  const r=await call('tok-RyoTsushigawa','/wordle-solver/solve',body);assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/no-store/);assert.equal((await r.json()).total,2);
 }finally{globalThis.fetch=real;}
});
