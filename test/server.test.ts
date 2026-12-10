// The companion answers this machine's own pages and no one else.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createCompanion, listen } from '../companion/server.ts';

import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A library of two contracts, one importing a file beside it, and a link that leads out of it.
const outside = mkdtempSync(join(tmpdir(), 'acb-outside-'));
writeFileSync(join(outside, 'secret.algo.ts'), "export class Secret extends Contract {}");
const lib = mkdtempSync(join(tmpdir(), 'acb-lib-'));
mkdirSync(join(lib, 'feed')); mkdirSync(join(lib, 'vat')); mkdirSync(join(lib, 'node_modules'));
writeFileSync(join(lib, 'feed', 'axia.algo.ts'), "import { Vat } from '../vat/vat.algo'\nexport class Axia extends Contract {}");
writeFileSync(join(lib, 'vat', 'vat.algo.ts'), 'export class Vat extends Contract {}');
writeFileSync(join(lib, 'node_modules', 'dep.algo.ts'), 'export class Dep extends Contract {}');
writeFileSync(join(lib, 'feed', 'leak.algo.ts'), "import { Secret } from '../elsewhere/secret.algo'\nexport class Leak extends Contract {}");
symlinkSync(outside, join(lib, 'elsewhere'));
const server = createCompanion({ port: 0, origins: ['http://127.0.0.1:4040'], libraries: [`Test=${lib}`, `Gone=${join(lib, 'no-such-folder')}`] });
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

test('a library lists its contracts and gives one with the files it imports, and nothing outside its folder', async () => {
  const list = JSON.parse((await ask('/api/library')).body) as { libraries: { name: string; files: { path: string; contracts: string[] }[] }[] };
  const t = list.libraries.find((l) => l.name === 'Test')!;
  assert.ok(t, 'the library is offered');
  assert.ok(!list.libraries.some((l) => l.name === 'Gone'), 'a folder that does not exist is left out');
  assert.deepEqual(t.files.map((f) => f.path).sort(), ['feed/axia.algo.ts', 'feed/leak.algo.ts', 'vat/vat.algo.ts'], 'node_modules and links out are not listed');
  const r = await ask('/api/library/source?name=Test&path=feed/axia.algo.ts');
  assert.equal(r.status, 200);
  const g = JSON.parse(r.body) as { entry: string; sources: Record<string, string> };
  assert.equal(g.entry, 'feed/axia.algo.ts');
  assert.deepEqual(Object.keys(g.sources).sort(), ['feed/axia.algo.ts', 'vat/vat.algo.ts']);
  assert.equal((await ask('/api/library/source?name=Test&path=../x.algo.ts')).status, 400, 'no climbing');
  assert.equal((await ask('/api/library/source?name=Test&path=elsewhere/secret.algo.ts')).status, 400, 'no following a link out');
  assert.match((await ask('/api/library/source?name=Test&path=feed/leak.algo.ts')).body, /no such file/, 'an import through a link out is refused');
  assert.equal((await ask('/api/library/source?name=Nope&path=feed/axia.algo.ts')).status, 404);
  assert.equal((await ask('/api/library', { headers: { origin: 'https://evil.example' } })).status, 403, 'another site cannot read a library');
});
