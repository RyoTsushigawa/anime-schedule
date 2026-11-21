import test from 'node:test';
import assert from 'node:assert/strict';
import {openPage} from './harness.mjs';

test('a late schedule response cannot redraw the same week after a newer load',async()=>{
 const page=await openPage();
 try {
  page.run(`globalThis.weekRequests=[];globalThis.draws=[];
   fetchWeek=()=>new Promise(resolve=>weekRequests.push(resolve));
   const originalRender=render;
   render=(items,start,plans,everyone,keepDays,...rest)=>{
     if(!everyone&&!keepDays)draws.push(items[0]?.marker);
     return originalRender(items.filter(item=>!item.marker),start,plans,everyone,keepDays,...rest);
   };`);
  const older=page.run('loadContent(true)');
  const newer=page.run('loadContent(true)');
  page.run("weekRequests[2]([]);weekRequests[3]([{marker:'newer'}]);");
  await newer;
  page.run("weekRequests[0]([]);weekRequests[1]([{marker:'older'}]);");
  await older;
  assert.deepEqual(JSON.parse(page.run('JSON.stringify(draws)')),['newer']);
 } finally {page.close();}
});
