import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../common.js',import.meta.url),'utf8');
const start=source.indexOf('function planDropSource('),end=source.indexOf('const mediaTitles',start);
const find=new Function(source.slice(start,end)+'return planDropSource;')();
const original={romaji:'Original',english:'Original',votes:{Rei:'Alternative'},hidden:false};
const alternate={romaji:'Alternative',english:'English alternative',votes:{Rei:'Nein'},hidden:false};
const sheet={people:['Rei'],shows:[original,alternate],catalog:[]};
test('provenance tracks original selection without changing schedule data',()=>{
 assert.deepEqual(find(sheet,alternate,'Rei'),{title:'Alternative',sourceTitle:'Original',expected:'Alternative'});
 assert.equal(original.votes.Rei,'Alternative');
 assert.equal(find(sheet,original,'Rei'),null);
});
test('ambiguous or fuzzy matches are not writable',()=>{
 const duplicate={...alternate,votes:{Rei:'Ja'}};
 assert.equal(find({...sheet,shows:[original,duplicate]},duplicate,'Rei'),null);
 const fuzzy={...original,votes:{Rei:'Altern'}};
 assert.equal(find({...sheet,shows:[fuzzy,alternate]},alternate,'Rei'),null);
});
