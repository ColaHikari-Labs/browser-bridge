// Build the extension into dist/ for loading as an unpacked extension.
//   npm run build   one-shot build
//   npm run watch   rebuild on change

import { build, context } from 'esbuild';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

// package.json is the only place the version is written down.
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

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

// Static files (not bundled). The manifest is stamped with the package.json version.
const { manifest_version, name, ...manifestRest } = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
writeFileSync(
  'dist/manifest.json',
  `${JSON.stringify({ manifest_version, name, version, ...manifestRest }, null, 2)}\n`,
);
cpSync('extension/offscreen.html', 'dist/offscreen.html');
console.log('[build] dist/ ready - load THIS directory in the browser (edge://extensions -> developer mode -> load unpacked)');
