import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
// the old sheet's tally on the Season Preview: per person, "Dabei" = (Ja + Vielleicht + Allein) / all shows
const src=readFileSync(fileURLToPath(new URL('../season-preview.js',import.meta.url)),'utf8');
const block=src.slice(src.indexOf('const OVERVIEW_ROWS'),src.indexOf('// the group\'s votes from the sheet'));
const voteValue=src.slice(src.indexOf('function voteValue('),src.indexOf('function validChoices('));
const overview=new Function('people','list',"const clean=x=>String(x||'').trim();const safeText=clean;\n"+voteValue+block+'\nreturn overviewHtml(list);');
const show=votes=>({votes:Object.entries(votes).map(([name,value])=>({name,value}))});

test('counts per person, Dabei as in the old sheet, people without any vote left out',()=>{
 const list=[show({Ryo:'Ja',Rei:'Nein',Maria:'Default'}),show({Ryo:'Vielleicht',Rei:'Wenn Belly dabei ist'}),show({Ryo:'Nein',Rei:'Allein'})];
 const html=overview(['Ryo','Rei','Maria','Sophie'],list);
 const cells=label=>[...html.matchAll(new RegExp('<th scope="row">'+label+'</th>(.*?)</tr>','g'))][0][1].match(/<td[^>]*>([^<]*)</g).map(x=>x.replace(/<td[^>]*>/,'').slice(0,-1));
 assert.match(html,/<th scope="col">Ryo<\/th><th scope="col">Rei<\/th><\/tr>/,'Maria (only Default) and Sophie (no column value) stay out');
 assert.deepEqual(cells('Dabei'),['66,7 %','33,3 %']);
 assert.deepEqual(cells('Ja'),['1','0']);
 assert.deepEqual(cells('Belly'),['0','1']);
 assert.deepEqual(cells('Offen'),['0','0']);
});
test('nobody voted yet: no overview',()=>{
 assert.equal(overview(['Ryo'],[show({Ryo:'Default'})]),'');
});
