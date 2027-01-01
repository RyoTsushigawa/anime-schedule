import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/season-votes/index.js';
import './votes-identity-stub.mjs';
// The Awards part of the votes helper: secret ballots in KV until "Auflösen".
const origin='https://ryotsushigawa.github.io';
function kv(){
 const data=new Map();
 return {data,
  get:async key=>data.has(key)?data.get(key):null,
  put:async (key,value)=>{data.set(key,value);},
  delete:async key=>{data.delete(key);},
  list:async ({prefix})=>({keys:[...data.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})};
}
const call=async (env,path,body,method=body?'POST':'GET')=>{
 const res=await worker.fetch(new Request('https://votes.test'+path,{method,headers:{Origin:origin,'X-Person-Pin':'1234',...(body&&{'Content-Type':'application/json'})},...(body&&{body:JSON.stringify(body)})}),env);
 return {status:res.status,body:await res.json()};
};
// revealed in the week after the season: the Taler go into the new season
const season='Herbst 2040',nextSeason='Winter 2041',revealDay=String(Date.parse('2041-01-05T12:00:00Z'));

test('before Auflösen only the names of who voted are given out',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren',opening:'Gachiakuta'}})).status,200);
 assert.equal((await call(env,'/awards/ballot',{season,person:'Belly',picks:{best:'Frieren'}})).status,200);
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.deepEqual(state,{season,revealed:false,voters:['Belly','Rei'],closesAt:'2041-01-07T23:00:00.000Z',closed:false});
 assert.doesNotMatch(JSON.stringify(state),/Frieren/);
});

test('voting again replaces the ballot; Auflösen shows all and closes voting',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren'}});
 await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Dandadan',ending:'Frieren'}});
 assert.equal((await call(env,'/awards/reveal',{season})).status,200);
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.equal(state.revealed,true);
 assert.deepEqual(state.ballots,[{person:'Rei',picks:{best:['Dandadan'],ending:['Frieren']}}]);
 const late=await call(env,'/awards/ballot',{season,person:'Belly',picks:{best:'Frieren'}});
 assert.equal(late.status,409);
 // another season is separate
 assert.equal((await call(env,'/awards?season=Winter%202027')).body.revealed,false);
});

test('bad input, empty seasons and a missing store are refused',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 for(const body of [
  {season:'Guckplan Herbst 2026',person:'Rei',picks:{best:'X'}},
  {season,person:'<b>Rei</b>',picks:{best:'X'}},
  {season,person:'Rei',picks:{unknown:'X'}},
  {season,person:'Rei',picks:{best:''}},
  {season,person:'Rei',picks:{best:'x'.repeat(1001)}},
  {season,person:'Rei',picks:['X']},
 ])assert.equal((await call(env,'/awards/ballot',body)).status,400,JSON.stringify(body));
 assert.equal((await call({SITE_ORIGIN:origin,AWARDS:kv()},'/awards/ballot',{season,person:'Rei',picks:{opening:'Show – OP1 „Love <3“'}})).status,200,'a song with < or > may be picked');
 const ln='The Exiled Cheating Magician Enjoys an Unrestrained Second Life.: I Can Give "Strengthening Points" Not Only to Weapons, But Also to Everything, and I Can Unlock the Effect at Any Time of My Will, But are the Rest Okay?';
 assert.equal((await call({SITE_ORIGIN:origin,AWARDS:kv()},'/awards/ballot',{season,person:'Rei',picks:{couple:'Ars ('+ln+') × Lycia ('+ln+')'}})).status,200,'a couple from a light novel title fits');
 assert.equal((await call(env,'/awards/reveal',{season})).status,409);
 assert.equal((await call({SITE_ORIGIN:origin},'/awards?season='+encodeURIComponent(season))).status,503);
 const foreign=await worker.fetch(new Request('https://votes.test/awards?season=Herbst%202026',{headers:{Origin:'https://evil.test'}}),env);
 assert.equal(foreign.status,403);
});

test('with a group code set, Awards need it too',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv(),GROUP_ACCESS_CODE:'TEST-ONLY-MEMBER-CODE-934257'};
 assert.equal((await call(env,'/awards?season='+encodeURIComponent(season))).status,401);
});

