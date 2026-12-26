// V60: candidates for dead rules in style.css and plan.css. Opens the Plan views (fixtures) and every tool page,
// and lists each selector that matches nothing on any of them. Only candidates: elements drawn later by a script
// (menus, dialogs filled on demand, error states) don't exist yet, so check a selector in the code before deleting.
//   cd tools/visual && node build.mjs && (node server.mjs &) && node css-unused.mjs > css-unused.txt
import { chromium } from '@playwright/test';
const pages = [
  'week.html',
  'settings.html',
  'catchup.html',
  'delay.html',
  'boerse.html',
  'season-club.html',
  'games.html',
  'profil.html',
  'awards.html',
  'tierlist.html',
  'troddl.html',
  'strichliste.html',
  'shop.html',
  'manga.html',
  'museum.html',
  'jeopardy.html',
  'scout.html',
  'tarot.html',
  'trivia.html',
  'synopsis.html',
  'score-duel.html',
  'cover-game.html',
  'season-preview.html',
  'planner.html',
  'wrapped.html',
  'advent.html',
  'wordle-solver.html'
];
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage();
await page.route('**/*', route =>
  new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()
);
const used = new Map();
for (const p of pages) {
  await page.goto('http://127.0.0.1:4187/' + p).catch(() => {});
  await page.waitForTimeout(600);
  const result = await page.evaluate(() => {
    const out = [];
    const walk = (rules, file) => {
      for (const r of rules) {
        if (r.cssRules && !r.selectorText) {
          walk(r.cssRules, file);
          continue;
        }
        if (!r.selectorText) continue;
        for (const sel of r.selectorText.split(/,(?![^(]*\))/)) {
          // states and pseudo-elements can't be found in a still page: match the element they belong to
          const base =
            sel
              .replace(
                /::?(hover|focus|focus-visible|focus-within|active|visited|before|after|placeholder|backdrop|marker|first-letter|selection|-webkit-[\w-]+|-moz-[\w-]+)(\([^)]*\))?/g,
                ''
              )
              .trim() || '*';
          let hit = false;
          try {
            hit = !!document.querySelector(base);
          } catch {
            hit = true;
          }
          out.push([file, sel.trim(), hit]);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      const file = (sheet.href || '').split('/').pop();
      if (file !== 'style.css' && file !== 'plan.css') continue;
      try {
        walk(sheet.cssRules, file);
      } catch {}
    }
    return out;
  });
  for (const [file, sel, hit] of result) {
    const key = file + '\t' + sel;
    used.set(key, used.get(key) || false || hit);
  }
}
await browser.close();
const unused = [...used]
  .filter(([, hit]) => !hit)
  .map(([k]) => k)
  .sort();
console.log(
  `${unused.length} of ${used.size} selectors in style.css and plan.css matched nothing on ${pages.length} pages:\n`
);
console.log(unused.join('\n'));
