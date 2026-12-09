import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
// Hub packing (packLayout in hub.js): widgets of any width (24 units across) and height fill rows without gaps.
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const dom=new JSDOM(read('hub.html'),{url:'https://ryotsushigawa.github.io/anime-schedule/hub.html',runScripts:'outside-only',pretendToBeVisual:true});
dom.window.fetch=async()=>({ok:false,status:404,json:async()=>null});
dom.window.eval(read('member-mappings.js')+'\n'+read('hub.js'));
// spans given in twelfths like the saved sizes, laid out in units of 24
const pack=items=>JSON.parse(JSON.stringify(dom.window.packLayout(items.map(it=>({...it,span:it.span*2})))));
const GAP=14;
// every point of the area is covered by exactly one widget (gaps between widgets are the fixed 14px)
function assertTiles({out,bottom}){
  for(const o of out){assert.ok(o.x>=0&&o.x+o.span<=24&&o.h>0,JSON.stringify(o));}
  for(const [i,a] of out.entries())for(const b of out.slice(i+1)){
    const cols=a.x<b.x+b.span&&b.x<a.x+a.span,rows=a.y<b.y+b.h&&b.y<a.y+a.h;
    assert.ok(!(cols&&rows),'overlap '+JSON.stringify([a,b]));
  }
  for(let c=0;c<24;c++){
    const inCol=out.filter(o=>o.x<=c&&c<o.x+o.span).sort((a,b)=>a.y-b.y);
    let y=0;for(const o of inCol){assert.equal(Math.round(o.y),Math.round(y),'column '+c+' gap above '+JSON.stringify(o));y=o.y+o.h+GAP;}
    assert.equal(Math.round(y-GAP),Math.round(bottom),'column '+c+' ends early');
  }
}

test('the screenshot layout: 8 + 4, then 4 + 6 (two columns left), then 6 + 6 + 4 — no gaps',()=>{
  const r=pack([{span:8,h:571},{span:4,h:613},{span:4,h:270},{span:6,h:464},{span:6,h:115},{span:6,h:274},{span:4,h:115}]);
  assertTiles(r);
  assert.equal(r.out[0].h,613,'the shorter widget of a row reaches the taller one');
  assert.equal(r.out[3].span,16,'the units left over go to the last widget of the row');
  assert.deepEqual([r.out[6].x,r.out[6].y,r.out[6].span],[0,r.out[4].y+115+GAP,12],'a short widget slots in under a shorter one of the row');
  assert.equal(r.out[6].head,4,'its column is headed by the widget above it');
});

test('half columns: 5½ + 6½, and 12 alone; widths in between work too',()=>{
  const r=pack([{span:5.5,h:200},{span:6.5,h:260},{span:12,h:300},{span:7,h:100},{span:5,h:400}]);
  assertTiles(r);
  assert.deepEqual(r.out.map(o=>[o.x,o.span]),[[0,11],[11,13],[0,24],[0,14],[14,10]]);
  assert.deepEqual(r.out.map(o=>o.row),[0,0,1,2,2]);
});

test('a height set on any widget of a row sets the row, also smaller than the tallest content',()=>{
  const r=pack([{span:6,h:500},{span:6,h:220,fixed:true}]);
  assert.deepEqual(r.out.map(o=>o.h),[220,220],'the taller content scrolls inside');
  const two=pack([{span:6,h:300,fixed:true},{span:6,h:180,fixed:true}]);
  assert.deepEqual(two.out.map(o=>o.h),[300,300],'the larger of two set heights');
  const auto=pack([{span:6,h:300},{span:6,h:180}]);
  assert.deepEqual(auto.out.map(o=>o.h),[300,300],'without a set height: the tallest content');
});

test('order is kept: a widget that does not fit under another starts the next row',()=>{
  const r=pack([{span:6,h:500},{span:6,h:100},{span:8,h:100},{span:4,h:100}]);
  assertTiles(r);
  assert.equal(r.out[2].y,500+GAP,'8 columns do not fit under the 6-column one');
});
