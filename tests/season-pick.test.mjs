import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
// The season picked on one tool page comes back on the others for 12 hours (common.js pickSeason)
const common = readFileSync(new URL('../common.js', import.meta.url), 'utf8');
const code = common.slice(common.indexOf('const SEASON_PICK_MS'), common.indexOf('function tabFor('));
function page(search = '') {
  const { window } = new JSDOM('<select><option value="a">Sommer 2026</option><option value="b">Herbst 2026</option></select>', { url: 'https://x.test/awards.html' + search });
  const pick = new window.Function('localStorage', 'location', `${code}; return pickSeason;`)(window.localStorage, window.location);
  return { window, select: window.document.querySelector('select'), pick };
}
test('a chosen season comes back by name, is ignored after 12 hours and loses to a ?season= link', () => {
  let { window, select, pick } = page();
  select.value = 'b';
  pick(select);
  select.value = 'a';
  select.dispatchEvent(new window.Event('change'));
  const saved = window.localStorage.getItem('seasonPick');
  assert.equal(JSON.parse(saved).name, 'Sommer 2026');
  for (const [search, now, want] of [['', Date.now(), 'a'], ['', Date.now() + 13 * 3600 * 1000, 'b'], ['?season=Herbst%202026', Date.now(), 'b']]) {
    ({ window, select, pick } = page(search));
    window.localStorage.setItem('seasonPick', saved);
    select.value = 'b';
    pick(select, now);
    assert.equal(select.value, want, search || String(now));
  }
});
