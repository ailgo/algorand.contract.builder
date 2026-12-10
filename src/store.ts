// What survives a reload: the current work, a short history, and share links. All of it stays in
// this browser; a share link carries its content in the URL fragment, which is never sent to a server.

export type Work = { mode: string; kind: string; advanced: boolean; source: string; opts: Record<string, unknown>; flags: Record<string, unknown> };
export type HistoryEntry = Work & { at: number; title: string };

const WORK = 'algorand.contract.builder:work:v1';
const HISTORY = 'algorand.contract.builder:history:v1';
const MAX_HISTORY = 30;
const MAX_SHARE = 200_000;

const b64url = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string): Uint8Array => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function isWork(v: unknown): v is Work {
  if (!isObj(v)) return false;
  return typeof v.mode === 'string' && typeof v.kind === 'string' && typeof v.advanced === 'boolean' && typeof v.source === 'string' && isObj(v.opts) && isObj(v.flags);
}
const pickWork = (w: Work): Work => ({ mode: w.mode, kind: w.kind, advanced: w.advanced, source: w.source, opts: w.opts, flags: w.flags });

export function encodeShare(w: Work): string {
  return 'v1.' + b64url(new TextEncoder().encode(JSON.stringify(pickWork(w))));
}
export function decodeShare(s: string): Work | null {
  if (!s.startsWith('v1.') || s.length > MAX_SHARE) return null;
  try {
    const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(unb64url(s.slice(3))));
    return isWork(v) ? pickWork(v) : null;
  } catch { return null; }
}

function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
}
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or disabled: work continues unsaved */ }
}

export const loadWork = (): Work | null => { const w = read<unknown>(WORK, null); return isWork(w) ? w : null; };
export const saveWork = (w: Work): void => write(WORK, w);

export const loadHistory = (): HistoryEntry[] => read<HistoryEntry[]>(HISTORY, []).filter(isWork);
export function pushHistory(w: Work, title: string): void {
  const list = loadHistory();
  const last = list[0];
  if (last && JSON.stringify(pickWork(last)) === JSON.stringify(pickWork(w))) return;
  list.unshift({ ...w, at: Date.now(), title });
  write(HISTORY, list.slice(0, MAX_HISTORY));
}
export const clearHistory = (): void => write(HISTORY, []);

// ── what was sent ────────────────────────────────────────────────────────────
export type Tx = { id: string; network: string; what: string; at: number; status: 'sent' | 'confirmed' | 'failed'; appId?: string; assetId?: string; address?: string };
const TXS = 'algorand.contract.builder:txs:v1';
const MAX_TXS = 200;
const isTx = (v: unknown): v is Tx => isObj(v) && typeof v.id === 'string' && typeof v.network === 'string' && typeof v.what === 'string';
export const loadTxs = (): Tx[] => read<Tx[]>(TXS, []).filter(isTx);
export const saveTxs = (list: Tx[]): void => write(TXS, list.slice(0, MAX_TXS));
export function recordTx(t: Tx): void { saveTxs([t, ...loadTxs().filter((x) => x.id !== t.id)]); }

// ── applications this browser knows ──────────────────────────────────────────
/** An application to call: where it is and its ARC-56 description. */
export type Known = { name: string; network: string; appId: string; arc56: unknown; compiler: string; at: number };
const APPS = 'algorand.contract.builder:apps:v1';
const isKnown = (v: unknown): v is Known => isObj(v) && typeof v.name === 'string' && typeof v.network === 'string' && typeof v.appId === 'string' && isObj(v.arc56);
export const loadApps = (): Known[] => read<Known[]>(APPS, []).filter(isKnown);
export function rememberApp(k: Known): void { write(APPS, [k, ...loadApps().filter((x) => !(x.network === k.network && x.appId === k.appId))].slice(0, 50)); }
export function forgetApp(network: string, appId: string): void { write(APPS, loadApps().filter((x) => !(x.network === network && x.appId === appId))); }

/** Applications this browser created, by network and approval program: so a deploy that stopped half way can go on. */
export type Deployment = { key: string; appId: string; constructed: boolean; name: string; at: number };
const DEPLOYS = 'algorand.contract.builder:deploys:v1';
const isDeployment = (v: unknown): v is Deployment => isObj(v) && typeof v.key === 'string' && typeof v.appId === 'string' && /^\d+$/.test(v.appId);
export const loadDeployments = (): Deployment[] => read<Deployment[]>(DEPLOYS, []).filter(isDeployment);
export function saveDeployment(d: Deployment): void { write(DEPLOYS, [d, ...loadDeployments().filter((x) => x.key !== d.key)].slice(0, 100)); }
