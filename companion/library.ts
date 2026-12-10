// Libraries: folders of contracts on this machine the page may import from, read-only. They are
// named in libraries.json (committed), in ACB_LIBRARIES ("Name=path;Name=path") and by --library;
// a folder that does not exist is left out. Nothing is copied into this repository: a contract is
// read when it is imported, with the files it imports, and only from inside its library's folder.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { contractsIn, gather, languageOf, normal, type Gathered, type Language } from '../shared/imports.ts';
import { ROOT } from './toolchain.ts';

export type Library = { name: string; path: string; about: string };
export type LibraryFile = { path: string; language: Language; contracts: string[]; bytes: number };
export type LibraryListing = { name: string; about: string; files: LibraryFile[]; truncated: boolean };

const SKIP = new Set(['node_modules', 'artifacts', 'dist', 'build', 'out', 'cache', 'lib', 'testkit']);
const MAX_LISTED = 400;
const expand = (p: string): string => resolve(p.replace(/^~(?=$|\/)/, homedir()));

/** The configured libraries whose folders exist, by name; a later entry with the same name wins. */
export function libraries(extra: string[] = []): Library[] {
  const all: Library[] = [];
  const file = join(ROOT, 'libraries.json');
  if (existsSync(file)) {
    try {
      const j = JSON.parse(readFileSync(file, 'utf8')) as { libraries?: { name?: unknown; path?: unknown; about?: unknown }[] };
      for (const l of j.libraries ?? []) if (typeof l.name === 'string' && typeof l.path === 'string') all.push({ name: l.name, path: expand(l.path), about: typeof l.about === 'string' ? l.about : '' });
    } catch { /* a broken file names nothing */ }
  }
  for (const spec of [...(process.env.ACB_LIBRARIES ?? '').split(';'), ...extra]) {
    const i = spec.indexOf('=');
    if (i > 0) all.push({ name: spec.slice(0, i).trim(), path: expand(spec.slice(i + 1).trim()), about: '' });
  }
  const byName = new Map<string, Library>();
  for (const l of all) if (/^[\w .-]{1,40}$/.test(l.name) && existsSync(l.path) && statSync(l.path).isDirectory()) byName.set(l.name, l);
  return [...byName.values()];
}

/** The contract files in a library: each .algo.ts or .sol file that declares a contract. */
export function listLibrary(l: Library): LibraryListing {
  const files: LibraryFile[] = [];
  let truncated = false;
  const root = realpathSync(l.path);
  // Only what is inside the folder: a link that leads out of it is not followed.
  const inside = (full: string): boolean => { try { const r = realpathSync(full); return r === root || r.startsWith(root + sep); } catch { return false; } };
  const walk = (dir: string, rel: string, depth: number): void => {
    if (depth > 6 || truncated) return;
    let names: string[];
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) {
      if (n.startsWith('.') || SKIP.has(n)) continue;
      const full = join(dir, n);
      if (!inside(full)) continue;
      let st;
      try { st = statSync(full); } catch { continue; }
      const r = rel ? `${rel}/${n}` : n;
      if (st.isDirectory()) { walk(full, r, depth + 1); continue; }
      const language = languageOf(n);
      if (!language || (language === 'typescript' && !n.endsWith('.algo.ts')) || st.size > 1_000_000) continue;
      const contracts = contractsIn(readFileSync(full, 'utf8'), language);
      if (!contracts.length) continue;
      if (files.length >= MAX_LISTED) { truncated = true; return; }
      files.push({ path: r, language, contracts, bytes: st.size });
    }
  };
  walk(root, '', 0);
  return { name: l.name, about: l.about, files, truncated };
}

/** One contract and the files it imports, from inside its library's folder and nowhere else. */
export function fromLibrary(l: Library, path: string): Gathered & { library: string; from: string } {
  const p = normal(path);
  if (p === null || !languageOf(p)) throw new Error('path: a .sol or .algo.ts file inside the library');
  const root = realpathSync(l.path);
  const read = (rel: string): string | null => {
    const full = join(root, rel);
    if (!existsSync(full)) return null;
    // A link that leads out of the folder is not followed.
    const real = realpathSync(full);
    if (real !== root && !real.startsWith(root + sep)) return null;
    return statSync(real).isFile() ? readFileSync(real, 'utf8') : null;
  };
  const g = gather(p, read);
  return { ...g, library: l.name, from: p };
}
