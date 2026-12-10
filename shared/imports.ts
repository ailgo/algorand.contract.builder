// What a contract needs from the files around it. From an entry file, follow every relative import
// (Algorand TypeScript `from '../x.algo'`, Solidity `import "./A.sol"`) and gather the files it
// reaches, keyed by their path from the folder that holds them all. Package imports
// (`@algorandfoundation/...`) and the compiler's own `libs/` are left to the compiler.
// Pure: the caller supplies `read`, so the page, the companion and acb all resolve the same way.

export type Language = 'typescript' | 'solidity';
export type Gathered = { entry: string; sources: Record<string, string>; language: Language; skipped: string[] };

export const languageOf = (path: string): Language | null => (/\.algo\.ts$/.test(path) || /\.ts$/.test(path) ? 'typescript' : /\.sol$/.test(path) ? 'solidity' : null);

/** The relative specifiers a source imports, in order, each once. */
export function importsOf(source: string, language: Language): string[] {
  // Comments first, so a commented-out import is not followed.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const found: string[] = [];
  const re = language === 'typescript'
    ? /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g
    : /\bimport\s+(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const m of code.matchAll(re)) if (!found.includes(m[1])) found.push(m[1]);
  return found.filter((s) => s.startsWith('./') || s.startsWith('../'));
}

/** `a/b/../c` → `a/c`; null when it climbs above the start. */
export function normal(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (!out.length) return null; out.pop(); } else out.push(part);
  }
  return out.join('/');
}
const dirOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** The files a specifier may name: TypeScript drops extensions, so `x.algo` may be `x.algo.ts`. */
function candidates(spec: string, language: Language): string[] {
  if (language === 'solidity') return [spec];
  if (/\.ts$/.test(spec)) return [spec];
  return [`${spec}.ts`, `${spec}.algo.ts`, `${spec}/index.ts`, spec.replace(/\.js$/, '.ts')];
}

/**
 * Every file the entry reaches through relative imports. `read` takes a path (from wherever the caller
 * roots it, '/'-separated) and gives its text, or null when there is no such file. Paths in the result
 * are relative to the deepest folder that holds them all; the entry is renamed to match.
 */
export function gather(entry: string, read: (path: string) => string | null, o: { maxFiles?: number; maxBytes?: number } = {}): Gathered {
  const language = languageOf(entry);
  if (!language) throw new Error(`${entry}: a .sol or .algo.ts file`);
  const start = normal(entry);
  if (start === null) throw new Error(`${entry}: not a path inside the folder`);
  const maxFiles = o.maxFiles ?? 64, maxBytes = o.maxBytes ?? 1_000_000;
  const found = new Map<string, string>();
  const skipped: string[] = [];
  let bytes = 0;
  const visit = (path: string): void => {
    if (found.has(path)) return;
    const text = read(path);
    if (text === null) throw new Error(`${path}: not found`);
    bytes += text.length;
    if (found.size + 1 > maxFiles) throw new Error(`more than ${maxFiles} files are imported`);
    if (bytes > maxBytes) throw new Error('the imported files are too large');
    found.set(path, text);
    for (const spec of importsOf(text, language)) {
      const base = normal(`${dirOf(path)}/${spec}`);
      if (base === null) throw new Error(`${path} imports ${spec}, which is outside the folder`);
      if (language === 'solidity' && (base === 'libs/AVM.sol' || base.startsWith('libs/'))) { skipped.push(spec); continue; }
      const hit = candidates(base, language).map(normal).find((c): c is string => c !== null && read(c) !== null);
      if (!hit) throw new Error(`${path} imports ${spec}, and no such file is in the folder`);
      visit(hit);
    }
  };
  visit(start);
  // Root the result at the deepest common folder, so the paths say only what is needed.
  const dirs = [...found.keys()].map((p) => dirOf(p).split('/').filter(Boolean));
  let common = dirs[0];
  for (const d of dirs.slice(1)) { let i = 0; while (i < common.length && i < d.length && common[i] === d[i]) i++; common = common.slice(0, i); }
  const cut = common.length ? `${common.join('/')}/` : '';
  const sources: Record<string, string> = {};
  for (const [p, t] of found) sources[p.slice(cut.length)] = t;
  return { entry: start.slice(cut.length), sources, language, skipped };
}

/** The contracts a source declares: the classes that extend a contract, or Solidity's contracts. */
export function contractsIn(source: string, language: Language): string[] {
  const re = language === 'typescript' ? /\bexport\s+(?:default\s+)?class\s+(\w+)\s+extends\s+(?:arc4\.)?(?:Contract|BaseContract|LogicSig)\b/g : /^\s*(?:abstract\s+)?contract\s+(\w+)/gm;
  return [...source.matchAll(re)].map((m) => m[1]);
}
