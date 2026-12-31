import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../wrapped.js',import.meta.url),'utf8');
const mappings=readFileSync(new URL('../member-mappings.js',import.meta.url),'utf8');
const start=source.indexOf('const wrappedParticipants=');
const end=source.indexOf('async function wrappedRender(',start);
assert.ok(start>=0&&end>start,'Wrapped Börse/Awards helpers exist');
const load=(stocks,awards)=>new Function('stocks','awards',`
 ${mappings}
 const wrappedSafe=String, savedGroupCode=()=>'',memberHeaders=()=>({}), config=async()=>({previewVotesUrl:'https://votes.test'});
 const wrappedRank=items=>items.map(([a,b])=>(a.person||a)+': '+b).join(' | '), wrappedMetrics=items=>items.map(([a,b])=>a+' '+b).join(' | ');
 const fetch=async url=>({ok:true,json:async()=>url.includes('/stocks')?stocks:awards});
 ${source.slice(start,end)}
 return {cards:wrappedGroupCards, winners:wrappedAwardWinners};
`)(stocks,awards);
const stocks={over:false,ranking:[{person:'Rei',value:1180},{person:'Marvin',value:1043.2},{person:'Ryo',value:990},{person:'Belly',value:912}]};
const ballots=[{person:'Marvin',picks:{best:['Frieren','Dandadan'],villain:['Zeta']}},{person:'Ryo',picks:{best:['Dandadan','Frieren']}},{person:'Rei',picks:{best:['Frieren'],villain:['Omega']}}];
test('Awards winners: points 12/10/8, ties by more 12s',()=>{
 const won=load(stocks,{}).winners(ballots);
 assert.deepEqual(won.get('best'),{title:'Frieren',titles:['Frieren'],points:34});
 assert.equal(won.get('villain').title,'Omega');
 // decided at Auflösen: a shared win counts for both
 assert.equal(load(stocks,{}).winners(ballots,{villain:{winners:['Omega','Zeta']}}).get('villain').title,'Omega / Zeta');
});
test('a shared win counts for everyone whose 12 points it got, in a year too',async()=>{
 const awards={revealed:true,ballots,ties:{villain:{winners:['Omega','Zeta']}}};
 for(const seasons of [['Herbst 2026'],['Sommer 2026','Herbst 2026']]){
  const cards=await load(stocks,awards).cards('x','MaRyo',true,seasons);
  assert.equal(cards.at(-1).title,2*seasons.length+' Mal lag die 12 richtig.');
 }
});
test('group: the Börse ranking and the Anime der Season',async()=>{
 const cards=await load(stocks,{revealed:true,ballots}).cards('Herbst 2026','',false);
 assert.equal(cards.length,2);
 assert.equal(cards[0].title,'Rei hat am besten gehandelt.');
 assert.match(cards[0].html,/Rei: \+180 Taler/,'trading profit (older data without profit: value − 1000)');
 assert.equal(cards[1].title,'Frieren');
 assert.match(cards[1].html,/34 Punkten/);
});
test('a person: their place and value; their 12-point picks that won',async()=>{
 const cards=await load(stocks,{revealed:true,ballots}).cards('Herbst 2026','Rei',false);
 assert.equal(cards[0].title,'Platz 1 an der Börse.');
 assert.match(cards[0].html,/\+180 Taler.*Handelsgewinn, \+18 %/s);
 assert.equal(cards[1].title,'2 Mal lag die 12 richtig.');
 // MaRyo: both depots, both ballots
 const maryo=await load(stocks,{revealed:true,ballots}).cards('Herbst 2026','MaRyo',true);
 assert.equal(maryo[0].title,'Zwei Depots, ein Plan.');
 assert.match(maryo[0].html,/Marvin · Platz 2.*Ryo · Platz 3/s);
 assert.match(maryo[1].html,/von 3 euren 12-Punkte-Tipps/);
 assert.equal(maryo[1].title,'Eine 12 lag richtig.');
});
test('nothing before Auflösen, no ranking, or without the helper',async()=>{
 assert.deepEqual(await load({ranking:[]},{revealed:false,voters:['Rei']}).cards('Herbst 2026','',false),[]);
 assert.deepEqual(await load(null,null).cards('Herbst 2026','Rei',false),[]);
});