test('points: up to three different picks per category in order; an old single pick still counts',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:['Frieren','Dandadan','Gachiakuta'],villain:['Sukuna (JJK)'],comedy:['','Spy x Family']}})).status,200);
 assert.equal((await call(env,'/awards/ballot',{season,person:'Mia',picks:{best:'Frieren'}})).status,200);
 for(const picks of [{best:['A','B','C','D']},{best:['A','A']},{best:['x'.repeat(1001)]},{nope:['A']}])
  assert.equal((await call(env,'/awards/ballot',{season,person:'Bad',picks})).status,400,JSON.stringify(picks));
 await call(env,'/awards/reveal',{season});
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.deepEqual(state.ballots,[{person:'Mia',picks:{best:['Frieren']}},{person:'Rei',picks:{best:['Frieren','Dandadan','Gachiakuta'],villain:['Sukuna (JJK)'],comedy:['','Spy x Family']}}]);
});

test('Ceddl of the Year: candidates are collected, without doubles, and closed after Auflösen',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 const add=await call(env,'/awards/ceddl',{season,name:'Anya Forger',anime:'Spy x Family',by:'Rei'});
 assert.equal(add.status,200);
 assert.equal((await call(env,'/awards/ceddl',{season,name:'anya forger',anime:'spy x family'})).body.duplicate,true);
 await call(env,'/awards/ceddl',{season,name:'Frieren',anime:'Frieren'});
 let list=(await call(env,'/awards/ceddl?season='+encodeURIComponent(season))).body.candidates;
 assert.deepEqual(list.map(c=>c.name),['Anya Forger','Frieren']);
 assert.equal(list[0].by,'Rei');
 assert.equal((await call(env,'/awards/ceddl/remove',{season,id:list[1].id})).status,200);
 assert.equal((await call(env,'/awards/ceddl',{season,name:''})).status,400);
 await call(env,'/awards/ballot',{season,person:'Rei',picks:{ceddl:['Anya Forger (Spy x Family)']}});
 await call(env,'/awards/reveal',{season});
 assert.equal((await call(env,'/awards/ceddl',{season,name:'Late',anime:'X'})).status,409);
 list=(await call(env,'/awards/ceddl?season='+encodeURIComponent(season))).body.candidates;
 assert.deepEqual(list.map(c=>c.name),['Anya Forger']);
});

test('U54: voting closes by itself a week after the next season starts (with the Börse); Auflösen still works',async t=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2041-01-07T22:59:00Z')});
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren'}})).status,200);
 assert.equal((await call(env,'/awards?season='+encodeURIComponent(season))).body.closed,false);
 t.mock.timers.setTime(Date.parse('2041-01-07T23:00:00Z'));
 const late=await call(env,'/awards/ballot',{season,person:'Belly',picks:{best:'Frieren'}});
 assert.equal(late.status,409);
 assert.match(late.body.error,/geschlossen/);
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.equal(state.closed,true);
 assert.deepEqual(state.voters,['Rei']);
 assert.equal((await call(env,'/awards/reveal',{season})).status,200);
});

test('U59: skipped categories are kept apart from picks and shown after Auflösen',async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()};
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren'},skipped:['villain','ceddl']})).status,200);
 assert.equal((await call(env,'/awards/ballot',{season,person:'Belly',picks:{},skipped:['best']})).status,200,'a ballot of only skips counts');
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:'Frieren'},skipped:['best']})).status,400,'skipped and picked at once');
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{},skipped:['unknown']})).status,400);
 assert.equal((await call(env,'/awards/ballot',{season,person:'Rei',picks:{}})).status,400);
 await call(env,'/awards/reveal',{season});
 const {ballots}=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.deepEqual(ballots,[{person:'Belly',picks:{},skipped:['best']},{person:'Rei',picks:{best:['Frieren']},skipped:['villain','ceddl']}]);
});

test('the Awards deadline is midnight German time in summer time too', async () => {
  const env={SITE_ORIGIN:origin,AWARDS:kv()};
  assert.equal((await call(env,'/awards?season=Sommer%202040')).body.closesAt,'2040-10-07T22:00:00.000Z');
  assert.equal((await call(env,'/awards?season=Winter%202040')).body.closesAt,'2040-04-07T22:00:00.000Z');
});

