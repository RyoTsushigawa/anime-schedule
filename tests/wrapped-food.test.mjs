import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../wrapped.js',import.meta.url),'utf8');
const start=source.indexOf('function wrappedFoodTaste(');
const end=source.indexOf('function wrappedShow(',start);
assert.ok(start>=0&&end>start,'Wrapped food helpers exist');
const loadIn=new Function('season','person','people',`
 const wrappedSafe = String;
 ${source.slice(start,end)}
 return {taste:wrappedFoodTaste(person,people,season),cards:wrappedFoodCards(season,person,person,people)};
`);
const load=(person,people)=>loadIn('Herbst 2026',person,people);
test('personal and group cards use distinct full recipes',()=>{
 const people=Array.from({length:12},(_,i)=>'Person '+i);
 const variants=['',...people].map(person=>load(person,people));
 for(const field of ['title','bread','protein','sauce']){
  assert.equal(new Set(variants.map(({taste})=>taste[field])).size,variants.length,field);
 }
 // the wrap is a dish of its own: nobody's wrap is anybody's sub
 for(const field of ['title','protein','vegetables','sauce'])
  assert.equal(new Set(variants.flatMap(({taste})=>[taste[field],taste.wrap[field]])).size,variants.length*2,field);
 for(const [i,{taste,cards}] of variants.entries()){
  assert.deepEqual(taste,load(['',...people][i],[...people].reverse()).taste);
  assert.match(cards[0].title,/ Sub$/);
  assert.match(cards[1].title,/-Wrap$/);
  for(const [card,dish] of [[cards[0],taste],[cards[1],taste.wrap]]){
   assert.ok(card.html.includes(dish.protein));
   assert.ok(card.html.includes(dish.sauce));
  }
 }
});
test('another dish every season and for the year, for the group and for a person',()=>{
 const people=['Belly','Rei','Terra'],seasons=['Winter 2026','Frühling 2026','Sommer 2026','Herbst 2026','Jahr 2026','Winter 2027','Frühling 2027','Jahr 2027'];
 for(const person of ['','Rei']){
  const tastes=seasons.map(season=>loadIn(season,person,people).taste);
  assert.equal(new Set(tastes.map(t=>t.title)).size,seasons.length);
  assert.equal(new Set(tastes.map(t=>t.wrap.title)).size,seasons.length);
 }
});
test('no fish or seafood in any recipe',()=>{
 assert.doesNotMatch(source.slice(start,end),/thunfisch|lachs|garnele|hering|makrele|krabbe|forelle/i);
});
test('both list paths add the recipe cards',()=>{
 assert.equal(source.split('cards.push(...wrappedFoodCards(season,name,person,wrappedPlan.people))').length,3);
});
