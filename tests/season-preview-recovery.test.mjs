import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const preview=readFileSync(new URL('../season-preview.js',import.meta.url),'utf8');
const start=preview.indexOf('function retryState(');
const end=preview.indexOf('\nfunction state(',start);
assert.ok(start>=0&&end>start,'retryState is defined before the status helper');
const helper=preview.slice(start,end);
const run=new JSDOM('<div id="previewStatus" hidden></div>');
const status=run.window.document.getElementById('previewStatus');
// the shared retry from common.js (W13): retryState hands its box to it
const common=readFileSync(new URL('../common.js',import.meta.url),'utf8');
const retrySoon=common.slice(common.indexOf('function retrySoon('),common.indexOf('\n// Q41',common.indexOf('function retrySoon(')));
const retryState=new Function('pv','document',retrySoon+';'+helper+';return retryState;')(
 id=>run.window.document.getElementById(id),run.window.document
);

test('failed season loads offer a one-time retry in the status message',()=>{
 let attempts=0;
 retryState('Season konnte nicht geladen werden',()=>attempts++);
 assert.equal(status.hidden,false);
 assert.equal(status.firstChild.textContent,'Season konnte nicht geladen werden');
 const button=status.querySelector('button');
 assert.equal(button.textContent,'Nochmal versuchen');
 button.click();button.click();
 assert.equal(attempts,1);
});
test('season and season-list failures wire the retry to the right recovery',()=>{
 assert.match(preview,/retryState\(failText\(e,'Season konnte nicht geladen werden'\),\(\)=>selectSeason\(gid\)\)/);
 assert.match(preview,/retryState\(failText\(e,'Season-Listen sind gerade nicht verfügbar'\),\(\)=>location\.reload\(\)\)/);
});