// the site's rating files, for a tie: the Börse's (daily) and the year's (weekly)
async function withRatings({ prices = {}, ratings = {}, down = false }, run) {
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init) => {
    if (!/(quiz-scores|boerse-prices)\.json/.test(String(u))) return real(u, init);
    if (down) throw new Error('offline');
    return new Response(JSON.stringify(String(u).includes('quiz-scores.json') ? { ratings } : { seasons: { [season]: { shows: prices } } }));
  };
  try { await run('https://site.test/' + Math.random() + '/'); } finally { globalThis.fetch = real; }
}

test('Auflösen pays 20 Taler per category won with your 12 points into the new season\'s Börse account', async () => {
  await withRatings({ prices: { Alpha: { group: 60 }, Beta: { group: 71 } } }, async SITE_URL => {
  const env = { SITE_ORIGIN: origin, AWARDS: kv(), SITE_URL, TEST_NOW: revealDay };
  await call(env, '/awards/ballot', { season, person: 'Rei', picks: { best: ['Frieren'], villain: ['Omega (Beta)'] } });
  await call(env, '/awards/ballot', { season, person: 'Belly', picks: { best: ['Frieren', 'Dandadan'], villain: ['Abel (Alpha)'] } });
  await call(env, '/awards/ballot', { season, person: 'Mia', picks: { best: ['Dandadan'] } });
  const r = await call(env, '/awards/reveal', { season });
  // best: Frieren 24 vs Dandadan 22; villain: 12 each, Omega's anime has the higher group rating
  assert.deepEqual(r.body.bonus, { Rei: 40, Belly: 20 });
  const rei = JSON.parse(env.AWARDS.data.get('market:' + nextSeason + ':Rei'));
  assert.equal(rei.cash, 1040);
  assert.deepEqual(rei.payouts, [{ day: rei.payouts[0].day, kind: 'awards', hits: 2, amount: 40 }]);
  assert.equal(env.AWARDS.data.has('market:' + nextSeason + ':Mia'), false);
  });
});

test('a tie: the group rating decides, once at Auflösen; the same or a missing rating shares the win', async () => {
  await withRatings({
    prices: { Alpha: { id: 1, group: 60 }, Beta: { id: 2, group: 71 }, Gamma: { id: 3, group: 71 }, New: { id: 4, group: null } },
    ratings: { Beta: 1, 'Mera × Death': 80, Film: 71 }
  }, async SITE_URL => {
    const env = { SITE_ORIGIN: origin, AWARDS: kv(), SITE_URL };
    env.AWARDS.data.set('market:' + season + ':Rei', JSON.stringify({ person: 'Rei', cash: 0, carriedFrom: 0, holdings: { Beta: 1, Gamma: 1 } }));
    env.AWARDS.data.set('club:jar:' + season, JSON.stringify({ entries: { Rei: { favorite: 3 }, Belly: { favorite: 1 } } }));
    await call(env, '/awards/ballot', { season, person: 'Rei', picks: {
      best: ['Beta'], new: ['Alpha'], worst: ['Alpha'], sequel: ['Alpha'], couple: ['A (Mera × Death) × B (Mera × Death)'], opening: ['Alpha – OP1 „Z (Beta)“'], villain: ['X (Beta)'], finale: ['Beta'] } });
    await call(env, '/awards/ballot', { season, person: 'Belly', picks: {
      best: ['Gamma'], new: ['Beta'], worst: ['Beta'], sequel: ['New'], couple: ['A (Beta) × B (Mera × Death)'], opening: ['Beta – OP1 „A“'], villain: ['Y (Beta)'], finale: ['Film'] } });
    const reveal = (await call(env, '/awards/reveal', { season })).body;
    const ties = (await call(env, '/awards?season=' + encodeURIComponent(season))).body.ties;
    assert.deepEqual(Object.fromEntries(Object.entries(ties).map(([id, t]) => [id, t.winners])), {
      best: ['Beta', 'Gamma'], new: ['Beta'], worst: ['Alpha'], sequel: ['Alpha', 'New'],
      couple: ['A (Mera × Death) × B (Mera × Death)'], opening: ['Beta – OP1 „A“'], villain: ['X (Beta)', 'Y (Beta)'], finale: ['Beta', 'Film'] });
    assert.deepEqual(ties.new.ratings, { Alpha: 60, Beta: 71 });
    assert.deepEqual(ties.sequel.ratings, { Alpha: 60, New: null });
    assert.equal(ties.couple.ratings['A (Beta) × B (Mera × Death)'], 75.5);
    // a shared win counts in full for each: Rei best, worst, sequel, couple, villain, finale; Belly best, new, sequel, opening, villain, finale
    assert.deepEqual(reveal.bonus, { Belly: 120, Rei: 120 });
    // Beta: best 2, new 1, finale 1; Gamma: best 2
    assert.deepEqual(reveal.dividends, { Rei: 6 });
    assert.deepEqual(reveal.jarHits, { Rei: 1 });
    assert.deepEqual(JSON.parse(env.AWARDS.data.get('club:jar:' + season)).result.favorite, [2, 3]);
  });
});

