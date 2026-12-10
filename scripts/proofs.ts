#!/usr/bin/env node
// Writes the proofs that ship with the page: every built-in kind, from its defaults, pinned to the
// programs this machine's compilers give. `--check` compiles each shipped proof again and compares.
//
//   node scripts/proofs.ts [--check]
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileSol } from '../companion/compile-sol.ts';
import { compileTs } from '../companion/compile-ts.ts';
import { ROOT, puyaPath, puyaSolPath, puyaTsPath } from '../companion/toolchain.ts';
import { SOL_DEFAULTS, TS_DEFAULTS, flagsForMode } from '../shared/flags.ts';
import { checkProof, isProof, makeProof, type Proof } from '../shared/proof.ts';
import { print } from '../src/kinds.ts';
import { MODES } from '../src/modes.ts';

const DIR = join(ROOT, 'public', 'proofs');
const have = { 'puya-sol': existsSync(puyaSolPath()) && existsSync(puyaPath()), 'puya-ts': existsSync(puyaTsPath()) && existsSync(puyaPath()) };
const compile = (p: Pick<Proof, 'sources' | 'entry' | 'flags'>, ts: boolean) => (ts ? compileTs : compileSol)({ sources: p.sources, entry: p.entry, flags: p.flags });

if (process.argv.includes('--check')) {
  let bad = 0, n = 0;
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json') && x !== 'index.json')) {
    const p: unknown = JSON.parse(readFileSync(join(DIR, f), 'utf8'));
    if (!isProof(p)) { console.log(`NOT A PROOF  ${f}`); bad++; continue; }
    if (!have[p.toolchain.compiler]) { console.log(`skipped      ${p.id}: ${p.toolchain.compiler} is not on this machine`); continue; }
    const c = checkProof(p, await compile(p, p.toolchain.compiler === 'puya-ts'));
    n++; if (!c.ok) bad++;
    console.log(`${c.ok ? 'proven ' : 'DIFFERS'}      ${p.id}${c.sameCompiler ? '' : `  (${c.compilerNote})`}`);
  }
  console.log(`${n - bad} of ${n} proven.`);
  process.exit(bad ? 1 : 0);
}

mkdirSync(DIR, { recursive: true });
const index: { id: string; title: string; about: string; mode: string; compiler: string; bytes: number }[] = [];
const seen = new Set<string>();
for (const m of MODES) for (const k of m.kinds) {
  if (!m.compiler || seen.has(k.id)) continue; // a kind offered in two modes is proven once
  seen.add(k.id);
  const id = k.id.toLowerCase();
  const file = join(DIR, `${id}.json`);
  if (!have[m.compiler]) {
    // Keep what was proven before, where this machine cannot prove it again.
    if (existsSync(file)) { const old = JSON.parse(readFileSync(file, 'utf8')) as Proof; index.push({ id, title: old.title, about: old.about, mode: old.mode, compiler: m.compiler, bytes: old.programs.reduce((n, p) => n + p.size, 0) }); }
    console.log(`skipped  ${id}: ${m.compiler} is not on this machine`);
    continue;
  }
  const opts = structuredClone(k.api.defaults) as Record<string, unknown>;
  const src = print(k, opts);
  const entry = k.file(opts);
  const flags = m.compiler === 'puya-ts' ? { ...TS_DEFAULTS } : { ...flagsForMode(m.id, SOL_DEFAULTS) };
  const result = await compile({ sources: { [entry]: src.source }, entry, flags }, m.compiler === 'puya-ts');
  if (!result.ok || result.artifacts.some((a) => a.overLimit)) {
    console.log(`FAILED   ${id}: ${result.diagnostics.find((d) => d.severity === 'error')?.message.slice(0, 300) ?? 'over the size limit'}`);
    if (existsSync(file)) rmSync(file);
    process.exitCode = 1;
    continue;
  }
  const proof = makeProof({ id, title: k.label, about: k.about ?? '', mode: m.id, entry, sources: { [entry]: src.source }, flags, result });
  proof.provenance = 'Printed by algorand.contract.builder from this kind\'s default settings.';
  writeFileSync(file, JSON.stringify(proof, null, 2) + '\n');
  const bytes = proof.programs.reduce((n, p) => n + p.size, 0);
  index.push({ id, title: k.label, about: k.about ?? '', mode: m.id, compiler: m.compiler, bytes });
  console.log(`proven   ${id}  ${bytes} bytes`);
}
writeFileSync(join(DIR, 'index.json'), JSON.stringify(index, null, 2) + '\n');
