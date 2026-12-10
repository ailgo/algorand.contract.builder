// The compiler options a request may set. Everything else, and above all every path, is the
// companion's to decide: a request never names a file outside its own sources.
import type { ModeId } from './types.ts';

export const DIVERGENCES: [name: string, accepts: string][] = [
  ['block-chainid', 'block.chainid is the network\'s genesis hash.'],
  ['block-prevrandao', 'block.prevrandao is the block seed: known in advance, not secure randomness.'],
  ['block-difficulty', 'block.difficulty is the block seed: known in advance, not secure randomness.'],
  ['block-basefee', 'block.basefee is zero.'],
  ['block-blobbasefee', 'block.blobbasefee is zero.'],
  ['block-gaslimit', 'block.gaslimit is the group size times 700.'],
  ['block-coinbase', 'block.coinbase is the zero address.'],
  ['tx-gasprice', 'tx.gasprice is the transaction fee in microAlgos.'],
  ['address-balance-units', 'address.balance is in microAlgos, not wei.'],
  ['gasleft', 'gasleft() is the remaining opcode budget.'],
  ['low-level-call-outcome', 'A failed low-level call aborts the whole transaction: false never comes back.'],
  ['try-catch', 'catch clauses are dropped: a failed inner call aborts the outer one.'],
  ['staticcall', 'Static calls are ordinary inner calls, not enforced read-only.'],
  ['msg-value-units', 'msg.value is in microAlgos, not wei.'],
  ['call-gas', 'A call\'s gas option is evaluated and ignored.'],
];

export type SolFlags = {
  optimizationLevel: 0 | 1 | 2;
  revertStrings: 'default' | 'strip';
  storageHash: 'keccak' | 'sha256';
  contractAbi: 'arc4' | 'evm';
  events: 'arc28' | 'evm';
  /** function name → opcode budget to ensure at its start */
  ensureBudget: Record<string, number>;
  allowDivergence: string[];
};
export const SOL_DEFAULTS: SolFlags = {
  optimizationLevel: 2, revertStrings: 'default', storageHash: 'keccak', contractAbi: 'arc4', events: 'arc28', ensureBudget: {}, allowDivergence: [],
};
export type TsFlags = { optimizationLevel: 0 | 1 | 2 };
export const TS_DEFAULTS: TsFlags = { optimizationLevel: 1 };

const oneOf = <T>(what: string, v: unknown, allowed: readonly T[], fallback: T): T => {
  if (v === undefined) return fallback;
  if (!allowed.includes(v as T)) throw new Error(`${what}: one of ${allowed.join(', ')}`);
  return v as T;
};

/** Reads flags from untrusted input. Unknown keys are refused, not ignored. */
export function readSolFlags(input: Record<string, unknown>): SolFlags {
  const known = Object.keys(SOL_DEFAULTS);
  for (const k of Object.keys(input)) if (!known.includes(k)) throw new Error(`unknown compiler option "${k}"`);
  const budget: Record<string, number> = {};
  const eb = input.ensureBudget ?? {};
  if (!eb || typeof eb !== 'object' || Array.isArray(eb)) throw new Error('ensureBudget: an object of function name to budget');
  for (const [fn, n] of Object.entries(eb as Record<string, unknown>)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*(\([A-Za-z0-9_,\[\]]*\))?$/.test(fn)) throw new Error(`ensureBudget: "${fn}" is not a function name`);
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 700 * 16 * 16) throw new Error(`ensureBudget ${fn}: a whole number of opcodes`);
    budget[fn] = n as number;
  }
  const div = input.allowDivergence ?? [];
  if (!Array.isArray(div)) throw new Error('allowDivergence: a list of names');
  const names = DIVERGENCES.map(([n]) => n);
  for (const d of div) if (!names.includes(d as string)) throw new Error(`allowDivergence: "${String(d)}" is not a divergence this page offers`);
  return {
    optimizationLevel: oneOf('optimizationLevel', input.optimizationLevel, [0, 1, 2] as const, SOL_DEFAULTS.optimizationLevel),
    revertStrings: oneOf('revertStrings', input.revertStrings, ['default', 'strip'] as const, SOL_DEFAULTS.revertStrings),
    storageHash: oneOf('storageHash', input.storageHash, ['keccak', 'sha256'] as const, SOL_DEFAULTS.storageHash),
    contractAbi: oneOf('contractAbi', input.contractAbi, ['arc4', 'evm'] as const, SOL_DEFAULTS.contractAbi),
    events: oneOf('events', input.events, ['arc28', 'evm'] as const, SOL_DEFAULTS.events),
    ensureBudget: budget,
    allowDivergence: [...new Set(div as string[])].sort(),
  };
}

