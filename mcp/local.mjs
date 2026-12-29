// Runs the connector on any machine with Node 20 or newer, for testing or another host.
import http from 'node:http';
import worker from './worker.js';
export const serve = (env, port = 0) => new Promise((done) => { const s = http.createServer(async (q, r) => { const parts = []; for await (const c of q) parts.push(c); const res = await worker.fetch(new Request(`http://localhost${q.url}`, { method: q.method, headers: q.headers, body: parts.length ? Buffer.concat(parts) : undefined }), env); r.writeHead(res.status, Object.fromEntries(res.headers)); r.end(Buffer.from(await res.arrayBuffer())); }); s.listen(port, '127.0.0.1', () => done(s)); });
if (process.argv[1]?.endsWith('local.mjs')) { const s = await serve(process.env, +(process.env.PORT || 8787)); console.log(`http://127.0.0.1:${s.address().port}/mcp`); }
