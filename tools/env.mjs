// Shared helpers: where things live, which Python to use, and how to run a program safely.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MODELS = process.env.STUDIO_MODELS || path.join(ROOT, '.models');
export function python() { const own = path.join(ROOT, '.venv/bin/python'); return process.env.PYTHON || (fs.existsSync(own) ? own : 'python3'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run a program without a shell. Resolves with { code, out, err, ms }; never leaves it running after `timeout`. */
export function run(cmd, args = [], { timeout = 120000, cwd = ROOT, env, input, echo = false } = {}) {
  return new Promise((done) => {
    const t0 = Date.now(), p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '', late = false; const keep = (s, d) => (s + d).slice(-4e6);
    const timer = setTimeout(() => { late = true; try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ } }, timeout);
    p.stdout.on('data', (d) => { out = keep(out, d); if (echo) process.stderr.write(d); }); p.stderr.on('data', (d) => { err = keep(err, d); if (echo) process.stderr.write(d); });
    p.stdin.on('error', () => {}); p.stdin.end(input);
    const end = (code, extra = '') => { clearTimeout(timer); done({ code, out, err: err + extra, ms: Date.now() - t0, late }); };
    p.on('error', (e) => end(127, e.message)); p.on('close', (code, sig) => end(late ? 124 : code ?? 1, late ? `\nStopped after ${timeout / 1000} s.` : sig ? `\nStopped by ${sig}.` : ''));
  });
}
/** Try again after a failure, waiting a little longer each time. */
export async function retry(fn, { times = 3, wait = 1000, note = () => {} } = {}) { for (let i = 1; ; i++) { try { return await fn(i); } catch (e) { if (i >= times) throw e; note(`Attempt ${i} of ${times} failed: ${e.message}`); await sleep(wait * i); } } }
export const lastLine = (s) => String(s).trim().split('\n').filter(Boolean).at(-1) || '';
