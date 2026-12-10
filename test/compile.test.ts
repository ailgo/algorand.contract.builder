// What needs the compilers. Each part is skipped, by name, where its compiler is not on this machine.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { compileSol } from '../companion/compile-sol.ts';
import { compileTs } from '../companion/compile-ts.ts';
import { puyaPath, puyaSolPath, puyaTsPath } from '../companion/toolchain.ts';
import { SOL_DEFAULTS, TS_DEFAULTS, flagsForMode } from '../shared/flags.ts';
import { checkProof, makeProof } from '../shared/proof.ts';
import type { CompileRequest, CompileResult } from '../shared/types.ts';
import { print } from '../src/kinds.ts';
import { MODES, type Mode } from '../src/modes.ts';
import type { Kind } from '../src/kinds.ts';

const SOL = existsSync(puyaSolPath()) && existsSync(puyaPath());
const TS = existsSync(puyaTsPath()) && existsSync(puyaPath());
const noSol = SOL ? false : 'puya-sol is not built here (npm run toolchain)';
const noTs = TS ? false : 'puya-ts is not installed here';

function requestFor(m: Mode, k: Kind, opts?: Record<string, unknown>): CompileRequest {
  const o = { ...structuredClone(k.api.defaults) as Record<string, unknown>, ...opts };
  const p = print(k, o);
  assert.deepEqual(p.errors, {});
  const entry = k.file(o);
  return { sources: { [entry]: p.source }, entry, flags: m.compiler === 'puya-ts' ? { ...TS_DEFAULTS } : { ...flagsForMode(m.id, SOL_DEFAULTS) } };
}
const run = (m: Mode, req: CompileRequest): Promise<CompileResult> => (m.compiler === 'puya-ts' ? compileTs(req) : compileSol(req));
const errors = (r: CompileResult): string => r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message).join('\n').slice(0, 2000);

for (const m of MODES) for (const k of m.kinds) {
  test(`${m.id}/${k.id} compiles from its defaults, within the limits`, { skip: m.compiler === 'puya-ts' ? noTs : noSol, timeout: 300_000 }, async () => {
    const r = await run(m, requestFor(m, k));
    assert.ok(r.ok, errors(r));
    assert.ok(r.artifacts.length >= 1);
    for (const a of r.artifacts) {
      assert.equal(a.overLimit, false, `${a.name} is over the limit`);
      assert.equal(a.kind, m.id.startsWith('logicsig') ? 'lsig' : 'app');
      if (a.kind === 'app') assert.ok(a.arc56, `${a.name} has no ARC-56`);
    }
  });
}

const app = MODES[0];
const counter = app.kinds.find((k) => k.id === 'Counter')!;
test('the same source compiles to the same bytes, and a proof of it holds', { skip: noSol, timeout: 300_000 }, async () => {
  const req = requestFor(app, counter);
  const a = await compileSol(req), b = await compileSol(req);
  assert.ok(a.ok && b.ok, errors(a));
  const hashes = (r: CompileResult): string[] => r.artifacts.flatMap((x) => (x.kind === 'app' ? [x.approval.sha256, x.clear.sha256] : [x.program.sha256]));
  assert.deepEqual(hashes(a), hashes(b));
  const proof = makeProof({ id: 'counter', title: 'Counter', about: '', mode: 'application', entry: req.entry, sources: req.sources, flags: req.flags, result: a });
  assert.ok(checkProof(proof, b).ok);
  // One character of the source changed: the proof no longer holds.
  const src = req.sources[req.entry];
  const changed = await compileSol({ ...req, sources: { [req.entry]: src.replace('count += amount;', 'count += amount + 1;') } });
  assert.notEqual(src.replace('count += amount;', 'count += amount + 1;'), src, 'the fixture has the line this test changes');
  assert.ok(changed.ok, errors(changed));
  assert.equal(checkProof(proof, changed).ok, false);
});
test('a compile error comes back as diagnostics, not as a failure of the companion', { skip: noSol, timeout: 120_000 }, async () => {
  const r = await compileSol({ sources: { 'Bad.sol': '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.0;\ncontract Bad { function f() public { undefinedThing(); } }\n' }, entry: 'Bad.sol', flags: { ...SOL_DEFAULTS } });
  assert.equal(r.ok, false); assert.equal(r.artifacts.length, 0);
  assert.ok(r.diagnostics.some((d) => d.severity === 'error' && /undefinedThing|Undeclared/i.test(d.message)), JSON.stringify(r.diagnostics).slice(0, 500));
});
test('a source cannot import a file outside what was sent', { skip: noSol, timeout: 120_000 }, async () => {
  const r = await compileSol({ sources: { 'A.sol': '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.0;\nimport "/etc/passwd";\ncontract A {}\n' }, entry: 'A.sol', flags: { ...SOL_DEFAULTS } });
  assert.equal(r.ok, false);
  assert.ok(!JSON.stringify(r.diagnostics).includes('root:x:'), 'nothing of the file is echoed back');
});
