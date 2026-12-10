// Turns the files a compile leaves behind into artifacts. Pure: the caller reads the files.
import { sha256Hex, toBase64 } from './hash.ts';
import { APP_LIMIT, LSIG_LIMIT, extraPagesFor } from './limits.ts';
import type { AppArtifact, Arc56, Artifact, Compiler, LsigArtifact, Program, Schema } from './types.ts';

export type Files = Map<string, Uint8Array>;
const text = (b: Uint8Array | undefined): string => (b ? new TextDecoder().decode(b) : '');
async function program(bytes: Uint8Array): Promise<Program> {
  return { b64: toBase64(bytes), size: bytes.length, sha256: await sha256Hex(bytes) };
}

export function schemaOf(arc56: Arc56 | null): Schema {
  const s = arc56?.state?.schema;
  return { globalInts: s?.global?.ints ?? 0, globalBytes: s?.global?.bytes ?? 0, localInts: s?.local?.ints ?? 0, localBytes: s?.local?.bytes ?? 0 };
}

const SOL_ARC4: Record<string, string> = { address: 'address', bool: 'bool', string: 'string', bytes: 'byte[]', byte: 'byte' };
/** How a Solidity parameter type appears as an ARC-4 argument. */
export function solToArc4(t: string): string {
  const arr = /^(.*)\[(\d*)\]$/.exec(t);
  if (arr) return `${solToArc4(arr[1])}[${arr[2]}]`;
  if (SOL_ARC4[t]) return SOL_ARC4[t];
  let m = /^u?int(\d*)$/.exec(t);
  if (m) { const bits = Number(m[1] || 256); return t.startsWith('u') ? `uint${bits <= 64 ? 64 : bits}` : `uint${bits <= 64 ? 64 : bits}`; }
  m = /^bytes(\d+)$/.exec(t);
  if (m) return `byte[${m[1]}]`;
  return t;
}
/** The parameters of the entry function of logic signature `name`, read from its source. */
export function lsigEntryArgs(source: string, name: string): { name: string; type: string }[] {
  const at = new RegExp(`\\bcontract\\s+${name}\\b`).exec(source);
  const body = at ? source.slice(at.index) : source;
  const fns = [...body.matchAll(/\bfunction\s+\w+\s*\(([^)]*)\)([^{;]*)/g)];
  const entry = fns.find((f) => /\blogicsig\b/.test(f[2])) ?? fns.find((f) => /\b(external|public)\b/.test(f[2]) && /returns\s*\(\s*bool\s*\)/.test(f[2]));
  if (!entry || !entry[1].trim()) return [];
  return entry[1].split(',').map((p, i) => {
    const words = p.trim().split(/\s+/).filter((w) => !['memory', 'calldata', 'storage'].includes(w));
    return { name: words[1] ?? `arg${i}`, type: solToArc4(words[0]) };
  });
}

/** Every program in `files`, named `<C>.approval.bin` + `<C>.clear.bin` (an application) or `<C>.bin` (a logic signature). */
export async function readArtifacts(files: Files, compiler: Compiler, sources: Record<string, string> = {}): Promise<Artifact[]> {
  const out: Artifact[] = [];
  const names = [...files.keys()].sort();
  for (const f of names) {
    const app = /^(.+)\.approval\.bin$/.exec(f);
    if (app && !app[1].endsWith('__runtime')) {
      const name = app[1];
      const approval = files.get(f)!;
      const clear = files.get(`${name}.clear.bin`);
      if (!clear) continue;
      let arc56: Arc56 | null = null;
      try { arc56 = JSON.parse(text(files.get(`${name}.arc56.json`))) as Arc56; } catch { arc56 = null; }
      const rtA = files.get(`${name}__runtime.approval.bin`);
      const rtC = files.get(`${name}__runtime.clear.bin`);
      const total = approval.length + clear.length;
      const a: AppArtifact = {
        kind: 'app', name, compiler,
        approval: await program(approval), clear: await program(clear), arc56,
        schema: schemaOf(arc56),
        extraPages: extraPagesFor(approval.length, clear.length), totalSize: total, overLimit: total > APP_LIMIT,
        teal: { approval: text(files.get(`${name}.approval.teal`)), clear: text(files.get(`${name}.clear.teal`)) },
        ...(rtA && rtC ? { runtime: { approval: await program(rtA), clear: await program(rtC) } } : {}),
      };
      out.push(a);
      continue;
    }
    const lsig = /^([^.]+)\.bin$/.exec(f);
    if (lsig) {
      const name = lsig[1];
      const bytes = files.get(f)!;
      const src = Object.values(sources).find((s) => new RegExp(`\\bcontract\\s+${name}\\b`).test(s)) ?? '';
      const l: LsigArtifact = {
        kind: 'lsig', name, compiler, program: await program(bytes), teal: text(files.get(`${name}.teal`)),
        overLimit: bytes.length > LSIG_LIMIT, entryArgs: lsigEntryArgs(src, name),
      };
      out.push(l);
    }
  }
  return out;
}
