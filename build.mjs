// Build the extension into dist/ for loading as an unpacked extension.
//   npm run build   one-shot build
//   npm run watch   rebuild on change

import { build, context } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';

const COMMON = { bundle: true, target: ['chrome120'], outdir: 'dist', logLevel: 'info' };
const OFFSCREEN = { ...COMMON, entryPoints: { offscreen: 'extension/offscreen.ts' }, format: 'esm' };
// Service workers must be classic scripts (no ESM output).
const BACKGROUND = { ...COMMON, entryPoints: { background: 'extension/background.ts' }, format: 'iife' };

const watch = process.argv.includes('--watch');

if (watch) {
  const a = await context(OFFSCREEN);
  await a.watch();
  const b = await context(BACKGROUND);
  await b.watch();
  console.log('[build] watching for changes...');
} else {
  rmSync('dist', { recursive: true, force: true });
  await build(OFFSCREEN);
  await build(BACKGROUND);
}

// Static files (not bundled)
cpSync('extension/manifest.json', 'dist/manifest.json');
cpSync('extension/offscreen.html', 'dist/offscreen.html');
console.log('[build] dist/ ready - load THIS directory in the browser (edge://extensions -> developer mode -> load unpacked)');
