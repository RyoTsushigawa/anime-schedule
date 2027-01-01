import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
import {bindLedger} from './wallet-ledger-stub.mjs';
// Gutschriften: only Ryo gives Taler with a message, now or on a date (yearly too); the daily timer pays dated ones
const origin='https://ryotsushigawa.github.io';
function env(now){
 const data=new Map();
 return {data,SITE_ORIGIN:origin,TEST_NOW:String(Date.parse(now)),AWARDS:{get:async k=>data.get(k)??null,put:async (k,v)=>{data.set(k,v);},delete:async k=>{data.delete(k);},
  list:async ({prefix})=>({keys:[...data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})}};
}
const gift=async (e,body,headers={'X-AniList-Token':'tok-RyoTsushigawa'})=>{
 const r=await worker.fetch(new Request('https://votes.test/stocks/gift',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify({person:'Ryo',...body})}),e);
 return {status:r.status,body:await r.json()};
};
const wallet=(e,person,season)=>JSON.parse(e.data.get('market:'+season+':'+person)||'null');
const at=(e,now)=>{e.TEST_NOW=String(Date.parse(now));return e;};

test('only Ryo gives; now, or on a date; the daily timer pays it the evening before; yearly moves on a year',async()=>{
 const e=env('2026-12-07T15:00:00Z');
 assert.equal((await gift(e,{person:'Rei',to:'Mia',amount:5,text:'Hi'},{'X-Person-Pin':'1234'})).status,403);
 const now=await gift(e,{to:'Terra',amount:93,text:'Entschädigung Tougen Anki'});
 assert.deepEqual([now.status,now.body.paid],[200,['Terra']]);
 const terra=wallet(e,'Terra','Herbst 2026');
 assert.equal(terra.cash,1093);
 assert.deepEqual(terra.payouts.at(-1),{day:'2026-12-07',kind:'gift',from:'Ryo',text:'Entschädigung Tougen Anki',amount:93});
 assert.equal(terra.earned,93,'earned outside trading: not trading profit');
 for(const bad of [{to:'Mia',amount:0,text:'x'},{to:'Mia',amount:1001,text:'x'},{to:'Mia',amount:5,text:''},{to:'Mia',amount:5,text:'x',on:'2026-12-01'},{to:'<b>',amount:5,text:'x'}])
  assert.equal((await gift(e,bad)).status,400,JSON.stringify(bad));
 // Rei traded Herbst; Christmas gifts still go to Herbst even though Winter trading opens earlier.
 e.data.set('market:Herbst 2026:Rei',JSON.stringify({person:'Rei',cash:900,holdings:{},trades:[],payouts:[]}));
 const planned=await gift(e,{to:'*',amount:24,text:'Frohe Weihnachten',on:'2026-12-24',yearly:true});
 assert.deepEqual(planned.body.paid,[]);
 await gift(e,{to:'Mia',amount:20,text:'Alles Gute zum Geburtstag',on:'2026-12-08'});
 assert.equal(JSON.parse(e.data.get('gifts')).length,2);
 await worker.scheduled({},at(e,'2026-12-07T21:30:00Z'));
 assert.equal(wallet(e,'Mia','Herbst 2026').cash,1020,'due tomorrow: paid the evening before');
 assert.deepEqual(JSON.parse(e.data.get('gifts')).map(g=>g.text),['Frohe Weihnachten']);
 await worker.scheduled({},at(e,'2026-12-22T21:30:00Z'));
 assert.equal(wallet(e,'Rei','Herbst 2026').cash,900,'not yet');
 await worker.scheduled({},at(e,'2026-12-23T21:30:00Z'));
 for(const p of ['Rei','Mia','Terra'])assert.equal(wallet(e,p,'Herbst 2026').payouts.at(-1).text,'Frohe Weihnachten',p);
 assert.deepEqual(JSON.parse(e.data.get('gifts')).map(g=>g.on),['2027-12-24'],'yearly: next year');
 // deleting a planned one
 const id=JSON.parse(e.data.get('gifts'))[0].id;
 assert.deepEqual((await gift(e,{action:'delete',id})).body.gifts,[]);
});

test('a planned gift can be edited in place: same id, new values, yearly kept or dropped; it needs a date',async()=>{
 const e=env('2026-12-07T15:00:00Z');
 const first=await gift(e,{to:'Mia',amount:20,text:'Alles Gute zum Geburtstag',on:'2027-03-04',yearly:true});
 const id=first.body.gifts[0].id;
 const edited=await gift(e,{id,to:'Mia',amount:30,text:'Alles Gute, Mia',on:'2027-03-05',yearly:true});
 assert.deepEqual(edited.body.gifts,[{id,to:'Mia',amount:30,text:'Alles Gute, Mia',on:'2027-03-05',yearly:true}]);
 assert.deepEqual(edited.body.paid,[],'still planned, not paid');
 assert.equal((await gift(e,{id,to:'Mia',amount:30,text:'x'})).status,400,'no date');
 assert.equal((await gift(e,{id:'gone',to:'Mia',amount:30,text:'x',on:'2027-03-05'})).status,404);
 assert.equal((await gift(e,{id,to:'Mia',amount:30,text:'x',on:'2027-03-05'})).body.gifts[0].yearly,undefined,'yearly unticked');
});

