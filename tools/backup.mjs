#!/usr/bin/env node
// Saves the whole project history in one file, then proves it by restoring it somewhere else.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, run, lastLine } from './env.mjs';
export async function backup(out, repo = ROOT) {
  const git = async (args, cwd = repo) => { const r = await run('git', args, { cwd, timeout: 600000 }); if (r.code) throw new Error(lastLine(r.err)); return r.out.trim(); };
  out = path.resolve(out); fs.mkdirSync(path.dirname(out), { recursive: true }); await git(['bundle', 'create', out, '--all']);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-restore-')); try { await git(['clone', '-q', '--mirror', out, d], os.tmpdir()); const refs = async (cwd) => (await git(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/tags'], cwd)); if (await refs(repo) !== await refs(d)) throw new Error('the restored copy is different'); } finally { fs.rmSync(d, { recursive: true, force: true }); }
  return { file: out, bytes: fs.statSync(out).size, unsaved: (await git(['status', '--porcelain'])).split('\n').filter(Boolean).length };
}
if (process.argv[1]?.endsWith('backup.mjs')) { const r = await backup(process.argv[2] || path.join(ROOT, 'build', `backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.bundle`)); console.log(`Backup restored and checked: ${r.file} (${Math.round(r.bytes / 1024)} KB)${r.unsaved ? `. ${r.unsaved} uncommitted changes are NOT in it.` : ''}`); }