test('a tie while the ratings are unreachable: nothing is revealed, it can be pressed again', async () => {
  await withRatings({ down: true }, async SITE_URL => {
    const env = { SITE_ORIGIN: origin, AWARDS: kv(), SITE_URL };
    await call(env, '/awards/ballot', { season, person: 'Rei', picks: { best: ['Alpha'] } });
    await call(env, '/awards/ballot', { season, person: 'Belly', picks: { best: ['Beta'] } });
    assert.equal((await call(env, '/awards/reveal', { season })).status, 503);
    assert.equal((await call(env, '/awards?season=' + encodeURIComponent(season))).body.revealed, false);
  });
});

import {bindLedger} from './wallet-ledger-stub.mjs';

test('a failed payout commit leaves reveal retryable and no bonus is duplicated',async()=>{
 const e={SITE_ORIGIN:origin,AWARDS:kv(),TEST_NOW:revealDay},ledger=bindLedger(e);
 for(const person of ['Rei','Belly'])assert.equal((await call(e,'/awards/ballot',{season,person,picks:{best:'Frieren'}})).status,200);
 ledger.failNext=true;
 assert.equal((await call(e,'/awards/reveal',{season})).status,503);
 assert.equal((await call(e,'/awards?season='+encodeURIComponent(season))).body.revealed,false);
 assert.deepEqual((await call(e,'/awards/reveal',{season})).body.bonus,{Belly:20,Rei:20});
 assert.equal((await call(e,'/awards/reveal',{season})).status,200);
 for(const person of ['Belly','Rei'])assert.equal(JSON.parse(ledger.records.get('market:'+nextSeason+':'+person)).cash,1020);
});

