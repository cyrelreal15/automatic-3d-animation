#!/usr/bin/env node
// What is installed, what is newest, and what is waiting. Asks the official registries. Changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, python, run } from './env.mjs';
// Parts held back on purpose, with the reason, so nobody "fixes" them by accident.
export const HELD = {
  FFmpeg: 'The Ubuntu build is used on every machine because it gets security fixes by itself. The studio also passes its tests on 9.1.',
  'Node.js': 'Any supported long-term version works: 22, 24 and 26 pass the tests. The cloud uses 24.' };
const num = (v) => (String(v).match(/\d+(\.\d+)*/)?.[0] || '0').split('.').map(Number);
export const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const npm = async (p) => (await get(`https://registry.npmjs.org/${p}/latest`)).version, pypi = async (p) => (await get(`https://pypi.org/pypi/${p}/json`)).info.version;
const tags = async (repo, re) => { const r = await run('git', ['ls-remote', '--tags', `https://github.com/${repo}`], { timeout: 30000, env: { GIT_TERMINAL_PROMPT: '0' } }), all = [...r.out.matchAll(re)].map((m) => m[1]); if (!all.length) throw new Error('no answer'); return all.reduce((a, b) => (newer(b, a) ? b : a)); };
const first = async (cmd, args) => { const r = await run(cmd, args, { timeout: 20000 }); return r.code ? null : r.out.match(/\d+(\.\d+)+/)?.[0]; };

export async function inventory() {
  const pkg = (n) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', n, 'package.json'), 'utf8')).version; } catch { return null; } };
  const names = ['bpy', 'numpy', 'kokoro-onnx', 'onnxruntime', 'soundfile'], py = await run(python(), ['-c', `import json,sys,importlib.metadata as m\ndef v(n):\n try: return m.version(n)\n except Exception: return None\nprint(json.dumps({n: v(n) for n in ${JSON.stringify(names)}} | {"python": sys.version.split()[0]}))`]), have = py.code ? {} : JSON.parse(py.out);
  const yml = fs.readdirSync(path.join(ROOT, '.github/workflows')).map((f) => fs.readFileSync(path.join(ROOT, '.github/workflows', f), 'utf8')).join('\n'), acts = Object.fromEntries([...yml.matchAll(/uses: ([\w-]+\/[\w-]+)@\w+ # v([\d.]+)/g)].map((m) => [m[1], m[2]]));
  const rows = [['Node.js', process.versions.node, () => tags('nodejs/node', new RegExp(`refs/tags/v(${process.versions.node.split('.')[0]}\\.\\d+\\.\\d+)$`, 'gm'))], ['Python', have.python, null], ['Git', await first('git', ['--version']), null], ['FFmpeg', await first('ffmpeg', ['-version']), () => tags('FFmpeg/FFmpeg', /refs\/tags\/n(\d+\.\d+(?:\.\d+)?)$/gm)],
    ['Blender', have.bpy, () => pypi('bpy')], ...names.slice(1).map((n) => [n, have[n], () => pypi(n)]), ['three', pkg('three'), () => npm('three')], ['esbuild', pkg('esbuild'), () => npm('esbuild')], ...Object.entries(acts).map(([a, v]) => [a, v, () => tags(a, /refs\/tags\/v(\d+\.\d+\.\d+)$/gm)])];
  return Promise.all(rows.map(async ([name, installed, ask]) => { let latest = null; try { latest = ask && (await ask()); } catch { /* offline: say so below */ } return { name, installed: installed || 'missing', latest: latest || (ask ? 'could not ask' : 'comes with the machine'), status: !installed ? 'missing' : !latest ? 'not compared' : !newer(latest, installed) ? 'newest' : HELD[name] ? 'held on purpose' : 'update waiting', ...(HELD[name] ? { note: HELD[name] } : {}) }; }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'tools/inventory.mjs')) { const r = await inventory(); console.log(process.argv.includes('--json') ? JSON.stringify(r, null, 1) : r.map((x) => `${x.name.padEnd(26)}${x.installed.padEnd(12)}${x.latest.padEnd(24)}${x.status}`).join('\n')); }
