// Parsec: the desktop wallet, reached over Parsec Connect, a JSON-RPC 2.0 socket it opens on this
// machine while it is unlocked. Written against the wallet's own server (parsec_connect/server.rs);
// docs/parsec.md says what that server offers and what it does not.
//
// Parsec signs transactions whose sender is its active account and refuses the rest, shows every
// request in its own window, and answers within 120 seconds or not at all. It does not sign
// programs and it does not switch networks on request.

export const PARSEC_URL = 'ws://127.0.0.1:9876/parsec/v1/connect/ws';
export const PARSEC_ICON = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0b1220"/><path d="M10 24V8h7.5a5 5 0 0 1 0 10H13" fill="none" stroke="#5ad1ff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>');

export class ParsecError extends Error {
  code: number;
  constructor(code: number, message: string) { super(message); this.code = code; }
}
/** What a participant should read for each way Parsec says no. */
export function parsecSays(e: unknown): string {
  const code = e instanceof ParsecError ? e.code : 0;
  if (code === 4100) return /locked/i.test((e as Error).message) ? 'Parsec is locked. Unlock it and try again.' : 'Parsec has no active Algorand account. Choose one in Parsec and try again.';
  if (code === 4001) return 'The request was refused in Parsec.';
  if (code === 4002) return 'Parsec waited two minutes for an answer and gave up. Send it again and approve it in the Parsec window.';
  if (code === -32601) return 'This Parsec does not know that request. Update Parsec.';
  if (code === -1) return 'Parsec is not running, or is locked: its Connect service is open only while it is unlocked.';
  if (code === -2) return 'The connection to Parsec closed before it answered.';
  if (code === -3) return 'Parsec did not answer.';
  return (e as Error)?.message ?? String(e);
}

type Socket = { readyState: number; send(data: string): void; close(): void; addEventListener(type: string, f: (ev: { data?: unknown }) => void, o?: { once?: boolean }): void };
export type SocketFactory = (url: string) => Socket;
const browserSocket: SocketFactory = (url) => new WebSocket(url) as unknown as Socket;

export type ParsecAccount = { address: string; label?: string; network?: string };
export type ParsecOptions = { url?: string; origin?: string; socket?: SocketFactory; timeoutMs?: number };

