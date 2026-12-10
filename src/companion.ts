// The page's side of the companion: three requests, to the origin the page itself came from.
import type { Gathered, Language } from '../shared/imports.ts';
import type { CompileRequest, CompileResult, Health } from '../shared/types.ts';

async function ask<T>(path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('The companion is not answering. Start it in the repository with "npm start" (or "npm run companion" beside "npm run dev").');
  }
  const text = await r.text();
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error(r.status === 404 || r.status === 502 || r.status === 504 ? 'The companion is not answering. Start it in the repository with "npm start" (or "npm run companion" beside "npm run dev").' : `The companion answered ${r.status} with something that is not JSON.`); }
  if (!r.ok) throw new Error((json as { error?: string }).error ?? `The companion answered ${r.status}.`);
  return json as T;
}

export const health = (): Promise<Health> => ask<Health>('health');
export const compileSol = (req: CompileRequest): Promise<CompileResult> => ask<CompileResult>('compile-sol', req);
export const compileTs = (req: CompileRequest): Promise<CompileResult> => ask<CompileResult>('compile-ts', req);

export type LibraryFile = { path: string; language: Language; contracts: string[]; bytes: number };
export type LibraryListing = { name: string; about: string; files: LibraryFile[]; truncated: boolean };
/** Folders of contracts on this machine the companion offers, read-only. */
export const listLibraries = (): Promise<{ libraries: LibraryListing[] }> => ask('library');
/** One contract from a library, with every file it imports. */
export const librarySource = (name: string, path: string): Promise<Gathered & { library: string; from: string }> =>
  ask(`library/source?name=${encodeURIComponent(name)}&path=${encodeURIComponent(path)}`);
