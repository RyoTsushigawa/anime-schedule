// C18: candidates for dead code. Lists each top-level function or arrow constant in the site's scripts whose name
// appears nowhere else (no other script, page or test names it). Only candidates: a name built at runtime
// (window[name], onclick="…" in a string) is not found, so check before deleting.
//   node tools/js-unused.mjs
import { readFileSync, readdirSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const names = dir => readdirSync(new URL(dir, root)).map(f => dir + f);
const scripts = names('').filter(f => /\.m?js$/.test(f) && f !== 'xlsx.js');
const others = [...names('').filter(f => f.endsWith('.html')), ...names('tests/').filter(f => /\.m?js$|\.cjs$/.test(f)), ...names('tools/').filter(f => f.endsWith('.mjs'))];
const text = Object.fromEntries([...scripts, ...others].map(f => [f, readFileSync(new URL(f, root), 'utf8')]));
const all = Object.values(text).join('\n');
const out = [];
for (const f of scripts)
  for (const [, name] of text[f].matchAll(/^(?:export )?(?:async )?(?:function\*? (\w+)|const (\w+) = (?:async )?(?:\([^)]*\)|\w+) =>)/gm).map(m => [m, m[1] || m[2]]))
    if ((all.match(new RegExp(`\\b${name}\\b`, 'g')) || []).length === 1) out.push(`${f}: ${name}`);
console.log(out.length ? out.join('\n') : 'Keine Kandidaten.');
console.log(`\n${out.length} Kandidaten in ${scripts.length} Skripten.`);
