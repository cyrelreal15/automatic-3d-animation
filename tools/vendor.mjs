#!/usr/bin/env node
// Builds vendor/three.module.min.js from the installed three package. Three.js stopped shipping a minified file, and a phone should not download the full one.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { ROOT } from './env.mjs';
export const TARGET = path.join(ROOT, 'vendor/three.module.min.js');
export async function bundleThree() {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/three/package.json'), 'utf8')).version;
  const r = await build({ entryPoints: [path.join(ROOT, 'node_modules/three/build/three.module.js')], bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'none', banner: { js: `/* three.js ${v}, MIT, see three.LICENSE.txt */` }, write: false });
  return Buffer.from(r.outputFiles[0].contents);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'tools/vendor.mjs')) { const b = await bundleThree(); fs.writeFileSync(TARGET, b); console.log(`${path.relative(ROOT, TARGET)}: ${Math.round(b.length / 1024)} KB`); }
