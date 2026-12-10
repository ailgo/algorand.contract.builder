// One compile, in its own directory, as one child process given a list of arguments and no shell.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT } from './toolchain.ts';
import type { Diagnostic } from '../shared/types.ts';

export const TIMEOUT_MS = Number(process.env.ACB_TIMEOUT_MS) || 180_000;
const MAX_OUTPUT = 2_000_000;

export type Work = { dir: string; src: string; out: string; done: () => void };
/** A fresh directory under .acb/work with the sources written to src/. It is inside the repository so a TypeScript compile resolves this repository's packages. */
export function workDir(sources: Record<string, string>): Work {
  const base = join(ROOT, '.acb', 'work');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, 'c-'));
  const src = join(dir, 'src');
  const out = join(dir, 'out');
  mkdirSync(out, { recursive: true });
  for (const [path, text] of Object.entries(sources)) {
    const to = join(src, path);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, text);
  }
  return { dir, src, out, done: () => { if (!process.env.ACB_KEEP) rmSync(dir, { recursive: true, force: true }); } };
}

export type Ran = { exit: number; stdout: string; stderr: string; timedOut: boolean };
export function runTool(bin: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<Ran> {
  return new Promise((resolve) => {
    // A minimal environment: the compilers need a PATH and a HOME, and nothing else of ours.
    const child = spawn(bin, args, {
      cwd, shell: false, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? cwd, LANG: 'C.UTF-8', ...env },
    });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', (d: Buffer) => { if (stdout.length < MAX_OUTPUT) stdout += d.toString(); });
    child.stderr.on('data', (d: Buffer) => { if (stderr.length < MAX_OUTPUT) stderr += d.toString(); });
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ } }, TIMEOUT_MS);
    child.on('error', (e) => { clearTimeout(timer); resolve({ exit: 127, stdout, stderr: stderr + String(e), timedOut }); });
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ exit: code ?? (signal ? 128 : 1), stdout, stderr, timedOut }); });
  });
}

/** Every regular file directly in `dir`, by name. */
export function readOut(dir: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const walk = (at: string, prefix: string): void => {
    for (const name of readdirSync(at)) {
      const p = join(at, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p, `${prefix}${name}/`);
      else if (st.isFile() && st.size < 8_000_000) files.set(`${prefix}${name}`, new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir, '');
  return files;
}

/** Compiler output as messages: a line that names its severity starts one, the lines after it belong to it. */
export function diagnostics(text: string, hide: string[] = []): Diagnostic[] {
  const out: Diagnostic[] = [];
  let clean = text;
  for (const h of hide) clean = clean.split(h).join('');
  for (const line of clean.split('\n')) {
    if (!line.trim()) continue;
    const m = /\b(error|warning|info|note|debug)\b\s*:/i.exec(line);
    if (m && m.index < 200) {
      const sev = m[1].toLowerCase();
      out.push({ severity: sev === 'error' ? 'error' : sev === 'warning' ? 'warning' : 'info', message: line.trim() });
    } else if (out.length) out[out.length - 1].message += `\n${line.trimEnd()}`;
    else out.push({ severity: 'info', message: line.trim() });
  }
  return out;
}

let queue: Promise<unknown> = Promise.resolve();
/** One compile at a time: the backend is heavy and this is one person's machine. */
export function queued<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}
