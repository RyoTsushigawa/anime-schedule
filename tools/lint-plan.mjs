// V56: the Plan's classic scripts share one global scope (index.html loads them one after another), so a typo in a
// name only shows when that code runs. This joins them in page order and lets ESLint report names nobody defines.
//   node tools/lint-plan.mjs        (CI: check.yml; needs network once for npx eslint)
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
const files = [...html.matchAll(/<script(?![^>]*type="module")[^>]*src="([^"]+\.js)"/g)].map(m => m[1]);
const parts = await Promise.all(files.map(f => readFile(new URL(f, root), 'utf8')));
const dir = await mkdtemp(join(tmpdir(), 'plan-lint-'));
// each file in its own block would hide shared names: joined as the browser sees them, with a marker per file
await writeFile(join(dir, 'plan.js'), files.map((f, i) => `/* ==== ${f} ==== */\n${parts[i]}`).join('\n;\n'));
await writeFile(
  join(dir, 'eslint.config.mjs'),
  `export default [{ files: ['plan.js'], languageOptions: { ecmaVersion: 'latest', sourceType: 'script',
  globals: Object.fromEntries(${JSON.stringify(BROWSER_GLOBALS())}.map(g => [g, 'readonly'])) },
  rules: { 'no-undef': 'error' } }];\n`
);
try {
  execFileSync('npx', ['-y', 'eslint@10.17.0', '--no-config-lookup', '-c', 'eslint.config.mjs', 'plan.js'], {
    cwd: dir,
    stdio: 'pipe'
  });
  console.log(`no-undef: ${files.length} Plan scripts, nothing undefined`);
} catch (e) {
  const out = String(e.stdout || '') + String(e.stderr || '');
  // map the joined line numbers back to the file they came from
  const starts = [];
  let line = 1;
  for (const [i, f] of files.entries()) {
    starts.push([line + 1, f]);
    line += parts[i].split('\n').length + 2;
  }
  console.log(
    out.replace(/^\s+(\d+):(\d+)/gm, (m, l, c) => {
      const [start, f] = starts.filter(([s]) => s <= +l).at(-1);
      return `  ${f}:${l - start + 1}:${c}`;
    })
  );
  process.exit(1);
}
function BROWSER_GLOBALS() {
  return [
    'window',
    'document',
    'navigator',
    'location',
    'history',
    'localStorage',
    'sessionStorage',
    'console',
    'fetch',
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'queueMicrotask',
    'structuredClone',
    'URL',
    'URLSearchParams',
    'Blob',
    'File',
    'FileReader',
    'FormData',
    'Headers',
    'Request',
    'Response',
    'AbortController',
    'AbortSignal',
    'Event',
    'CustomEvent',
    'KeyboardEvent',
    'MouseEvent',
    'EventTarget',
    'BroadcastChannel',
    'MessageChannel',
    'Notification',
    'HTMLElement',
    'HTMLDialogElement',
    'ClipboardItem',
    'HTMLInputElement',
    'HTMLSelectElement',
    'Element',
    'Node',
    'NodeFilter',
    'DocumentFragment',
    'DOMParser',
    'XMLSerializer',
    'MutationObserver',
    'IntersectionObserver',
    'ResizeObserver',
    'Image',
    'Option',
    'CSS',
    'matchMedia',
    'getComputedStyle',
    'getSelection',
    'scrollTo',
    'scrollBy',
    'scrollX',
    'scrollY',
    'innerWidth',
    'innerHeight',
    'devicePixelRatio',
    'addEventListener',
    'removeEventListener',
    'dispatchEvent',
    'alert',
    'confirm',
    'prompt',
    'open',
    'close',
    'print',
    'atob',
    'btoa',
    'crypto',
    'performance',
    'indexedDB',
    'caches',
    'self',
    'globalThis',
    'TextEncoder',
    'TextDecoder',
    'Intl',
    'WeakRef',
    'visualViewport',
    'screen',
    'origin',
    'isSecureContext',
    'reportError',
    'CompressionStream',
    'DecompressionStream',
    'ReadableStream',
    'requestIdleCallback',
    'cancelIdleCallback',
    'module',
    'Worker',
    'ServiceWorker',
    'PushManager',
    'Audio',
    'Path2D',
    'OffscreenCanvas',
    'createImageBitmap',
    'DOMException',
    'Selection',
    'Range'
  ];
}