test('yearly award show (Jahr 20XX) and custom award categories work end-to-end',()=>withRatings({ratings:{Frieren:80,Dandadan:85}},async SITE_URL=>{
 const yearly='Jahr 2040',env={SITE_ORIGIN:origin,AWARDS:kv(),SITE_URL,TEST_NOW:String(Date.parse('2041-01-05T12:00:00Z'))};
 const initial=(await call(env,'/awards?season='+encodeURIComponent(yearly))).body;
 assert.equal(initial.closesAt,'2041-01-07T23:00:00.000Z');
 assert.equal(initial.closed,false);
 // Add custom show, char, and free-text categories (max 1 per person)
 const c1=await call(env,'/awards/custom',{season:yearly,person:'Rei',name:'Bester Plot-Twist',kind:'show'});
 assert.equal(c1.status,200);
 assert.equal(c1.body.customCategories.length,1);
 // Second custom award by the same person is refused (1 per person)
 assert.equal((await call(env,'/awards/custom',{season:yearly,person:'Rei',name:'Noch eine Idee',kind:'free'})).status,409);
 const dup=await call(env,'/awards/custom',{season:yearly,person:'Belly',name:'bester plot-twist',kind:'show'});
 assert.equal(dup.body.duplicate,true);
 const c2=await call(env,'/awards/custom',{season:yearly,person:'Belly',name:'Bestes Zitat',kind:'free'});
 assert.equal(c2.status,200);
 const c3=await call(env,'/awards/custom',{season:yearly,person:'Mia',name:'Wird gelöscht',kind:'char'});
 assert.equal(c3.body.customCategories.length,3);
 assert.equal((await call(env,'/awards/custom',{season:yearly,person:'Rei',name:'X',kind:'show'})).status,400);
 assert.equal((await call(env,'/awards/custom',{season:yearly,person:'Rei',name:'Bad kind',kind:'invalid'})).status,400);
 const removeId=c3.body.customCategories[2].id;
 // Another person cannot delete Mia's custom category
 assert.equal((await call(env,'/awards/custom/remove',{season:yearly,person:'Rei',id:removeId})).status,403);
 // Mia removes her own category and can add a replacement, then removes it again
 assert.equal((await call(env,'/awards/custom/remove',{season:yearly,person:'Mia',id:removeId})).body.customCategories.length,2);
 const miaNew=await call(env,'/awards/custom',{season:yearly,person:'Mia',name:'Ersatz-Award',kind:'free'});
 assert.equal(miaNew.status,200);
 assert.equal((await call(env,'/awards/custom/remove',{season:yearly,person:'Mia',id:miaNew.body.customCategories.at(-1).id})).body.customCategories.length,2);
 const [twistId,quoteId]=c2.body.customCategories.map(c=>c.id);
 // Vote using custom categories
 assert.equal((await call(env,'/awards/ballot',{season:yearly,person:'Rei',picks:{best:['Frieren'],[twistId]:['Frieren'],[quoteId]:['Das war wild']}})).status,200);
 assert.equal((await call(env,'/awards/ballot',{season:yearly,person:'Belly',picks:{best:['Frieren'],[twistId]:['Dandadan'],[quoteId]:['Das war wild']}})).status,200);
 // Reveal credits active Börse season (Winter 2041 on 15 Jan 2041); tie on twistId goes to Dandadan (Belly), rated higher
 const reveal=await call(env,'/awards/reveal',{season:yearly});
 assert.equal(reveal.status,200);
 assert.deepEqual(reveal.body.bonus,{Belly:60,Rei:40});
 const bellyWallet=JSON.parse(env.AWARDS.data.get('market:Winter 2041:Belly'));
 const reiWallet=JSON.parse(env.AWARDS.data.get('market:Winter 2041:Rei'));
 assert.equal(bellyWallet.cash,1060);
 assert.equal(reiWallet.cash,1040);
 // Custom categories cannot be changed after Auflösen
 assert.equal((await call(env,'/awards/custom',{season:yearly,person:'Mia',name:'Zu spät',kind:'free'})).status,409);
 assert.equal((await call(env,'/awards/custom/remove',{season:yearly,person:'Rei',id:twistId})).status,409);
 const after=(await call(env,'/awards?season='+encodeURIComponent(yearly))).body;
 assert.equal(after.customCategories.length,2);
 assert.equal(after.revealed,true);
}));


