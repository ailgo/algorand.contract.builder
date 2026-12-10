// Where the compilers are, and what they are. Nothing here is taken from a request.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Health, ToolchainId } from '../shared/types.ts';

const run = promisify(execFile);
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOL = join(ROOT, 'toolchain', 'puya-sol');

export const puyaSolPath = (): string => process.env.ACB_PUYA_SOL || join(SOL, 'build', 'puya-sol');
export const puyaPath = (): string => process.env.ACB_PUYA || join(SOL, 'puya', '.venv', 'bin', 'puya');
export const puyaTsPath = (): string => process.env.ACB_PUYA_TS || join(ROOT, 'node_modules', '.bin', 'puya-ts');

export type Pins = { puyaSol: string; solidity: string; puya: string; solc: string; puyaVersion: string };
export const pins = (): Pins => JSON.parse(readFileSync(join(ROOT, 'toolchain', 'pins.json'), 'utf8')) as Pins;

const sha256File = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
async function git(dir: string, ...args: string[]): Promise<string> {
  try { return (await run('git', ['-C', dir, ...args], { timeout: 10_000 })).stdout.trim(); } catch { return ''; }
}

let solId: Promise<(ToolchainId & { pinned: boolean; problems: string[] }) | null> | undefined;
/** What the puya-sol on this machine is, or null when it has not been built. Worked out once per process. */
export function puyaSolId(): Promise<(ToolchainId & { pinned: boolean; problems: string[] }) | null> {
  return (solId ??= (async () => {
    const bin = puyaSolPath();
    if (!existsSync(bin)) return null;
    const problems: string[] = [];
    const p = pins();
    const commit = await git(SOL, 'rev-parse', 'HEAD');
    const solidity = await git(join(SOL, 'solidity'), 'rev-parse', 'HEAD');
    const puyaCommit = await git(join(SOL, 'puya'), 'rev-parse', 'HEAD');
    let version = '';
    try { const r = await run(bin, ['--version'], { timeout: 10_000 }); version = (r.stdout + r.stderr).trim(); } catch (e) { problems.push(`puya-sol --version failed: ${(e as Error).message}`); }
    const solc = /(\d+\.\d+\.\d+)\+commit/.exec(version)?.[1] ?? /solc[^\d]*(\d+\.\d+\.\d+)/i.exec(version)?.[1] ?? p.solc;
    if (!existsSync(puyaPath())) problems.push('The Puya backend is not installed: run "npm run toolchain".');
    let puya = p.puyaVersion;
    try { puya = /(\d+\.\d+\.\d+)/.exec((await run(puyaPath(), ['--version'], { timeout: 30_000 })).stdout)?.[1] ?? puya; } catch { /* reported above when missing */ }
    const usingOverride = !!(process.env.ACB_PUYA_SOL || process.env.ACB_PUYA);
    const pinned = !usingOverride && commit === p.puyaSol && solidity === p.solidity && puyaCommit === p.puya;
    if (!pinned) problems.push(usingOverride ? 'A compiler path was overridden by the environment: this is not the pinned compiler.' : 'The compiler checkout is not at the pinned commits (toolchain/pins.json).');
    return { compiler: 'puya-sol' as const, version: commit || 'unknown', solc, puya, binarySha256: sha256File(bin), pinned, problems };
  })());
}

let tsId: Promise<{ version: string } | null> | undefined;
export function puyaTsId(): Promise<{ version: string } | null> {
  return (tsId ??= (async () => {
    const pkg = join(ROOT, 'node_modules', '@algorandfoundation', 'puya-ts', 'package.json');
    if (!existsSync(pkg) || !existsSync(puyaTsPath())) return null;
    return { version: (JSON.parse(readFileSync(pkg, 'utf8')) as { version: string }).version };
  })());
}

export async function health(): Promise<Health> {
  const [sol, ts] = await Promise.all([puyaSolId(), puyaTsId()]);
  const problems = sol ? [...sol.problems] : ['puya-sol is not built: run "npm run toolchain". Solidity modes cannot compile until it is.'];
  if (!ts) problems.push('puya-ts is not installed: run "npm install". The native TypeScript mode cannot compile until it is.');
  return {
    ok: !!sol && sol.problems.length === 0,
    puyaSol: sol ? { compiler: sol.compiler, version: sol.version, solc: sol.solc, puya: sol.puya, binarySha256: sol.binarySha256, pinned: sol.pinned } : null,
    puyaTs: ts, problems,
  };
}
