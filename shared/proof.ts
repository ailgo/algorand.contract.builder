// A proof: sources, the options they were compiled with, the compiler that compiled them, and the
// SHA-256 of every program that came out. Nothing in a proof is trusted. It is checked by compiling
// its sources again on this machine and comparing.
import { sameBytes, fromBase64 } from './hash.ts';
import type { Artifact, CompileResult, ModeId, Program, ToolchainId } from './types.ts';

export type Pinned = { contract: string; file: 'approval.bin' | 'clear.bin' | 'bin'; sha256: string; size: number };
export type Proof = {
  format: 'algorand.contract.builder/proof/1';
  id: string; title: string; about: string;
  mode: ModeId; entry: string;
  sources: Record<string, string>;
  flags: Record<string, unknown>;
  toolchain: ToolchainId;
  programs: Pinned[];
  docs?: { title: string; content: string }[];
  /** Where it is live, as its publisher says. Checked against the chain, never believed. */
  record?: { network: string; appId?: string; address?: string; note?: string }[];
  provenance?: string;
};

export function programsOf(artifacts: Artifact[]): Pinned[] {
  const out: Pinned[] = [];
  const pin = (contract: string, file: Pinned['file'], p: Program): void => { out.push({ contract, file, sha256: p.sha256, size: p.size }); };
  for (const a of artifacts) {
    if (a.kind === 'app') { pin(a.name, 'approval.bin', a.approval); pin(a.name, 'clear.bin', a.clear); }
    else pin(a.name, 'bin', a.program);
  }
  return out;
}

export function makeProof(a: { id: string; title: string; about: string; mode: ModeId; entry: string; sources: Record<string, string>; flags: Record<string, unknown>; result: CompileResult }): Proof {
  if (!a.result.ok || !a.result.toolchain) throw new Error('Only a successful compile can be pinned.');
  return { format: 'algorand.contract.builder/proof/1', id: a.id, title: a.title, about: a.about, mode: a.mode, entry: a.entry, sources: a.sources, flags: a.flags, toolchain: a.result.toolchain, programs: programsOf(a.result.artifacts) };
}

export function isProof(v: unknown): v is Proof {
  const p = v as Proof;
  return !!p && typeof p === 'object' && p.format === 'algorand.contract.builder/proof/1' && typeof p.entry === 'string'
    && !!p.sources && typeof p.sources === 'object' && Array.isArray(p.programs) && !!p.toolchain && typeof p.toolchain === 'object';
}

export type Verified = Pinned & { got: string | null; ok: boolean };
export type Check = {
  /** Every pinned program came out of this compile, byte for byte. */
  ok: boolean;
  programs: Verified[];
  /** The compiler on this machine is the one the proof names. When it is not, a mismatch says nothing about the source. */
  sameCompiler: boolean;
  compilerNote: string;
};
export const sameToolchain = (a: ToolchainId, b: ToolchainId | null): boolean =>
  !!b && a.compiler === b.compiler && a.version === b.version && (a.puya ?? '') === (b.puya ?? '') && (a.solc ?? '') === (b.solc ?? '');

/** Compares what the proof pins with what a fresh compile of its sources produced. */
export function checkProof(proof: Proof, result: CompileResult): Check {
  const got = new Map(programsOf(result.artifacts).map((p) => [`${p.contract}/${p.file}`, p.sha256]));
  const programs = proof.programs.map((p): Verified => {
    const g = got.get(`${p.contract}/${p.file}`) ?? null;
    return { ...p, got: g, ok: g === p.sha256 };
  });
  const same = sameToolchain(proof.toolchain, result.toolchain);
  return {
    ok: result.ok && programs.length > 0 && programs.every((p) => p.ok), programs, sameCompiler: same,
    compilerNote: same ? '' : `The proof was made with ${proof.toolchain.compiler} ${proof.toolchain.version.slice(0, 12)}; this machine has ${result.toolchain ? `${result.toolchain.compiler} ${result.toolchain.version.slice(0, 12)}` : 'no compiler'}.`,
  };
}

export type LiveApp = { approval: Uint8Array; clear: Uint8Array; extraPages: number; schema: { globalInts: number; globalBytes: number; localInts: number; localBytes: number } };
export type LiveCheck = { approval: boolean; clear: boolean; ok: boolean; note: string };
/** Is the application on the chain the one this artifact describes? Bytes are compared, not hashes of hashes. */
export function checkLive(artifact: Artifact, live: LiveApp): LiveCheck {
  if (artifact.kind !== 'app') return { approval: false, clear: false, ok: false, note: 'Not an application.' };
  // An application built as two programs runs its runtime program once the constructor has installed it.
  const sets = [{ what: 'the compiled programs', a: artifact.approval, c: artifact.clear }, ...(artifact.runtime ? [{ what: 'the runtime programs', a: artifact.runtime.approval, c: artifact.runtime.clear }] : [])];
  for (const s of sets) {
    const approval = sameBytes(fromBase64(s.a.b64), live.approval);
    const clear = sameBytes(fromBase64(s.c.b64), live.clear);
    if (approval && clear) return { approval, clear, ok: true, note: `The application on the chain is ${s.what}, byte for byte.` };
  }
  const approval = sameBytes(fromBase64(artifact.approval.b64), live.approval);
  const clear = sameBytes(fromBase64(artifact.clear.b64), live.clear);
  return { approval, clear, ok: false, note: `Different: the ${[!approval && 'approval', !clear && 'clear'].filter(Boolean).join(' and ')} program on the chain is not what this source compiles to.` };
}