test('Auflösen pays the Award-Dividende to holders of main prize winners and decides the Prediction Jar', async () => {
 const url='https://site.test/';
 const file={seasons:{[season]:{days:[],shows:{
  Frieren:{id:1,ratings:1,group:90,members:1000},Dandadan:{id:2,ratings:2,group:50,members:5000},
  Low:{id:3,ratings:2,group:30,members:4000},Gem:{id:4,ratings:2,group:85,members:100}}}}};
 const real=globalThis.fetch;
 globalThis.fetch=async (u,init)=>String(u).startsWith(url+'boerse-prices.json')?new Response(JSON.stringify(file)):real(u,init);
 try{
  const env={SITE_ORIGIN:origin,AWARDS:kv(),SITE_URL:url,TEST_NOW:revealDay};
  env.AWARDS.data.set('market:'+season+':Rei',JSON.stringify({person:'Rei',cash:500,carriedFrom:0,holdings:{Frieren:10,Dandadan:3,Low:-4}}));
  env.AWARDS.data.set('market:'+season+':Mia',JSON.stringify({person:'Mia',cash:500,carriedFrom:0,holdings:{},
   closed:{buyback:[{title:'Frieren',qty:-2}],collectibles:[{title:'Dandadan',count:1}],moved:{}}}));
  env.AWARDS.data.set('club:jar:'+season,JSON.stringify({entries:{Rei:{favorite:1,surprise:2,disappointment:3,underdog:4},Belly:{favorite:2,surprise:2,disappointment:2,underdog:2}}}));
  await call(env,'/awards/ballot',{season,person:'Rei',picks:{best:['Frieren'],surprise:['Dandadan']}});
  await call(env,'/awards/ballot',{season,person:'Belly',picks:{best:['Frieren'],worst:['Frieren']}});
  const r=(await call(env,'/awards/reveal',{season})).body;
  // Rei: 10 Frieren × 2 + 3 Dandadan × 1 (the short in Low pays nothing, nor does being the worst anime); Mia: 2 bought back × 2 + 1 collectible × 1
  assert.deepEqual(r.dividends,{Rei:23,Mia:5});
  assert.deepEqual(r.jarHits,{Rei:4,Belly:1});
  const rei=JSON.parse(env.AWARDS.data.get('market:'+season+':Rei'));
  assert.equal(rei.cash,500,'the old season only says what was held');
  assert.equal(JSON.parse(env.AWARDS.data.get('market:'+nextSeason+':Rei')).cash,1000+40+23+60);
  const jar=JSON.parse(env.AWARDS.data.get('club:jar:'+season)).result;
  assert.deepEqual(jar,{favorite:1,surprise:2,disappointment:3,underdog:4,hits:{Rei:4,Belly:1},paid:15});
  // votes in Größte Enttäuschung and Bester Geheimtipp decide instead of the ratings
  const voted={SITE_ORIGIN:origin,AWARDS:kv(),SITE_URL:url};
  voted.AWARDS.data.set('club:jar:'+season,JSON.stringify({entries:{Rei:{favorite:1,surprise:2,disappointment:3,underdog:4}}}));
  await call(voted,'/awards/ballot',{season,person:'Rei',picks:{disappointment:['Dandadan'],underdog:['Gem']}});
  await call(voted,'/awards/reveal',{season});
  assert.deepEqual(JSON.parse(voted.AWARDS.data.get('club:jar:'+season)).result,{favorite:null,surprise:null,disappointment:2,underdog:4,hits:{Rei:1},paid:15});
  // a second Auflösen pays nothing again
  assert.deepEqual((await call(env,'/awards/reveal',{season})).body,{ok:true,season,revealed:true});
 }finally{globalThis.fetch=real;}
});

test("Auflösen: a vote for a show's title counts for its only song; the stored ballots stay as cast",async()=>{
 const env={SITE_ORIGIN:origin,AWARDS:kv()},alpha='Alpha – OP1 „A“',beta='Beta – OP1 „B“';
 await call(env,'/awards/ballot',{season,person:'Rei',picks:{opening:['Alpha','Beta']}});
 await call(env,'/awards/ballot',{season,person:'Belly',picks:{opening:[alpha,'Alpha','Gamma'],best:'Alpha'}});
 await call(env,'/awards/ballot',{season,person:'Mia',picks:{opening:[beta]}});
 const songs={opening:{Alpha:'OP1 „A“',Beta:'OP1 „B“',Gamma:'ED1 „falsch“',Unused:'OP1 „X“'},best:{Alpha:'OP1 „A“'}};
 const {body}=await call(env,'/awards/reveal',{season,songs});
 // Alpha's song 24, Beta's 22: Belly's second Alpha stays a title, one ballot can't give a song points twice
 assert.deepEqual(body.bonus,{Belly:40,Rei:20});
 const state=(await call(env,'/awards?season='+encodeURIComponent(season))).body;
 assert.deepEqual(Object.fromEntries(state.ballots.map(b=>[b.person,b.picks])),{
  Belly:{opening:[alpha,'Alpha','Gamma'],best:['Alpha']},Mia:{opening:[beta]},Rei:{opening:[alpha,beta]}});
 assert.deepEqual(JSON.parse(env.AWARDS.data.get('ballot:'+season+':Rei')).picks,{opening:['Alpha','Beta']});
 assert.deepEqual(JSON.parse(env.AWARDS.data.get('meta:'+season)).songs,{opening:{Alpha:alpha,Beta:beta}});
});
