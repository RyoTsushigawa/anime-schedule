import test from 'node:test';
import assert from 'node:assert/strict';
import { firstPremieres } from '../tools/livechart-pages.mjs';

test('a show listed again next season keeps its first real premiere',()=>{
 const fall={livechartId:'13412',premiere:1793966400,precision:3,rough:''};
 const winter={livechartId:'13412',premiere:1798804800,precision:4,rough:''};
 const fresh={livechartId:'1',premiere:1798900000,precision:4,rough:''};
 const vague={livechartId:'2',premiere:1790000000,precision:1,rough:'Fall 2026'};
 const later={livechartId:'2',premiere:1798900000,precision:3,rough:''};
 firstPremieres({'fall-2026':[fall,vague],'winter-2027':[winter,fresh,later]});
 assert.equal(winter.premiere,1793966400);
 assert.equal(winter.precision,3);
 assert.equal(fresh.premiere,1798900000);
 assert.equal(vague.premiere,1790000000,'a rough date does not count as the first premiere');
 assert.equal(later.premiere,1798900000);
});
