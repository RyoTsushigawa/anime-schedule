import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const preview=readFileSync(new URL('../season-preview.js',import.meta.url),'utf8');
const planner=readFileSync(new URL('../planner.js',import.meta.url),'utf8');
const choice=preview.slice(preview.indexOf("let remembered='';"),preview.indexOf('sel.value=chosen.gid;'));
const choose=new Function('tabs','future','location','sessionStorage',choice+'return chosen.gid;');
const tabs=[{gid:'12'},{gid:'34'},{gid:'56'}],future=[tabs[0]];
const storage=value=>({getItem:()=>value});
test('preview uses explicit season, then session preference, then original fallback',()=>{
 assert.equal(choose(tabs,future,{search:'?seasonTab=34'},storage('56')),'34');
 assert.equal(choose(tabs,future,{search:''},storage('56')),'56');
 assert.equal(choose(tabs,future,{search:'?seasonTab=999'},storage('999')),'12');
 assert.equal(choose(tabs,future,{search:''},{getItem(){throw Error('blocked');}}),'12');
});
const init=planner.slice(planner.indexOf('let planTabGid = '),planner.indexOf('\n',planner.indexOf("if(!planTabGid)try")));
const plannerChoice=new Function('location','sessionStorage',init+'return planTabGid;');
test('planner deep links override remembered selection; storage failure is harmless',()=>{
 assert.equal(plannerChoice({search:'?seasonTab=34'},storage('56')),'34');
 assert.equal(plannerChoice({search:''},storage('56')),'56');
 assert.equal(plannerChoice({search:''},{getItem(){throw Error('blocked');}}),null);
 assert.match(planner,/if\(!sharedPlan\)try\{sessionStorage\.setItem\('planner\.seasonTab'/);
 assert.match(preview,/sessionStorage\.setItem\('preview\.seasonTab'/);
});
