// Where in a contract a failure happened. The network names a program counter; the node that
// assembles the program's TEAL returns a map from counter to line; the line's enclosing block
// names the function, as the compiler labelled it ("// Counter.sol:Counter.increment(...)").
// puya-sol writes no map to Solidity lines, so this is as near to the source as it goes.
import algosdk from 'algosdk';

export type Where = { line: number; text: string; fn: string | null; method: string | null; message: string | null; source?: { file: string; line: number; code: string } | null };

/** The counter a failure names, from an algod message ("pc=92" or "pc 92"). */
export function pcOf(failure: string): number | null {
  const m = /\bpc[= ](\d+)/.exec(failure);
  return m ? Number(m[1]) : null;
}

/** The compiler's label for the function a TEAL line is in: the nearest "// <file>:<Contract>.<fn>" heading above it. */
export function functionAt(teal: string, line: number): string | null {
  const lines = teal.split('\n');
  for (let i = Math.min(line, lines.length - 1); i >= 0; i--) {
    const m = /^\/\/ ([^\s:]+):([\w$]+\.[\w$]+\(.*?\))(?:\s*->.*)?:?$/.exec(lines[i].trim());
    if (m) return m[2];
  }
  return null;
}

/**
 * The ARC-4 method whose route a line is in, from the block labels the compiler writes
 * ("main_increment_route@11"), when the method was inlined into the program's entry.
 */
export function methodAt(teal: string, line: number): string | null {
  const lines = teal.split('\n');
  for (let i = Math.min(line, lines.length - 1); i >= 0; i--) {
    const t = lines[i].trim();
    if (t.startsWith('// ') && /\.\w+\(/.test(t)) return null;
    const m = /^main_(.+)_route@\d+:$/.exec(t);
    if (m) return m[1];
    if (/^main:$/.test(t)) return null;
  }
  return null;
}
/**
 * The source line a TEAL line came from, where the compiler wrote one: puya-ts puts
 * "// src/<file>:<line>" and the source text above the instructions of each line. puya-sol does not.
 */
export function sourceAt(teal: string, line: number): { file: string; line: number; code: string } | null {
  const lines = teal.split('\n');
  for (let i = Math.min(line, lines.length - 1); i >= 0; i--) {
    const t = lines[i].trim();
    if (/^[\w.@$-]+:$/.test(t) || t.startsWith('// ') && /\) -> /.test(t)) return null;
    const m = /^\/\/ (?:src\/)?([\w./-]+\.algo\.ts):(\d+)$/.exec(t);
    if (m) return { file: m[1].split('/').pop()!, line: Number(m[2]), code: (lines[i + 1] ?? '').trim().replace(/^\/\/ ?/, '') };
  }
  return null;
}
/** A TEAL line and its function, for a program counter, given the node's source map for that TEAL. */
export function whereFrom(teal: string, map: { version: number; sources: string[]; names: string[]; mappings: string }, pc: number): Where | null {
  const loc = new algosdk.ProgramSourceMap(map).getLocationForPc(pc);
  if (!loc) return null;
  const text = (teal.split('\n')[loc.line] ?? '').trim();
  const message = /\/\/ (.+)$/.exec(text)?.[1] ?? null;
  return { line: loc.line + 1, text, fn: functionAt(teal, loc.line), method: methodAt(teal, loc.line), source: sourceAt(teal, loc.line), message: message && !/^(method |")/.test(message) ? message : null };
}

/** One sentence: in which function, at which TEAL line, with what the compiler said there. */
export function sayWhere(w: Where): string {
  const own = w.fn?.replace(/^[\w$]+\./, '') ?? null;
  const fn = w.method ? `in ${w.method}` : own && !/^(approval|clear)_program\(/.test(own) ? `in ${own}` : 'in the program\'s entry';
  if (w.source) return `${w.source.file} line ${w.source.line}: ${w.source.code} (TEAL line ${w.line}: ${w.text})`;
  return `${fn}, TEAL line ${w.line}: ${w.text}`;
}
