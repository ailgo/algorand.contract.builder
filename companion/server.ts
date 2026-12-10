#!/usr/bin/env node
// The companion: compiles on this machine for the page, and serves the page. It listens on the
// loopback address only and answers only this machine's own pages.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CompileRequest } from '../shared/types.ts';
import { compileSol } from './compile-sol.ts';
import { compileTs } from './compile-ts.ts';
import { fromLibrary, libraries, listLibrary } from './library.ts';
import { ROOT, health } from './toolchain.ts';

const HOST = '127.0.0.1';
const MAX_BODY = 2_000_000;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.map': 'application/json', '.wasm': 'application/wasm',
};

export type Options = { port: number; origins: string[]; dist?: string; libraries?: string[] };

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(text);
}
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts: Buffer[] = [];
    req.on('data', (d: Buffer) => { size += d.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else parts.push(d); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

export function createCompanion(opts: Options): Server {
  const dist = opts.dist ?? join(ROOT, 'dist');
  return createServer((req, res) => void (async () => {
    const port = (req.socket.address() as { port: number }).port;
    // A page on another site that resolves its own name to 127.0.0.1 still sends its own Host.
    const hosts = [`${HOST}:${port}`, `localhost:${port}`];
    if (!hosts.includes(req.headers.host ?? '')) return send(res, 403, { error: 'This service answers only as 127.0.0.1 or localhost.' });
    const own = hosts.map((h) => `http://${h}`);
    const origin = req.headers.origin;
    const allowed = [...own, ...opts.origins];
    if (origin !== undefined && !allowed.includes(origin)) return send(res, 403, { error: 'This origin may not use the companion. Start it with --origin <url> to allow one.' });
    const cors: Record<string, string> = origin && !own.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {};
    const url = new URL(req.url ?? '/', `http://${HOST}`);

    if (req.method === 'OPTIONS') return send(res, 204, '', { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-allow-private-network': 'true', 'access-control-max-age': '600' });

    if (url.pathname === '/api/health' && req.method === 'GET') return send(res, 200, await health(), cors);

    if ((url.pathname === '/api/compile-sol' || url.pathname === '/api/compile-ts') && req.method === 'POST') {
      // Only JSON: a form on another site can post text/plain without asking first, and cannot post this.
      if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return send(res, 415, { error: 'Send application/json.' }, cors);
      let body: CompileRequest;
      try { body = JSON.parse(await readBody(req)) as CompileRequest; } catch { return send(res, 400, { error: 'The request is not JSON, or is too large.' }, cors); }
      try {
        return send(res, 200, await (url.pathname.endsWith('-sol') ? compileSol(body) : compileTs(body)), cors);
      } catch (e) { return send(res, 400, { error: (e as Error).message }, cors); }
    }
    // Libraries: read-only folders of contracts on this machine (libraries.json, ACB_LIBRARIES, --library).
    if (url.pathname === '/api/library' && req.method === 'GET') {
      return send(res, 200, { libraries: libraries(opts.libraries).map(listLibrary) }, cors);
    }
    if (url.pathname === '/api/library/source' && req.method === 'GET') {
      const lib = libraries(opts.libraries).find((l) => l.name === url.searchParams.get('name'));
      if (!lib) return send(res, 404, { error: 'No library by that name.' }, cors);
      try { return send(res, 200, fromLibrary(lib, url.searchParams.get('path') ?? ''), cors); }
      catch (e) { return send(res, 400, { error: (e as Error).message }, cors); }
    }
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'No such endpoint.' }, cors);

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Not allowed.' });
    let rel: string;
    try { rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, ''); } catch { return send(res, 400, 'Bad path.'); }
    let file = join(dist, rel || 'index.html');
    if (file !== dist && !file.startsWith(dist + sep)) return send(res, 403, 'Outside the site.');
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      if (!existsSync(join(dist, 'index.html'))) return send(res, 404, 'The page is not built yet. Run "npm run build", or use "npm run dev" and open http://127.0.0.1:4040.');
      return send(res, 404, 'Not found.');
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
    if (req.method === 'HEAD') return void res.end();
    createReadStream(file).pipe(res);
  })().catch((e) => { if (!res.headersSent) send(res, 500, { error: (e as Error).message }); else res.end(); }));
}

export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    // The loopback address, by number: never a name that could resolve to another interface.
    server.listen(port, HOST, () => resolve((server.address() as { port: number }).port));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opts: Options = { port: Number(process.env.ACB_PORT) || 4041, origins: ['http://127.0.0.1:4040', 'http://localhost:4040'] };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port') opts.port = Number(args[++i]);
    else if (args[i] === '--origin') opts.origins.push(String(args[++i]).replace(/\/$/, ''));
    else if (args[i] === '--library') (opts.libraries ??= []).push(String(args[++i]));
    else { console.error(`Unknown option ${args[i]}. Options: --port <n>, --origin <url>, --library <name=folder>`); process.exit(2); }
  }
  const port = await listen(createCompanion(opts), opts.port);
  const h = await health();
  console.log(`algorand.contract.builder companion on http://${HOST}:${port}`);
  console.log(h.puyaSol ? `puya-sol ${h.puyaSol.version.slice(0, 8)} · solc ${h.puyaSol.solc} · Puya ${h.puyaSol.puya}${h.puyaSol.pinned ? '' : ' · NOT the pinned compiler'}` : 'puya-sol: not built');
  console.log(h.puyaTs ? `puya-ts ${h.puyaTs.version}` : 'puya-ts: not installed');
  for (const p of h.problems) console.log(`! ${p}`);
  for (const l of libraries(opts.libraries)) console.log(`library ${l.name}: ${listLibrary(l).files.length} contract files in ${l.path}`);
}