test('through the ledger: planned gifts saved to KV earlier come back; the Börse sees what the form wrote', async()=>{
 const e=env('2026-12-16T09:00:00Z');
 const old=[{id:'a0ac7a85-2',to:'*',amount:150,text:'Frohe Weihnachten',on:'2026-12-24',yearly:true}];
 e.data.set('gifts',JSON.stringify(old));
 const ledger=bindLedger(e);
 const stocks=async()=>{const r=await worker.fetch(new Request('https://votes.test/stocks?season=Winter%202027&person=Ryo',{headers:{Origin:origin,'X-AniList-Token':'tok-RyoTsushigawa'}}),e);return r.json();};
 assert.deepEqual((await stocks()).gifts,old,'the KV copy is read');
 const added=await gift(e,{to:'Mia',amount:20,text:'Alles Gute',on:'2027-01-23',yearly:true});
 assert.equal(added.body.gifts.length,2);
 assert.ok(ledger.records.has('gifts'),'written to the ledger, not KV');
 assert.deepEqual((await stocks()).gifts.map(g=>g.text),['Frohe Weihnachten','Alles Gute']);
});

test('yearly from today: paid now and planned for next year; paid ones are kept for the owner', async()=>{
 const e=env('2026-12-07T15:00:00Z');
 const r=await gift(e,{to:'Terra',amount:30,text:'Alles Gute zum Geburtstag',on:'2026-12-07',yearly:true});
 assert.deepEqual(r.body.paid,['Terra']);
 assert.deepEqual(r.body.gifts.map(g=>[g.on,g.yearly]),[['2027-12-07',true]]);
 assert.deepEqual(r.body.giftsPaid,[{day:'2026-12-07',to:'Terra',amount:30,text:'Alles Gute zum Geburtstag',people:1}]);
 await gift(e,{to:'Terra',amount:5,text:'Danke'});
 assert.deepEqual((await gift(e,{action:'delete',id:'none'})).body.giftsPaid.map(g=>g.text),['Danke','Alles Gute zum Geburtstag'],'newest first');
});

test('a gift for 1 January, paid the evening before, goes into the new season', async()=>{
 const e=env('2026-12-16T09:00:00Z');
 e.data.set('market:Herbst 2026:Rei',JSON.stringify({person:'Rei',cash:900,holdings:{},trades:[],payouts:[]}));
 await gift(e,{to:'*',amount:300,text:'Frohes neues Jahr',on:'2027-01-01',yearly:true});
 await worker.scheduled({},at(e,'2026-12-31T21:30:00Z'));
 assert.equal(wallet(e,'Rei','Winter 2027').cash,1300);
 assert.equal(wallet(e,'Rei','Herbst 2026').cash,900,'the old season keeps its cash');
 assert.deepEqual(JSON.parse(e.data.get('gifts')).map(g=>g.on),['2028-01-01']);
});

test('the New Year gift of 2027 that went into Herbst moves to Winter once, with whatever cash is left of it', async()=>{
 const e=env('2027-01-01T13:00:00Z'),{records}=bindLedger(e);
 const old={day:'2026-12-24',kind:'gift',from:'Ryo',text:'Frohe Weihnachten',amount:150},late={day:'2027-01-01',kind:'gift',from:'Ryo',text:'Frohes neues Jahr',amount:300};
 const put=(person,season,a)=>records.set('market:'+season+':'+person,JSON.stringify({person,holdings:{},trades:[],...a}));
 const read=(person,season)=>JSON.parse(records.get('market:'+season+':'+person));
 put('Rei','Herbst 2026',{cash:1450,earned:450,holdings:{A:3},payouts:[old,late]});
 put('Rei','Winter 2027',{cash:700,earned:0,holdings:{B:2},payouts:[]});
 put('Mia','Herbst 2026',{cash:100,earned:300,payouts:[late]});
 for(let i=0;i<2;i++){ // the second visit changes nothing
  await worker.fetch(new Request('https://votes.test/stocks/flow?season=Winter%202027',{headers:{Origin:origin}}),e);
  const h=read('Rei','Herbst 2026'),w=read('Rei','Winter 2027');
  assert.deepEqual([h.cash,h.earned,h.holdings,h.payouts],[1150,150,{A:3},[old]]);
  assert.deepEqual([w.cash,w.earned,w.holdings,w.payouts],[1000,300,{B:2},[late]]);
  assert.deepEqual([read('Mia','Herbst 2026').cash,read('Mia','Herbst 2026').payouts[0].amount,read('Mia','Winter 2027').cash],[0,200,1100]);
 }
});
