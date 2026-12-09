import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
// Links back (data-return): leading to the page you came from, they step back (the page returns as you left it);
// otherwise, or with a modifier key, they work as normal links.
const script = readFileSync(new URL('../return-links.js', import.meta.url), 'utf8');
function page(url, referrer) {
  const dom = new JSDOM(`<a id="plan" data-return href="./?view=week">Zum Plan</a><a id="hub" data-return href="hub.html">Mein Hub</a><a id="club" href="season-club.html">Club</a>`,
    { url, referrer, runScripts: 'outside-only' });
  let back = 0;
  dom.window.history.pushState({}, '', url); // two entries, as after a real visit
  dom.window.history.back = () => { back++; };
  dom.window.eval(script);
  const click = (id, extra = {}) => { const e = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...extra }); dom.window.document.getElementById(id).dispatchEvent(e); return e.defaultPrevented; };
  return { click, backs: () => back, link:id=>dom.window.document.getElementById(id), window: dom.window };
}
const base = 'https://ryotsushigawa.github.io/anime-schedule/';
test('back to the page you came from: steps back', () => {
  const p = page(base + 'museum.html', base + 'hub.html');
  assert.equal(p.click('hub'), true);
  assert.equal(p.backs(), 1);
  const q = page(base + 'hub.html', base + '?view=catchup');
  assert.equal(q.click('plan'), true, 'the Plan (any view) counts as the same page');
  assert.equal(q.backs(), 1);
});
test('another page, no referrer, a modifier key or a plain link: a normal link', () => {
  const p = page(base + 'museum.html', base + '?view=week');
  assert.equal(p.click('hub'), false, 'came from the Plan, link to the Hub');
  const q = page(base + 'museum.html', undefined);
  assert.equal(q.click('plan'), false, 'opened directly');
  const r = page(base + 'museum.html', base + 'hub.html');
  assert.equal(r.click('hub', { ctrlKey: true }), false, 'new tab');
  assert.equal(r.click('club'), false, 'no data-return');
  assert.equal(p.backs() + q.backs() + r.backs(), 0);
});

test('explicit anchors, new tabs, downloads and other origins keep normal link behavior',()=>{
 const p=page(base+'museum.html',base+'hub.html');
 const a=p.link('hub');
 a.target='_blank';assert.equal(p.click('hub'),false);
 a.removeAttribute('target');a.setAttribute('download','');assert.equal(p.click('hub'),false);
 a.removeAttribute('download');a.href='hub.html#section';assert.equal(p.click('hub'),false);
 a.href='https://example.org/anime-schedule/hub.html';assert.equal(p.click('hub'),false);
 assert.equal(p.backs(),0);
});

test('after a jump inside the page (Troddl after publishing: #m=…), the link opens the page instead of only undoing the jump', () => {
  const p = page(base + 'troddl.html', base);
  p.window.history.pushState(null, '', base + 'troddl.html#m=123');
  assert.equal(p.click('plan'), false);
  assert.equal(p.backs(), 0);
});