/** The options as puya-sol takes them. Defaults are left out, so equal settings give equal lists. */
export function solArgv(f: SolFlags): string[] {
  const a: string[] = [];
  if (f.optimizationLevel !== 2) a.push('--optimization-level', String(f.optimizationLevel));
  if (f.revertStrings !== 'default') a.push('--revert-strings', f.revertStrings);
  if (f.storageHash !== 'keccak') a.push('--storage-hash', f.storageHash);
  if (f.contractAbi !== 'arc4') a.push('--contract-abi', f.contractAbi);
  if (f.events !== 'arc28') a.push('--events', f.events);
  for (const fn of Object.keys(f.ensureBudget).sort()) a.push('--ensure-budget', `${fn}:${f.ensureBudget[fn]}`);
  for (const d of f.allowDivergence) a.push('--allow-divergence', d);
  return a;
}

export function readTsFlags(input: Record<string, unknown>): TsFlags {
  for (const k of Object.keys(input)) if (k !== 'optimizationLevel') throw new Error(`unknown compiler option "${k}"`);
  return { optimizationLevel: oneOf('optimizationLevel', input.optimizationLevel, [0, 1, 2] as const, TS_DEFAULTS.optimizationLevel) };
}
export const tsArgv = (f: TsFlags): string[] => ['--optimization-level', String(f.optimizationLevel)];

/** A logic signature is always built under the ARC-4 profile: its arguments and account reads do not compile under the EVM one. */
export function flagsForMode(mode: ModeId, f: SolFlags): SolFlags {
  return mode === 'logicsig-account' || mode === 'logicsig-delegated' ? { ...f, contractAbi: 'arc4', events: 'arc28', storageHash: 'keccak', ensureBudget: {} } : f;
}

// ── source files ─────────────────────────────────────────────────────────────
export const MAX_FILES = 64;
export const MAX_SOURCE_BYTES = 1_000_000;
const PATH = /^[A-Za-z0-9_@][A-Za-z0-9_@.\/-]*$/;

/** Refuses any path that could leave the work directory or shadow the compiler's own library. */
export function checkSources(sources: unknown, entry: unknown, ext: '.sol' | '.algo.ts'): asserts sources is Record<string, string> {
  if (!sources || typeof sources !== 'object' || Array.isArray(sources)) throw new Error('sources: an object of path to text');
  const paths = Object.keys(sources);
  if (!paths.length) throw new Error('sources: nothing to compile');
  if (paths.length > MAX_FILES) throw new Error(`sources: at most ${MAX_FILES} files`);
  let total = 0;
  for (const p of paths) {
    const text = (sources as Record<string, unknown>)[p];
    if (typeof text !== 'string') throw new Error(`${p}: not text`);
    total += text.length;
    const allowed = ext === '.sol' ? p.endsWith('.sol') : p.endsWith('.ts');
    if (!PATH.test(p) || !allowed || p.length > 200) throw new Error(`${p}: not an allowed file name`);
    if (p.split('/').some((s) => s === '..' || s === '.' || s === '')) throw new Error(`${p}: a path may not climb or repeat a slash`);
    // Only the compiler's bundled libs/AVM.sol is treated as intrinsics; a copy compiles to bodies that revert.
    if (p === 'libs' || p.startsWith('libs/')) throw new Error(`${p}: libs/ is the compiler's own library and cannot be supplied`);
  }
  if (total > MAX_SOURCE_BYTES) throw new Error('sources: too large');
  if (typeof entry !== 'string' || !paths.includes(entry) || !entry.endsWith(ext)) throw new Error(`entry: one of the sources, ending in ${ext}`);
}
