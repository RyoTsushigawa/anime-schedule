import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../app-accounts.js',import.meta.url),'utf8');
const list=source.match(/const EXPORTED_SETTINGS = \[[\s\S]*?\];/)[0];
const helper=source.slice(source.indexOf('function restoreSettings('),source.indexOf("$('settingsImport').onclick"));
const restore=new Function(list+helper+'return restoreSettings;')();
const backup=settings=>({app:'anime-schedule',version:1,settings});
function storage(initial={},failKey=''){
 const map=new Map(Object.entries(initial));
 return {map,getItem:k=>map.get(k)??null,setItem(k,v){if(k===failKey)throw Error('storage full');map.set(k,v);},removeItem:k=>map.delete(k)};
}
test('drop sync opt-out travels with settings; credentials and pending writes do not',()=>{
 const st=storage();
 assert.equal(restore(backup({planDropSync:'0',theme:'dark',anilistAccounts:'secret',previewGroupCode:'secret',tickQueueV1:'pending'}),st),2);
 assert.deepEqual(Object.fromEntries(st.map),{planDropSync:'0',theme:'dark'});
});
test('older settings backups preserve a current drop-sync opt-out',()=>{
 const st=storage({planDropSync:'0'});restore(backup({theme:'dark'}),st);assert.equal(st.getItem('planDropSync'),'0');
});
test('invalid setting and unsupported file version cannot activate synchronization',()=>{
 const st=storage({planDropSync:'0'});
 assert.throws(()=>restore(backup({planDropSync:'invalid'}),st));
 assert.throws(()=>restore({...backup({planDropSync:'1'}),version:2},st));
 assert.equal(st.getItem('planDropSync'),'0');
});
test('a failed settings restore rolls back earlier changes',()=>{
 const st=storage({theme:'light'},'density');
 assert.throws(()=>restore(backup({theme:'dark',planDropSync:'0',density:'compact'}),st),/storage full/);
 assert.deepEqual(Object.fromEntries(st.map),{theme:'light'});
});
