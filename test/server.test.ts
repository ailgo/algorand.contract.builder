// The companion answers this machine's own pages and no one else.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createCompanion, listen } from '../companion/server.ts';

const server = createCompanion({ port: 0, origins: ['http://127.0.0.1:4040'] });
let port = 0;
before(async () => { port = await listen(server, 0); });
after(() => { server.close(); });

type Res = { status: number; body: string; headers: http.IncomingHttpHeaders };
function ask(path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers: o.headers }, (res) => {
      let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.end(o.body);
  });
}
const json = { 'content-type': 'application/json' };

test('it listens on the loopback address only', () => {
  assert.equal((server.address() as { address: string }).address, '127.0.0.1');
});
test('health answers, and says what is missing rather than failing', async () => {
  const r = await ask('/api/health');
  assert.equal(r.status, 200);
  const h = JSON.parse(r.body) as { ok: boolean; problems: string[] };
  assert.equal(typeof h.ok, 'boolean'); assert.ok(Array.isArray(h.problems));
  assert.equal(r.headers['access-control-allow-origin'], undefined, 'no wildcard, and none at all for its own origin');
});
test('a request under another Host is refused: a rebinding page cannot reach it', async () => {
  assert.equal((await ask('/api/health', { headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await ask('/api/health', { headers: { host: `127.0.0.1:${port + 1}` } })).status, 403);
  assert.equal((await ask('/api/health', { headers: { host: `localhost:${port}` } })).status, 200);
});
test('another origin is refused; an allowed one is named, never wildcarded', async () => {
  assert.equal((await ask('/api/health', { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await ask('/api/health', { headers: { origin: 'null' } })).status, 403);
  const ok = await ask('/api/health', { headers: { origin: 'http://127.0.0.1:4040' } });
  assert.equal(ok.status, 200); assert.equal(ok.headers['access-control-allow-origin'], 'http://127.0.0.1:4040');
  assert.equal((await ask('/api/compile-sol', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } })).status, 403);
});
test('a compile must be JSON: a cross-site form cannot post it', async () => {
  assert.equal((await ask('/api/compile-sol', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await ask('/api/compile-sol', { method: 'POST', headers: json, body: 'not json' })).status, 400);
  assert.equal((await ask('/api/compile-sol', { method: 'POST', headers: json, body: JSON.stringify({ sources: { 'A.sol': 'x'.repeat(2_100_000) }, entry: 'A.sol', flags: {} }) }).catch(() => ({ status: 400 }))).status, 400);
});
test('a compile cannot name a path outside its sources or an option of its own', async () => {
  const post = (body: unknown): Promise<Res> => ask('/api/compile-sol', { method: 'POST', headers: json, body: JSON.stringify(body) });
  for (const body of [
    { sources: { '../A.sol': '' }, entry: '../A.sol', flags: {} },
    { sources: { 'libs/AVM.sol': '', 'A.sol': '' }, entry: 'A.sol', flags: {} },
    { sources: { 'A.sol': '' }, entry: 'A.sol', flags: { puyaPath: '/bin/sh' } },
    { sources: { 'A.sol': '' }, entry: 'B.sol', flags: {} },
    { sources: {}, entry: 'A.sol', flags: {} },
  ]) { const r = await post(body); assert.equal(r.status, 400, JSON.stringify(body)); assert.ok((JSON.parse(r.body) as { error: string }).error); }
  assert.equal((await ask('/api/compile-ts', { method: 'POST', headers: json, body: JSON.stringify({ sources: { 'A.sol': '' }, entry: 'A.sol', flags: {} }) })).status, 400);
});
test('files are served from the built site and nowhere else', async () => {
  assert.equal((await ask('/api/nothing')).status, 404);
  assert.notEqual((await ask('/../package.json')).status, 200);
  assert.notEqual((await ask('/%2e%2e/package.json')).status, 200);
  assert.equal((await ask('/', { method: 'DELETE' })).status, 405);
});