/** One connection to Parsec. Opens on first use; a closed one opens again on the next. */
export function parsecClient(o: ParsecOptions = {}) {
  const url = o.url ?? PARSEC_URL;
  const make = o.socket ?? browserSocket;
  let ws: Socket | null = null;
  let opening: Promise<Socket> | null = null;
  let next = 1;
  const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const failAll = (e: Error): void => { for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(e); } waiting.clear(); };

  function open(): Promise<Socket> {
    if (ws && ws.readyState === 1) return Promise.resolve(ws);
    return (opening ??= new Promise<Socket>((resolve, reject) => {
      let s: Socket;
      try { s = make(url); } catch { opening = null; reject(new ParsecError(-1, 'Parsec could not be reached')); return; }
      let opened = false;
      s.addEventListener('open', () => { opened = true; ws = s; opening = null; resolve(s); });
      s.addEventListener('error', () => { if (!opened) { opening = null; reject(new ParsecError(-1, 'Parsec could not be reached')); } });
      s.addEventListener('close', () => { if (ws === s) ws = null; if (!opened) { opening = null; reject(new ParsecError(-1, 'Parsec could not be reached')); } failAll(new ParsecError(-2, 'Parsec closed the connection')); });
      s.addEventListener('message', (ev) => {
        let m: { id?: number; result?: unknown; error?: { code: number; message: string } };
        try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : '') as typeof m; } catch { return; }
        const w = m.id === undefined ? undefined : waiting.get(m.id);
        if (!w) return;
        waiting.delete(m.id!); clearTimeout(w.timer);
        if (m.error) w.reject(new ParsecError(m.error.code, m.error.message)); else w.resolve(m.result);
      });
    }));
  }
  async function call<T>(method: string, params?: Record<string, unknown>, timeoutMs = o.timeoutMs ?? 10_000): Promise<T> {
    const s = await open();
    const id = next++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { if (waiting.delete(id)) reject(new ParsecError(-3, `Parsec did not answer (${method})`)); }, timeoutMs);
      waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      s.send(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }));
    });
  }
  return {
    ping: async (): Promise<boolean> => (await call<{ pong?: boolean }>('ping', undefined, 2500)).pong === true,
    accounts: async (): Promise<ParsecAccount[]> => (await call<{ accounts?: ParsecAccount[] }>('parsec_accounts')).accounts ?? [],
    /** The network Parsec is set to, as it names it: mainnet, testnet or betanet. */
    network: async (): Promise<string> => (await call<{ network?: string }>('parsec_network')).network ?? '',
    /** Unsigned transactions in, base64; signed ones out, in the same order. Parsec asks its holder each time. */
    sign: async (txns: string[], message: string): Promise<string[]> => {
      if (txns.length > 16) throw new Error('Parsec signs at most 16 transactions in one request.');
      const origin = o.origin ?? (typeof location !== 'undefined' ? location.origin : 'algorand.contract.builder');
      const r = await call<{ signedTxns?: string[] }>('parsec_signTransactions', { txns, origin, message }, 130_000);
      if (!Array.isArray(r.signedTxns) || r.signedTxns.length !== txns.length) throw new Error('Parsec did not sign every transaction it was sent.');
      return r.signedTxns;
    },
    close: (): void => { const s = ws; ws = null; opening = null; failAll(new ParsecError(-2, 'disconnected')); try { s?.close(); } catch { /* already closed */ } },
  };
}
export type ParsecClient = ReturnType<typeof parsecClient>;

export type ParsecState = { running: boolean; network: string };
/** Whether Parsec is there to be asked, without asking it for anything a holder must approve. */
export async function probeParsec(o: ParsecOptions = {}): Promise<ParsecState> {
  const c = parsecClient({ ...o, timeoutMs: 2500 });
  try {
    if (!(await c.ping())) return { running: false, network: '' };
    return { running: true, network: await c.network().catch(() => '') };
  } catch { return { running: false, network: '' }; } finally { c.close(); }
}

const b64 = (b: Uint8Array): string => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
type Txn = { toByte(): Uint8Array } | Uint8Array;

/**
 * The shape @txnlab/use-wallet asks of a custom wallet. Only the transactions at `indexes` are
 * sent to Parsec: it refuses a request holding a transaction from any account but its own, and
 * the others in a group (a logic signature's, say) are not its to sign.
 */
export function parsecProvider(o: ParsecOptions & { message?: () => string } = {}) {
  const client = parsecClient(o);
  const list = async (): Promise<{ name: string; address: string }[]> => {
    const a = await client.accounts();
    if (!a.length) throw new ParsecError(4100, 'No active account');
    return a.map((x) => ({ name: x.label ?? 'Parsec', address: x.address }));
  };
  return {
    client,
    connect: list,
    resumeSession: async (): Promise<{ name: string; address: string }[] | void> => { try { return await list(); } catch { return undefined; } },
    disconnect: async (): Promise<void> => { client.close(); },
    signTransactions: async (group: Txn[] | Txn[][], indexes?: number[]): Promise<(Uint8Array | null)[]> => {
      const flat = (Array.isArray(group[0]) ? (group as Txn[][]).flat() : group as Txn[]);
      const want = indexes ?? flat.map((_, i) => i);
      const signed = await client.sign(want.map((i) => { const t = flat[i]; return b64(t instanceof Uint8Array ? t : t.toByte()); }), o.message?.() ?? 'algorand.contract.builder asks for a signature.');
      const out: (Uint8Array | null)[] = flat.map(() => null);
      want.forEach((i, n) => { out[i] = unb64(signed[n]); });
      return out;
    },
  };
}
