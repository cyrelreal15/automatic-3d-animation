// Remote MCP server for Claude. Runs free on Cloudflare Workers, or anywhere with `node mcp/local.mjs`.
// It lets Claude check stories, start videos and find finished ones in one GitHub repository.
import { parseStory, vocabulary } from '../engine/story.js';
import GUIDE from './guide.js';
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'], MAX = 60000;
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const TOOLS = [
  { name: 'studio_guide', title: 'Read the story format', description: 'How to write a story script for the 3D animation studio, with every place, action, feeling and prop it knows. Read this before writing a story.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'check_story', title: 'Check a story', description: 'Reads a story script and reports its scenes, cast, estimated length and any lines the studio cannot understand. Free and instant.', inputSchema: { type: 'object', properties: { story: str('The full story script.') }, required: ['story'] }, annotations: { readOnlyHint: true } },
  { name: 'make_video', title: 'Make the video', description: 'Starts filming a story in the cloud. The story and the finished video are public, because the repository is public. Call it only after the user approves the story.', inputSchema: { type: 'object', properties: { story: str('The full story script.'), quality: str('draft is fastest, long suits films over three minutes, high is slowest.', { enum: ['draft', 'long', 'standard', 'high'], default: 'standard' }) }, required: ['story'] }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true } },
  { name: 'video_status', title: 'See progress', description: 'Shows the latest filming jobs and whether they are waiting, running, finished or failed.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'list_videos', title: 'List finished videos', description: 'Lists finished videos with download links.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true, openWorldHint: true } },
];
class Problem extends Error {}
async function gh(env, path, body) {
  const r = await fetch(`${env.GITHUB_API || 'https://api.github.com'}/repos/${env.REPO}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'kuwento-studio-mcp', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }).catch(() => { throw new Problem('GitHub could not be reached. Try again in a minute.'); });
  if (!r.ok) throw new Problem(r.status === 401 ? 'GitHub refused the token. Make a new one and save it as GITHUB_TOKEN.' : r.status === 403 || r.status === 404 ? `GitHub did not allow this (${r.status}). The token needs Issues: read and write, Actions: read and Contents: read for ${env.REPO}.` : `GitHub answered with error ${r.status}.`);
  return r.json();
}
function summary(story) {
  if (typeof story !== 'string' || !story.trim()) throw new Problem('The story is empty.'); if (story.length > MAX) throw new Problem(`The story is longer than ${MAX} characters. Split it into parts.`);
  const s = parseStory(story), lines = s.scenes.flatMap((x) => x.lines); if (!lines.length) throw new Problem('The story has no lines to film.');
  const secs = Math.round(lines.reduce((n, l) => n + (l.text ? Math.max(1.1, (l.text.toLowerCase().normalize('NFD').match(/[aeiou]/g) || []).length * 0.158 + 0.7) + 0.4 : l.secs || 2.4), 0));
  return { title: s.title, format: s.format, seconds_estimate: secs, cast: s.cast, scenes: s.scenes.map((x) => ({ place: x.place, time: x.time, lines: x.lines.length })), spoken_characters: lines.reduce((n, l) => n + l.text.length, 0), warnings: s.warnings };
}
const RUN = {
  studio_guide: async () => ({ guide: GUIDE, vocabulary: vocabulary() }),
  check_story: async (a) => summary(a.story),
  make_video: async (a, env) => { const s = summary(a.story), q = ['draft', 'long', 'standard', 'high'].includes(a.quality) ? a.quality : 'standard', issue = await gh(env, '/issues', { title: `[render] ${s.title}`.slice(0, 200), body: `quality: ${q}\n\n\`\`\`text\n${a.story.replace(/```/g, '')}\n\`\`\`` }); return { started: true, title: s.title, quality: q, follow_here: issue.html_url, warnings: s.warnings, note: 'The finished video link is posted on that page and shown by list_videos.' }; },
  video_status: async (_, env) => ({ jobs: ((await gh(env, '/actions/workflows/render.yml/runs?per_page=6')).workflow_runs || []).map((r) => ({ title: r.display_title, status: r.status === 'completed' ? r.conclusion : r.status, started: r.created_at, page: r.html_url })) }),
  list_videos: async (_, env) => ({ videos: (await gh(env, '/releases?per_page=20')).filter((r) => r.tag_name.startsWith('video-')).map((r) => ({ title: r.name, finished: r.published_at, page: r.html_url, files: r.assets.map((f) => ({ name: f.name, megabytes: Math.round(f.size / 1e5) / 10, download: f.browser_download_url })) })) }),
};
async function rpc(m, env) {
  if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  if (m.id === undefined || m.id === null) return null; // notification
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result }), no = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  switch (m.method) {
    case 'initialize': return ok({ protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[1], capabilities: { tools: {} }, serverInfo: { name: 'kuwento-studio', title: 'Kuwento Studio', version: '1.0.0' }, instructions: 'Makes 3D animated story videos. Read studio_guide, write the story, run check_story, show the story to the user, and call make_video only after they agree.' });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': { const f = Object.hasOwn(RUN, m.params?.name) && RUN[m.params.name]; if (!f) return no(-32602, 'Unknown tool'); try { return ok({ content: [{ type: 'text', text: JSON.stringify(await f(m.params.arguments || {}, env), null, 1) }] }); } catch (e) { if (!(e instanceof Problem)) console.error(e); return ok({ isError: true, content: [{ type: 'text', text: e instanceof Problem ? e.message : 'Something went wrong inside the studio connector.' }] }); } }
    default: return no(-32601, 'Method not found');
  }
}
async function same(a, b) { const h = (s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)), [x, y] = (await Promise.all([h(a), h(b)])).map((v) => new Uint8Array(v)); let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
const json = (o, status = 200, headers = {}) => new Response(o === null ? null : JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...headers } });
export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/') return new Response('Kuwento Studio connector is running. Add /mcp to this address in Claude.', { headers: { 'content-type': 'text/plain' } });
    if (pathname !== '/mcp') return json({ error: 'Not found' }, 404);
    if (!env.STUDIO_KEY || env.STUDIO_KEY.length < 16 || !env.GITHUB_TOKEN || !env.REPO) return json({ error: 'Set STUDIO_KEY (16 characters or more), GITHUB_TOKEN and REPO first.' }, 503);
    if (!(await same((req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''), env.STUDIO_KEY))) return json({ error: 'Wrong or missing key' }, 401, { 'www-authenticate': 'Bearer' });
    if (req.method !== 'POST') return json({ error: 'Use POST' }, 405, { allow: 'POST' });
    let body; try { const t = await req.text(); if (t.length > 200000) return json({ error: 'Too large' }, 413); body = JSON.parse(t); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
    if (Array.isArray(body)) { if (!body.length || body.length > 20) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }, 400); const out = (await Promise.all(body.map((m) => rpc(m, env)))).filter(Boolean); return out.length ? json(out) : json(null, 202); }
    const out = await rpc(body, env); return out ? json(out) : json(null, 202);
  },
};
