// C20: names nobody defines (a typo) fail in CI instead of when the command runs. Node globals only.
const node = [
	'process',
	'console',
	'fetch',
	'URL',
	'URLSearchParams',
	'AbortSignal',
	'AbortController',
	'Buffer',
	'structuredClone',
	'setTimeout',
	'clearTimeout',
	'setInterval',
	'clearInterval',
	'setImmediate',
	'queueMicrotask',
	'globalThis',
	'TextEncoder',
	'TextDecoder',
	'Response',
	'Request',
	'Headers',
	'FormData',
	'Blob',
	'crypto',
	'performance',
	'Intl'
];
export default [
	{ ignores: ['node_modules/**', 'previous-version/**'] },
	{
		files: ['**/*.js', '**/*.mjs'],
		languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: Object.fromEntries(node.map(g => [g, 'readonly'])) },
		rules: { 'no-undef': 'error' }
	}
];
