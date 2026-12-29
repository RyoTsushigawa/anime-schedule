import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('../season-preview.js',import.meta.url),'utf8');
const start=source.indexOf('function sequelSuggestion(');
const end=source.indexOf('async function sequelGraph(',start);
assert.ok(start>=0&&end>start,'sequel recommendation helper exists');
const run=new Function('prequels','statuses',source.slice(start,end)+'\nreturn sequelSuggestion(prequels,statuses);');
const suggest=(p,s)=>{const h=run(p,s);return h?h.vote+' · '+h.why:'';};

test('completed direct prequel recommends Ja',()=>{
 assert.equal(suggest([101],new Map([[101,'COMPLETED']])),'Ja · abgeschlossen');
});
test('dropped direct prequel recommends Nein',()=>{
 assert.equal(suggest([101],new Map([[101,'DROPPED']])),'Nein · abgebrochen');
});
test('a sequel whose prequel was never started (not on the list, or only planned) recommends Nein',()=>{
 assert.equal(suggest([102],new Map([[101,'COMPLETED']])),'Nein · nie angefangen');
 assert.equal(suggest([102],new Map([[102,'PLANNING']])),'Nein · nie angefangen');
});
test('no prequel, or still watching / paused: no recommendation',()=>{
 assert.equal(suggest([],new Map([[101,'COMPLETED']])),'');
 assert.equal(suggest(undefined,new Map()),'');
 assert.equal(suggest([101],new Map([[101,'CURRENT']])),'');
 assert.equal(suggest([101],new Map([[101,'PAUSED']])),'');
});
test('conflicting completed and dropped prequels have no automatic answer',()=>{
 assert.equal(suggest([101,102],new Map([[101,'COMPLETED'],[102,'DROPPED']])),'');
 assert.equal(suggest([101],new Map([[101,'CONFLICT']])),'');
});
test('manual votes remain authoritative and recommendations are opt-in',()=>{
 assert.match(source,/voteValue\(s,voter\)==='Default'[^\n]*sequelSuggestions\.get/);
 assert.match(source,/voteValue\(show,currentVoter\(\)\)==='Default'/);
 assert.match(source,/saveVote\(show,auto\.dataset\.autoVote\)/);
 assert.match(source,/e\.relationType==='PREQUEL'/);
 assert.doesNotMatch(source,/saveVote\(show,choice\);\s*\/\/\s*automatic/i);
});

// E3: "Vorher:" line with the whole prequel chain and seen marks
const chainStart=source.indexOf('function prequelChain(');
const chainEnd=source.indexOf('const isSequel=',chainStart);
const chainEnv=new Function('prequelInfo','prequelsOf','prequelChains','seenStatuses',
 'const safeText=s=>String(s);'+source.slice(chainStart,chainEnd)+'\nreturn {prequelChain,prequelLine};');
test('the prequel chain lists every earlier season once, oldest first, without specials',()=>{
 const info=new Map([[1,{title:'Show',format:'TV',year:2020}],[2,{title:'Show Film',format:'MOVIE',year:2022}],
  [3,{title:'Show 2',format:'TV',year:2023}],[4,{title:'Recap',format:'SPECIAL',year:2023}]]);
 const of=new Map([[3,[2,4]],[2,[1]],[4,[1]],[1,[]]]);
 const chains=new Map(),seen=new Map([[1,'COMPLETED'],[3,'CURRENT']]);
 const {prequelChain,prequelLine}=chainEnv(info,of,chains,seen);
 assert.deepEqual(prequelChain([3]),[1,2,3]);
 chains.set('s',[1,2,3]);
 const line=prequelLine({key:'s'});
 assert.match(line,/^<p class="preview-before">Vorher: /);
 assert.match(line,/class="seen"[^>]*>Show ✓<\/a> · <a[^>]*>Show Film \(Film\)<\/a> · <a[^>]*>Show 2<\/a>/);
 assert.equal(prequelLine({key:'none'}),'');
 // U8: the person's own score behind the season they finished, none for one without a score
 seen.scores=new Map([[1,[85]],[3,[70]]]);
 assert.match(prequelLine({key:'s'}),/deine Note: 8,5 von 10">Show ✓ <b>8,5<\/b><\/a>/);
 assert.doesNotMatch(prequelLine({key:'s'}),/>7</);
});
