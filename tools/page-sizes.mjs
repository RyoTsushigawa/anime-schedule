// V61: how much each page loads from this site (its HTML, styles, scripts and the JSON files its scripts name),
// against the numbers in tools/page-sizes.json. CI warns when a page grew by more than 50 KB; it doesn't fail.
//   node tools/page-sizes.mjs           compare (CI: check.yml)
//   node tools/page-sizes.mjs --write   take the current sizes as the new baseline (after a growth that is fine)
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';

const root = new URL('../', import.meta.url),
  LIMIT = 50 * 1024;
const size = async file => (await stat(new URL(file, root)).catch(() => null))?.size || 0;
const text = file => readFile(new URL(file, root), 'utf8').catch(() => '');
async function pageSize(page) {
  const html = await text(page),
    files = new Set([page]);
  for (const [, f] of html.matchAll(/(?:src|href)="([\w./-]+\.(?:js|mjs|css))"/g)) files.add(f);
  // modules a script imports, and JSON files it fetches by name, one level deep
  for (const f of [...files].filter(f => /\.m?js$/.test(f))) {
    const code = await text(f);
    for (const [, dep] of code.matchAll(/from\s+'\.\/([\w.-]+\.m?js)'/g)) files.add(dep);
    for (const [, data] of code.matchAll(/['"]([\w-]+\.json)['"]/g)) files.add(data);
  }
  let total = 0;
  for (const f of files) total += await size(f);
  return total;
}
const pages = (await readdir(root)).filter(f => f.endsWith('.html')).sort();
const now = Object.fromEntries(await Promise.all(pages.map(async p => [p, await pageSize(p)])));
const baseFile = new URL('tools/page-sizes.json', root);
if (process.argv.includes('--write')) {
  await writeFile(baseFile, JSON.stringify(now, null, 1) + '\n');
  console.log('page-sizes.json written');
} else {
  const base = JSON.parse((await text('tools/page-sizes.json')) || '{}');
  const kb = n => Math.round(n / 1024) + ' KB';
  for (const p of pages) {
    const grew = now[p] - (base[p] ?? now[p]);
    const line = `${p}: ${kb(now[p])}${grew ? ` (${grew > 0 ? '+' : ''}${kb(grew)})` : ''}`;
    console.log(
      grew > LIMIT ? `::warning title=Page grew::${line}, more than 50 KB above tools/page-sizes.json` : line
    );
  }
}
