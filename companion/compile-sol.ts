// Solidity → puya-sol → TEAL, bytecode and ARC-56.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readArtifacts } from '../shared/artifact.ts';
import { checkSources, readSolFlags, solArgv } from '../shared/flags.ts';
import type { CompileRequest, CompileResult } from '../shared/types.ts';
import { diagnostics, queued, readOut, runTool, workDir } from './sandbox.ts';
import { puyaPath, puyaSolId, puyaSolPath } from './toolchain.ts';

type Manifest = { phase?: string; artifacts?: { path?: string; name?: string; sha256?: string }[] | Record<string, { sha256?: string }> };
/** The SHA-256 the compiler recorded for each file it wrote. */
function manifestHashes(m: Manifest): Map<string, string> {
  const out = new Map<string, string>();
  const list = m.artifacts;
  if (Array.isArray(list)) for (const a of list) { const n = a.path ?? a.name; if (n && a.sha256) out.set(n.split('/').pop()!, a.sha256); }
  else if (list && typeof list === 'object') for (const [n, a] of Object.entries(list)) if (a?.sha256) out.set(n.split('/').pop()!, a.sha256);
  return out;
}

export function compileSol(req: CompileRequest): Promise<CompileResult> {
  checkSources(req.sources, req.entry, '.sol');
  const flags = readSolFlags(req.flags ?? {});
  const argv = solArgv(flags);
  return queued(async () => {
    const started = Date.now();
    const id = await puyaSolId();
    const fail = (message: string, exit = 3): CompileResult => ({ ok: false, exit, ms: Date.now() - started, diagnostics: [{ severity: 'error', message }], artifacts: [], toolchain: id, argv });
    if (!id) return fail('puya-sol is not built on this machine. Run "npm run toolchain" in the repository, then compile again.');
    if (!existsSync(puyaPath())) return fail('The Puya backend is not installed. Run "npm run toolchain" in the repository, then compile again.');
    const work = workDir(req.sources);
    try {
      const ran = await runTool(puyaSolPath(), ['--source', `src/${req.entry}`, '--import-path', 'src', '--output-dir', 'out', '--puya-path', puyaPath(), ...argv], work.dir, { PYTHONPATH: '' });
      const diags = diagnostics(ran.stderr, [`${work.dir}/`, 'src/']);
      if (ran.timedOut) return { ...fail('The compiler ran out of time and was stopped. A lower optimization level is faster.'), diagnostics: [...diags, { severity: 'error', message: 'The compiler ran out of time and was stopped. A lower optimization level is faster.' }] };
      const { compiler, version, solc, puya, binarySha256 } = id;
      const toolchain = { compiler, version, solc, puya, binarySha256 };
      if (ran.exit !== 0) {
        if (!diags.some((d) => d.severity === 'error')) diags.push({ severity: 'error', message: `puya-sol stopped with status ${ran.exit}.` });
        return { ok: false, exit: ran.exit, ms: Date.now() - started, diagnostics: diags, artifacts: [], toolchain, argv };
      }
      const files = readOut(work.out);
      // The compiler's own record of what it wrote: every program handed back must be the file it hashed.
      let manifest: Manifest = {};
      try { manifest = JSON.parse(new TextDecoder().decode(files.get('artifact-manifest.json'))) as Manifest; } catch { /* checked below */ }
      if (manifest.phase !== 'backend-complete') return { ...fail(`The compile did not finish: the artifact manifest is at phase "${manifest.phase ?? 'missing'}".`), diagnostics: [...diags, { severity: 'error', message: 'The compile did not finish.' }] };
      const recorded = manifestHashes(manifest);
      for (const [name, bytes] of files) {
        if (!name.endsWith('.bin')) continue;
        const want = recorded.get(name);
        if (want && want !== createHash('sha256').update(bytes).digest('hex')) return fail(`${name} is not the file the compiler recorded in its manifest.`);
      }
      const artifacts = await readArtifacts(files, 'puya-sol', req.sources);
      return { ok: artifacts.length > 0, exit: 0, ms: Date.now() - started, diagnostics: diags.filter((d) => d.severity !== 'info'), artifacts, toolchain, argv };
    } finally { work.done(); }
  });
}
