import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
// the bell (announcements.js) uses isMember and memberHeaders from common.js
test('every page with the bell also loads common.js',()=>{
 const dir=new URL('../',import.meta.url);
 for(const file of readdirSync(dir).filter(f=>f.endsWith('.html'))){
  const html=readFileSync(new URL(file,dir),'utf8'),bell=html.search(/src="[./]*announcements\.js"/);
  if(bell<0)continue;
  assert.match(html,/src="[./]*common\.js"/,file+' loads the bell without common.js');
 }
});
