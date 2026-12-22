import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const root = new URL('../', import.meta.url),
  code = readFileSync(new URL('snow.js', root), 'utf8');
function effectAt(iso, box = '<label id="snowToggleBox" hidden><input type="checkbox" id="snowToggle"></label>') {
  const dom = new JSDOM(`<body>${box}</body>`, { url: 'https://example.test/', runScripts: 'outside-only' }),
    w = dom.window,
    RealDate = w.Date;
  w.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [iso]));
    }
  };
  w.setInterval = () => 0;
  w.eval(code);
  const layer = w.document.querySelector('.site-snow'),
    toggle = w.document.getElementById('snowToggleBox');
  if (toggle) assert.equal(toggle.hidden, !layer);
  const kind = layer?.dataset.fx || '';
  if (layer) {
    assert.ok(layer.children.length > 0);
    w.SiteSnow.set(false);
    assert.equal(layer.hidden, true);
  }
  dom.window.close();
  return kind;
}
test('each seasonal effect shows on its Berlin dates only, one at a time', () => {
  for (const [iso, kind] of [
    ['2026-11-30T22:59:00Z', ''],
    ['2026-11-30T23:00:00Z', 'snow'],
    ['2026-12-30T22:59:00Z', 'snow'],
    ['2026-12-30T23:00:00Z', 'firework'],
    ['2027-01-04T22:59:00Z', 'firework'],
    ['2027-01-04T23:00:00Z', ''],
    ['2027-03-31T21:59:00Z', ''],
    ['2027-04-14T12:00:00Z', 'petal'],
    ['2027-04-15T12:00:00Z', ''],
    ['2027-07-01T17:59:00Z', ''],
    ['2027-07-01T18:00:00Z', 'firefly'],
    ['2027-07-15T19:00:00Z', ''],
    ['2027-10-18T12:00:00Z', 'leaf'],
    ['2027-10-31T23:00:00Z', '']
  ])
    assert.equal(effectAt(iso), kind, iso);
});
test('pages without the switch (Adventskalender) only get the December snow', () => {
  assert.equal(effectAt('2026-12-31T12:00:00Z', ''), 'snow');
  assert.equal(effectAt('2027-04-05T12:00:00Z', ''), '');
});
test('the shapes exist and are saved for offline use', () => {
  const css = readFileSync(new URL('plan.css', root), 'utf8'),
    sw = readFileSync(new URL('sw.js', root), 'utf8'),
    files = [...css.matchAll(/url\((fx-[\w-]+\.svg)\)/g)].map(m => m[1]);
  assert.equal(files.length, 5);
  for (const f of files) assert.ok(existsSync(new URL(f, root)) && sw.includes(`'${f}'`), f);
});
