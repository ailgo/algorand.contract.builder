// Algorand TypeScript → puya-ts → TEAL, bytecode and ARC-56. For what Solidity on the AVM cannot
// say: opt-in and local state, and applications that can be updated or deleted.
import { readArtifacts } from '../shared/artifact.ts';
import { checkSources, readTsFlags, tsArgv } from '../shared/flags.ts';
import type { CompileRequest, CompileResult } from '../shared/types.ts';
import { diagnostics, queued, readOut, runTool, workDir } from './sandbox.ts';
import { existsSync } from 'node:fs';
import { puyaPath, puyaTsId, puyaTsPath } from './toolchain.ts';

export function compileTs(req: CompileRequest): Promise<CompileResult> {
  checkSources(req.sources, req.entry, '.algo.ts');
  const flags = readTsFlags(req.flags ?? {});
  const argv = tsArgv(flags);
  return queued(async () => {
    const started = Date.now();
    const id = await puyaTsId();
    const toolchain = id ? { compiler: 'puya-ts' as const, version: id.version } : null;
    if (!id) return { ok: false, exit: 3, ms: 0, diagnostics: [{ severity: 'error', message: 'puya-ts is not installed. Run "npm install" in the repository, then compile again.' }], artifacts: [], toolchain, argv };
    const work = workDir(req.sources);
    try {
      const ran = await runTool(puyaTsPath(), [`src/${req.entry}`, '--output-arc56', '--output-teal', '--output-bytecode', '--no-output-arc32', '--no-output-source-map', '--out-dir', work.out,
        // The pinned Puya, when it is installed: both compilers then share one backend and nothing is downloaded.
        ...(existsSync(puyaPath()) ? ['--puya-path', puyaPath()] : []), ...argv], work.dir);
      const diags = diagnostics(`${ran.stdout}\n${ran.stderr}`, [`${work.dir}/`, 'src/']);
      if (ran.timedOut) diags.push({ severity: 'error', message: 'The compiler ran out of time and was stopped.' });
      if (ran.exit !== 0) {
        if (!diags.some((d) => d.severity === 'error')) diags.push({ severity: 'error', message: `puya-ts stopped with status ${ran.exit}.` });
        return { ok: false, exit: ran.exit, ms: Date.now() - started, diagnostics: diags, artifacts: [], toolchain, argv };
      }
      const artifacts = await readArtifacts(readOut(work.out), 'puya-ts', req.sources);
      return { ok: artifacts.length > 0, exit: 0, ms: Date.now() - started, diagnostics: diags.filter((d) => d.severity !== 'info'), artifacts, toolchain, argv };
    } finally { work.done(); }
  });
}
