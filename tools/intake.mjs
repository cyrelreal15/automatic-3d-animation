// Finds out which story started this cloud run. Text from GitHub is only ever read as data here, never put in a shell command.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { slug, parseStory } from '../engine/story.js';
export function fromIssue(body) { const text = String(body || '').replace(/\r/g, ''), fence = text.match(/```\w*\n([\s\S]*?)\n?```/), q = text.match(/^\s*quality\s*:\s*(draft|long|standard|high)\s*$/im); return { quality: q ? q[1].toLowerCase() : 'standard', story: (fence ? fence[1] : text.replace(/^\s*quality\s*:.*$/im, '')).trim() }; }
export function storyPath(p) { const n = path.posix.normalize(String(p || '').trim()); if (!/^stories\/[^/\\]+\.txt$/.test(n)) throw new Error('Choose a file inside the stories folder, such as stories/ang-baon-ni-nanay.txt.'); return n; }
export function intake(event, name, changed) {
  if (name === 'issues') { const r = fromIssue(event.issue.body); if (!r.story) throw new Error('The page has no story in it.'); const file = `stories/${slug(parseStory(r.story).title)}.txt`; return { file, text: r.story, quality: r.quality }; }
  if (name === 'workflow_dispatch') { const q = event.inputs?.quality; return { file: storyPath(event.inputs?.story), quality: ['draft', 'long', 'standard', 'high'].includes(q) ? q : 'standard' }; }
  const f = changed().find((x) => /^stories\/[^/]+\.txt$/.test(x) && fs.existsSync(x)); return f ? { file: f, quality: 'standard' } : null;
}
if (process.argv[1]?.endsWith('intake.mjs')) {
  try {
    const r = intake(JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')), process.env.GITHUB_EVENT_NAME, () => execFileSync('git', ['-c', 'core.quotepath=off', 'diff', '--name-only', '--diff-filter=AM', 'HEAD^', 'HEAD'], { encoding: 'utf8' }).split('\n'));
    fs.mkdirSync('build', { recursive: true }); if (r?.text) fs.writeFileSync(r.file, r.text + '\n'); if (r && !fs.existsSync(r.file)) throw new Error(`${r.file} does not exist.`);
    if (r) fs.writeFileSync('build/story-path', r.file); fs.appendFileSync(process.env.GITHUB_OUTPUT, `go=${r ? 'true' : 'false'}\nquality=${r?.quality || 'standard'}\n`); console.log(r ? `${r.file} (${r.quality})` : 'No story changed.');
  } catch (e) { console.error(`::error::${e.message}`); process.exit(1); }
}
