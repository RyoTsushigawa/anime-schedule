import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import worker from '../workers/season-votes/index.js';

const origin='https://ryotsushigawa.github.io';
const code='TEST-ONLY-MEMBER-CODE-934257';
const privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'});
const env={SITE_ORIGIN:origin,GROUP_ACCESS_CODE:code,SHEET_ID:'example-sheet',
 GOOGLE_SERVICE_ACCOUNT_EMAIL:'example@project.iam.gserviceaccount.com',GOOGLE_PRIVATE_KEY:privateKey};
const json=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});
function request(path,method='GET',body,key=code,requestOrigin=origin){
 return new Request('https://example.workers.dev'+path,{
  method,headers:{Origin:requestOrigin,'X-Group-Code':key,...(body?{'Content-Type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
 });
}
async function fakeSheets(run,{tab='Winter 2027',stored='Default',person='Rei',readBack=null}={}){
 const original=globalThis.fetch, events=[];
 globalThis.fetch=async (url,options={})=>{
  const dest=String(url),method=options.method||'GET';
  events.push({dest,method});
  if(dest.includes('graphql.anilist.co'))throw Error('Unexpected AniList request');
  if(dest.includes('oauth2.googleapis.com/token'))return json({access_token:'fake-google-token'});
  if(dest.includes('fields=sheets'))return json({sheets:[{properties:{sheetId:17,title:tab}}]});
  if(dest.includes('A1%3AAZ2000'))return json({values:[
   ['Anime Titel','Eng Anime Titel','Uhrzeit','Rei','MaRyo','Quecks'],
   ['Example','Example','20:00',stored,'Default','Default']
  ]});
  if(dest.includes('/values/')&&method==='PUT'){
   stored=JSON.parse(options.body).values[0][0];
   return json({updatedCells:1});
  }
  if(dest.includes('/values/')&&method==='GET')return json({values:[[readBack??stored]]});
  throw Error('Unexpected network '+method+' '+dest);
 };
 try{await run(events,()=>stored);}finally{globalThis.fetch=original;}
}
test('group code opens voting without AniList or person mapping',async()=>{
 const res=await worker.fetch(request('/access'),env);
 assert.equal(res.status,200);assert.equal((await res.json()).ok,true);
});
test('wrong, missing or short code is denied',async()=>{
 for(const bad of ['wrong','',null]){
  const res=await worker.fetch(request('/access','GET',undefined,bad??''),env);
  assert.equal(res.status,401);
 }
});
test('refuses access when the code is too short to be safe',async()=>{
 const res=await worker.fetch(request('/access'),{...env,GROUP_ACCESS_CODE:'short'});
 assert.equal(res.status,503);
});
test('without a group code voting is open (still only from the site)',async()=>{
 const open={...env,GROUP_ACCESS_CODE:''};
 assert.equal((await worker.fetch(request('/access','GET',undefined,''),open)).status,200);
 assert.equal((await worker.fetch(request('/access','GET',undefined,'','https://other.example'),open)).status,403);
});
test('cross-origin browser requests are rejected',async()=>{
 const res=await worker.fetch(request('/access','GET',undefined,code,'https://other.example'),env);
 assert.equal(res.status,403);
});
test('a friend may vote for a named Google Sheet column after unlocking',async()=>{
 await fakeSheets(async(events,stored)=>{
  const res=await worker.fetch(request('/vote','POST',{gid:'17',title:'Example',person:'Rei',choice:'Ja',expected:'Default'}),env);
  assert.equal(res.status,200,JSON.stringify(await res.clone().json()));
  assert.equal(stored(),'Ja');
  assert.ok(events.some(event=>event.method==='PUT'));
  assert.ok(events.filter(event=>event.dest.includes('/values/')).length>=3);
 });
});
test('unknown person is refused even with valid group code',async()=>{
 await fakeSheets(async()=>{
  const res=await worker.fetch(request('/vote','POST',{gid:'17',title:'Example',person:'MadeUp',choice:'Ja',expected:'Default'}),env);
  assert.equal(res.status,409);
 });
});
test('Okinawa 3 only for Quecks, Rei, Terra',async()=>{
 const res=await worker.fetch(request('/vote','POST',{gid:'17',title:'Example',person:'MaRyo',choice:'Okinawa 3'}),env);
 assert.equal(res.status,403);
});
test('Default remains valid only as a reset value',async()=>{
 await fakeSheets(async()=>{
  const res=await worker.fetch(request('/vote','POST',{gid:'17',title:'Example',person:'Rei',choice:'Default',expected:'Default'}),env);
  assert.equal(res.status,200);
 });
});
test('Guckplan tabs cannot be edited using the group code',async()=>{
 await fakeSheets(async()=>{
  const res=await worker.fetch(request('/vote','POST',{gid:'17',title:'Example',person:'Rei',choice:'Ja'}),env);
  assert.equal(res.status,403);
 },{tab:'Guckplan Winter 2027'});
});
test('conflicting prior vote is not overwritten',async()=>{
 await fakeSheets(async(events)=>{
  const res=await worker.fetch(request('/vote','POST',{gid:'17',title:'Example',person:'Rei',choice:'Ja',expected:'Default'}),env);
  assert.equal(res.status,409);
  assert.equal(events.some(event=>event.method==='PUT'),false);
 },{stored:'Nein'});
});
test('readback mismatch does not send false success',async()=>{
 await fakeSheets(async()=>{
  const res=await worker.fetch(request('/vote','POST',{gid:'17',title:'Example',person:'Rei',choice:'Ja',expected:'Default'}),env);
  assert.equal(res.status,409);
 },{readBack:'Nein'});
});
test('the sheet owner\'s own Google login (refresh token) works without a service account',async()=>{
 const own={SITE_ORIGIN:origin,GROUP_ACCESS_CODE:code,SHEET_ID:'example-sheet',GOOGLE_CLIENT_ID:'id',GOOGLE_CLIENT_SECRET:'secret',GOOGLE_REFRESH_TOKEN:'refresh'};
 await fakeSheets(async(events,stored)=>{
  const res=await worker.fetch(request('/vote','POST',{gid:'17',title:'Example',person:'Rei',choice:'Ja',expected:'Default'}),own);
  assert.equal(res.status,200,JSON.stringify(await res.clone().json()));
  assert.equal(stored(),'Ja');
  assert.ok(events.some(e=>e.dest.includes('oauth2.googleapis.com/token')));
 });
});

test('Hub preferences are saved only through the verified person and validated before storage',async()=>{
 const data=new Map(),store={get:async key=>data.get(key)||null,put:async(key,value)=>{data.set(key,value);}};
 const isolated={...env,SITE_URL:'https://hub-test.example/',AWARDS:store};
 const original=globalThis.fetch;
 globalThis.fetch=async url=>String(url).startsWith('https://hub-test.example/wrapped-profiles.json')
  ?json({Rei:[]}):Promise.reject(new Error('Unexpected fetch '+url));
 const make=(path,method='GET',body)=>new Request('https://example.workers.dev'+path,{
  method,headers:{Origin:origin,'X-Person-Pin':'test-pin-9384',...(body?{'Content-Type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
 });
 try{
  const read=await worker.fetch(make('/hub-preferences?person=Rei'),isolated);
  assert.equal(read.status,200);assert.equal((await read.json()).preferences,null);
  const preferences={version:1,widgets:[{id:'today',visible:true,size:12}],selected:['preview'],order:['preview'],fullDay:false};
  const write=await worker.fetch(make('/hub-preferences','POST',{person:'Rei',preferences}),isolated);
  assert.equal(write.status,200);
  const stored=await worker.fetch(make('/hub-preferences?person=Rei'),isolated);
  assert.equal(stored.status,200);
  assert.deepEqual((await stored.json()).preferences.widgets,preferences.widgets);
  const invalid=await worker.fetch(make('/hub-preferences','POST',{person:'Rei',preferences:{...preferences,widgets:[{id:'today',visible:true,size:99}]}}),isolated);
  assert.equal(invalid.status,400);
 }finally{globalThis.fetch=original;}
});

test('Gegner-Scout nuLiga proxy allows Rei and Ryo and returns CORS JSON errors for others',async()=>{
 const isolated={...env,SITE_URL:'https://scout-test.example/'};
 const jwt=id=>'h.'+Buffer.from(JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.s';
 const original=globalThis.fetch;
 globalThis.fetch=async url=>{
  const dest=String(url);
  if(dest.startsWith('https://scout-test.example/wrapped-profiles.json'))return json({
   Rei:[{provider:'anilist',name:'Reidroc'}],
   MaRyo:[{provider:'anilist',name:'RyoTsushigawa'},{provider:'anilist',name:'MilkyWay95'}]
  });
  if(dest.startsWith('https://scout-test.example/anilist-ids.json'))return json({
   ids:{'223709':'Reidroc','6907450':'RyoTsushigawa','8347506':'MilkyWay95'}
  });
  if(dest.startsWith('https://hvberlin-handball.liga.nu/'))return new Response('<table class="result-set"></table>',{status:200,headers:{'Content-Type':'text/html'}});
  throw Error('Unexpected fetch '+dest);
 };
 const call=token=>worker.fetch(new Request('https://example.workers.dev/scout/nuliga?kind=schedule&part=vorrunde&group=495171&championship=HVBerlin+26%2F27',{
  method:'GET',headers:{Origin:origin,...(token?{'X-AniList-Token':token}:{})}
 }),isolated);
 try{
  const anon=await call('');
  assert.equal(anon.status,401);
  assert.equal(anon.headers.get('Access-Control-Allow-Origin'),origin);
  const marvin=await call(jwt('8347506'));
  assert.equal(marvin.status,403);
  assert.equal(marvin.headers.get('Access-Control-Allow-Origin'),origin);
  const rei=await call(jwt('223709'));
  assert.equal(rei.status,200);
  assert.match(await rei.text(),/result-set/);
  const ryo=await call(jwt('6907450'));
  assert.equal(ryo.status,200);
  assert.match(await ryo.text(),/result-set/);
 }finally{globalThis.fetch=original;}
});

