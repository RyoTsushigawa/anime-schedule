import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
// the old sheet's tally on the Season Preview: per person "Dabei" = (Ja + Vielleicht + Allein) / all shows, a bar of
// the answers, the counts on hover
const src=readFileSync(fileURLToPath(new URL('../season-preview.js',import.meta.url)),'utf8');
const block=src.slice(src.indexOf('const OVERVIEW_ROWS'),src.indexOf('// the group\'s votes from the sheet'));
const voteValue=src.slice(src.indexOf('function voteValue('),src.indexOf('function validChoices('));
const overview=new Function('people','list','shown',"const clean=x=>String(x||'').trim();const safeText=clean;\n"+voteValue+block+'\nreturn overviewHtml(list,shown);');
const show=votes=>({votes:Object.entries(votes).map(([name,value])=>({name,value}))});
const rows=html=>[...html.matchAll(/<span class="ov-name">([^<]*)<\/span><b>([^<]*)<\/b><span class="ov-meter" role="img" title="([^"]*)"[^>]*>(.*?)<\/span>/g)]
 .map(([,name,dabei,title,bar])=>({name,dabei,title,bar:[...bar.matchAll(/class="(ov-\w+)" data-css="width:([\d.]+)%"/g)].map(m=>m[1]+' '+Math.round(m[2]))}));
const list=[show({Ryo:'Ja',Rei:'Nein',Maria:'Default'}),show({Ryo:'Vielleicht',Rei:'Wenn Belly dabei ist'}),show({Ryo:'Nein',Rei:'Allein'})];

test('Dabei as in the old sheet, a bar in answer order, the counts on hover; without the Sheet\'s answer only who voted',()=>{
 assert.deepEqual(rows(overview(['Ryo','Rei','Maria','Sophie'],list)),[
  {name:'Ryo',dabei:'66,7 %',title:'1 Ja · 1 Vielleicht · 1 Nein',bar:['ov-yes 33','ov-maybe 33','ov-no 33']},
  {name:'Rei',dabei:'33,3 %',title:'1 Allein · 1 Nein · 1 Belly',bar:['ov-alone 33','ov-no 33','ov-other 33']},
 ]);
});
test('with the Sheet\'s visible columns: everyone in them, also without a vote',()=>{
 const r=rows(overview(['Ryo','Rei','Maria','Sophie'],list,['Ryo','Maria']));
 assert.deepEqual(r.map(x=>x.name),['Ryo','Maria']);
 assert.deepEqual(r[1],{name:'Maria',dabei:'0 %',title:'3 offen',bar:[]});
});
test('nobody voted yet: no overview',()=>{
 assert.equal(overview(['Ryo'],[show({Ryo:'Default'})]),'');
});

const services=new Function('list',"const clean=x=>String(x||'').trim();\n"+src.slice(src.indexOf('const SERVICES'),src.indexOf('// the group\'s votes from the sheet'))+'\nreturn servicesHtml(list);');
test('services: one bar split by service, the most first, in the plan\'s colours; without "Wo" the empty rest',()=>{
 const html=services(['C','C','N','','P','C','x'].map(wo=>({wo})));
 assert.match(html,/<span class="ov-name">Dienste<\/span><b><\/b><span class="ov-meter" role="img" title="Crunchyroll 3 · Netflix 1 · Pirate 1"/);
 assert.deepEqual([...html.matchAll(/<i data-css="width:([\d.]+)%;background:([^"]+)" title="([^"]+)"/g)].map(m=>[Math.round(m[1]),m[2],m[3]]),
  [[43,'#ff5e00','Crunchyroll: 3 Serien'],[14,'#e50914','Netflix: 1 Serie'],[14,'var(--muted)','Pirate: 1 Serie']]);
 assert.equal(services([{wo:''}]),'');
});
