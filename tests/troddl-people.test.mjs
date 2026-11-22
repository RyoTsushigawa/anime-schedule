import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
// Troddl: everyone in the Guckplan can write (people without AniList with a PIN, as on the Awards and the Börse),
// not only the people in "Wer ist wer"; the page may load the Guckplan for that.
test('Troddl offers the Guckplan people too, and may load the Guckplan', () => {
  const js = read('troddl.mjs'), html = read('troddl.html');
  assert.match(js, /loadPlan\(tabFor\(tabs, Date\.now\(\)\) \|\| tabs\[0\]\)/);
  assert.match(js, /\[\.\.\.Object\.keys\(profiles\), \.\.\.inPlan\]/);
  const csp = html.match(/connect-src[^;]*/)[0];
  for (const host of ['https://docs.google.com', 'https://sheets.googleapis.com']) assert.ok(csp.includes(host), host);
});
test('the Adventskalender headline wraps instead of being cut off on phones', () => {
  assert.match(read('advent.css'), /\.advent-hero h1 \{[^}]*white-space:normal;overflow:visible;/);
});
