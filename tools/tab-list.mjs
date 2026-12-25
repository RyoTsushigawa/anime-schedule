// Writes ../tabs.json: the Guckplan's tab list (season names, tab numbers, start dates), read with
// the page's own code (guckplanTabs in common.js). A first visit starts from it, so the plan loads
// without waiting for Google's tab list. Nothing personal is in it: no people, no votes.
// Run by tools/publish.mjs; only reads the sheet. Returns false (and keeps the old file) on failure.
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path => fileURLToPath(new URL(path, import.meta.url));

export async function writeTabList() {
  try {
    const ctx = vm.createContext({ console, AbortSignal, URL,
      // the page's own files (backup/sheet) from this folder
      fetch: async (url, options) => /^https:/.test(url) ? fetch(url, options) : new Response(readFileSync(here('../' + url))), URLSearchParams, setTimeout, navigator: { onLine: true },
      location: { href: 'https://example.invalid/', search: '', hash: '' }, localStorage: { getItem: () => null, setItem() {} },
      document: { querySelector: () => null, documentElement: { dataset: {} } } });
    vm.runInContext(readFileSync(here('../common.js'), 'utf8') + '\n;globalThis.readTabs = guckplanTabs;', ctx);
    const tabs = JSON.parse(JSON.stringify(await ctx.readTabs()));
    if (!tabs.length) throw new Error('no Guckplan tabs found');
    const clean = tabs.map(({ name, gid, start, catalogGid }) => ({ name, gid, start, ...(catalogGid && { catalogGid }) }));
    writeFileSync(here('../tabs.json'), JSON.stringify(clean) + '\n');
    console.log(`tabs.json: ${clean.length} Guckplan tabs`);
    return true;
  } catch (e) {
    console.log(`tabs.json not refreshed (${e.message}); the last copy stays`);
    return false;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await writeTabList();
