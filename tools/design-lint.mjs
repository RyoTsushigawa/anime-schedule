// K2: the visual-language rules of docs/PLAN_DESIGN_PRINCIPLES.md, checked in every stylesheet. What is there today
// is counted in tools/design-lint.json; CI fails when a file gets more of it, so the rules hold without anyone
// having to remember them. Counted per file:
//   fontSize  a font-size in px/rem/em instead of a step (--fs-xs … --fs-xl)
//   radius    a border-radius that is neither a variable, 50 % nor a tiny detail under 7 px
//   breakpoint an @media width outside 340, 360, 361, 420, 470, 560, 561, 899, 900
//   node tools/design-lint.mjs           compare (CI: check.yml)
//   node tools/design-lint.mjs --write   take today's counts as the new baseline (after fewer, or an agreed exception)
import { readFile, writeFile, readdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const WIDTHS = new Set([340, 360, 361, 420, 470, 560, 561, 899, 900]);
export function count(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const fontSize = [...css.matchAll(/font-size:\s*[\d.]+(?:px|rem|em)\b/g)].length;
  const radius = [...css.matchAll(/border-radius:\s*([^;}]+)/g)].filter(([, v]) =>
    v
      .trim()
      .replace(/\s*!important$/, '')
      .split(/\s+/)
      .some(part => !/^var\(|^50%$|^0$/.test(part) && !(/^\d+(\.\d+)?px$/.test(part) && parseFloat(part) < 7))
  ).length;
  const breakpoint = [...css.matchAll(/@media[^{]*/g)]
    .flatMap(([m]) => [...m.matchAll(/(?:min|max)-width:\s*(\d+)px/g)].map(([, w]) => Number(w)))
    .filter(w => !WIDTHS.has(w)).length;
  return { fontSize, radius, breakpoint };
}
const files = (await readdir(root)).filter(f => f.endsWith('.css')).sort();
const now = Object.fromEntries(
  await Promise.all(files.map(async f => [f, count(await readFile(new URL(f, root), 'utf8'))]))
);
const baseFile = new URL('tools/design-lint.json', root);
if (process.argv.includes('--write')) {
  await writeFile(baseFile, JSON.stringify(now, null, 1) + '\n');
  console.log('design-lint.json written');
} else {
  const base = JSON.parse(await readFile(baseFile, 'utf8'));
  const what = {
    fontSize: 'feste Schriftgröße statt --fs-*',
    radius: 'Radius außerhalb der Stufen',
    breakpoint: 'Umbruch außerhalb der Breiten'
  };
  let bad = 0;
  for (const f of files)
    for (const k of Object.keys(what)) {
      const was = base[f]?.[k] ?? 0;
      if (now[f][k] > was) {
        bad++;
        console.log(
          `::error file=${f}::${f}: ${now[f][k] - was}× neu ${what[k]} (docs/PLAN_DESIGN_PRINCIPLES.md, Visual language)`
        );
      }
    }
  console.log(bad ? `${bad} neue Abweichungen.` : `Design-Regeln: ${files.length} Stylesheets ohne neue Abweichung.`);
  process.exitCode = bad ? 1 : 0;
}
